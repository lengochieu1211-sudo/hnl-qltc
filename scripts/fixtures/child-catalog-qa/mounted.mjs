import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {})});
const enterCatalog=async(page,role='ADMIN')=>{
 const row=page.locator('[data-hnl-volume-catalog-row=PARENT]').first();
 if(role!=='ADMIN')await row.getByRole('button',{name:'Xem chi tiết'}).click();
 await page.getByRole('button',{name:role==='ADMIN'?'Hạng mục con':'Hạng mục con',exact:true}).click({timeout:12000});
};
try{
 for(const [width,role] of [[1280,'ADMIN'],[393,'VIEWER']]){
  const ctx=await browser.newContext({viewport:{width,height:850}});
  const page=await ctx.newPage(), errors=[];
  page.on('dialog',async d=>{console.error('DIALOG',d.message());if(/^(Đổi tên hiển thị|Đổi tên\/ĐVT hiển thị|Đổi ĐVT)/.test(d.message()))await d.accept();else await d.dismiss();});
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role='+role);
  await enterCatalog(page,role);
  const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
  if(role==='ADMIN'){
   const rawLegacy=panel.getByRole('row').filter({hasText:'Giá cũ mẫu'});
   await rawLegacy.getByText('Chưa liên kết',{exact:false}).waitFor();
   await rawLegacy.getByText(/9[., ]?500/).waitFor();
   assert.equal(await panel.getByText('Ngoài nhóm mẫu',{exact:true}).count(),0);
   await rawLegacy.getByRole('button',{name:'Sửa Giá cũ mẫu'}).click();
   const oldAmount=panel.getByLabel('Đơn giá hiện hành (đ)');
   await oldAmount.focus();
   assert.equal(await oldAmount.inputValue(),'9500');
   await oldAmount.fill('4800*2');
   await panel.getByRole('button',{name:'Lưu',exact:true}).click();
   const currentLegacy=panel.locator('[data-hnl-current-child=catalog]').filter({hasText:'Giá cũ mẫu'});
   await currentLegacy.getByText(/9[., ]?600/).waitFor();
   const registeredKey=await currentLegacy.locator('[data-hnl-child-progress-open]').getAttribute('data-hnl-child-progress-open');
   assert.ok(registeredKey?.startsWith('id:'));
   const registeredId=registeredKey.slice(3);
   const persisted=await page.evaluate(async()=>{
     const {readProjectChildCatalog,readProjectChildCatalogRates}=await import('/src/lib/projectChildCatalogStore.ts');
     const {readProjectTeamRates}=await import('/src/lib/projectTeamRateStore.ts');
     const items=await readProjectChildCatalog('p-catalog','owner','PARENT');
     const item=items.find(x=>x.originName==='Giá cũ mẫu');
     return {id:item?.id,price:(await readProjectChildCatalogRates('p-catalog','owner','PARENT')).find(r=>r.childId===item?.id),legacy:(await readProjectTeamRates('p-catalog','owner')).find(r=>r.id==='current-'+'d'.repeat(64))};
   });
   assert.equal(persisted.id,registeredId);
   assert.equal(persisted.price.amount,9600);
   assert.equal(persisted.price.expression,'4800*2');
   assert.equal(persisted.legacy.amount,9500);
   assert.equal(persisted.legacy.revision,1);
   await currentLegacy.getByText(/Căn chưa nối:\s*9[., ]?500/).waitFor();
   await rawLegacy.getByRole('button',{name:'Sửa Giá cũ mẫu'}).click();
   assert.equal(await panel.getByLabel('Tên',{exact:true}).inputValue(),'Giá cũ mẫu');
   assert.ok(await panel.getByLabel('ĐVT',{exact:true}).isEnabled());
   await oldAmount.focus();
   assert.equal(await oldAmount.inputValue(),'4800*2','Legacy rate formula survives save/reopen');
   await panel.getByRole('button',{name:'Hủy',exact:true}).click();
   assert.equal(await panel.getByRole('row').filter({hasText:'Giá cũ mẫu'}).count(),1);
   console.log('PASS legacy room child auto-registers on Save; current price/formula 9600, historical 9500 protected; Hủy creates no duplicate.');
   await panel.getByRole('button',{name:'Thêm hạng mục con'}).click();
   await panel.getByLabel('Tên',{exact:true}).fill('Khung mẫu');
   await panel.getByLabel('ĐVT',{exact:true}).fill('m²');
   await panel.getByLabel('Đơn giá hiện hành (đ)').fill('6000*2');
   await panel.getByRole('button',{name:'Lưu',exact:true}).click();
   await panel.getByRole('row').filter({hasText:'Khung mẫu'}).getByText(/12[., ]?000/).waitFor();
   await panel.getByRole('button',{name:'Sửa Khung mẫu'}).click();
   await panel.getByLabel('Đơn giá hiện hành (đ)').focus();
   assert.equal(await panel.getByLabel('Đơn giá hiện hành (đ)').inputValue(),'6000*2','Catalog rate formula survives save/reopen');
   await panel.getByLabel('Tên',{exact:true}).fill('Khung mẫu mới');
   await panel.getByRole('button',{name:'Lưu',exact:true}).click();
   await panel.getByRole('row').filter({hasText:'Khung mẫu mới'}).getByText(/12[., ]?000/).waitFor();
   await panel.getByRole('button',{name:'Đơn giá cũ chưa chuyển danh mục'}).click();
   const sheet=page.locator('[data-hnl-settings-sheet="project-team-rates"]');
   await sheet.getByText('Giá cũ mẫu',{exact:true}).waitFor();
   assert.equal(await sheet.getByText('Ngoài nhóm mẫu',{exact:true}).count(),0);
   await sheet.getByText(/9[., ]?500/).waitFor();
   assert.match(await sheet.innerText(),/9[., ]?500/);
   await page.screenshot({path:'.catalog-ui-output/LEGACY-DESKTOP.png'});
   console.log('PASS relocated Khối lượng legacy rate admin view, exact parent only');
   const quickUrl='http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN';
   const openGrid=async(url=quickUrl)=>{
    await page.goto(url);
    await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
    await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
    await page.locator('[data-hnl-pc-v32-window="quick-grid"]').getByRole('button',{name:'Hạng mục con',exact:true}).click();
    return page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   };
   const rateGrid=await openGrid();
   const findRow=(grid,name)=>grid.locator('tr').filter({has:page.locator('[data-column-key=name] input').and(page.locator('input[value='+JSON.stringify(name)+']'))});
   const setCell=async(row,key,value)=>{
    const cell=row.locator('[data-column-key='+key+']');await cell.dblclick();
    const input=cell.locator('input');await input.press('Control+a');await input.fill(value);await page.evaluate(()=>document.activeElement?.blur());
   };
   const saveGrid=async(grid)=>{await grid.getByRole('button',{name:/Lưu thay đổi/}).click();await grid.getByRole('button',{name:/Lưu thay đổi.*0/}).waitFor();};
   const legacyPriceRow=findRow(rateGrid,'Giá cũ mẫu');
   const legacyPrice=legacyPriceRow.locator('[data-column-key=price] input');
   await legacyPrice.waitFor();assert.equal(await legacyPrice.inputValue(),'9,600');
   assert.equal(await legacyPriceRow.locator('[data-column-key=name]').getAttribute('data-row-key'),registeredId);
   await setCell(legacyPriceRow,'price','9700');await saveGrid(rateGrid);
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-column-key=price] input')].some(x=>/^9[., ]?700$/.test(x.value)));
   await setCell(findRow(rateGrid,'Giá cũ mẫu'),'price','9600');await saveGrid(rateGrid);
   assert.equal(await findRow(rateGrid,'Giá cũ mẫu').locator('[data-column-key=name]').getAttribute('data-row-key'),registeredId);
   console.log('PASS catalog rate editable by same registered ID; historical legacy price remains protected.');
   const quickRegistered=findRow(rateGrid,'Khung mẫu mới');
   const beforeId=await quickRegistered.locator('[data-column-key=name]').getAttribute('data-row-key');
   await setCell(quickRegistered,'name','Khung mẫu chỉnh nhanh');
   await setCell(findRow(rateGrid,'Khung mẫu chỉnh nhanh'),'price','6500*2');
   await saveGrid(rateGrid);
   const after=findRow(rateGrid,'Khung mẫu chỉnh nhanh');await after.waitFor();
   assert.equal(await after.locator('[data-column-key=name]').getAttribute('data-row-key'),beforeId);
   assert.match(await after.locator('[data-column-key=price] input').inputValue(),/^13[., ]?000$/);
   await after.locator('[data-column-key=price]').dblclick();
   const reopenedQuick=after.locator('[data-column-key=price] input');
   await reopenedQuick.focus();
   await page.waitForFunction(()=>document.activeElement instanceof HTMLInputElement&&!document.activeElement.readOnly&&document.activeElement.value==='6500*2',{},{timeout:5000});
   assert.equal(await reopenedQuick.inputValue(),'6500*2','Quick grid retains exact formula');
   await page.evaluate(()=>document.activeElement?.blur());
   await setCell(after,'name','Khung mẫu mới');await saveGrid(rateGrid);
   await page.goto(quickUrl);
   await enterCatalog(page,role);
   await page.getByRole('dialog',{name:'Danh mục hạng mục con'}).getByRole('row').filter({hasText:'Khung mẫu mới'}).getByText(/13[., ]?000/).waitFor();
   await page.getByRole('dialog',{name:'Danh mục hạng mục con'}).getByRole('button',{name:'Sửa Khung mẫu mới'}).click();
   const reopened=page.getByRole('dialog',{name:'Danh mục hạng mục con'}).getByLabel('Đơn giá hiện hành (đ)');
   await reopened.focus();assert.equal(await reopened.inputValue(),'6500*2','Quick Edit formula persists into catalog after page reload');
   await page.getByRole('dialog',{name:'Danh mục hạng mục con'}).getByRole('button',{name:'Hủy',exact:true}).click();
   console.log('PASS quick name + formula price atomic save, stable catalog ID, original catalog reflects edits');


   const roomGridUrl='http://127.0.0.1:4815/.catalog-ui-test/?room-grid=1';
   const openRoomGrid=async()=>{
     await page.goto(roomGridUrl);
     try {await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().press('Enter',{timeout:12000});}catch(e){console.error('ROOM BODY',await page.locator('body').innerText(),errors);throw e;}
     await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
     return page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   };
   const roomGrid=await openRoomGrid();
   const choice=roomGrid.locator('[data-column-key=childCatalogChoice]').first();
   await choice.locator('option:not([disabled])').filter({hasText:/^Khung mẫu mới$/}).waitFor({state:'attached'});
   await choice.dblclick();
   await choice.locator('select').selectOption({label:'Khung mẫu mới'});
   await roomGrid.getByRole('button',{name:/Lưu thay đổi/}).click();
   await page.waitForFunction(()=>sessionStorage.getItem('test-room'));
   const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-room')));
   const stage=saved.subItems[0];
   assert.ok(stage.childCatalogId);
   assert.equal(stage.id,'quick-stage');assert.equal(stage.workVolume,15);assert.equal(saved.quantityFormulaSettings['sub:quick-stage'].expression,'5*3');assert.equal(stage.name,'Khung mẫu');
   await openRoomGrid();
   await page.waitForFunction(id=>document.querySelector('[data-column-key=childCatalogChoice] select')?.value===id,stage.childCatalogId);
   assert.equal(await page.locator('[data-column-key=subItemName] input').first().inputValue(),'Khung mẫu mới');
   assert.equal((await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-room')).subItems[0])).name,'Khung mẫu');
   console.log('PASS actual Mặt bằng Quick Edit links selected catalog, reopens it, preserves quantity/formula/stage identity');
   const unitGrid=await openGrid();
   const unitRow=findRow(unitGrid,'Khung mẫu mới');
   const sourceId=await unitRow.locator('[data-column-key=name]').getAttribute('data-row-key');
   await setCell(unitRow,'unit','m');
   await saveGrid(unitGrid);
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-column-key=unit] input')].some(x=>x.value==='m'));
   assert.equal(await findRow(unitGrid,'Khung mẫu mới').locator('[data-column-key=name]').getAttribute('data-row-key'),sourceId);
   assert.match(await findRow(unitGrid,'Khung mẫu mới').locator('[data-column-key=price] input').inputValue(),/^13[., ]?000$/);
   await openRoomGrid();
   await page.waitForFunction(()=>document.querySelector('[data-column-key=subUnit] input')?.value==='m');
   const originalUnitRoom=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-room')));
   assert.equal(originalUnitRoom.subItems[0].volumeUnit,'m²');
   assert.equal(originalUnitRoom.subItems[0].workVolume,15);
   assert.equal(originalUnitRoom.quantityFormulaSettings['sub:quick-stage'].expression,'5*3');
   await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1');
   const unitDisplay=page.locator('[data-hnl-room-subitem-card=stage-r1] [data-hnl-room-catalog-unit]');
   await page.waitForFunction(()=>document.querySelector('[data-hnl-room-subitem-card=stage-r1] [data-hnl-room-catalog-unit]')?.textContent.trim()==='m');
   await page.screenshot({path:'.catalog-ui-output/UNIT-CORRECTION-ROOM.png'});
   await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1&offline-room=1');
   await page.waitForFunction(()=>document.querySelector('[data-hnl-room-subitem-card=stage-r1] [data-hnl-room-catalog-unit]')?.textContent.trim()==='m');
   // Flush the real previously verified IndexedDB snapshot before network loss.
   await page.waitForFunction(async()=>{
     const {getAsyncItem}=await import('/src/utils/asyncStorage.ts');
     const k='hnl_verified_child_display_v1:'+JSON.stringify(['owner','owner@hnl.test','p-catalog']);
     const snap=await getAsyncItem(k,null);return snap?.rows?.some(x=>x.name==='Khung mẫu mới'&&x.displayUnit==='m');
   });
   await ctx.setOffline(true);
   await page.getByText('Danh mục đã lưu offline · chỉ xem',{exact:false}).first().waitFor();
   assert.equal(await page.getByLabel('Chọn hạng mục con trong danh mục').first().isDisabled(),true);
   // Fixture reopens the same real modal while browser network is offline.
   await page.getByTitle('Đóng',{exact:true}).first().click();
   await page.locator('[data-hnl-fixture-open-room]').click();
   await page.getByText('Danh mục đã lưu offline · chỉ xem',{exact:false}).first().waitFor();
   await page.waitForFunction(()=>document.querySelector('[data-hnl-room-subitem-card=stage-r1] [data-hnl-room-catalog-unit]')?.textContent.trim()==='m');
   await page.screenshot({path:'.catalog-ui-output/OFFLINE-CHILD-REOPEN.png'});
   await ctx.setOffline(false);
   await page.waitForFunction(()=>document.querySelector('[data-hnl-room-catalog-choice]')?.disabled===false);
   console.log('PASS exact server-confirmed label cached offline across room close/reopen, selector locked offline, reconnect restores live selection.');

   await page.goto(quickUrl);await enterCatalog(page);
   const unitPanel=page.getByRole('dialog',{name:'Danh mục hạng mục con'});
   const visibleRow=unitPanel.getByRole('row').filter({hasText:'Khung mẫu mới'});
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-hnl-current-child]')].some(r=>r.textContent.includes('Khung mẫu mới')&&r.querySelectorAll('[role=cell]')[1]?.innerText.trim()==='m'));
   await visibleRow.getByRole('button',{name:'Sửa Khung mẫu mới'}).click();
   assert.equal(await unitPanel.getByLabel('ĐVT',{exact:true}).inputValue(),'m');
   await unitPanel.getByLabel('ĐVT',{exact:true}).fill('m²');
   await unitPanel.getByRole('button',{name:'Lưu',exact:true}).click();
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-hnl-current-child]')].some(r=>r.textContent.includes('Khung mẫu mới')&&r.querySelectorAll('[role=cell]')[1]?.innerText.trim()==='m²'));
   console.log('PASS actual Quick Grid unit correction and catalog reset; linked room display changed while original quantity/unit/formula and price remain.');

   await page.goto(roomGridUrl+'&empty=1');
   await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().press('Enter');
   await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
   const emptyGrid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   const emptyRow=emptyGrid.locator('tr:has(td[data-row-key^="quick-empty-room"])').first();
   const emptyChoice=emptyRow.locator('[data-column-key=childCatalogChoice]');
   await emptyChoice.locator('option').filter({hasText:'Ốp tấm đang dùng'}).waitFor({state:'attached'});
   await emptyChoice.dblclick();
   await emptyChoice.locator('select').selectOption({label:'Ốp tấm đang dùng'});
   assert.equal(await emptyRow.locator('[data-column-key=subUnit] input').inputValue(),'Bộ');
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('test-empty-room')),null);
   await emptyGrid.getByRole('button',{name:/Lưu thay đổi/}).click();
   await page.waitForFunction(()=>sessionStorage.getItem('test-empty-room'));
   const created=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-empty-room')).subItems[0]);
   assert.equal(created.name,'Ốp tấm đang dùng');assert.equal(created.volumeUnit,'Bộ');assert.equal(created.childCatalogId,undefined);
   assert.equal(created.workVolume,undefined);assert.equal(created.status,'Chưa làm');
   console.log('PASS Quick Edit legacy dropdown uses same room source, previews unit, creates only on existing Save and no implicit catalog ID.');

   
   let catalogId;
   for(const room of ['r1','r2']){
    await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room='+room);
    const picker=page.getByRole('combobox',{name:'Chọn hạng mục con trong danh mục'});
    await picker.selectOption({label:'Khung mẫu mới'});
    await page.locator('[data-hnl-room-catalog-unit]').filter({hasText:'m²'}).waitFor();
    await page.locator('form').first().evaluate(form=>form.requestSubmit());
    await page.waitForFunction(()=>!!document.body.dataset.saved);
    const stage=JSON.parse(await page.locator('body').getAttribute('data-saved')).subItems.find(s=>s.id==='stage-'+room);
    assert.equal(stage.id,'stage-'+room);
    assert.equal(stage.status,'Đang làm');
    assert.equal(stage.workVolume,15);
    assert(stage.childCatalogId);
    if(catalogId)assert.equal(stage.childCatalogId,catalogId);else catalogId=stage.childCatalogId;
   }
   console.log('PASS actual room editor submits same catalog ID in two rooms, retaining stable stage IDs, old label, quantity and progress');
   await page.goto(quickUrl);
   await enterCatalog(page);
   const catalogPanel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
   const oldChild=catalogPanel.getByRole('row').filter({hasText:'Giá cũ mẫu'});
   await oldChild.getByRole('button',{name:'Sửa Giá cũ mẫu'}).click();
   await catalogPanel.getByLabel('Tên',{exact:true}).fill('Giá mới mẫu');
   await catalogPanel.getByRole('button',{name:'Lưu',exact:true}).click();
   const registered=catalogPanel.locator('[data-hnl-current-child=catalog]').filter({hasText:'Giá mới mẫu'});
   await registered.getByText(/Chưa liên kết hết/).waitFor();
   assert.match(await registered.innerText(),/9[., ]?600/);
   assert.equal(await registered.locator('[data-hnl-child-progress-open]').getAttribute('data-hnl-child-progress-open'),registeredKey);
   await registered.getByText(/Căn chưa nối:\s*9[., ]?500/).waitFor();
   assert.equal(await oldChild.count(),0);
   console.log('PASS explicit registration shows one row and preserves legacy room price and unlinked state.');
   // Clear the catalog price on a renamed row backed by a legacy price:
   // null must not fall through to the old 9,600VND.
   await registered.getByRole('button',{name:'Sửa Giá mới mẫu'}).click();
   await catalogPanel.getByLabel('Đơn giá hiện hành (đ)').focus();
   assert.equal(await catalogPanel.getByLabel('Đơn giá hiện hành (đ)').inputValue(),'9600');
   await catalogPanel.getByLabel('Đơn giá hiện hành (đ)').fill('');
   await catalogPanel.getByRole('button',{name:'Lưu',exact:true}).click();
   await registered.getByText(/Ngừng áp giá/).waitFor();
   await registered.getByRole('button',{name:'Sửa Giá mới mẫu'}).click();
   await catalogPanel.getByLabel('Đơn giá hiện hành (đ)').fill('0');
   await catalogPanel.getByRole('button',{name:'Lưu',exact:true}).click();
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-hnl-current-child=catalog]')].some(row=>row.textContent.includes('Giá mới mẫu')&&/^0 đ(?:\s|$)/u.test(row.querySelectorAll('[role=cell]')[3].innerText.trim())));
   console.log('PASS explicit stopped catalog price does not revive legacy rate; 0 is distinct.');
   // Keep price-only legacy Quick Edit coverage independent from the pencil,
   // which now always registers the eligible row by user-approved design.
   const untouchedGrid=await openGrid(quickUrl+'&register-legacy=1');
   const untouched=findRow(untouchedGrid,'Hạng mục giữ tên');await untouched.waitFor();
   const oldLegacyKey=await untouched.locator('[data-column-key=name]').getAttribute('data-row-key');
   assert.ok(oldLegacyKey?.startsWith('legacy:'));
   await setCell(untouched,'price','9700');await saveGrid(untouchedGrid);
   await setCell(findRow(untouchedGrid,'Hạng mục giữ tên'),'price','9600');await saveGrid(untouchedGrid);
   assert.equal(await findRow(untouchedGrid,'Hạng mục giữ tên').locator('[data-column-key=name]').getAttribute('data-row-key'),oldLegacyKey);
   await page.goto(quickUrl+'&register-legacy=1');
   await enterCatalog(page);
   const samePanel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
   const same=samePanel.getByRole('row').filter({hasText:'Hạng mục giữ tên'});
   await same.getByRole('button',{name:'Sửa Hạng mục giữ tên'}).click();
   await samePanel.getByText('Lưu vào danh mục để dùng cho các căn khác.',{exact:true}).waitFor();
   assert.equal(await samePanel.getByLabel('Lưu vào danh mục để chọn ở các căn khác').count(),0);
   await samePanel.getByLabel('Đơn giá hiện hành (đ)').fill('6000*2');
   await samePanel.getByRole('button',{name:'Lưu',exact:true}).click();
   await samePanel.locator('[data-hnl-current-child=catalog]').filter({hasText:'Hạng mục giữ tên'}).getByText(/12[., ]?000/).waitFor();
   await samePanel.locator('[data-hnl-current-child=catalog]').filter({hasText:'Hạng mục giữ tên'}).getByText(/Căn chưa nối:\s*9[., ]?600/).waitFor();
   console.log('PASS register a legacy item under its identical original name via the existing pencil.');


   await page.goto(quickUrl+'&quick-child-edit=1');
   await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
   await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
   await page.locator('[data-hnl-pc-v32-window="quick-grid"]').getByRole('button',{name:'Hạng mục con',exact:true}).click();
   const legacyGrid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   const legacyCreate=findRow(legacyGrid,'Mẫu cũ bảng nhanh');await legacyCreate.waitFor();
   await setCell(legacyCreate,'name','Mẫu đổi tên bảng nhanh');
   await setCell(findRow(legacyGrid,'Mẫu đổi tên bảng nhanh'),'price','2000*3');await saveGrid(legacyGrid);
   const renamed=findRow(legacyGrid,'Mẫu đổi tên bảng nhanh');await renamed.waitFor();
   assert.match(await renamed.locator('[data-column-key=price] input').inputValue(),/^6[., ]?000$/);
   assert.ok(!(await renamed.locator('[data-column-key=name]').getAttribute('data-row-key')).startsWith('legacy:'));
   console.log('PASS legacy name and price atomically registered and saved; no stage rewrite.');
   await page.goto('http://127.0.0.1:4815/scripts/fixtures/child-catalog-qa/crew-catalog-final.html');
   await page.locator('[data-hnl-fixture-open-crew]').click();
   await page.locator('#crew-subtab-navigation button').last().click();
   await page.locator('[title="Bấm để xem chi tiết thống kê căn & defect"]').first().click();
   const footer=page.locator('[data-hnl-team-statistics-actions]');
   await footer.locator('[data-hnl-team-statistics-excel]').waitFor();
   assert.equal(await footer.getByText('Đơn giá thi công',{exact:true}).count(),0);
   await page.screenshot({path:'.catalog-ui-output/TEAM-FOOTER.png'});
   console.log('PASS actual Team statistics admin footer retains Excel without the retired rate button');


  } else {
   await panel.getByRole('row').filter({hasText:'Khung mẫu mới'}).getByText('m²',{exact:true}).waitFor();
   assert(!/(12[., ]?000|13[., ]?000|9[., ]?600)/.test(await panel.innerText()));
   assert.equal(await panel.getByRole('button',{name:'Thêm hạng mục con'}).count(),0);
   assert.equal(await panel.getByRole('button',{name:'Đơn giá cũ chưa chuyển danh mục'}).count(),0);
   await page.screenshot({path:'.catalog-ui-output/VIEWER-MOBILE.png'});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS actual Khối lượng catalog panel '+role+' '+width+'px, loopback Firestore');
  await ctx.close();
 }
}finally{await browser.close();}
