import type { InventoryItem, InventoryItemKind, MaterialNorm } from '../types';
import { getWarehouseMaterialKey, getWarehouseSignedDelta, isActiveWarehouseLedgerItem, type WarehouseLedgerItem } from './warehouseLedgerMath';
import { normalizeMaterialNameKey, resolveNormMaterialId } from './inventoryUtils';
import { areSameUnit } from './unitUtils';

const kindOf = (row: { itemKind?: InventoryItemKind }): InventoryItemKind =>
  row.itemKind === 'equipment' ? 'equipment' : 'material';

export function assertWarehouseVoucherKindUnchanged(current: Pick<InventoryItem, 'itemKind'>, next: Pick<InventoryItem, 'itemKind'>): void {
  if (kindOf(current) !== kindOf(next)) {
    throw new Error('WAREHOUSE_KIND_CHANGE_REQUIRES_MIGRATION: Không chuyển loại riêng từng phiếu kho. Cần chuyển toàn bộ lịch sử bằng công cụ an toàn.');
  }
}

type Identity = Pick<InventoryItem, 'itemKind' | 'materialName' | 'materialId' | 'unit'>;
type Balance = Identity & { id: string; onHand: number; renamedTo?: string };
type Norm = MaterialNorm & { deleted?: boolean };
type Equipment = { name: string; displayName?: string; unit: string; deletedAt?: number | null };
type Incoming = { materialName: string; originalMaterialId?: string };
export type WarehouseKindAuditSnapshot = {
  vouchers: readonly WarehouseLedgerItem[];
  balances: readonly Balance[];
  norms: readonly Norm[];
  equipment: readonly Equipment[];
  incoming: readonly Incoming[];
};

/**
 * Read-only diagnostic, NOT authorization to migrate. Snapshot must include deleted
 * rows and all named collections. It does not prove collection completeness, protect
 * against concurrent inserts, inspect order drafts or authorize tombstone reuse.
 */
export function inspectWarehouseKindConversion(source: Identity, destinationMaterialId: string | undefined, snapshot: WarehouseKindAuditSnapshot) {
  const sourceKind = kindOf(source);
  const targetKind = sourceKind === 'material' ? 'equipment' : 'material';
  const target: Identity = { ...source, itemKind: targetKind, materialId: targetKind === 'material' ? destinationMaterialId : undefined };
  const sourceKey = getWarehouseMaterialKey(source);
  const targetKey = getWarehouseMaterialKey(target);
  const blockers = new Set<string>();
  const name = normalizeMaterialNameKey(source.materialName);
  const sameName = (value: string | undefined) => Boolean(name) && normalizeMaterialNameKey(value) === name;
  if (!name || !source.unit?.trim() || (sourceKind === 'material' && !source.materialId) || (targetKind === 'material' && !destinationMaterialId)) blockers.add('IDENTITY_REQUIRED');
  const keys = new Set([sourceKey, targetKey]);
  const relevant = snapshot.vouchers.filter(row => keys.has(row.materialKey || getWarehouseMaterialKey(row)) || keys.has(getWarehouseMaterialKey(row))
    || sameName(row.materialName) || Boolean(source.materialId && row.materialId === source.materialId)
    || Boolean(destinationMaterialId && row.materialId === destinationMaterialId));
  let totalIn = 0, totalOut = 0, activeCount = 0;
  const seen = new Set<string>();
  for (const row of relevant) {
    if (!row.id || seen.has(row.id)) blockers.add('DUPLICATE_VOUCHER');
    seen.add(row.id);
    if (!isActiveWarehouseLedgerItem(row)) blockers.add('DELETED_VOUCHER');
    if (row.warehouseTransferId || row.transferFromProjectId || row.transferToProjectId || row.issuePurpose === 'project-transfer'
      || row.sourceType === 'project-transfer-in' || row.sourceType === 'project-transfer-out') blockers.add('CROSS_PROJECT_TRANSFER');
    if (row.sourceNormId || row.sourceType === 'room-auto') blockers.add('NORM_PROVENANCE');
    if (kindOf(row) !== sourceKind || !sameName(row.materialName) || !areSameUnit(row.unit, source.unit)
      || (sourceKind === 'material' && row.materialId !== source.materialId)
      || getWarehouseMaterialKey(row) !== sourceKey
      || (row.materialKey !== undefined && row.materialKey !== sourceKey)) {
      blockers.add('LEDGER_IDENTITY_COLLISION');
      continue;
    }
    if (!isActiveWarehouseLedgerItem(row)) continue;
    try {
      const delta = getWarehouseSignedDelta(row);
      if (delta > 0) totalIn += delta;
      else totalOut -= delta;
      activeCount++;
    } catch { blockers.add('INVALID_VOUCHER'); }
  }
  const matchingNorms = snapshot.norms.filter(norm => sameName(norm.materialName)
    || Boolean(source.materialId && resolveNormMaterialId(norm) === source.materialId)
    || Boolean(destinationMaterialId && resolveNormMaterialId(norm) === destinationMaterialId));
  if (sourceKind === 'material') {
    if (matchingNorms.length !== 1) blockers.add('NORM_IDENTITY_AMBIGUOUS');
    for (const norm of matchingNorms) {
      if (norm.deleted === true || norm.deletedAt != null || resolveNormMaterialId(norm) !== source.materialId
        || !sameName(norm.materialName) || !areSameUnit(norm.unit, source.unit)) blockers.add('NORM_IDENTITY_AMBIGUOUS');
      if (Number(norm.quotaQuantity || 0) !== 0 || Number(norm.unitNormPerM2 || 0) !== 0 || norm.workCategory || norm.workCategoryId
        || norm.workCategories?.length || norm.workCategoryIds?.length || Object.keys(norm.workCategoryNorms || {}).length
        || Object.keys(norm.workCategoryNormsById || {}).length || Object.keys(norm.inputExpressions || {}).length) blockers.add('NORM_IN_USE');
    }
  } else if (matchingNorms.length) blockers.add('DESTINATION_NORM_EXISTS');
  const matchingEquipment = snapshot.equipment.filter(row => sameName(row.name) || sameName(row.displayName));
  if (sourceKind === 'equipment') {
    if (matchingEquipment.length !== 1 || matchingEquipment.some(row => row.deletedAt != null || !sameName(row.name) || !areSameUnit(row.unit, source.unit))) blockers.add('EQUIPMENT_IDENTITY_AMBIGUOUS');
  } else if (matchingEquipment.length) blockers.add('DESTINATION_EQUIPMENT_EXISTS');
  if (snapshot.incoming.some(row => sameName(row.materialName) || Boolean(source.materialId && row.originalMaterialId === source.materialId)
    || Boolean(destinationMaterialId && row.originalMaterialId === destinationMaterialId))) blockers.add('CROSS_PROJECT_TRANSFER');
  const sourceBalances = snapshot.balances.filter(row => row.id === sourceKey);
  const destinationBalances = snapshot.balances.filter(row => row.id === targetKey);
  if (destinationBalances.length) blockers.add('DESTINATION_BALANCE_EXISTS');
  if (snapshot.balances.some(row => row.id !== sourceKey && row.id !== targetKey && (sameName(row.materialName)
    || Boolean(source.materialId && row.materialId === source.materialId) || Boolean(destinationMaterialId && row.materialId === destinationMaterialId)))) blockers.add('BALANCE_ALIAS_COLLISION');
  const onHand = totalIn - totalOut;
  if (!Number.isFinite(onHand) || onHand < -1e-9) blockers.add('NEGATIVE_OR_INVALID_LEDGER');
  if (sourceBalances.length > 1 || (activeCount && sourceBalances.length !== 1)) blockers.add('SOURCE_BALANCE_MISSING_OR_DUPLICATE');
  for (const balance of sourceBalances) {
    if (balance.renamedTo || kindOf(balance) !== sourceKind || !sameName(balance.materialName) || !areSameUnit(balance.unit, source.unit)
      || (sourceKind === 'material' && balance.materialId !== source.materialId)) blockers.add('SOURCE_BALANCE_IDENTITY');
    if (!Number.isFinite(balance.onHand) || balance.onHand < -1e-9 || Math.abs(balance.onHand - onHand) > 1e-9) blockers.add('SOURCE_BALANCE_MISMATCH');
  }
  return { sourceKind, targetKind, sourceKey, targetKey, activeCount, totalIn, totalOut, onHand, blockers: [...blockers] };
}
