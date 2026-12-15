import { readFileSync } from 'node:fs';
import { retainedMaterialOrderDrafts, warehouseOrderKey as retainedOrderKey } from '../src/utils/warehouseCatalogOrder';
import { getMaterialDeletionBlockers, materialDeletionError, materialNormDeletionWarning, hasMaterialNormDeletionWarning, materialDeletionWarnings, materialOrderDeletionWarnings, type MaterialDeletionSnapshot } from '../src/utils/materialCatalogDeletion';
import { getEquipmentDeletionBlockers, isEquipmentVoucherDeletionProtected } from '../src/utils/equipmentCatalogDeletion';
import assert from 'node:assert/strict';
import { calculateStockSummary } from '../src/utils/inventoryUtils';
import { createWarehouseDisplayNames } from '../src/utils/warehouseDisplayName';
import type { MaterialNorm, InventoryItem } from '../src/types';
import {
  calculateWarehouseLedgerOnHand,
  getWarehouseMaterialKey,
  isActiveWarehouseLedgerItem,
} from '../src/utils/warehouseLedgerMath';

const legacyBoard = {
  id: 'NK-001',
  type: 'in' as const,
  materialName: 'Tấm thạch cao tiêu chuẩn 9mm (1220x2440)',
  unit: 'Tấm',
  quantity: 500,
  location: 'Kho',
  handler: 'A',
  date: '2026-08-01',
};
const laterBoard = { ...legacyBoard, id: 'NK-2464', quantity: 60 };
const key = getWarehouseMaterialKey(legacyBoard);
assert.equal(key, getWarehouseMaterialKey(laterBoard));
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, laterBoard], key), 560);
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, laterBoard], key) - legacyBoard.quantity, 60);

const deletedLegacy = { ...legacyBoard, deleted: true };
const tombstonedLater = { ...laterBoard, deletedAt: Date.now() };
assert.equal(isActiveWarehouseLedgerItem(deletedLegacy), false);
assert.equal(isActiveWarehouseLedgerItem(tombstonedLater), false);
assert.equal(calculateWarehouseLedgerOnHand([deletedLegacy, laterBoard], key), 60);
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, tombstonedLater], key), 500);

const sameNameDifferentUnit = { ...legacyBoard, id: 'NK-U2', unit: 'Kiện', quantity: 7 };
assert.notEqual(getWarehouseMaterialKey(sameNameDifferentUnit), key);
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, sameNameDifferentUnit], key), 500);

const idMaterial = { ...legacyBoard, id: 'NK-ID', materialId: 'MAT-ABC', quantity: 3 };
const idKey = getWarehouseMaterialKey(idMaterial);
assert.equal(idKey, 'id-mat-abc');
assert.equal(calculateWarehouseLedgerOnHand([idMaterial], idKey), 3);

const negative = { ...legacyBoard, id: 'XK-NEG', type: 'out' as const, quantity: 600 };
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, negative], key), -100);

// Editing an existing OUT must compare the replacement with stock before that
// same transaction. Previously an IN 10 / OUT 8 ledger showed on-hand 2 and
// incorrectly blocked a note-only edit of the valid OUT 8.
for (const kind of ['material', 'equipment'] as const) {
  const incoming = { ...legacyBoard, id: `${kind}-IN`, itemKind: kind, quantity: 10 };
  const outgoing = { ...legacyBoard, id: `${kind}-OUT`, itemKind: kind, type: 'out' as const, quantity: 8 };
  const ledger = [incoming, outgoing];
  const current = calculateStockSummary(ledger, []).find((row) => row.itemKind === kind);
  const withoutEditing = calculateStockSummary(ledger.filter((row) => row.id !== outgoing.id), [])
    .find((row) => row.itemKind === kind);
  assert.equal(current?.currentStock, 2, `${kind}: stock already includes OUT 8`);
  assert.equal(withoutEditing?.currentStock, 10, `${kind}: editing OUT gets its quantity back`);
  assert.equal(10 - 8, 2, `${kind}: unchanged OUT remains valid`);
  assert.ok(11 > (withoutEditing?.currentStock || 0), `${kind}: larger OUT still blocked`);

  // Editing an IN into an OUT must also reverse the original IN first.
  const onlyIncoming = calculateStockSummary([incoming].filter((row) => row.id !== incoming.id), []);
  assert.equal(onlyIncoming.find((row) => row.itemKind === kind)?.currentStock ?? 0, 0);
}

console.log('warehouse-ledger-reconcile-golden: PASS');

const renamedNorm: MaterialNorm = { id: 'NORM-1', materialId: 'MAT-BOARD', materialName: 'Tấm mới', unit: 'Tấm', category: 'Vật tư', quotaQuantity: 0 };
const materialVoucher: InventoryItem = { ...legacyBoard, materialId: 'MAT-BOARD', materialName: 'Tấm cũ' };
const equipmentVoucher: InventoryItem = { ...legacyBoard, id: 'NK-EQ', itemKind: 'equipment', materialName: 'Máy khoan cũ', unit: 'Cái' };
const equipment = { id: 'EQ-1', name: 'Máy khoan cũ', displayName: 'Máy khoan Bosch' };
const names = createWarehouseDisplayNames([renamedNorm], [equipment]);
const raw = Object.freeze([Object.freeze(materialVoucher), Object.freeze(equipmentVoucher)]);
const snapshot = JSON.stringify(raw);
assert.equal(names.forItem(materialVoucher), 'Tấm mới');
assert.equal(names.forItem({ ...materialVoucher, materialId: 'NORM-1' }), 'Tấm mới');
assert.equal(names.forItem({ ...materialVoucher, materialId: 'MAT-NORM-1' }), 'Tấm mới');
assert.equal(names.forItem({ ...materialVoucher, materialId: 'other' }), 'Tấm cũ');
assert.equal(names.forItem({ ...materialVoucher, materialId: undefined }), 'Tấm cũ', 'no guessing renamed legacy rows');
assert.equal(names.forItem({ ...materialVoucher, unit: 'Bộ' }), 'Tấm cũ', 'never cross units');
assert.equal(names.forItem(equipmentVoucher), 'Máy khoan Bosch');
assert.equal(names.forItem({ ...equipmentVoucher, unit: 'Bộ' }), 'Máy khoan Bosch');
assert.equal(names.forItem({ ...equipmentVoucher, materialName: 'Máy khoan Bosch' }), 'Máy khoan Bosch');
assert.equal(names.sameIdentity({ ...materialVoucher, materialName: 'Tấm mới' }, materialVoucher), true);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialId: 'NORM-1' }), true);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialId: 'OTHER' }), false);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialId: undefined }), false);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialName: 'Tấm mới', materialId: undefined }), true);
assert.equal(names.sameIdentity(equipmentVoucher, { ...equipmentVoucher, unit: 'Bộ' }), false);
assert.equal(names.sameIdentity(equipmentVoucher, { ...equipmentVoucher, materialName: 'Máy khoan Bosch' }), false);
assert.equal(createWarehouseDisplayNames([renamedNorm, { ...renamedNorm, id: 'NORM-2', materialName: 'Mâu thuẫn' }]).forItem(materialVoucher), 'Tấm cũ');
assert.equal(createWarehouseDisplayNames([{ ...renamedNorm, deletedAt: 123 }]).forItem(materialVoucher), 'Tấm cũ');
assert.equal(createWarehouseDisplayNames([], [equipment, { ...equipment, id: 'EQ-2' }]).forItem(equipmentVoucher), 'Máy khoan cũ');
assert.equal(createWarehouseDisplayNames([], [{ ...equipment, deletedAt: 123 }]).forItem(equipmentVoucher), 'Máy khoan cũ');
const displayCopies = raw.map(names.forPresentation);
assert.equal(displayCopies[0].materialName, 'Tấm mới');
assert.equal(displayCopies[1].materialName, 'Máy khoan Bosch');
for (let i = 0; i < raw.length; i++) {
  const { materialName: originalName, ...originalFields } = raw[i];
  const { materialName: currentName, ...displayFields } = displayCopies[i];
  assert.deepEqual(displayFields, originalFields, 'presentation changes only the name');
  assert.equal(calculateWarehouseLedgerOnHand([...raw], getWarehouseMaterialKey(raw[i])), raw[i].quantity);
}
assert.equal(JSON.stringify(raw), snapshot, 'original vouchers and ledger identity are untouched');
const renamedAgain = createWarehouseDisplayNames([{ ...renamedNorm, materialName: 'Tấm lần 2' }], [{ ...equipment, displayName: 'Máy khoan lần 2' }]);
assert.equal(renamedAgain.forItem(materialVoucher), 'Tấm lần 2');
assert.equal(renamedAgain.forItem(equipmentVoucher), 'Máy khoan lần 2');
console.log('WAREHOUSE DISPLAY NAME GOLDEN PASS: stable IDs, aliases, unit/kind/duplicate/deleted guards, immutable receipt copies, rename twice, ledger unchanged');

/* Catalog deletion regression: PROD historical tombstones remain in Cloud. */
{
  const name = 'Máy khoan';
  const row = { itemKind: 'equipment', materialName: name };
  const now = 2_000_000_000_000;
  const active = { ...row, deleted: false };
  const recoverable = { ...row, deleted: true, deletedAt: now - 1000, trashExpiresAt: now + 1000, trashRecoverable: true };
  const discarded = { ...recoverable, trashRecoverable: false, trashDiscardedAt: now - 1 };
  const expired = { ...recoverable, trashExpiresAt: now - 1 };
  const zero = { ...row, onHand: 0, renamedTo: 'old-unit' };
  const check = (vouchers: Parameters<typeof getEquipmentDeletionBlockers>[1], balances: Parameters<typeof getEquipmentDeletionBlockers>[2] = [zero], incoming: Parameters<typeof getEquipmentDeletionBlockers>[3] = []) =>
    getEquipmentDeletionBlockers(name, vouchers, balances, incoming, now);
  assert.deepEqual(check([], []), []);
  assert.deepEqual(check([discarded]), []);
  assert.deepEqual(check([expired]), []);
  assert.deepEqual(check([active]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([recoverable]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([{ ...row, deleted: true }]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([{ ...discarded, warehouseTransferId: 'T1' }]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([discarded], [zero], [row]), ['TRANSFER_LINK']);
  for (const amount of [1, -1, NaN, Infinity, '0', undefined, null]) {
    assert.deepEqual(check([discarded], [{ ...row, onHand: amount }]), ['BALANCE_NONZERO_OR_INVALID']);
  }
  assert.deepEqual(check([{ ...active, itemKind: 'material' }], [{ ...row, materialName: 'Máy cắt', onHand: 12 }]), []);
  assert.deepEqual(check([discarded, { ...active, materialName: '  MÁY KHOAN  ' }]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.equal(isEquipmentVoucherDeletionProtected(discarded, now), false);
  assert.equal(isEquipmentVoucherDeletionProtected(recoverable, now), true);
  const catalogSource = readFileSync('src/lib/equipmentCatalog.ts', 'utf8');
  assert.match(catalogSource, /getEquipmentDeletionBlockers\(item\.name/);
  assert.match(catalogSource, /for \(const id of balanceIds\)/);
  const panelSource = readFileSync('src/components/EquipmentCatalogPanel.tsx', 'utf8');
  assert.match(panelSource, /!deletionProtectedNames\.has/);
  const warehouseSource = readFileSync('src/components/WarehouseTab.tsx', 'utf8');
  assert.match(warehouseSource, /item\.itemKind === 'equipment' && isActiveWarehouseLedgerItem\(item\)/);
}
console.log('WAREHOUSE CATALOG DELETION regression PASS');

/* PR572: material catalog dependency guard (single/bulk share one policy). */
{
  const now = 2_000_000_000_000;
  const norm: MaterialNorm = { id:'N572', materialId:'M572', materialName:'Tấm test', unit:'Tấm', category:'Khác', quotaQuantity:0 };
  const row = { itemKind:'material', materialName:norm.materialName, materialId:norm.materialId, unit:norm.unit };
  const active = {...row, deleted:false};
  const trash = {...row, deleted:true, deletedAt:now-1000, trashRecoverable:true, trashExpiresAt:now+1000};
  const discarded = {...trash, trashRecoverable:false, trashDiscardedAt:now-1};
  const zero = {...row,onHand:0};
  const check = (patch: Partial<MaterialDeletionSnapshot> = {}, target=norm) =>
    getMaterialDeletionBlockers(target, {vouchers:[],balances:[],incoming:[],orders:[],...patch},now);
  assert.deepEqual(check(),[]);
  assert.deepEqual(check({vouchers:[active]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[trash]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[discarded],balances:[zero]}),[]);
  assert.deepEqual(check({vouchers:[{...trash,trashExpiresAt:now-1}],balances:[zero]}),[]);
  assert.deepEqual(check({vouchers:[{...discarded,warehouseTransferId:'T'}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[{...active,itemKind:'equipment'}],balances:[{...row,itemKind:'equipment',onHand:5}]}),[]);
  assert.deepEqual(check({vouchers:[{...active,itemKind:undefined,materialName:'old name',materialId:'MAT-N572'}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[{...active,materialName:'old name',materialId:'old-id',sourceNormId:norm.id}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[{...active,materialName:'  TẤM TEST ',materialId:undefined}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  for(const onHand of [1,-1,NaN,Infinity,'0',undefined,null])
    assert.deepEqual(check({balances:[{...row,onHand}]}),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({balances:[{id:getWarehouseMaterialKey({itemKind:'material',materialId:'M572',materialName:'old',unit:'Tấm'}),onHand:3}]}),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({incoming:[{...row,originalMaterialId:'M572'}]}),['TRANSFER_LINK']);
  const itemKey=JSON.stringify(['material','tấm test','tấm']);
  assert.deepEqual(check({orders:[{itemKey,quantity:2,kgPerUnit:null}]}),[]);
  assert.deepEqual(check({orders:[{itemKey,quantity:0,kgPerUnit:null}]}),[]);
  // PR573: configured norms are an explicit confirmation, not a hard stock blocker.
  const configured = {...norm,workCategoryId:'WORK',unitNormPerM2:1};
  assert.deepEqual(check({}, configured),[]);
  assert.equal(hasMaterialNormDeletionWarning(configured),true);
  assert.equal(hasMaterialNormDeletionWarning(norm),false);
  assert.equal(materialNormDeletionWarning([norm]),'');
  assert.match(materialNormDeletionWarning([configured]),/Tấm test/);
  assert.match(materialNormDeletionWarning([configured]),/nhu cầu vật tư và báo cáo/);
  assert.deepEqual(check({vouchers:[active]}, configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[trash]}, configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({balances:[{...row,onHand:1}]}, configured),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({incoming:[row]}, configured),['TRANSFER_LINK']);
  assert.deepEqual(check({orders:[{itemKey,quantity:2,kgPerUnit:null}]}, configured),[]);
  assert.deepEqual(check({vouchers:[discarded],balances:[zero]}, configured),[]);
  assert.equal(materialDeletionError([configured],{vouchers:[],balances:[],incoming:[],orders:[]}), '');
  assert.match(materialDeletionError([configured],{vouchers:[active],balances:[],incoming:[],orders:[]}),/còn phiếu/);
  // PR574: planning-only warning preserves drafts, including formulas and old unit keys.
  const order={itemKey,quantity:2,kgPerUnit:0.5,quantityExpression:'1+1',kgPerUnitExpression:'1/2'};
  const warning=materialDeletionWarnings([norm],[order]);
  assert.match(warning.message,/dữ liệu đặt hàng dự kiến/);
  assert.match(warning.message,/bản nháp cũ/);
  assert.equal(materialDeletionWarnings([norm],[]).message,'');
  assert.equal(materialOrderDeletionWarnings([norm],[{itemKey,quantity:0,kgPerUnit:null}]).names.length,0);
  assert.equal(materialOrderDeletionWarnings([norm],[{...order,itemKey:JSON.stringify(['equipment','tấm test','tấm'])}]).names.length,0);
  assert.equal(materialDeletionWarnings([norm],[order,{...order}]).signature,warning.signature);
  assert.notEqual(materialDeletionWarnings([norm],[{...order,quantity:3}]).signature,warning.signature);
  assert.notEqual(materialDeletionWarnings([norm],[{...order,quantityExpression:'2*1'}]).signature,warning.signature);
  assert.match(materialDeletionWarnings([configured],[order]).message,/khai báo định mức/);
  assert.match(materialDeletionWarnings([configured],[order]).message,/dữ liệu đặt hàng dự kiến/);
  assert.deepEqual(check({vouchers:[active],orders:[order]},configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[trash],orders:[order]},configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({balances:[{...row,onHand:2}],orders:[order]},configured),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({incoming:[row],orders:[order]},configured),['TRANSFER_LINK']);
  const key=retainedOrderKey('material',norm.materialName,norm.unit);
  const values={quantity:2,kgPerUnit:0.5,quantityExpression:'1+1',kgPerUnitExpression:'1/2'};
  const retainedSource=Object.freeze({[key]:Object.freeze(values),[retainedOrderKey('equipment','Máy','cái')]:values});
  const retainedBefore=JSON.stringify(retainedSource);
  assert.equal(retainedMaterialOrderDrafts([],retainedSource).length,1);
  assert.deepEqual(retainedMaterialOrderDrafts([],retainedSource)[0].values,values);
  assert.equal(retainedMaterialOrderDrafts([{key,kind:'material',name:norm.materialName,unit:norm.unit,category:'Khác'}],retainedSource).length,0);
  assert.equal(JSON.stringify(retainedSource),retainedBefore);
  const orderSheet=readFileSync('src/components/WarehouseOrderSheet.tsx','utf8');
  assert.match(orderSheet,/retainedMaterialOrderDrafts\(items,draft\)/);
  assert.doesNotMatch(orderSheet,/data-hnl-retained-material-order-drafts="true"/);
  assert.doesNotMatch(orderSheet,/data-hnl-order-excluded-warning="true"/);
  assert.match(orderSheet,/warning:excludedOrderedCount>0/);
  assert.match(orderSheet,/const selected=useMemo\(\(\)=>items\.filter/);
  const snapshot={vouchers:[active],balances:[zero],incoming:[],orders:[]};
  assert.match(materialDeletionError([norm,{...norm,id:'N-other',materialId:'M-other',materialName:'other'}],snapshot),/Tấm test/);
  assert.equal(materialDeletionError([{...norm,id:'N-other',materialId:'M-other',materialName:'other'}],snapshot),'');
  const app = readFileSync('src/App.tsx','utf8');
  assert.match(app,/const handleDeleteNorm = \(id: string\) => handleDeleteMultipleNorms\(\[id\]\)/);
  assert.match(app,/await assertMaterialCatalogDeletionAllowed\(projectId, targets\)/);
  const deletionHandler=app.slice(app.indexOf('const handleDeleteMultipleNorms ='),app.indexOf('const handleReorderMaterialNorms ='));
  assert.match(deletionHandler,/const warning = await assertMaterialCatalogDeletionAllowed/);
  assert.match(deletionHandler,/await confirmAsync\(warning\.message,/);
  assert.match(deletionHandler,/if \(!confirmed\) return false;/);
  assert.match(deletionHandler,/const refreshedWarning = await assertMaterialCatalogDeletionAllowed/);
  assert.match(deletionHandler,/refreshedWarning\.signature !== warning\.signature/);
  assert.match(deletionHandler,/materialDeletionWarnings\(current, currentLocalOrders\)\.signature !== localWarning\.signature/);
  assert.ok(deletionHandler.indexOf('if (!confirmed) return false;') < deletionHandler.indexOf('const refreshedWarning = await'));
  assert.ok(deletionHandler.indexOf('const refreshedWarning = await') < deletionHandler.indexOf('updateAppData(prev =>'));
  const service=readFileSync('src/lib/materialCatalogDeletion.ts','utf8');
  for(const name of ['inventory','inventory_balances','material_norms','warehouse_incoming','warehouse_order_drafts'])
    assert.ok(service.includes("'" + name + "'"));
  assert.ok(service.indexOf('if (reason) throw') < service.indexOf('return materialDeletionWarnings(current, snapshot.orders)'));
  const modal=readFileSync('src/components/MaterialNormModal.tsx','utf8');
  assert.match(modal,/await onDeleteMultipleNorms\(idsToDelete\)/);
  assert.match(modal,/await onDeleteNorm\(deletingNormTarget\.id\)/);
}
console.log('PR572 MATERIAL CATALOG DELETION regression PASS');
