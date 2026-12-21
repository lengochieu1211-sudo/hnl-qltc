import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';import net from 'node:net';import {spawn} from 'node:child_process';import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const url=`http://127.0.0.1:${port}/scripts/fixtures/warehouse-catalog/index.html`;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let log='';for(const stream of [server.stdout,server.stderr])stream.on('data',d=>log+=String(d));
const checks=[],errors=[];fs.mkdirSync('runtime-evidence',{recursive:true});let browser;
try{
let running=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){running=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(running,'Vite failed: '+log.slice(-2000));
browser=await chromium.launch({headless:true});
for(const size of [{width:1280,height:800},{width:393,height:852},{width:360,height:640}]){
const label=`${size.width}x${size.height}`;
const ctx=await browser.newContext({viewport:size,locale:'vi-VN',isMobile:size.width<500,hasTouch:size.width<500});const page=await ctx.newPage();page.on('pageerror',e=>errors.push(label+': '+e.message));
await page.goto(url,{waitUntil:'domcontentloaded'});
// Warehouse history and no-edit checks exercise VIEWER; norm add/edit fixture defaults to ADMIN.
await page.locator('[data-hnl-fixture-viewer]').click();
const catalogOpener=page.getByRole('button',{name:/Danh mục kho|Danh mục/}).first();
try{await catalogOpener.waitFor({state:'visible',timeout:12000});}catch(error){
  const html=await page.locator('body').innerText().catch(()=>'<no body>');
  const markup=await page.locator('body').innerHTML().catch(()=>'<no body html>');
  console.error('FIXTURE_DIAGNOSTIC',JSON.stringify({label,errors,body:html.slice(0,2500),markup:markup.slice(0,1500),url:page.url()}));
  await page.screenshot({path:`runtime-evidence/catalog-click-error-${label}.png`}).catch(()=>{});
  throw error;
}
await catalogOpener.click();
const sheet=page.locator('[data-hnl-settings-sheet="warehouse-catalog"]');await sheet.waitFor({state:'visible'});
const button=sheet.locator('[data-hnl-catalog-in-history^="material:"]').first();await button.waitFor({state:'visible'});
// Exports and order launcher must fill a narrow touch sheet, but stay compact on PC.
const exportGroup=sheet.locator('[data-hnl-warehouse-report-buttons="formats"]');
await exportGroup.waitFor({state:'visible'});
const exportRect=await exportGroup.boundingBox();
const orderOpener=sheet.locator('[data-hnl-warehouse-open-order="true"]');
const orderRect=await orderOpener.boundingBox();
const sheetRect=await sheet.boundingBox();
assert(exportRect&&orderRect&&sheetRect,label+': missing warehouse export/order controls');
const optionsRect=await sheet.locator('[data-hnl-warehouse-export-options="toggle"]').boundingBox();
assert(optionsRect,label+': options button missing');
if(size.width>=960){
  assert(Math.abs(orderRect.y-optionsRect.y)<=2,label+': PC order launcher should share row with Tùy chọn');
  assert(orderRect.x>=optionsRect.x+optionsRect.width-2,label+': PC order launcher must sit right of Tùy chọn');
}else{
  assert(orderRect.y>=optionsRect.y+optionsRect.height-2,label+': mobile order launcher stays below export actions');
}
if(size.width>=960){
  assert(exportRect.width<=480,label+': PC four-button export group stretched beyond compact design');
  assert(orderRect.width<=300,label+': PC order launcher stretched across entire sheet');
  assert(exportRect.width<sheetRect.width*0.7&&orderRect.width<sheetRect.width*0.7,label+': PC buttons consume most of sheet width');
}else{
  assert(exportRect.width>=sheetRect.width*0.65,label+': touch export group became too narrow');
  assert(orderRect.width>=sheetRect.width*0.65,label+': touch order launcher became too narrow');
}
const catalogTable=sheet.locator('[data-hnl-warehouse-catalog-table="auto-width"]');
assert.equal(await catalogTable.count(),1,label+': auto-width catalog table missing');
const layout=await catalogTable.evaluate(el=>({width:el.scrollWidth,viewport:el.parentElement.clientWidth,whiteSpace:getComputedStyle(el).whiteSpace,rows:[...el.tBodies[0].rows].map(row=>row.getBoundingClientRect().height)}));
assert.equal(layout.whiteSpace,'nowrap',label+': warehouse names must not wrap');
assert(layout.rows.every(height=>height>=31 && height<=33),label+': warehouse catalog rows must stay 32px on PC and mobile');

const rect=await button.boundingBox();assert(rect && rect.height>=31 && rect.height<=33 && rect.width>=40,label+': compact 32px row action on all viewports');await button.click();
const history=sheet.locator('[data-hnl-catalog-history="readonly"]');await history.waitFor({state:'visible'});
await history.getByText('Mã phiếu: P0-IN-20261013-001').waitFor({state:'visible'});
await history.getByText('13/10/2026',{exact:false}).first().waitFor({state:'visible'});
assert((await history.innerText()).includes('12 Tấm'),label+': IN count');
assert(!(await history.innerText()).includes('P0-OUT-20261013-003'),label+': IN/OUT mixed');
const r=await history.boundingBox();assert(r&&r.y<size.height-90,label+': offscreen');
assert.equal(await sheet.locator('[data-hnl-catalog-in-history]').count(),0,label+': catalog still obscures history');

// Actual button click + return (not a source-regex mock). Verify the right entry,
// not just the presence of a Back label. Run at PC, standard phone and small phone.
const inboundVoucherId='P0-IN-20261013-001';
await sheet.locator('[data-hnl-catalog-open-voucher="'+inboundVoucherId+'"]').click();
await sheet.waitFor({state:'hidden'});
const directIn=page.locator('[data-hnl-warehouse-direct-voucher="true"]');
await directIn.waitFor({state:'visible'});
assert.equal(await directIn.locator('[data-hnl-warehouse-direct-voucher-id="'+inboundVoucherId+'"]').count(),1,label+': did not open exact inbound voucher directly');
assert.equal(await page.locator('[data-hnl-context-back-button="true"]').count(),1,label+': duplicate inbound voucher Back');
assert.match(await directIn.innerText(),/PHIẾU NHẬP KHO/,label+': missing inbound voucher');
assert.match(await directIn.innerText(),/Quay lại Chi tiết nhập kho/,label+': incorrect Back source');
await directIn.locator('[data-hnl-context-back-button="true"]').click();
await sheet.waitFor({state:'visible'});
await sheet.locator('[data-hnl-catalog-history="readonly"]').waitFor({state:'visible'});
await sheet.locator('[data-hnl-catalog-open-voucher="'+inboundVoucherId+'"]').waitFor({state:'visible'});
assert((await sheet.locator('[data-hnl-catalog-history="readonly"]').innerText()).includes('Mã phiếu: '+inboundVoucherId),
  label+': Back did not restore the exact inbound detail');
assert.equal(await sheet.locator('[data-hnl-catalog-in-history]').count(),0,label+': Back incorrectly returned to catalog table');
checks.push({viewport:label,flow:'catalog-in-voucher-return',result:'PASS'});

await sheet.getByRole('button',{name:/Danh mục kho/}).last().click();
await sheet.locator('[data-hnl-catalog-out-history^="material:"]').first().click();
await history.getByText('Mã phiếu: P0-OUT-20261013-003').waitFor({state:'visible'});
assert((await history.innerText()).includes('5 Tấm'),label+': OUT count');
await sheet.locator('[data-hnl-catalog-open-voucher="P0-OUT-20261013-003"]').click();
await sheet.waitFor({state:'hidden'});
const directOut=page.locator('[data-hnl-warehouse-direct-voucher="true"]');
await directOut.waitFor({state:'visible'});
assert.equal(await directOut.locator('[data-hnl-warehouse-direct-voucher-id="P0-OUT-20261013-003"]').count(),1,label+': wrong outbound voucher');
assert.equal(await page.locator('[data-hnl-context-back-button="true"]').count(),1,label+': duplicate outbound voucher Back');
assert.match(await directOut.innerText(),/PHIẾU XUẤT KHO/,label+': missing outbound voucher');
assert.match(await directOut.innerText(),/Quay lại Chi tiết xuất kho/,label+': wrong OUT Back source');
await directOut.locator('[data-hnl-context-back-button="true"]').click();
await sheet.waitFor({state:'visible'});
await sheet.locator('[data-hnl-catalog-open-voucher="P0-OUT-20261013-003"]').waitFor({state:'visible'});
checks.push({viewport:label,flow:'catalog-out-voucher-return',result:'PASS'});
await sheet.getByRole('button',{name:/Danh mục kho/}).last().click();
await sheet.getByRole('button',{name:'Thiết bị',exact:true}).click();
await sheet.locator('[data-hnl-catalog-in-history^="equipment:"]').first().click();
await history.getByText('Mã phiếu: P0-EQUIP-IN-004').waitFor({state:'visible'});
assert((await history.innerText()).includes('3 Cái'),label+': equipment unit');

// Test the new name-only navigation, without any added icon next to item names.
// In VIEWER role the matching catalog is opened read-only; no edit form is mounted.
await sheet.getByRole('button',{name:/Danh mục kho/}).last().click();
await sheet.getByRole('button',{name:'Vật tư',exact:true}).click();
const preservedSearch='Golden P0';
await sheet.locator('input[type="search"]').fill(preservedSearch);
const materialName=sheet.locator('[data-hnl-catalog-open-master^="material:"]').first();
assert.equal(await materialName.locator('svg').count(),0,label+': no extra icon beside material name');
await materialName.click();
await page.locator('[data-hnl-master-catalog-tab="material"]').waitFor({state:'visible'});
assert.equal(await page.locator('[data-hnl-norm-editor]').count(),0,label+': VIEWER cannot edit a norm');
const back=page.locator('[data-hnl-back-to-warehouse-catalog="true"]');
await back.waitFor({state:'visible'});
await back.click();
await sheet.waitFor({state:'visible'});
assert.equal(await sheet.locator('input[type="search"]').inputValue(),preservedSearch,
  label+': back must preserve catalog search and filters');
assert.equal(await sheet.getByRole('button',{name:'Vật tư',exact:true}).count(),1,
  label+': returned to Material catalog');

// Close the sheet before changing a fixture-only role control behind its
// backdrop, then reopen with the normal Warehouse button.
await sheet.getByRole('button',{name:'Đóng Danh mục kho'}).click();
await sheet.waitFor({state:'hidden'});
// ADMIN with exactly one matching name+unit lands in the existing edit form.
await page.locator('[data-hnl-fixture-admin]').click();
await catalogOpener.click();
await sheet.locator('input[type="search"]').fill(preservedSearch);
await sheet.locator('[data-hnl-catalog-open-master^="material:"]').first().click();
await page.locator('[data-hnl-norm-editor]').waitFor({state:'visible'});
assert((await page.locator('[data-hnl-norm-editor]').innerText()).includes('Cập nhật định mức vật tư'),
  label+': ADMIN should open existing edit form for the correct material');
await back.click();
await sheet.waitFor({state:'visible'});
assert.equal(await sheet.locator('input[type="search"]').inputValue(),preservedSearch,
  label+': admin back should preserve catalog search');

// Two norms may share a warehouse name/unit but belong to different categories.
// Never auto-select and overwrite the wrong underlying norm ID.
await sheet.getByRole('button',{name:'Đóng Danh mục kho'}).click();
await sheet.waitFor({state:'hidden'});
await page.locator('[data-hnl-fixture-duplicate]').click();
await catalogOpener.click();
await sheet.locator('[data-hnl-catalog-open-master^="material:"]').first().click();
await page.locator('[data-hnl-catalog-target-ambiguous]').waitFor({state:'visible'});
assert.equal(await page.locator('[data-hnl-norm-editor]').count(),0,label+': ambiguous norm must not auto-edit');
const normEditButton=page.getByRole('button',{name:'Sửa định mức '+ 'Tấm thạch cao Golden P0'}).first();
const editBox=await normEditButton.boundingBox();
assert(editBox && editBox.height>=40 && editBox.width>=40,label+': norm editor touch target');
await back.click();
await sheet.waitFor({state:'visible'});

// The same name click on equipment targets the equipment master, not material norms.
await sheet.getByRole('button',{name:'Thiết bị',exact:true}).click();
const equipmentName=sheet.locator('[data-hnl-catalog-open-master^="equipment:"]').first();
assert.equal(await equipmentName.locator('svg').count(),0,label+': no extra icon beside equipment name');
await equipmentName.click();
const equipmentTab=page.locator('[data-hnl-master-catalog-tab="equipment"]');
await equipmentTab.waitFor({state:'visible'});
assert.equal(await equipmentTab.getAttribute('aria-selected'),'true',label+': equipment must open equipment master');
// This isolated fixture deliberately has no projectId and cannot read its
// Firestore equipment catalog. Check navigation in the browser, but validate
// the editor's icons in source; the actual editor requires Cloud ready state.
const panel=page.locator('[data-hnl-equipment-master="true"]');
await panel.waitFor({state:'visible'});
// Wait for the React effect to resolve the absent project into its fail-closed error state.
// A visible panel may still contain its initial loading placeholder for a few frames.
await panel.getByText('Không tải được thông tin thiết bị', {exact:false}).waitFor({state:'visible',timeout:10000});
assert((await panel.innerText()).includes('Không tải được thông tin thiết bị'),
  label+': missing project must not bypass the equipment load/permission guard');
await back.click();
await sheet.waitFor({state:'visible'});
assert.equal(await sheet.getByRole('button',{name:'Thiết bị',exact:true}).count(),1,
  label+': back returns to equipment catalog instead of default material tab');
const shot=`runtime-evidence/catalog-click-${label}.png`;await page.screenshot({path:shot});checks.push({viewport:label,result:'PASS',screenshot:shot});await ctx.close();
}
// Cross-module source-voucher click-through: real CrewTab + WarehouseTab components,
// including mobile unmount/remount. No Cloud writes; fixture write handlers throw.
for(const size of [{width:1280,height:800},{width:393,height:852}]) for(const dark of [false,true]){
 const label='crew-return-'+size.width+'x'+size.height+(dark?'-dark':'');
 const ctx=await browser.newContext({viewport:size,locale:'vi-VN',isMobile:size.width<500,hasTouch:size.width<500});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(label+': '+e.message));
 await page.goto(url.replace('/index.html','/crew-return.html'),{waitUntil:'domcontentloaded'});
 if(dark)await page.evaluate(()=>document.documentElement.dataset.hnlTheme='dark');await assertDarkTheme(page,dark);
 const warehouseSearch=page.getByPlaceholder('Tìm vật tư, vị trí, người giao, mã phiếu, ngày (17/10/2026)...');
 // Warm and retain the Warehouse tab on PC; only mobile unmounts inactive tabs.
 await page.locator('[data-hnl-fixture-open-warehouse="true"]').click();
 await warehouseSearch.waitFor({state:'visible'});
 if(size.width>=500) await warehouseSearch.fill('Tấm');
 await page.locator('[data-hnl-fixture-open-crew="true"]').click();
 const directory=page.locator('#crew-subtab-navigation button').last();
 await directory.waitFor({state:'visible',timeout:15000});await directory.click();
 const team=page.locator('[title="Bấm để xem chi tiết thống kê căn & defect"]').first();
 await team.waitFor({state:'visible',timeout:15000});await team.click();
 const modal=page.locator('[data-hnl-crew-team-modal-body="true"]');await modal.waitFor({state:'visible'});
 await page.getByRole('button',{name:/Vật tư đối chiếu/}).click();
 const materialTable=modal.locator('[data-hnl-team-material-table]');
 await assertHeaderTone(materialTable,label);if(dark)await assertDarkReadable(materialTable.locator('thead th'),label+' crew materials');
 assert.equal(await materialTable.locator('thead tr th').first().innerText(),'STT');
 assert.deepEqual(await materialTable.locator('tbody [data-hnl-stt="row"]').allTextContents(),['1']);
 assert(await materialTable.evaluate(el=>[...el.tBodies[0].rows].every(row=>row.cells.length===el.tHead.rows[0].cells.length)),label+': material STT alignment');
 const materialHeaders=await materialTable.locator('thead th').allTextContents();
 assert.deepEqual(materialHeaders.slice(0,3),['STT','Vật tư','ĐVT'],label+': standalone unit column next to the material');
 const materialCells=materialTable.locator('tbody tr').first().locator('td');
 assert.equal((await materialCells.nth(2).innerText()).trim(),'Tấm',label+': original material unit shown in its own column');
 assert.doesNotMatch(await materialCells.nth(1).innerText(),/· Tấm/u,label+': no unit suffix after the category');
 for(const column of [3,4,6]) assert.match((await materialCells.nth(column).innerText()).trim(),/^(?:[+-]?\d[\d.,]*|Chưa xác định)$/u,label+': material quantity without repeated unit');
 // The amount navigates to a separate read-only history screen.
 const materialHistory=page.locator('[data-hnl-team-issued-history="material"]');
 const materialSummary=materialTable.locator('[data-hnl-team-material-history-quantity]');
 const materialVoucher=materialHistory.locator('[data-hnl-team-material-voucher="FLOW-OUT-MAT-001"]');
 await materialSummary.waitFor({state:'visible'});
 const qtyFonts=await materialSummary.evaluate(el=>[el,el.closest('td').previousElementSibling].map(node=>{
   const css=getComputedStyle(node); return [css.fontSize,css.fontWeight,css.lineHeight];
 }));
 assert.deepEqual(qtyFonts[0],qtyFonts[1],label+': clickable material quantity uses the adjacent amount typography');
 if(size.width>=500){
   const stretch=await page.addStyleTag({content:'[data-hnl-team-material-table] tbody td {font-size:12.5px;line-height:18px}'});
   assert.equal(await materialSummary.evaluate(el=>getComputedStyle(el).fontSize),'12.5px',label+': accepts desktop table font override');
   await stretch.evaluate(node=>node.remove());
 }
 assert.equal(await materialHistory.isVisible(),false,label+': no history is rendered inline');
 assert.match((await materialSummary.innerText()).trim(),/^\d[\d.,]*$/u,label+': only quantity is shown');
 assert.match(await materialSummary.getAttribute('aria-label'),/^Xem phiếu xuất/u,label+': accessible quantity action');
 assert.equal(await materialSummary.locator('svg').count(),0,label+': no dropdown arrow');
 await materialSummary.click();
 assert.equal(await materialTable.isVisible(),false,label+': replaced table with a separate history page');
 await materialVoucher.waitFor({state:'visible'});
 assert.equal((await materialVoucher.innerText()).trim(),'Xem phiếu gốc');
 assert.match(await materialHistory.innerText(),/\d[\d.,]* Tấm/u,label+': exact voucher detail still includes its unit');
 await materialVoucher.click();
 await page.locator('[data-hnl-fixture-active-tab="warehouse"]').waitFor({state:'visible'});
 const directMaterial=page.locator('[data-hnl-warehouse-direct-voucher="true"]');
 await directMaterial.waitFor({state:'visible',timeout:15000});
 assert.equal(await directMaterial.locator('[data-hnl-warehouse-direct-voucher-id="FLOW-OUT-MAT-001"]').count(),1,label+': did not open material voucher directly');
 const crewBack=directMaterial.locator('[data-hnl-context-back-button="true"]');
 assert.equal(await page.locator('[data-hnl-context-back-button="true"]').count(),1,label+': Crew voucher has duplicate Back buttons');
 await crewBack.click();
 await page.locator('[data-hnl-fixture-active-tab="crew"]').waitFor({state:'visible'});
 await materialVoucher.waitFor({state:'visible'});
 await page.locator('[data-hnl-settings-sheet="team-issued-vouchers"] [data-hnl-sheet-header-back]').click();
 await modal.waitFor({state:'visible',timeout:15000});
 assert.equal(await page.getByRole('button',{name:/Vật tư đối chiếu/}).getAttribute('aria-pressed'),'true',label+': material tab did not restore');
 // Revisiting Warehouse normally must never retain the temporary voucher-ID search.
 // Fixture-only tab navigation is programmatic: the intentionally retained Crew
 // modal overlays these artificial tabs; voucher and Back actions still use real clicks.
 await page.locator('[data-hnl-fixture-open-warehouse="true"]').evaluate(button=>button.click());
 await warehouseSearch.waitFor({state:'visible'});
 assert.equal(await warehouseSearch.inputValue(),size.width>=500?'Tấm':'',label+': material voucher ID leaked into Warehouse Search');
 await warehouseSearch.fill('');
 await page.locator('[data-hnl-fixture-open-crew="true"]').click();
 // On phones, an unrelated manual main-tab switch intentionally unmounts Crew.
 // Reopen the team after checking Warehouse Search. Voucher Back above already
 // asserted automatic restoration with no extra manual step.
 if(size.width<500){
   const directoryAgain=page.locator('#crew-subtab-navigation button').last();
   await directoryAgain.waitFor({state:'visible',timeout:15000});await directoryAgain.click();
   const teamAgain=page.locator('[title="Bấm để xem chi tiết thống kê căn & defect"]').first();
   await teamAgain.waitFor({state:'visible',timeout:15000});await teamAgain.click();
   await modal.waitFor({state:'visible',timeout:15000});
 }
 await page.locator('[data-hnl-crew-equipment-tab="true"]').click();
 const equipmentTable=modal.locator('[data-hnl-team-equipment-table] table');
 assert.equal(await equipmentTable.locator('tbody [data-hnl-stt="row"]').first().evaluate(el=>getComputedStyle(el).verticalAlign),'middle',label+': only equipment STT vertical center');
 await assertHeaderTone(equipmentTable,label);if(dark)await assertDarkReadable(equipmentTable.locator('thead th'),label+' crew equipment');
 assert.deepEqual(await equipmentTable.locator('thead tr th').allTextContents(),['STT','Thiết bị','Đơn vị','Tổng đã cấp'],label+': remove count and history columns');
 assert.deepEqual(await equipmentTable.locator('tbody [data-hnl-stt="row"]').allTextContents(),['1']);
 assert(await equipmentTable.evaluate(el=>[...el.tBodies[0].rows].every(row=>row.cells.length===el.tHead.rows[0].cells.length)),label+': equipment STT alignment');
 const equipmentAmount=equipmentTable.locator('[data-hnl-team-equipment-history-quantity]');
 assert.equal((await equipmentAmount.innerText()).trim(),'2',label+': equipment amount shows no extra labels');
 assert.equal(await equipmentAmount.locator('svg').count(),0,label+': no dropdown arrow');
 const eqFonts=await equipmentAmount.evaluate(el=>[el,el.closest('td')].map(node=>{
   const css=getComputedStyle(node); return [css.fontSize,css.fontWeight,css.lineHeight];
 }));
 assert.deepEqual(eqFonts[0],eqFonts[1],label+': clickable equipment quantity inherits cell typography');
 await equipmentAmount.click();
 const equipmentVoucher=page.locator('[data-hnl-team-issued-history="equipment"] [data-hnl-team-equipment-voucher="FLOW-OUT-EQUIP-002"]');
 await equipmentVoucher.waitFor({state:'visible'});
 await equipmentVoucher.click();
 await page.locator('[data-hnl-fixture-active-tab="warehouse"]').waitFor({state:'visible'});
 const directEquipment=page.locator('[data-hnl-warehouse-direct-voucher="true"]');
 await directEquipment.waitFor({state:'visible',timeout:15000});
 assert.equal(await directEquipment.locator('[data-hnl-warehouse-direct-voucher-id="FLOW-OUT-EQUIP-002"]').count(),1,label+': did not open equipment voucher directly');
 const equipmentBack=directEquipment.locator('[data-hnl-context-back-button="true"]');
 assert.equal(await page.locator('[data-hnl-context-back-button="true"]').count(),1,label+': Equipment voucher has duplicate Back buttons');
 await equipmentBack.click();
 await page.locator('[data-hnl-fixture-active-tab="crew"]').waitFor({state:'visible'});
 await equipmentVoucher.waitFor({state:'visible'});
 await page.locator('[data-hnl-settings-sheet="team-issued-vouchers"] [data-hnl-sheet-header-back]').click();
 await modal.waitFor({state:'visible',timeout:15000});
 assert.equal(await page.locator('[data-hnl-crew-equipment-tab="true"]').getAttribute('aria-pressed'),'true',label+': equipment tab did not restore');
 await page.locator('[data-hnl-fixture-open-warehouse="true"]').evaluate(button=>button.click());
 await warehouseSearch.waitFor({state:'visible'});
 assert.equal(await warehouseSearch.inputValue(),'',label+': equipment voucher ID leaked into Warehouse Search after header Back');
 checks.push({viewport:label,flow:'crew-material-equipment-voucher-return-with-no-stale-search',result:'PASS'});
 await page.screenshot({path:`runtime-evidence/catalog-click-${label}.png`}).catch(()=>{});
 await ctx.close();
}

// Multiple material vouchers use the equipment history cards. Back restores the expanded row.
for (const size of [{width:1280,height:800},{width:393,height:852}]) {
 const label='crew-multi-'+size.width;
 const ctx=await browser.newContext({viewport:size,locale:'vi-VN',hasTouch:size.width<500});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(label+': '+e.message));
 await page.goto(url.replace('/index.html','/crew-return.html?multi=1'),{waitUntil:'domcontentloaded'});
 await page.locator('#crew-subtab-navigation button').last().click();
 await page.locator('[title="Bấm để xem chi tiết thống kê căn & defect"]').first().click();
 await page.getByRole('button',{name:/Vật tư đối chiếu/}).click();
 const materialAmount=page.locator('[data-hnl-team-material-history-quantity]');
 assert.equal((await materialAmount.innerText()).trim(),'10',label+': multiple vouchers still show only total quantity');
 await materialAmount.click();
 const history=page.locator('[data-hnl-team-issued-history="material"]');
 const newestDate = history.locator('[data-hnl-team-history-date="2026-11-19"]');
 const olderDate = history.locator('[data-hnl-team-history-date="2026-11-17"]');
 assert.equal(await newestDate.getAttribute('aria-expanded'),'true',label+': latest date opens by default');
 assert.equal(await olderDate.getAttribute('aria-expanded'),'false',label+': older dates start collapsed');
 await newestDate.click();
 assert.equal(await history.locator('[data-hnl-team-material-voucher]').count(),0,label+': date arrow collapses the group');
 await olderDate.click();
 await history.locator('[data-hnl-team-material-voucher="FLOW-OUT-MAT-001"]').waitFor({state:'visible'});
 await newestDate.click();
 assert.equal(await olderDate.getAttribute('aria-expanded'),'false',label+': only selected date remains open');
 const second=history.locator('[data-hnl-team-material-voucher="FLOW-OUT-MAT-SECOND"]');
 assert.match(await second.locator('xpath=ancestor::li').innerText(),/Người giao mẫu[\s\S]*Ghi chú thử[\s\S]*Mã phiếu: FLOW-OUT-MAT-SECOND/);
 await second.click();
 const voucher=page.locator('[data-hnl-warehouse-direct-voucher="true"]');
 await voucher.locator('[data-hnl-warehouse-direct-voucher-id="FLOW-OUT-MAT-SECOND"]').waitFor({state:'visible'});
 await voucher.locator('[data-hnl-context-back-button="true"]').click();
 await second.waitFor({state:'visible'});
 assert.equal(await history.isVisible(),true,label+': separate history did not restore');
 assert.equal(await newestDate.getAttribute('aria-expanded'),'true',label+': material history restores selected date');
 await page.locator('[data-hnl-settings-sheet="team-issued-vouchers"] [data-hnl-sheet-header-back]').click();
 assert.equal(await page.locator('[data-hnl-fixture-saved-count="true"]').textContent(),'0');
 checks.push({viewport:label,flow:'material-history-exact-voucher-and-expanded-back',result:'PASS'});
 await page.locator('[data-hnl-crew-equipment-tab="true"]').click();
 const equipmentHistory=page.locator('[data-hnl-team-issued-history="equipment"]');
 const equipmentQuantity=page.locator('[data-hnl-team-equipment-history-quantity]');
 const secondEquipment=equipmentHistory.locator('[data-hnl-team-equipment-voucher="FLOW-OUT-EQUIP-SECOND"]');
 assert.equal((await equipmentQuantity.innerText()).trim(),'3',label+': multi-voucher equipment shows only total issued');
 assert.equal(await secondEquipment.isVisible(),false,label+': equipment history starts closed');
 await equipmentQuantity.click();
 const equipmentDate=equipmentHistory.locator('[data-hnl-team-history-date="2026-11-20"]');
 assert.equal(await equipmentDate.getAttribute('aria-expanded'),'true',label+': latest equipment date opens');
 await equipmentDate.click();
 assert.equal(await secondEquipment.isVisible(),false,label+': equipment arrow collapses the group');
 await equipmentDate.click();
 await secondEquipment.click();
 const equipmentDetail=page.locator('[data-hnl-warehouse-direct-voucher="true"]');
 await equipmentDetail.locator('[data-hnl-warehouse-direct-voucher-id="FLOW-OUT-EQUIP-SECOND"]').waitFor({state:'visible'});
 await equipmentDetail.locator('[data-hnl-context-back-button="true"]').click();
 await secondEquipment.waitFor({state:'visible'});
 assert.equal(await equipmentHistory.isVisible(),true,label+': equipment history restored after Back');
 assert.equal(await page.locator('[data-hnl-fixture-saved-count="true"]').textContent(),'0');
 checks.push({viewport:label,flow:'equipment-quantity-exact-voucher-and-expanded-back',result:'PASS'});
 await ctx.close();
}

// Authorized users must land on the ORIGINAL editable Nhập/Xuất warehouse form,
// not on the separate read-only detail preview. Use in-memory fixture updates only.
for(const [label,size] of [['desktop-editor',{width:1280,height:800}],['phone-editor',{width:393,height:852}]]){
 const ctx=await browser.newContext({viewport:size});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(label+': '+e.message));
 await page.goto(url.replace('/index.html','/crew-return.html?editor=1'),{waitUntil:'domcontentloaded'});
 await page.locator('[data-hnl-fixture-open-crew="true"]').click();
 await page.locator('#crew-subtab-navigation button').last().click();
 await page.locator('[title="Bấm để xem chi tiết thống kê căn & defect"]').first().click();
 await page.getByRole('button',{name:/Vật tư đối chiếu/}).click();
 await page.locator('[data-hnl-team-material-history-quantity]').click();
 await page.locator('[data-hnl-team-material-voucher="FLOW-OUT-MAT-001"]').click();
 await page.locator('[data-hnl-fixture-active-tab="warehouse"]').waitFor({state:'visible'});
 const editor=page.locator('[data-hnl-original-voucher-editor="FLOW-OUT-MAT-001"]');
 await editor.waitFor({state:'visible',timeout:15000});
 assert.equal(await page.locator('[data-hnl-warehouse-direct-voucher="true"]').count(),0,label+': edit allowed but readonly preview opened');
 assert.equal(await page.locator('[data-hnl-context-back-button="true"]').count(),1,label+': editor has duplicate Back controls');
 assert.equal(await page.locator('[data-hnl-fixture-saved-count="true"]').textContent(),'0',label+': merely opening editor wrote warehouse data');
 assert.equal(await editor.locator('input[type="text"]').count()>0,true,label+': original editable voucher fields missing');
 await editor.getByPlaceholder('Ghi chú xuất cho tổ đội nào, hóa đơn đi kèm...').fill('Đã kiểm tra và chỉnh sửa từ phiếu gốc');
 await editor.getByRole('button',{name:'Lưu thay đổi'}).click();
 await page.locator('[data-hnl-fixture-active-tab="crew"]').waitFor({state:'visible',timeout:15000});
 assert.equal(await page.locator('[data-hnl-fixture-saved-count="true"]').textContent(),'1',label+': exact existing voucher did not save once');
 assert.equal(await page.locator('[data-hnl-original-voucher-editor]').count(),0,label+': editor remained open after saved Back');
 checks.push({viewport:label,flow:'original-warehouse-editor-prepopulated-one-back-and-one-save',result:'PASS'});
 await ctx.close();
}

// The footer must not sit on top of any live form content.
for(const size of [{width:1280,height:540},{width:393,height:640}]){
 const ctx=await browser.newContext({viewport:size,locale:'vi-VN',hasTouch:size.width<500});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push('form-footer-'+size.width+': '+e.message));
 const fixture=url.replace(/\/index\.html$/,'/crew-return.html')+'?editor=1';
 await page.goto(fixture,{waitUntil:'domcontentloaded'});
 const verifyFooter=async(kind,action)=>{
   const form=page.locator('[data-hnl-pc-v3-form="'+kind+'"]');
   const footer=form.locator('[data-hnl-pc-v35-actions="'+action+'"]');
   await footer.getByRole('button',{name:'Lưu & đóng',exact:true}).click({trial:true});
   const geometry=await form.evaluate((el,{kind,action})=>{
     const body=el.querySelector('[data-hnl-form-content-scroll="'+kind+'"]');
     const foot=el.querySelector('[data-hnl-pc-v35-actions="'+action+'"]');
     body.scrollTop=0;
     const before=foot.getBoundingClientRect();
     const b=body.getBoundingClientRect();
     body.scrollTop=body.scrollHeight;
     const after=foot.getBoundingClientRect();
     const content=body.firstElementChild.getBoundingClientRect();
     return {overlap:b.bottom-before.top,footShift:Math.abs(before.top-after.top),scrolled:body.scrollTop,
       finalContent:content.bottom-b.bottom,valid:Array.from(foot.querySelectorAll('button')).every(btn=>btn.form===el)};
   },{kind,action});
   assert(geometry.overlap<=1&&geometry.footShift<=1&&geometry.scrolled>0&&geometry.finalContent<=1&&geometry.valid,
     kind+' footer must stay outside the scrolling content, including its last field: '+JSON.stringify(geometry));
   checks.push({viewport:size.width,flow:kind+'-fixed-footer-no-overlap',result:'PASS'});
 };
 await page.locator('[data-hnl-fixture-open-crew]').click();
 await page.getByRole('button',{name:'Ghi nhận quân số',exact:true}).click();
 await verifyFooter('crew-log','crew-save');
 await page.reload();
 await page.locator('[data-hnl-fixture-open-warehouse]').click();
 await page.getByRole('button',{name:'Tạo phiếu',exact:true}).click();
 await verifyFooter('warehouse','warehouse-save');
 await ctx.close();
}

// Dedicated isolated STT checks on the real warehouse/order/need components.
for (const size of [{width:1280,height:800},{width:393,height:852},{width:360,height:640}]) {
 for (const dark of [false,true]) {
  const label=size.width+'-stt-'+(dark?'dark':'light');
  const ctx=await browser.newContext({viewport:size,locale:'vi-VN',colorScheme:dark?'dark':'light'});
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(label+': '+e.message));
  await page.goto(url+'?stt=1');
  if(dark) await page.evaluate(()=>{document.documentElement.dataset.hnlTheme='dark';});
  await assertDarkTheme(page,dark);
  const check=async(table,count,columns)=>{
    await table.waitFor({state:'visible'});
    const result=await table.evaluate(el=>{
      const th=el.tHead.rows[0].cells[0];const rows=[...el.tBodies[0].rows];
      const numbered=rows.filter(row=>row.cells[0].dataset.hnlStt==='row');
      const scroller=el.parentElement;scroller.scrollLeft=0;
      const before=th.getBoundingClientRect().left;scroller.scrollLeft=scroller.scrollWidth;
      const after=th.getBoundingClientRect().left;scroller.scrollLeft=0;
      return {title:th.textContent,nums:numbered.map(row=>Number(row.cells[0].textContent)),width:th.getBoundingClientRect().width,sticky:getComputedStyle(th).position,shift:Math.abs(after-before),columns:el.tHead.rows[0].cells.length,valid:rows.every(row=>[...row.cells].reduce((n,cell)=>n+cell.colSpan,0)===el.tHead.rows[0].cells.length),footer:[...el.tFoot?.rows||[]].every(row=>[...row.cells].reduce((n,cell)=>n+cell.colSpan,0)===el.tHead.rows[0].cells.length)};
    });
    assert.equal(result.title,'STT',label);assert.deepEqual(result.nums,Array.from({length:count},(_,i)=>i+1),label);
    assert.equal(result.columns,columns,label);assert(result.valid&&result.footer,label+': column alignment');
    assert.equal(result.sticky,'sticky',label);assert(result.shift<=2,label+': STT must stay fixed during horizontal scroll');
    assert(result.width>=32&&result.width<=60,label+': STT width '+result.width);
  };
  await page.getByRole('button',{name:/Danh mục kho|Danh mục/}).first().click();
  const catalog=page.locator('[data-hnl-settings-sheet="warehouse-catalog"]');
  const catalogTable=catalog.locator('[data-hnl-warehouse-catalog-table]');
  await check(catalogTable,2,9);await assertHeaderTone(catalogTable,label);if(dark)await assertDarkReadable(catalogTable.locator('thead th'),label+' catalog');
  await catalog.getByPlaceholder('Tìm vật tư...').fill('Ty ren');await check(catalogTable,1,9);
  await catalog.getByPlaceholder('Tìm vật tư...').fill('khong-co-999');await check(catalogTable,0,9);
  await catalog.getByRole('button',{name:'Thiết bị',exact:true}).click();await check(catalogTable,1,7);
  await catalog.getByRole('button',{name:'Đóng Danh mục kho',exact:true}).click();
  await page.getByRole('button',{name:/Gợi ý vật tư tổng hợp · Nhu cầu theo phạm vi/}).click();
  const need=page.locator('[data-hnl-settings-sheet="material-need-details"]');
  const needTable=need.locator('[data-hnl-material-need-table]');
  await check(needTable,2,8+1);await assertHeaderTone(needTable,label);if(dark)await assertDarkReadable(needTable.locator('thead th'),label+' need');
  await need.getByPlaceholder('Tìm vật tư, chủng loại vật tư, đơn vị...').fill('Ty ren');await check(needTable,1,9);
  await need.getByRole('button',{name:'Đóng Gợi ý vật tư tổng hợp · Nhu cầu theo phạm vi'}).click();
  await page.locator('[data-hnl-stt-order-fixture]').click();
  const order=page.locator('[data-hnl-settings-sheet="warehouse-order"]');const orderTable=order.locator('[data-hnl-warehouse-order-table]');
  await check(orderTable,2,6);
  const checkOrderHeaderTone=async(table)=>{
    const style=await table.evaluate(el=>{
      const effectiveBackground=node=>{
        for(let n=node;n;n=n.parentElement){
          const bg=getComputedStyle(n).backgroundColor;
          if(bg!=='transparent'&&bg!=='rgba(0, 0, 0, 0)')return bg;
        }
        return 'transparent';
      };
      return [...el.tHead.rows[0].cells].map(cell=>({background:effectiveBackground(cell),color:getComputedStyle(cell).color}));
    });
    assert(style.every(s=>s.background===style[0].background&&s.color===style[0].color),label+': STT header tone differs '+JSON.stringify(style));
  };
  await checkOrderHeaderTone(orderTable);if(dark)await assertDarkReadable(orderTable.locator('thead th'),label+' order');
  await order.getByPlaceholder('Tìm vật tư, thiết bị…').fill('Ty ren');await check(orderTable,1,6);
  await order.getByPlaceholder('Tìm vật tư, thiết bị…').fill('khong-co-999');await check(orderTable,0,6);
  await order.getByPlaceholder('Tìm vật tư, thiết bị…').fill('');
  await order.getByRole('button',{name:'Thiết bị',exact:true}).click();await check(orderTable,2,6);await checkOrderHeaderTone(orderTable);
  await page.screenshot({path:'runtime-evidence/catalog-click-'+label+'.png',fullPage:true});
  // A long order must not paint sticky body ordinals over the pinned total.
  await page.goto(url+'?stt=1&long=1');
  if(dark) await page.evaluate(()=>{document.documentElement.dataset.hnlTheme='dark';document.documentElement.classList.add('dark');});
  await page.locator('[data-hnl-stt-order-fixture]').click();
  const longTable=page.locator('[data-hnl-warehouse-order-table]');
  await longTable.waitFor({state:'visible'});await checkOrderHeaderTone(longTable);
  const layer=await longTable.evaluate(el=>{
    const scroll=el.parentElement,footer=el.tFoot;
    const samples=[];
    for(const top of [0,Math.floor((scroll.scrollHeight-scroll.clientHeight)/2),scroll.scrollHeight]){
      for(const left of [0,scroll.scrollWidth]){
        scroll.scrollTop=top;scroll.scrollLeft=left;
        const rect=scroll.getBoundingClientRect(),foot=footer.getBoundingClientRect(),head=el.tHead.getBoundingClientRect();
        const x=rect.left+12,y=foot.top+foot.height/2;
        const actual=document.elementFromPoint(x,y);
        const header=document.elementFromPoint(x,head.top+head.height/2);
        samples.push({footer:!!actual?.closest('tfoot'),header:!!header?.closest('thead'),ordinal:actual?.closest('[data-hnl-stt="row"]')!==null});
      }
    }
    return {samples,overflow:scroll.scrollHeight>scroll.clientHeight,footerZ:Number(getComputedStyle(footer).zIndex),rowZ:Number(getComputedStyle(el.querySelector('[data-hnl-stt="row"]')).zIndex)};
  });
  assert(layer.overflow,label+': fixture must scroll vertically');
  assert(layer.footerZ>layer.rowZ,label+': footer must be above ordinal cells');
  assert(layer.samples.every(s=>s.footer&&s.header&&!s.ordinal),label+': pinned footer/header obscured '+JSON.stringify(layer));
  assert.match(await page.locator('[data-hnl-warehouse-order-summary]').innerText(),/Tổng khối lượng đặt hàng/);
  await page.screenshot({path:'runtime-evidence/catalog-click-'+label+'-long-order-footer.png',fullPage:true});
  checks.push({viewport:label,flow:'warehouse-STT-5-tables-filter-empty-sticky-footer',result:'PASS'});
  checks.push({viewport:label,flow:'long-order-footer-paint-priority',result:'PASS'});
  checks.push({viewport:label,flow:'order-stt-header-tone-material-equipment',result:'PASS'});
  await ctx.close();
 }
}

// Browse-only by default. Explicit save is the only operation that changes a draft.
for(const size of [{width:1280,height:800},{width:393,height:852}]){
 const ctx=await browser.newContext({viewport:size,locale:'vi-VN',hasTouch:size.width<500});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push('order-pencil-'+size.width+': '+e.message));
 await page.goto(url+'?stt=1&edit-order=1',{waitUntil:'domcontentloaded'});
 await page.locator('[data-hnl-stt-order-fixture]').click();
 const order=page.locator('[data-hnl-settings-sheet="warehouse-order"]');
 const commits=page.locator('[data-hnl-fixture-order-commits]');
 const amount=order.getByRole('textbox',{name:'Số lượng đặt Tấm thạch cao',exact:true});
 const pencil=order.getByRole('button',{name:'Sửa Số lượng đặt Tấm thạch cao',exact:true});
 assert.equal(await amount.count(),0,'no editable order input before pencil');
 await order.locator('[data-hnl-order-number-value="quantity"]').first().click();
 assert.equal(await commits.innerText(),'0','clicking the readonly quantity must not write');
 const orderTable=order.locator('[data-hnl-warehouse-order-table]');
 const dimensions=async(field)=>orderTable.locator('tbody tr').first().evaluate((row,key)=>{
  const editor=row.querySelector('[data-hnl-order-number-field="'+key+'"]');
  const cell=editor.closest('td');
  return [row,cell,editor,row.closest('table')].flatMap(el=>[el.offsetWidth,el.offsetHeight]);
 },field);
 const checkGeometry=async(field,editButton)=>{
  const before=await dimensions(field);
  await editButton.click();
  assert.deepEqual(await dimensions(field),before,'opening '+field+' must not resize the row, cell, editor, or table');
  const controls=orderTable.locator('tbody tr').first().locator('[data-hnl-order-number-field="'+field+'"]');
  const expected=size.width>=768?32:40;
  const sizes=await controls.locator('button').evaluateAll(buttons=>buttons.map(b=>[b.offsetWidth,b.offsetHeight,b.querySelector('svg').getBoundingClientRect().width,b.querySelector('svg').getBoundingClientRect().height]));
  assert.deepEqual(sizes,[[expected,expected,14,14],[expected,expected,14,14]],'Save and Cancel must use compact icons with standard hit areas');
  assert.equal(await controls.locator('input').evaluate(e=>e.offsetHeight),expected,'amount and buttons share one height');
  const tile=await controls.locator('[data-hnl-inline-edit-action]').evaluateAll(els=>els.map(el=>{
   const s=getComputedStyle(el,'::before');
   return [s.width,s.backgroundColor,el.matches(':hover:not(:disabled)')];
  }));
  assert.deepEqual(tile.map(([width,color,hover],i)=>[width,color===(i===0
    ?(hover?'rgb(4, 120, 87)':'rgb(5, 150, 105)')
    :(hover?'rgb(203, 213, 225)':'rgb(226, 232, 240)'))]),[['26px',true],['26px',true]],
    'same visible save and cancel tiles as the rate editor, including hover');
 };
 await checkGeometry('quantity',pencil);
 await amount.fill('7');
 await order.getByPlaceholder('Tìm vật tư, thiết bị…').click();
 assert.equal(await commits.innerText(),'0','blur must not save');
 await order.getByRole('button',{name:'Hủy sửa Số lượng đặt Tấm thạch cao',exact:true}).click();
 assert.equal(await commits.innerText(),'0','Cancel must not save');
 const massPencil=orderTable.locator('tbody tr').first().locator('[data-hnl-order-number-field="kgPerUnit"] > div > button');
 await checkGeometry('kgPerUnit',massPencil);
 await orderTable.locator('tbody tr').first().locator('[data-hnl-order-number-field="kgPerUnit"] input').press('Escape');
 assert.equal(await commits.innerText(),'0','checking the per-unit field must not save');
 await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','comma_dot');window.dispatchEvent(new Event('app_settings_changed'));});
 await pencil.click();await amount.fill('1234*2');
 await order.getByRole('button',{name:'Lưu Số lượng đặt Tấm thạch cao',exact:true}).click();
 assert.equal(await commits.innerText(),'1','explicit Save writes once');
 const display=order.locator('[data-hnl-order-number-value="quantity"]').first();
 assert.equal((await display.innerText()).trim(),'2,468');
 await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','dot_comma');window.dispatchEvent(new Event('app_settings_changed'));});
 await page.waitForFunction(()=>document.querySelector('[data-hnl-order-number-value="quantity"]')?.textContent?.trim()==='2.468');
 assert.equal(await commits.innerText(),'1','changing format must not write');
 await order.getByRole('button',{name:'Thiết bị',exact:true}).click();
 await order.getByRole('button',{name:'Sửa Số lượng đặt Máy bắn vít',exact:true}).click();
 const equipment=order.getByRole('textbox',{name:'Số lượng đặt Máy bắn vít',exact:true});
 await equipment.fill('abc');
 await order.getByRole('button',{name:'Lưu Số lượng đặt Máy bắn vít',exact:true}).click();
 await order.getByText('Số/công thức không hợp lệ',{exact:true}).waitFor();
 assert.equal(await commits.innerText(),'1','invalid input cannot write');
 await equipment.press('Escape');
 assert.equal(await equipment.count(),0,'Escape relocks the field without closing sheet');
 assert.equal(await order.isVisible(),true,'Escape should not close order sheet');
 assert.equal(await commits.innerText(),'1','Escape must not write');
 checks.push({viewport:size.width,flow:'order-pencil-readonly-cancel-explicit-save',result:'PASS'});
 await ctx.close();
}

// Source-level guard for matching icons; browser equipment editor cannot load
// Firestore documents in this intentionally projectless UI fixture.
const equipmentSource=fs.readFileSync('src/components/EquipmentCatalogPanel.tsx','utf8');
const normSource=fs.readFileSync('src/components/MaterialNormModal.tsx','utf8');
assert(equipmentSource.includes('Edit3 className="h-3.5 w-3.5"') &&
  normSource.includes('Edit3 className="h-3.5 w-3.5"') &&
  equipmentSource.includes('Trash2 className="h-3.5 w-3.5"') &&
  normSource.includes('Trash2 className="h-3.5 w-3.5"') &&
  equipmentSource.includes('min-h-10 min-w-10') &&
  normSource.includes('min-h-10 min-w-10'),
  'Equipment and norm edit/trash icons must match in shape, glyph size and touch area');
assert.equal(errors.length,0,errors.join(' | '));console.log('WAREHOUSE CATALOG CLICK GOLDEN PASS',JSON.stringify(checks));
}catch(e){console.error(log.slice(-1200));throw e;}finally{fs.writeFileSync('runtime-evidence/catalog-click-report.json',JSON.stringify({checks,errors,date:new Date().toISOString()},null,2));await browser?.close();server.kill('SIGTERM');}
