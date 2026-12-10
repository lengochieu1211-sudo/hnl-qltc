import type { MaterialNorm } from '../types';
import { normalizeMaterialNameKey, resolveNormMaterialId } from './inventoryUtils';
import { getWarehouseMaterialKey } from './warehouseLedgerMath';
import { isEquipmentVoucherDeletionProtected } from './equipmentCatalogDeletion';
import type { WarehouseTrashMetadata } from './warehouseTrashPolicy';

type MaterialReference = {
  itemKind?: string; materialName?: string; materialId?: string | null;
  originalMaterialId?: string | null; sourceNormId?: string; materialKey?: string;
  id?: string; unit?: string;
};
type Voucher = MaterialReference & WarehouseTrashMetadata & {
  warehouseTransferId?: string; transferFromProjectId?: string; transferToProjectId?: string;
  sourceType?: string; issuePurpose?: string;
};
type Balance = MaterialReference & { onHand?: unknown };
type Order = { itemKey?: string; quantity?: unknown; kgPerUnit?: unknown; quantityExpression?: unknown; kgPerUnitExpression?: unknown };
export type MaterialDeletionSnapshot = {
  vouchers: readonly Voucher[]; balances: readonly Balance[];
  incoming: readonly MaterialReference[]; orders: readonly Order[];
};
export type MaterialDeletionBlocker = 'IDENTITY_INVALID' | 'VOUCHER_ACTIVE_OR_RECOVERABLE' | 'BALANCE_NONZERO_OR_INVALID' | 'TRANSFER_LINK';

/** Conservative name fallback protects legacy and renamed IDs. Never treat
 * an equipment record as a material dependency, or sum across units. */
export function getMaterialDeletionBlockers(norm: MaterialNorm, snapshot: MaterialDeletionSnapshot, now = Date.now()): MaterialDeletionBlocker[] {
  const name = normalizeMaterialNameKey(norm.materialName);
  const resolvedId = resolveNormMaterialId(norm);
  if (!name || !norm.id || !resolvedId || !norm.unit?.trim()) return ['IDENTITY_INVALID'];
  const aliases = new Set([resolvedId, norm.id, 'MAT-' + norm.id, ...(norm.materialId ? [norm.materialId] : [])]);
  const keys = new Set([...aliases].map(materialId => getWarehouseMaterialKey({
    itemKind: 'material', materialId, materialName: norm.materialName, unit: norm.unit,
  })));
  keys.add(getWarehouseMaterialKey({ itemKind: 'material', materialName: norm.materialName, unit: norm.unit }));
  const matches = (row: MaterialReference) => row.itemKind !== 'equipment' && (
    normalizeMaterialNameKey(row.materialName) === name ||
    Boolean(row.materialId && aliases.has(row.materialId)) ||
    Boolean(row.originalMaterialId && aliases.has(row.originalMaterialId)) ||
    row.sourceNormId === norm.id || Boolean(row.materialKey && keys.has(row.materialKey))
  );
  const result: MaterialDeletionBlocker[] = [];
  if (snapshot.vouchers.some(row => matches(row) && isEquipmentVoucherDeletionProtected(row, now))) result.push('VOUCHER_ACTIVE_OR_RECOVERABLE');
  if (snapshot.balances.some(row => (matches(row) || (row.itemKind !== 'equipment' && Boolean(row.id && keys.has(row.id))))
    && (typeof row.onHand !== 'number' || !Number.isFinite(row.onHand) || row.onHand !== 0))) result.push('BALANCE_NONZERO_OR_INVALID');
  if (snapshot.incoming.some(matches)) result.push('TRANSFER_LINK');
  return result;
}

/** Scope and quantity are configuration, not proof of a live warehouse dependency.
 * Warn ADMIN before deleting these norms; never turn this into a bypass of blockers. */
export function hasMaterialNormDeletionWarning(norm: MaterialNorm): boolean {
  const scoped = Boolean(norm.workCategory || norm.workCategoryId || norm.workCategories?.length || norm.workCategoryIds?.length);
  return scoped && (Number(norm.quotaQuantity || 0) !== 0 || Number(norm.unitNormPerM2 || 0) !== 0 ||
    Object.values(norm.workCategoryNorms || {}).some(v => v !== 0) ||
    Object.values(norm.workCategoryNormsById || {}).some(v => v !== 0));
}
export function materialNormDeletionWarning(targets: readonly MaterialNorm[]): string {
  const names = targets.filter(hasMaterialNormDeletionWarning).map(norm => norm.materialName + ' (' + norm.unit + ')');
  if (!names.length) return '';
  return 'Các vật tư sau đang có khai báo định mức cho hạng mục thi công:\n' + names.map(name => '• ' + name).join('\n') +
    '\n\nXóa định mức có thể làm thay đổi nhu cầu vật tư và báo cáo công trình. Bạn có chắc muốn xóa?';
}
/** Order drafts are planning data, not stock. Match conservatively by name,
 * including historical units; never modify a draft when deleting a norm. */
export function materialOrderDeletionWarnings(targets: readonly MaterialNorm[], orders: readonly Order[]): { names: string[]; signature: string } {
  const names = new Set(targets.map(norm => normalizeMaterialNameKey(norm.materialName)).filter(Boolean));
  const matched = new Set<string>();
  const display = new Set<string>();
  for (const row of orders) {
    try {
      const key: unknown = JSON.parse(row.itemKey || '');
      if (!Array.isArray(key) || key.length !== 3 || key[0] !== 'material' ||
          typeof key[1] !== 'string' || typeof key[2] !== 'string' ||
          !names.has(normalizeMaterialNameKey(key[1]))) continue;
      if (row.quantity === 0 && row.kgPerUnit == null && !row.quantityExpression && !row.kgPerUnitExpression) continue;
      display.add(key[1] + ' (' + key[2] + ')');
      // Normalize empty expressions only; distinguish changed numeric values.
      matched.add(JSON.stringify([row.itemKey, row.quantity, row.kgPerUnit ?? null,
        row.quantityExpression || '', row.kgPerUnitExpression || '']));
    } catch { /* expected delivery date and unrelated malformed keys are not material rows */ }
  }
  return { names: [...display].sort(), signature: JSON.stringify([...matched].sort()) };
}
export function materialDeletionWarnings(targets: readonly MaterialNorm[], orders: readonly Order[]): { message: string; signature: string } {
  const norm = materialNormDeletionWarning(targets);
  const order = materialOrderDeletionWarnings(targets, orders);
  const orderMessage = order.names.length
    ? 'Các vật tư sau còn dữ liệu đặt hàng dự kiến:\n' + order.names.map(name => '• ' + name).join('\n') +
      '\nBản nháp và công thức vẫn được lưu. Nếu không còn trong danh mục, dòng sẽ nằm ở mục dữ liệu đặt hàng đã giữ lại, không tính vào đơn hiện tại. Khôi phục hoặc tạo lại đúng tên và ĐVT sẽ hiển thị lại bản nháp cũ.'
    : '';
  return {
    message: [norm, orderMessage, !norm && orderMessage ? 'Bạn có chắc muốn xóa?' : ''].filter(Boolean).join('\n\n'),
    signature: JSON.stringify([norm, order.signature]),
  };
}
const labels: Record<MaterialDeletionBlocker, string> = {
  IDENTITY_INVALID: 'mã vật tư hoặc ĐVT không hợp lệ',
  VOUCHER_ACTIVE_OR_RECOVERABLE: 'còn phiếu nhập/xuất hoặc phiếu có thể khôi phục',
  BALANCE_NONZERO_OR_INVALID: 'tồn kho khác 0 hoặc cần đối chiếu số dư',
  TRANSFER_LINK: 'còn liên kết điều chuyển dự án',
};
export function materialDeletionError(targets: readonly MaterialNorm[], snapshot: MaterialDeletionSnapshot): string {
  return targets.flatMap(norm => getMaterialDeletionBlockers(norm, snapshot).map(reason => norm.materialName + ': ' + labels[reason])).join('; ');
}
