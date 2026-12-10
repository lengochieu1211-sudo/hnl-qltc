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
export type MaterialDeletionBlocker = 'IDENTITY_INVALID' | 'VOUCHER_ACTIVE_OR_RECOVERABLE' | 'BALANCE_NONZERO_OR_INVALID' | 'TRANSFER_LINK' | 'ORDER_DRAFT';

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
  if (snapshot.orders.some(row => {
    try {
      const key: unknown = JSON.parse(row.itemKey || '');
      return Array.isArray(key) && key[0] === 'material' && normalizeMaterialNameKey(String(key[1] || '')) === name
        && (row.quantity !== 0 || row.kgPerUnit != null || Boolean(row.quantityExpression || row.kgPerUnitExpression));
    } catch { return false; } // expected delivery date is not a material row
  })) result.push('ORDER_DRAFT');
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
const labels: Record<MaterialDeletionBlocker, string> = {
  IDENTITY_INVALID: 'mã vật tư hoặc ĐVT không hợp lệ',
  VOUCHER_ACTIVE_OR_RECOVERABLE: 'còn phiếu nhập/xuất hoặc phiếu có thể khôi phục',
  BALANCE_NONZERO_OR_INVALID: 'tồn kho khác 0 hoặc cần đối chiếu số dư',
  TRANSFER_LINK: 'còn liên kết điều chuyển dự án',
  ORDER_DRAFT: 'còn dữ liệu đặt hàng',
};
export function materialDeletionError(targets: readonly MaterialNorm[], snapshot: MaterialDeletionSnapshot): string {
  return targets.flatMap(norm => getMaterialDeletionBlockers(norm, snapshot).map(reason => norm.materialName + ': ' + labels[reason])).join('; ');
}
