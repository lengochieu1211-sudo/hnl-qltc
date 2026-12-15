import { normalizeUnit } from './unitUtils.ts';
import { warehouseOrderKey, type WarehouseOrderValues } from './warehouseCatalogOrder.ts';
import { inspectWarehouseOrderRawInventory, type OrderInventoryInput } from './warehouseOrderInventoryPreflight.ts';
import { planWarehouseOrderIdentityCutover, isPersistedLegacyIdFormat, type OrderIdentitySourceRow } from './warehouseOrderIdentityPreview.ts';

/**
 * DEV staging contract, not a writer. Reuse exact existing materialId; never
 * create/normalize a master ID. No change to live order keys or Cloud schema.
 * A project-scoped old-writer fence and authoritative transaction are mandatory
 * before this plan can be used for any actual migration.
 */
export function materialOrderStorageKey(materialId: string): string | null {
  if (typeof materialId !== 'string' || !materialId || materialId.trim() !== materialId ||
      (/^MAT-LEGACY-/i.test(materialId) && !isPersistedLegacyIdFormat(materialId)) || /[\u0000-\u001f\u007f]/.test(materialId)) return null;
  try {
    // Reject invalid UTF-16 before JSON escaping can conceal it.
    encodeURIComponent(materialId);
    // The production candidate must be enforceable by Rules, not just URI-safe.
    // Noncanonical existing IDs are explicitly blocked for review, never reissued.
    if (!/^[A-Za-z0-9_.~-]+$/.test(materialId)) return null;
    const key = JSON.stringify(['material-id', materialId]);
    if (key.length > 500 || new TextEncoder().encode(encodeURIComponent(key)).length > 1500) return null;
    return key;
  } catch { return null; }
}
type Norm = Parameters<typeof planWarehouseOrderIdentityCutover>[0]['norms'][number];
type Catalog = Pick<Parameters<typeof planWarehouseOrderIdentityCutover>[0], 'items'|'norms'|'equipment'|'vouchers'|'persistedMaterialIdsVerified'>;
export function inspectMaterialOrderIdCatalog(norms: readonly Norm[], persistedIdsVerified=false) {
  const byId = new Map<string, { materialId:string; key:string; name:string; unit:string; count:number }>();
  const issues: {code:string; materialId?:string}[] = [];
  const blocked = new Set<string>();
  for (const norm of norms) {
    if (norm.deletedAt != null || norm.deleted === true) continue;
    const id = norm.materialId;
    const key = id && (!isPersistedLegacyIdFormat(id) || persistedIdsVerified) ? materialOrderStorageKey(id) : null;
    const name = norm.materialName?.trim();
    const unit = normalizeUnit(norm.unit || '') || norm.unit?.trim();
    if (!id || !key || !name || !unit) { issues.push({code:'INVALID_ACTIVE_MATERIAL_ID_OR_METADATA',materialId:id}); continue; }
    const row = byId.get(id);
    if (!row) byId.set(id,{materialId:id,key,name,unit,count:1});
    else if (warehouseOrderKey('material',row.name,row.unit) !== warehouseOrderKey('material',name,unit)) {
      blocked.add(id);
      issues.push({code:'CONFLICTING_ACTIVE_MATERIAL_METADATA',materialId:id});
    } else row.count++;
  }
  return {rows:[...byId.values()].filter(row=>!blocked.has(row.materialId)),issues};
}
type StageInput = {inventory:OrderInventoryInput;catalog:Catalog;reviewed:Readonly<Record<string,string>>};
type StageRow = {sourceDocumentId:string;sourceKey:string;sourceRevision:number;destinationDocumentId:string;
  destinationKey:string;materialId:string;unit:string;displayName:string;values:Required<WarehouseOrderValues>};
function isMaterialLegacyKey(key:string):boolean {
  try { const t:unknown=JSON.parse(key);return Array.isArray(t)&&t.length===3&&t[0]==='material'; } catch { return false; }
}
export function prepareMaterialOrderIdStage(input: StageInput): {blockers:string[];rows:StageRow[]} {
  const raw=inspectWarehouseOrderRawInventory(input.inventory);
  if (!raw.ok) return {blockers:[...new Set(raw.issues.map(issue=>issue.code))],rows:[]};
  const catalog=inspectMaterialOrderIdCatalog(input.catalog.norms, input.catalog.persistedMaterialIdsVerified === true);
  if(catalog.issues.length) return {blockers:[...new Set(catalog.issues.map(issue=>issue.code))],rows:[]};
  const localDraft=Object.fromEntries(Object.entries(input.inventory.local.rows as Record<string,WarehouseOrderValues>).filter(([key])=>isMaterialLegacyKey(key)));
  const sourceRows=input.inventory.snapshot.docs.map(doc=>doc.data as OrderIdentitySourceRow).filter(row=>isMaterialLegacyKey(row.itemKey));
  const plan=planWarehouseOrderIdentityCutover({...input.catalog,projectId:input.inventory.projectId,sourceRows,localDraft,
    authoritativeSnapshot:true,pendingCount:0,conflictCount:0,unimportedLegacyCount:0,reviewed:input.reviewed});
  if(plan.blockers.length) return {blockers:plan.blockers,rows:[]};
  const rows:StageRow[]=[];
  const destinations=new Set<string>();
  for(const move of plan.moves) {
    const key=materialOrderStorageKey(move.catalogId);
    const active=catalog.rows.find(row=>row.materialId===move.catalogId);
    if(move.kind!=='material'||!key||!active||active.key!==key||destinations.has(key)) return {blockers:['INVALID_OR_DUPLICATE_DESTINATION'],rows:[]};
    destinations.add(key);
    rows.push({sourceDocumentId:encodeURIComponent(move.sourceKey),sourceKey:move.sourceKey,sourceRevision:move.sourceRevision,
      destinationDocumentId:encodeURIComponent(key),destinationKey:key,materialId:move.catalogId,unit:move.unit,displayName:move.displayName,
      values:{quantity:move.values.quantity,kgPerUnit:move.values.kgPerUnit,quantityExpression:move.values.quantityExpression??'',kgPerUnitExpression:move.values.kgPerUnitExpression??''}});
  }
  // Only an immutable staging description. No deletion/zeroing of old documents,
  // no modification of equipment, dates, ledger, actor metadata or revisions.
  return {blockers:[],rows};
}
