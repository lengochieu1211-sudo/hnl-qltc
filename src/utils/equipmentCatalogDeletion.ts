import { normalizeMaterialNameKey } from './inventoryUtils';
import { getWarehouseTrashExpiry, type WarehouseTrashMetadata } from './warehouseTrashPolicy';

type Voucher = WarehouseTrashMetadata & {
  itemKind?: string; materialName?: string; warehouseTransferId?: string;
  transferFromProjectId?: string; transferToProjectId?: string; sourceType?: string; issuePurpose?: string;
};
type Balance = { itemKind?: string; materialName?: string; onHand?: unknown };
type Incoming = { itemKind?: string; materialName?: string };
export type EquipmentDeletionBlocker = 'VOUCHER_ACTIVE_OR_RECOVERABLE' | 'BALANCE_NONZERO_OR_INVALID' | 'TRANSFER_LINK';

/** Only a valid, irreversible voucher tombstone can stop protecting a catalog entry.
 * Retain the row and its identity; never physically delete history or balances here. */
export function isEquipmentVoucherDeletionProtected(row: Voucher, now = Date.now()): boolean {
  if (row.warehouseTransferId || row.transferFromProjectId || row.transferToProjectId
    || row.sourceType === 'project-transfer-in' || row.sourceType === 'project-transfer-out'
    || row.issuePurpose === 'project-transfer') return true;
  if (row.deleted !== true) return true;
  if (row.trashRecoverable === false || Number(row.trashDiscardedAt || 0) > 0) return false;
  const expiry = getWarehouseTrashExpiry(row);
  return !(Number.isFinite(expiry) && expiry > 0 && expiry <= now);
}

export function getEquipmentDeletionBlockers(name: string, vouchers: readonly Voucher[],
  balances: readonly Balance[], incoming: readonly Incoming[], now = Date.now()): EquipmentDeletionBlocker[] {
  const key = normalizeMaterialNameKey(name);
  const matches = (row: Voucher | Balance | Incoming) => row.itemKind === 'equipment'
    && normalizeMaterialNameKey(row.materialName) === key;
  const result: EquipmentDeletionBlocker[] = [];
  if (vouchers.some(row => matches(row) && isEquipmentVoucherDeletionProtected(row, now))) result.push('VOUCHER_ACTIVE_OR_RECOVERABLE');
  // A zero balance is not a live dependency, even if it is a unit-rename marker.
  // Reject missing, malformed, negative and positive amounts; do not coerce strings.
  if (balances.some(row => matches(row) && (typeof row.onHand !== 'number' || !Number.isFinite(row.onHand) || row.onHand !== 0))) result.push('BALANCE_NONZERO_OR_INVALID');
  if (incoming.some(matches)) result.push('TRANSFER_LINK');
  return result;
}
