import type { InventoryItem, MaterialNorm, TeamInfo, WorkVolume } from '../types';
import type { TeamStatistics } from './teamUtils';
import { canonicalNormCategoryIds, canonicalWorkCategoryId, resolveWorkVolumeRef, validateMaterialNormCatalog } from './linkageIntegrity';
import { buildMaterialAliasMap, getMaterialIdentityKey, resolveNormMaterialId } from './inventoryUtils';
import { areSameUnit, normalizeUnit } from './unitUtils';
import { naturalCompare } from './sortUtils';
import { createWarehouseDisplayNames } from './warehouseDisplayName';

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

function normFactorForCategory(
  norm: MaterialNorm,
  category: TeamStatistics['categoryBreakdown'][number],
  workVolumes: WorkVolume[],
): number {
  const categoryId = String(category.workCategoryId || '').trim();
  const scope = canonicalNormCategoryIds(norm, workVolumes);
  // Do not apply an orphaned norm to a different category sharing the same unit.
  if (scope.unresolved.length > 0) return 0;
  const scopedIds = scope.ids;
  if (scopedIds.length > 0 && (!categoryId || !scopedIds.includes(categoryId))) return 0;

  if (categoryId && norm.workCategoryNormsById && Object.keys(norm.workCategoryNormsById).length > 0) {
    if (norm.workCategoryNormsById[categoryId] !== undefined) {
      return Math.max(0, Number(norm.workCategoryNormsById[categoryId]) || 0);
    }
    const aliases = Object.entries(norm.workCategoryNormsById).filter(([ref]) => {
      const byId = resolveWorkVolumeRef({ workVolumes, workCategoryId: ref });
      const resolved = byId.state === 'missing' ? resolveWorkVolumeRef({ workVolumes, workCategoryName: ref }) : byId;
      return resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === categoryId;
    });
    if (aliases.length > 1) return 0;
    if (aliases.length === 1) return Math.max(0, Number(aliases[0][1]) || 0);
    // An absent override in this scoped category uses the compatible general norm.
  } else if ((!norm.workCategoryIds || norm.workCategoryIds.length === 0) && !norm.workCategoryId) {
    const byName = norm.workCategoryNorms?.[category.categoryName];
    if (byName !== undefined) return Math.max(0, Number(byName) || 0);
  }

  if (scopedIds.length === 0 && (norm.workCategories?.length || norm.workCategory)) {
    const names = norm.workCategories || (norm.workCategory ? [norm.workCategory] : []);
    if (!names.some((name) => String(name || '').trim().toLocaleLowerCase('vi-VN') === category.categoryName.trim().toLocaleLowerCase('vi-VN'))) {
      return 0;
    }
  }

  const sourceUnit = normalizeUnit(category.unit) || category.unit;
  const basisUnit = normalizeUnit(norm.normBasisUnit || sourceUnit) || norm.normBasisUnit || sourceUnit;
  if (!areSameUnit(sourceUnit, basisUnit)) return 0;
  return Math.max(0, Number(norm.unitNormPerM2) || 0);
}

export function computeTeamMaterialReconciliation(params: {
  team: TeamInfo;
  stats: TeamStatistics;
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
  const blockedNormIds = new Set(normIssues.flatMap((issue) => issue.normIds));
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

  stats.categoryBreakdown.forEach((category) => {
    materialNorms.forEach((norm) => {
      if (blockedNormIds.has(norm.id)) return;
      const factor = normFactorForCategory(norm, category, workVolumes);
      if (!(factor > 0)) return;
      const materialId = resolveNormMaterialId(norm);
      const key = canonicalKey(materialId, norm.materialName, norm.unit);
      const existing = lines.get(key) || {
        materialKey: key,
        materialId,
        materialName: norm.materialName,
        category: norm.category || 'Vật tư',
        unit: normalizeUnit(norm.unit) || norm.unit,
        expectedAssignedQty: 0,
        expectedConstructedQty: 0,
        issuedQty: 0,
        varianceQty: 0,
      };
      existing.expectedAssignedQty += Math.max(0, Number(category.assignedVol) || 0) * factor;
      existing.expectedConstructedQty += Math.max(0, Number(category.constructedVol) || 0) * factor;
      lines.set(key, existing);
    });
  });

  inventory.forEach((tx) => {
    if (tx.type !== 'out' || tx.sourceTeamId !== team.id) return;
    if (tx.issuePurpose === 'external-project' || tx.issuePurpose === 'other') return;
    const materialId = tx.materialId ? (aliasMap.get(String(tx.materialId)) || String(tx.materialId)) : undefined;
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
  });

  const names = createWarehouseDisplayNames(materialNorms);
  return Array.from(lines.values())
    .map((line) => {
      const expectedAssignedQty = round2(line.expectedAssignedQty);
      const expectedConstructedQty = round2(line.expectedConstructedQty);
      const issuedQty = round2(line.issuedQty);
      const varianceQty = round2(issuedQty - expectedConstructedQty);
      const integrityWarning = Array.from(warningByMaterial.get(line.materialKey) || []).join('; ');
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
