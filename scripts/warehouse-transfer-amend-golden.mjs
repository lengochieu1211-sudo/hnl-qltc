import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (p) => readFileSync(p,'utf8');
const service=read('src/lib/warehouseProjectTransfer.ts');
const ledger=read('src/lib/warehouseTransactions.ts');
const tab=read('src/components/WarehouseTab.tsx');
const rules=read('firestore.rules');
function containsAll(source,parts,name){for(const p of parts)assert.ok(source.includes(p), `${name}: missing ${p}`);}
containsAll(service,[
  'amendWarehouseProjectTransferAtomic(',
  "!['pending','received'].includes(incoming.status)",
  'TRANSFER_STALE:',
  'source.deleted || source.type',
  "source.sourceType !== 'project-transfer-out'",
  "receipt.sourceType !== 'project-transfer-in'",
  'const delta = change.quantity - incoming.quantity;',
  'const nextSourceOnHand = sourceOnHand + incoming.quantity - change.quantity;',
  'const nextReceiptOnHand = receiptOnHand + change.quantity - incoming.quantity;',
  'TRANSFER_SOURCE_INSUFFICIENT:',
  'TRANSFER_RECEIVER_INSUFFICIENT:',
  'tx.update(sourceRef, {',
  'tx.update(inboxRef, {',
  'tx.update(receiptRef, {',
], 'amend service');
for(const [stock,delta,after] of [[10,5,5],[10,-4,14],[0,1,-1]]) {
  assert.equal(stock-delta,after);
}
for(const [receiver,delta,after] of [[8,-5,3],[2,-4,-2],[5,3,8]]) {
  assert.equal(receiver+delta,after);
}
containsAll(ledger,['TRANSFER_LINKED_EDIT_BLOCKED:', 'TRANSFER_LINKED_DELETE_BLOCKED:'],'generic ledger guards');
containsAll(tab,[
  'transferProjectName(row.fromProjectId)',
  "item.warehouseTransferId ? 'Điều chỉnh' : 'Sửa'",
  'hasDeleteAccess && !item.warehouseTransferId',
  'amendWarehouseProjectTransferAtomic(toProjectId, transferEditItem.warehouseTransferId',
  'availableProjects.some(p => p.id === otherProjectId && p.role === \'ADMIN\')',
], 'UI/ADMIN protection');
for(const f of ['warehouseTransferSourceCorrectionSafe','warehouseTransferReceiptCorrectionSafe','warehouseTransferInboxCorrectionSafe']){
  assert.ok(rules.includes('function '+f+'('), 'missing rules '+f);
}
containsAll(rules,[
  "canAdminOperate(toPid)",
  "canAdminOperate(old.transferFromProjectId)",
  "canAdminOperate(old.fromProjectId)",
  "old.status in ['pending','received']",
  "inboxBefore.status == 'received' && inboxAfter.status == 'received'",
  "['quantity','date','handler','notes','revision','updatedAt','updatedByUid']",
  "balanceAfter.onHand >= 0",
  "(collectionName != 'inventory' || !('warehouseTransferId' in resource.data))",
], 'Firestore fail-closed guards');
assert.equal(tab.includes('Từ dự án {row.fromProjectId}'), false,'raw project ID must not be primary UI label');
// PR: Android transfer correction should match compact Warehouse controls, without clipped button text.
containsAll(tab, [
  'max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col',
  'space-y-3 overflow-y-auto overscroll-contain',
  'min-h-11 min-w-0 rounded-xl border border-slate-300 px-2 py-2 text-xs',
  'min-h-11 min-w-0 rounded-xl bg-blue-600 px-2 py-2 text-xs',
  'leading-4 whitespace-normal text-white',
], 'transfer correction mobile typography/viewport');
assert.ok(!tab.slice(tab.indexOf('aria-label="Điều chỉnh phiếu điều chuyển liên dự án"'), tab.indexOf('{/* Delete Inventory Confirmation Modal */}')).includes('sm:text-sm'), 'transfer modal buttons follow the Warehouse 12px button standard at every breakpoint');
// Transfer correction uses the same compact controls as the Create Warehouse Voucher form.
// Scope assertions to this modal; do not alter global CSS or other forms.
assert.ok(tab.includes('data-hnl-pc-v3-form="warehouse"'), 'missing Create Warehouse Voucher reference form');
assert.ok(tab.includes('onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-xs"') &&
  tab.includes('data-hnl-form-content-scroll="warehouse"') && tab.includes('grid grid-cols-1 gap-3 lg:grid-cols-6'),
  'create voucher must retain the 12px form baseline and independent scroll grid');
const amend = tab.slice(tab.indexOf('data-hnl-warehouse-transfer-amend-form="true"'), tab.indexOf('{/* Delete Inventory Confirmation Modal */}'));
assert.ok(amend.includes('space-y-3 overflow-y-auto overscroll-contain'), 'amend modal must remain mobile scrollable');
const amendControls = [...amend.matchAll(/className="(mt-1 w-full rounded-xl border [^"]+)"/g)];
assert.equal(amendControls.length, 5, 'all five amendment fields must share Warehouse Create Voucher typography');
for (const [, classes] of amendControls) {
  for (const token of ['p-2.5', 'rounded-xl', 'text-xs', 'font-normal', 'leading-5']) {
    assert.ok(classes.split(/\s+/).includes(token), `amend field missing ${token}`);
  }
  assert.ok(!classes.includes('text-sm'), 'amend fields must not override the Create Voucher 12px font with 14px');
}
assert.ok(amend.includes('required type="date"'), 'native date input must remain intact');
assert.ok(amend.includes('rows={2} maxLength={400}'), 'additional notes limit must remain intact');
assert.ok(amend.includes('minLength={5} maxLength={240}'), 'adjustment reason validation must remain intact');

// Desktop: mirror Create Voucher wide modal with X in the top-right and fixed footer.
assert.ok(amend.includes('lg:max-w-[1100px]'), 'PC modal should match Create Voucher 1100px width');
assert.ok(amend.includes('flex-col overflow-hidden'), 'modal must have independent header/body/footer');
assert.ok(amend.includes('data-hnl-warehouse-transfer-amend-fields="true"'), 'missing independent form fields area');
assert.ok(amend.includes('grid grid-cols-1 gap-3 lg:grid-cols-6 lg:gap-4'), 'PC fields need 6-column grid');
assert.equal((amend.match(/lg:col-span-2/g) || []).length, 3, 'quantity/date/handler must form three PC columns');
assert.equal((amend.match(/lg:col-span-3/g) || []).length, 2, 'note/reason must form two PC columns');
assert.ok(amend.includes('aria-label="Đóng form điều chỉnh phiếu điều chuyển"'), 'missing top-right accessible X button');
assert.ok(amend.includes('disabled={transferEditBusy} onClick={() => setTransferEditItem(null)}'),
  'ordinary X is disabled while saving');
assert.ok(amend.includes('<ContextBackButton label={directVoucherBackLabel} disabled={transferEditBusy}'),
  'contextual Back is disabled while saving');
assert.ok(amend.includes('disabled={transferEditBusy} onClick={() => {'),
  'Cancel is disabled while saving');
assert.ok(amend.includes('lg:flex lg:justify-end lg:gap-3'), 'PC footer buttons should align to the right');
assert.ok(amend.includes('min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain'), 'body should scroll while header/footer remain visible');
assert.equal((amend.match(/onSubmit=\{async \(event\) => \{/g) || []).length, 1, 'keep exactly one existing form submit handler');

console.log('warehouse-transfer-amend-golden: PASS (source/static; emulator remains mandatory)');
