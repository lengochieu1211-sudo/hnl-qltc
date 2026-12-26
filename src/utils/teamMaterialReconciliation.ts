import type {ProjectChildCatalogItem} from './projectChildCatalog';
import type { InventoryItem, MaterialNorm, RoomProgressItem, TeamInfo, WorkVolume } from '../types';
import type { TeamStatistics } from './teamUtils';
import { canonicalNormCategoryIds, validateMaterialNormCatalog, resolveUniqueMaterialIdentity, validateInventoryOutProvenance, isProjectConsumptionOut } from './linkageIntegrity';
import { buildMaterialAliasMap, getMaterialIdentityKey, resolveNormMaterialId } from './inventoryUtils';
import { normalizeUnit } from './unitUtils';
import { naturalCompare } from './sortUtils';
import { createWarehouseDisplayNames } from './warehouseDisplayName';
import { computeMaterialNeeds } from './materialNeedEngine';

export interface TeamMaterialReconciliationLine {
  materialKey: string;
  materialId?: string;
  materialName: string;
  category: string;
  unit: string;
  expectedAssignedQty: number;
  expectedConstructedQty: number;
  issuedQty: number;
  /** Exact warehouse OUT voucher IDs for the selected team. */
  voucherIds?: string[];
  varianceQty: number;
  issuedVsConstructedPercent?: number;
  /** A catalog conflict makes expected quantities/variance unsafe to present. */
  integrityWarning?: string;
}

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const active = <T extends { deletedAt?: number | null }>(item: T) => item.deletedAt === undefined || item.deletedAt === null;

export function computeTeamMaterialReconciliation(params: {
  childCatalogItems?:readonly ProjectChildCatalogItem[];
  team: TeamInfo;
  stats: TeamStatistics;
  /** Authoritative room and team scope; never infer material allocation from progress stats. */
  rooms?: RoomProgressItem[];
  teams?: TeamInfo[];
  inventory: InventoryItem[];
  materialNorms: MaterialNorm[];
  workVolumes: WorkVolume[];
}): TeamMaterialReconciliationLine[] {
  const { team, stats } = params;
  const materialNorms = params.materialNorms.filter(active);
  const workVolumes = params.workVolumes.filter(active);
  const inventory = params.inventory.filter((item) => item.itemKind !== 'equipment').filter(active);
  const aliasMap = buildMaterialAliasMap(materialNorms);
  const lines = new Map<string, TeamMaterialReconciliationLine>();
  // Use the SAME catalog validator as Material Need. Do not double-count duplicate
  // norm contributions; preserve issued stock and all original records untouched.
  const normIssues = validateMaterialNormCatalog(materialNorms, workVolumes);
  const warningByMaterial = new Map<string, Set<string>>();

  const canonicalKey = (materialId?: string, materialName?: string, unit?: string) => {
    const resolved = materialId ? (aliasMap.get(String(materialId)) || String(materialId)) : undefined;
    return getMaterialIdentityKey(resolved, materialName, unit);
  };

  for (const issue of normIssues) {
    for (const norm of materialNorms.filter((item) => issue.normIds.includes(item.id))) {
      const materialId = resolveNormMaterialId(norm);
      const key = canonicalKey(materialId, norm.materialName, norm.unit);
      const warnings = warningByMaterial.get(key) || new Set<string>();
      warnings.add(issue.message);
      warningByMaterial.set(key, warnings);
      if (!lines.has(key)) {
        lines.set(key, {
          materialKey: key, materialId, materialName: norm.materialName,
          category: norm.category || 'Vật tư', unit: normalizeUnit(norm.unit) || norm.unit,
          expectedAssignedQty: 0, expectedConstructedQty: 0, issuedQty: 0, varianceQty: 0,
        });
      }
    }
  }

  const rooms = params.rooms ?? stats.teamRooms ?? [];
  const teams = params.teams ?? [team];
  // Actual stock issuance is reconciled separately from the estimate. Avoid
  // contaminating allocation/complete-main decisions with unrelated OUT warnings.
  const request = {team, rooms, childCatalogItems:params.childCatalogItems, materialNorms, inventory: [], workVolumes, teams, scope:{teamId:team.id}};
  const assigned = computeMaterialNeeds({...request,inventory});
  const constructed = computeMaterialNeeds({...request, completedOnly:true});
  function ensure(norm: MaterialNorm): TeamMaterialReconciliationLine {
    const materialId=resolveNormMaterialId(norm);
    const key=canonicalKey(materialId,norm.materialName,norm.unit);
    const existing=lines.get(key) || {materialKey:key,materialId,materialName:norm.materialName,category:norm.category||'Vật tư',unit:normalizeUnit(norm.unit)||norm.unit,expectedAssignedQty:0,expectedConstructedQty:0,issuedQty:0,varianceQty:0};
    lines.set(key,existing);return existing;
  }
  for (const [result,field] of [[assigned,'expectedAssignedQty'],[constructed,'expectedConstructedQty']] as const) {
    for(const item of result.lines) {
      const norm=materialNorms.find(n=>item.sourceNormIds.includes(n.id));
      if(norm) ensure(norm)[field]=item.rawEstimatedQty;
    }
    for(const warning of result.warnings) {
      // Catalog-wide warnings were already processed by the shared validator.
      // A room/category warning masks only affected norm rows (including valid
      // fragments from other rooms), rather than showing a false zero/partial sum.
      if(warning.code==='UNALLOCATED_ISSUE'||!warning.roomId||!warning.workCategoryId) continue;
      for(const norm of materialNorms) {
        if(warning.normId && warning.normId!==norm.id) continue;
        const scope=canonicalNormCategoryIds(norm,workVolumes);
        if(scope.unresolved.length|| (scope.ids.length>0&&!scope.ids.includes(warning.workCategoryId))) continue;
        const line=ensure(norm);
        const messages=warningByMaterial.get(line.materialKey)||new Set<string>();
        messages.add(warning.message);warningByMaterial.set(line.materialKey,messages);
      }
    }
  }

  const issueWarnings=assigned.warnings;
  const warningsByVoucher=new Map(issueWarnings.filter(w=>w.code==='UNALLOCATED_ISSUE'&&w.voucherId).map(w=>[w.voucherId,w.message]));
  inventory.forEach((tx) => {
    if (tx.type !== 'out' || tx.sourceTeamId !== team.id) return;
    if (!isProjectConsumptionOut(tx)) return;
    const resolved=resolveUniqueMaterialIdentity({materialId:tx.materialId,materialName:tx.materialName,unit:tx.unit,materialNorms});
    const materialId=resolved.state==='resolved'?resolved.materialId:undefined;
    const key = canonicalKey(materialId, tx.materialName, tx.unit);
    const existing: TeamMaterialReconciliationLine = lines.get(key) || {
      materialKey: key,
      materialId,
      materialName: tx.materialName,
      category: 'Vật tư',
      unit: normalizeUnit(tx.unit) || tx.unit,
      expectedAssignedQty: 0,
      expectedConstructedQty: 0,
      issuedQty: 0,
      varianceQty: 0,
    };
    existing.issuedQty += Math.max(0, Number(tx.quantity) || 0);
    existing.voucherIds = [...(existing.voucherIds || []), tx.id];
    lines.set(key, existing);
    const provenance=validateInventoryOutProvenance({tx,rooms,teams,workVolumes,materialNorms});
    const hasChildScope=materialNorms.some(n=>canonicalKey(resolveNormMaterialId(n),n.materialName,n.unit)===key&&Object.keys(n.workCategoryChildCatalogIdsById||{}).length>0&&(!tx.sourceNormId||tx.sourceNormId===n.id));
    // Team-only historical vouchers are valid actual issues. Flag ambiguous
    // allocation only where an explicit link or child-specific norm needs proof.
    const requiresAllocationProof=!!(tx.sourceRoomId||tx.sourceWorkCategoryId||tx.sourceNormId)||hasChildScope;
    const warning=(requiresAllocationProof?warningsByVoucher.get(tx.id):undefined) || (provenance.state!=='resolved'? `Phiếu ${tx.id}: ${provenance.reason||'liên kết chưa rõ'}; cần đối chiếu.`:undefined);
    if(warning){const messages=warningByMaterial.get(key)||new Set<string>();messages.add(warning);warningByMaterial.set(key,messages);}
  });

  const names = createWarehouseDisplayNames(materialNorms);
  return Array.from(lines.values())
    .map((line) => {
      const expectedAssignedQty = round2(line.expectedAssignedQty);
      const expectedConstructedQty = round2(line.expectedConstructedQty);
      const issuedQty = round2(line.issuedQty);
      const varianceQty = round2(issuedQty - expectedConstructedQty);
      const warnings=Array.from(warningByMaterial.get(line.materialKey)||[]);
      const integrityWarning=warnings.slice(0,2).join('; ')+(warnings.length>2?` · Còn ${warnings.length-2} liên kết cần kiểm tra`:'');
      return {
        ...line,
        materialName: names.forItem(line),
        expectedAssignedQty,
        expectedConstructedQty,
        issuedQty,
        varianceQty,
        ...(integrityWarning ? { integrityWarning } : {}),
        ...(!integrityWarning && expectedConstructedQty > 0 ? { issuedVsConstructedPercent: Math.round((issuedQty / expectedConstructedQty) * 100) } : {}),
      };
    })
    .sort((a, b) => naturalCompare(a.category, b.category) || naturalCompare(a.materialName, b.materialName));
}
