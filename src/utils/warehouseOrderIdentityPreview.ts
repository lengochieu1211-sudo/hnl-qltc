import { evaluateWarehouseOrderInput, warehouseOrderKey, type WarehouseOrderItem, type WarehouseOrderKind, type WarehouseOrderValues } from './warehouseCatalogOrder.ts';
import { normalizeUnit } from './unitUtils.ts';

/** Phase 1 only: identify possible stable catalog IDs from current catalog and
 * historical records. Never use the result as permission to migrate or write.
 * The old name/unit tuple has no ID, so even a unique match needs confirmation.
 * A project-scoped server snapshot and old-client write guard are still required. */
type MaterialEvidence = {
  materialId?: string; materialName: string; unit: string; deletedAt?: number | null; deleted?: boolean;
};
type VoucherEvidence = MaterialEvidence & { itemKind?: WarehouseOrderKind };
type EquipmentEvidence = { id: string; name: string; unit: string; deletedAt?: number | null; trashDiscardedAt?: number | null };
export type OrderIdentityStatus = 'candidate' | 'no-evidence' | 'legacy-id' | 'ambiguous-id' |
  'inactive' | 'unit-changed' | 'ambiguous-target' | 'draft-conflict';
export type OrderIdentityCandidate = {
  kind: WarehouseOrderKind; id: string; name: string; unit: string; legacyKey: string;
  /** Logical key only. Do not use it as a Firestore document ID: equipment IDs
   * may exceed the current 500-character key limit. */
  identityKey: string;
};
export type OrderIdentityPreview = {
  status: OrderIdentityStatus; sourceKey: string; active: boolean;
  candidate?: OrderIdentityCandidate;
};
export const orderIdentityLabels: Record<OrderIdentityStatus, string> = {
  candidate: 'Có ID ứng viên – cần xác nhận',
  'no-evidence': 'Chưa tìm thấy ID phù hợp',
  'legacy-id': 'Thiếu ID ổn định / dữ liệu cũ',
  'ambiguous-id': 'Nhiều ID cùng tên và ĐVT',
  inactive: 'ID không còn trong danh mục hiện tại',
  'unit-changed': 'Khác ĐVT – cần kiểm tra quy đổi',
  'ambiguous-target': 'ID có nhiều dòng danh mục – cần đối chiếu',
  'draft-conflict': 'Nhiều bản nháp cùng ID – không tự gộp',
};
const cleanUnit = (unit: string) => normalizeUnit(unit) || unit.trim();
const nameUnitKey = (kind: WarehouseOrderKind, name: string, unit: string) => warehouseOrderKey(kind, name, cleanUnit(unit));
export const warehouseOrderIdentityKey = (kind: WarehouseOrderKind, id: string) => JSON.stringify([kind, id]);
/** Historical hash IDs are stable ONLY when read as explicit persisted fields.
 * Never grant that evidence to a name-derived fallback or a normalized UI row. */
export const isPersistedLegacyIdFormat = (id:string) => /^MAT-LEGACY-[0-9a-f]{8}$/i.test(id);
const stableMaterialId = (id?: string, persistedIdsVerified=false) => typeof id === 'string' && id.length > 0 && id.trim() === id &&
  (!/^MAT-LEGACY-/i.test(id) || (persistedIdsVerified && isPersistedLegacyIdFormat(id))) ? id : undefined;
const stableEquipmentId = (id?: string) => typeof id === 'string' && id.length > 0 && id.trim() === id ? id : undefined;
const meaningful = (v: WarehouseOrderValues) => v.quantity !== 0 || v.kgPerUnit != null || Boolean(v.quantityExpression || v.kgPerUnitExpression);
function legacyTuple(key: string): [WarehouseOrderKind, string, string] | null {
  try {
    const row: unknown = JSON.parse(key);
    if (Array.isArray(row) && row.length === 3 && (row[0] === 'material' || row[0] === 'equipment') &&
      typeof row[1] === 'string' && row[1].trim() && typeof row[2] === 'string' && row[2].trim()) return [row[0], row[1], row[2]];
  } catch { /* non-order row */ }
  return null;
}

export function inspectWarehouseOrderIdentity(input: {
  items: readonly WarehouseOrderItem[];
  norms: readonly MaterialEvidence[];
  equipment: readonly EquipmentEvidence[];
  vouchers: readonly VoucherEvidence[];
  draft: Readonly<Record<string, WarehouseOrderValues>>;
  /** True only for complete, unnormalized server catalog/voucher evidence. */
  persistedMaterialIdsVerified?: boolean;
}): Record<string, OrderIdentityPreview> {
  const { items, norms, equipment, vouchers, draft } = input;
  const itemByKey = new Map(items.map(item => [item.key, item]));
  const evidence = new Map<string, { ids: Set<string>; uncertain: boolean }>();
  const activeTargets = new Map<string, Map<string, OrderIdentityCandidate>>();
  const add = (kind: WarehouseOrderKind, name: string, unit: string, id: string | undefined, active: boolean) => {
    if (!name?.trim() || !unit?.trim()) return;
    const key = nameUnitKey(kind, name, unit);
    const entry = evidence.get(key) || { ids: new Set<string>(), uncertain: false };
    if (id) entry.ids.add(id); else entry.uncertain = true;
    evidence.set(key, entry);
    const item = itemByKey.get(key);
    if (!active || !id || !item) return;
    const identityKey = warehouseOrderIdentityKey(kind, id);
    const group = activeTargets.get(identityKey) || new Map<string, OrderIdentityCandidate>();
    group.set(key, { kind, id, name: item.name, unit: item.unit, legacyKey: key, identityKey });
    activeTargets.set(identityKey, group);
  };
  for (const norm of norms) add('material', norm.materialName, norm.unit, stableMaterialId(norm.materialId, input.persistedMaterialIdsVerified), norm.deletedAt == null && norm.deleted !== true);
  // Equipment identity derives from its immutable master name. Never infer from
  // the displayName, nor invent an ID for inventory-only historical equipment.
  const equipmentByName = new Map<string, EquipmentEvidence[]>();
  const nameKey = (name: string) => warehouseOrderKey('equipment', name, '_');
  for (const row of equipment) {
    const key = nameKey(row.name);
    const list = equipmentByName.get(key) || [];
    list.push(row); equipmentByName.set(key, list);
    // PR579: a discarded identity remains evidence only, never an active destination.
    add('equipment', row.name, row.unit, stableEquipmentId(row.id), row.deletedAt == null && row.trashDiscardedAt == null);
  }
  for (const row of vouchers) {
    if (row.itemKind !== 'equipment') {
      add('material', row.materialName, row.unit, stableMaterialId(row.materialId, input.persistedMaterialIdsVerified), false);
    } else {
      const matches = equipmentByName.get(nameKey(row.materialName)) || [];
      if (matches.length === 0) add('equipment', row.materialName, row.unit, undefined, false);
      for (const master of matches) add('equipment', row.materialName, row.unit, stableEquipmentId(master.id), false);
    }
  }
  const results: Record<string, OrderIdentityPreview> = Object.create(null);
  const proposed = new Map<string, string[]>();
  for (const [sourceKey, values] of Object.entries(draft)) {
    const tuple = legacyTuple(sourceKey);
    if (!tuple || !values || !meaningful(values)) continue;
    const [kind, name, unit] = tuple;
    const key = nameUnitKey(kind, name, unit);
    const active = itemByKey.has(sourceKey);
    const entry = evidence.get(key);
    const result: OrderIdentityPreview = { status: 'no-evidence', sourceKey, active };
    results[sourceKey] = result;
    if (!entry) continue;
    if (entry.ids.size > 1) { result.status = 'ambiguous-id'; continue; }
    if (entry.uncertain || entry.ids.size === 0) { result.status = 'legacy-id'; continue; }
    const id = [...entry.ids][0];
    const targets = [...(activeTargets.get(warehouseOrderIdentityKey(kind, id))?.values() || [])];
    if (!targets.length) { result.status = 'inactive'; continue; }
    if (targets.length > 1) { result.status = 'ambiguous-target'; continue; }
    const candidate = targets[0];
    result.candidate = candidate;
    const targetEvidence = evidence.get(candidate.legacyKey);
    // Destination may itself combine distinct material IDs in the legacy UI.
    if (!targetEvidence || targetEvidence.uncertain || targetEvidence.ids.size !== 1 || !targetEvidence.ids.has(id)) {
      result.status = 'ambiguous-target'; continue;
    }
    if (nameUnitKey(kind, '_', unit) !== nameUnitKey(kind, '_', candidate.unit)) {
      result.status = 'unit-changed'; continue;
    }
    result.status = 'candidate';
    const group = proposed.get(candidate.identityKey) || [];
    group.push(sourceKey); proposed.set(candidate.identityKey, group);
  }
  // Do not merge two quantities/formulas (even if identical), or overwrite an
  // existing target draft. A unit-only change is not a valid numeric conversion.
  for (const group of proposed.values()) for (const key of group) {
    const result = results[key];
    const target = result.candidate!;
    if (group.length > 1 || (target.legacyKey !== key && draft[target.legacyKey] && meaningful(draft[target.legacyKey]))) result.status = 'draft-conflict';
  }
  return results;
}

/** Dry-run input contract for a future atomic cutover. The revision and project
 * checks below are a model, not a substitute for server transactions/Rules.
 * Never write the returned logical key into the old collection. */
export type OrderIdentitySourceRow = WarehouseOrderValues & {
  projectId: string; itemKey: string; revision: number; expectedDeliveryDate?: string;
};
export type OrderIdentityMove = {
  projectId: string; sourceKey: string; sourceRevision: number;
  identityKey: string; catalogId: string; kind: WarehouseOrderKind;
  unit: string; displayName: string; values: WarehouseOrderValues;
};
export type OrderIdentityCutoverPlan = { blockers: string[]; moves: OrderIdentityMove[] };
type CatalogInput = Omit<Parameters<typeof inspectWarehouseOrderIdentity>[0], 'draft'>;
const orderDateKey = 'hnl-warehouse-order-expected-date';
const fields = (v: WarehouseOrderValues) => [v.quantity, v.kgPerUnit, v.quantityExpression || '', v.kgPerUnitExpression || ''];
const validValues = (v: WarehouseOrderValues) => {
  if (!Number.isFinite(v.quantity) || v.quantity < 0 || v.quantity > 1e12 ||
    (v.kgPerUnit !== null && (!Number.isFinite(v.kgPerUnit) || v.kgPerUnit <= 0 || v.kgPerUnit > 1e12))) return false;
  for (const [raw, field, number] of [[v.quantityExpression, 'quantity', v.quantity], [v.kgPerUnitExpression, 'kgPerUnit', v.kgPerUnit]] as const) {
    if (raw === undefined || raw === '') continue;
    if (typeof raw !== 'string' || number === null) return false;
    const calculated = evaluateWarehouseOrderInput(raw, field);
    if (calculated === null || Math.abs(calculated-number) > 1e-8*Math.max(1,Math.abs(number))) return false;
  }
  return true;
};
/** Bind the review to the exact source row and exact proposed destination.
 * This is not an authentication token; future backend must independently verify. */
export function orderIdentityReviewFingerprint(row: OrderIdentitySourceRow, target: OrderIdentityCandidate): string {
  return JSON.stringify([row.projectId,row.itemKey,row.revision,...fields(row),row.expectedDeliveryDate || '',target.kind,target.id,target.legacyKey,target.unit]);
}
export function planWarehouseOrderIdentityCutover(input: CatalogInput & {
  projectId: string; sourceRows: readonly OrderIdentitySourceRow[];
  localDraft: Readonly<Record<string, WarehouseOrderValues>>;
  authoritativeSnapshot: boolean; pendingCount: number; conflictCount: number; unimportedLegacyCount: number;
  reviewed: Readonly<Record<string, string>>;
}): OrderIdentityCutoverPlan {
  const blockers = new Set<string>();
  const { projectId, sourceRows, localDraft, reviewed } = input;
  if (!projectId || !input.authoritativeSnapshot) blockers.add('SERVER_SNAPSHOT_REQUIRED');
  if (input.pendingCount !== 0 || input.conflictCount !== 0 || input.unimportedLegacyCount !== 0) blockers.add('PENDING_OR_LEGACY_EDITS');
  const cloudDraft: Record<string, WarehouseOrderValues> = Object.create(null);
  const sourceMap = new Map<string, OrderIdentitySourceRow>();
  for (const row of sourceRows) {
    if (row.projectId !== projectId || !Number.isSafeInteger(row.revision) || row.revision < 1 || sourceMap.has(row.itemKey)) {
      blockers.add('SOURCE_ID_OR_REVISION_INVALID'); continue;
    }
    sourceMap.set(row.itemKey, row);
    if (row.itemKey === orderDateKey) {
      // Date is an independent existing document; do not migrate or modify it.
      if (!validValues(row) || meaningful(row)) blockers.add('DATE_RECORD_INVALID');
      continue;
    }
    if (!legacyTuple(row.itemKey) || !validValues(row) || row.expectedDeliveryDate) {
      blockers.add('SOURCE_ROW_INVALID'); continue;
    }
    cloudDraft[row.itemKey] = row;
  }
  for (const key of new Set([...Object.keys(cloudDraft),...Object.keys(localDraft)])) {
    const cloud = cloudDraft[key], local = localDraft[key];
    if ((cloud && meaningful(cloud)) || (local && meaningful(local))) {
      if (!cloud || !local || !validValues(local) || JSON.stringify(fields(cloud)) !== JSON.stringify(fields(local))) blockers.add('LOCAL_CLOUD_DIVERGED');
    }
  }
  const preview = inspectWarehouseOrderIdentity({...input,draft:cloudDraft});
  const moves: OrderIdentityMove[] = [];
  const identities = new Set<string>();
  for (const [key, row] of Object.entries(cloudDraft)) {
    if (!meaningful(row)) continue;
    const result = preview[key], source = sourceMap.get(key)!;
    if (!result || result.status !== 'candidate' || !result.candidate) { blockers.add('UNRESOLVED_IDENTITY'); continue; }
    const target = result.candidate;
    if (reviewed[key] !== orderIdentityReviewFingerprint(source, target)) { blockers.add('REVIEW_REQUIRED_OR_STALE'); continue; }
    if (identities.has(target.identityKey)) { blockers.add('DUPLICATE_TARGET'); continue; }
    identities.add(target.identityKey);
    // Preserve the numeric value and expression string exactly, including blank
    // formula fields from the Cloud record. Do not recompute or round.
    const values: WarehouseOrderValues = {quantity:row.quantity,kgPerUnit:row.kgPerUnit};
    if (row.quantityExpression !== undefined) values.quantityExpression=row.quantityExpression;
    if (row.kgPerUnitExpression !== undefined) values.kgPerUnitExpression=row.kgPerUnitExpression;
    moves.push({projectId,sourceKey:key,sourceRevision:source.revision,identityKey:target.identityKey,catalogId:target.id,kind:target.kind,unit:target.unit,displayName:target.name,values});
  }
  // All-or-nothing preview: no partial move list on any blocked condition.
  return {blockers:[...blockers],moves:blockers.size ? [] : moves};
}
