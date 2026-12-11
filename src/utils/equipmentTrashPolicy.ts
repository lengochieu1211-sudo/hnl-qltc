/** A discarded identity is retained but cannot be restored, even by stale clients. */
export type EquipmentTrashLifecycle = { deletedAt?: number | null; trashDiscardedAt?: number | null };
export function isEquipmentTrashRecoverable(row: EquipmentTrashLifecycle): boolean {
  return typeof row.deletedAt === 'number' && Number.isFinite(row.deletedAt) &&
    row.deletedAt > 0 && row.trashDiscardedAt == null;
}
/** A legacy deletion never expires silently. The caller must explicitly confirm cleanup. */
export function isEquipmentTrashPastRetention(row: EquipmentTrashLifecycle, days: number, now: number): boolean {
  return isEquipmentTrashRecoverable(row) && [3,7,15,30,60,90].includes(days) &&
    Number.isFinite(now) && now - row.deletedAt! >= days * 86400000;
}
