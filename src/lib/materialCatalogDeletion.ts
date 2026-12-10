import { collection, getDocsFromServer } from 'firebase/firestore';
import { db, fetchProjectUserRoleFromCloud, getCurrentRealFirebaseUser } from './firebase';
import type { MaterialNorm } from '../types';
import { materialDeletionError, materialDeletionWarnings, type MaterialDeletionSnapshot } from '../utils/materialCatalogDeletion';
import { resolveNormMaterialId } from '../utils/inventoryUtils';
import { loadWarehouseOrderDraft } from '../utils/warehouseCatalogOrder';
import { loadPendingOrderChanges } from '../utils/warehouseOrderSyncCore';

export function sameMaterialDeletionTarget(expected: MaterialNorm, current: MaterialNorm & { deleted?: boolean }): boolean {
  return current.deleted !== true && current.deletedAt == null && expected.id === current.id
    && Number(expected.revision || 0) === Number(current.revision || 0)
    && Number(expected.updatedAt || 0) === Number(current.updatedAt || 0)
    && resolveNormMaterialId(expected) === resolveNormMaterialId(current)
    && expected.materialName === current.materialName && expected.unit === current.unit;
}

export function localMaterialOrderRows(projectId: string, uid: string): MaterialDeletionSnapshot['orders'] {
  return [
    ...Object.entries(loadWarehouseOrderDraft(projectId)).map(([itemKey, row]) => ({...row,itemKey})),
    ...Object.entries(loadPendingOrderChanges(projectId, uid)).map(([itemKey, row]) => ({...row.value,itemKey})),
  ];
}

/** Server-authoritative dependency preflight, not a cross-collection write lock.
 * No warehouse, order, or norm document is mutated here. The existing norm soft-delete
 * / undo pipeline owns persistence. Old clients remain outside this UI guard. */
export async function assertMaterialCatalogDeletionAllowed(projectId: string, targets: readonly MaterialNorm[]): Promise<ReturnType<typeof materialDeletionWarnings>> {
  const user = getCurrentRealFirebaseUser();
  if (!projectId || !user?.uid || !user.email || (typeof navigator !== 'undefined' && !navigator.onLine))
    throw new Error('Xóa vật tư cần đăng nhập và kết nối Cloud.');
  if (!targets.length || targets.length > 50 || new Set(targets.map(row => row.id)).size !== targets.length)
    throw new Error('Chọn từ 1 đến 50 vật tư khác nhau trong một lần xóa.');
  const role = await fetchProjectUserRoleFromCloud(projectId, user);
  if (role.verification !== 'verified' || !role.allowed || role.role !== 'ADMIN')
    throw new Error('Chỉ ADMIN đã xác minh quyền trên Cloud được xóa vật tư.');
  const [norms, ledger, balances, incoming, orders] = await Promise.all([
    getDocsFromServer(collection(db, 'projects', projectId, 'material_norms')),
    getDocsFromServer(collection(db, 'projects', projectId, 'inventory')),
    getDocsFromServer(collection(db, 'projects', projectId, 'inventory_balances')),
    getDocsFromServer(collection(db, 'projects', projectId, 'warehouse_incoming')),
    getDocsFromServer(collection(db, 'projects', projectId, 'warehouse_order_drafts')),
  ]);
  if (getCurrentRealFirebaseUser()?.uid !== user.uid || [norms, ledger, balances, incoming, orders].some(s => s.metadata.fromCache || s.metadata.hasPendingWrites))
    throw new Error('Dữ liệu hoặc tài khoản đã thay đổi; đồng bộ xong rồi thử lại.');
  const remote = new Map(norms.docs.map(row => [row.id, {...row.data(),id:row.id} as MaterialNorm & {deleted?:boolean}]));
  const current = targets.map(target => {
    const row = remote.get(target.id);
    if (!row || !sameMaterialDeletionTarget(target, row)) throw new Error('Định mức đã thay đổi hoặc chưa đồng bộ: ' + target.materialName + '. Hãy tải lại.');
    return row;
  });
  const snapshot: MaterialDeletionSnapshot = {
    vouchers: ledger.docs.map(row => ({...row.data(),id:row.id})),
    balances: balances.docs.map(row => ({...row.data(),id:row.id})),
    incoming: incoming.docs.map(row => row.data()),
    orders: [...orders.docs.map(row => row.data()), ...localMaterialOrderRows(projectId,user.uid)],
  };
  const reason = materialDeletionError(current, snapshot);
  if (reason) throw new Error('Không thể xóa vật tư: ' + reason);
  return materialDeletionWarnings(current, snapshot.orders);
}
