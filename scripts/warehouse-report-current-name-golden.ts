import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { exportAllToExcelBase64 } from '../src/utils/excelExport';
import { calculateStockSummary } from '../src/utils/inventoryUtils';
import { createWarehouseDisplayNames } from '../src/utils/warehouseDisplayName';
import type { EquipmentCatalogRecord } from '../src/lib/equipmentCatalog';
import type { InventoryItem, MaterialNorm } from '../src/types';

const norms: MaterialNorm[] = [
  { id: 'norm-a', materialId: 'MAT-A', materialName: 'Thạch cao tên mới', unit: 'Tấm', category: 'Mẫu', quotaQuantity: 0 },
];
const equipment = [{
  id: 'eq-a', projectId: 'fixture', name: 'Máy tên gốc', displayName: 'Máy tên mới', unit: 'Bộ', category: 'Mẫu',
}] as EquipmentCatalogRecord[];
const inventory: InventoryItem[] = [
  { id: 'p-a', materialId: 'MAT-A', materialName: 'Thạch cao tên gốc', unit: 'Tấm', quantity: 6, type: 'in', date: '2026-12-18', location: 'Mẫu', handler: 'Mẫu', itemKind: 'material', inputExpressions: { quantity: '2*3' } },
  { id: 'p-b', materialName: 'Máy tên gốc', unit: 'Bộ', quantity: 4, type: 'in', date: '2026-12-18', location: 'Mẫu', handler: 'Mẫu', itemKind: 'equipment' },
  { id: 'p-c', materialName: 'Máy tên gốc', unit: 'Cái', quantity: 2, type: 'out', date: '2026-12-18', location: 'Mẫu', handler: 'Mẫu', itemKind: 'equipment' },
  { id: 'p-unknown', materialName: 'Vật tư cũ mất mã', unit: 'Hộp', quantity: 2, type: 'in', date: '2026-12-18', location: 'Mẫu', handler: 'Mẫu', itemKind: 'material' },
];
const original = structuredClone(inventory);
const b64 = exportAllToExcelBase64({
  projectName: 'Kiểm thử riêng', inventory, materialNorms: norms, equipmentMaster: equipment,
  workVolumes: [], roomProgressList: [], defects: [], checklist: [], floorPlans: [],
  selectedModules: { inventory: true },
});
const wb = XLSX.read(b64, { type: 'base64', cellFormula: true });
const ws = wb.Sheets['Kho Vat Tu'];
assert(ws);
const lines = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
assert.deepEqual(lines.map(row => [row['Mã Phiếu'], row['Tên Vật Tư'], row['Tên hiện tại (chỉ xem)'], row['Đơn Vị Tính'], row['Số Lượng']]), [
  ['p-a', 'Thạch cao tên gốc', 'Thạch cao tên mới', 'Tấm', 6],
  ['p-b', 'Máy tên gốc', 'Máy tên mới', 'Bộ', 4],
  ['p-c', 'Máy tên gốc', 'Máy tên mới', 'Cái', 2],
  ['p-unknown', 'Vật tư cũ mất mã', 'Vật tư cũ mất mã', 'Hộp', 2],
]);
assert.equal(lines[0].__materialId, 'MAT-A');
const headers = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 })[0];
assert.equal(ws[XLSX.utils.encode_cell({ r: 1, c: headers.indexOf('Số Lượng') })].f, '2*3');
const names = createWarehouseDisplayNames(norms, equipment);
const stockBefore = calculateStockSummary(inventory, norms);
const stockPresentation = stockBefore.map(names.forPresentation);
assert.deepEqual(stockPresentation.filter(row => row.itemKind === 'equipment').map(row => [row.materialName, row.unit, row.currentStock]), [
  ['Máy tên mới', 'Bộ', 4], ['Máy tên mới', 'Cái', -2],
]);
assert.deepEqual(calculateStockSummary(inventory, norms), stockBefore);
assert.deepEqual(inventory, original);
console.log('WAREHOUSE REPORT CURRENT NAME: original names/IDs/units, per-unit balances and formula preserved');
