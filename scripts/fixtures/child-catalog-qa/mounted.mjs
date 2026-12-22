import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {})});
try{
 for(const [width,role] of [[1280,'ADMIN'],[393,'VIEWER']]){
  const ctx=await browser.newContext({viewport:{width,height:850}});
  const page=await ctx.newPage(), errors=[];
  page.on('dialog',async d=>{console.error('DIALOG',d.message());await d.dismiss();});
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role='+role);
  await page.getByRole('button',{name:role==='ADMIN'?'Hạng mục con & đơn giá':'Hạng mục con',exact:true}).first().click({timeout:12000});
  const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
  if(role==='ADMIN'){
   await panel.getByRole('button',{name:'Thêm hạng mục con'}).click();
   await panel.getByLabel('Tên',{exact:true}).fill('Khung mẫu');
   await panel.getByLabel('ĐVT',{exact:true}).fill('m²');
   await panel.getByLabel('Đơn giá hiện hành (đ)').fill('6000*2');
   await panel.getByRole('button',{name:'Lưu danh mục'}).click();
   await panel.getByText(/Khung mẫu.*12[., ]?000/).waitFor();
   await panel.getByRole('button',{name:'Sửa Khung mẫu'}).click();
   await panel.getByLabel('Tên',{exact:true}).fill('Khung mẫu mới');
   await panel.getByRole('button',{name:'Lưu danh mục'}).click();
   await panel.getByText(/Khung mẫu mới.*12[., ]?000/).waitFor();
   await panel.getByRole('button',{name:'Đơn giá cũ chưa chuyển danh mục'}).click();
   const sheet=page.locator('[data-hnl-settings-sheet="project-team-rates"]');
   await sheet.getByText('Giá cũ mẫu',{exact:true}).waitFor();
   assert.equal(await sheet.getByText('Ngoài nhóm mẫu',{exact:true}).count(),0);
   assert.match(await sheet.innerText(),/9[., ]?500/);
   await page.screenshot({path:'.catalog-ui-output/LEGACY-DESKTOP.png'});
   console.log('PASS relocated Khối lượng legacy rate admin view, exact parent only');
   const quickUrl='http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN';
   const openGrid=async()=>{
    await page.goto(quickUrl);
    await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
    await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
    await page.getByRole('button',{name:'Đơn giá hạng mục con',exact:true}).click();
    return page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   };
   const rateGrid=await openGrid();
   const priceCell=rateGrid.locator('[data-column-key="price"]').first();
   await priceCell.waitFor();
   await priceCell.dblclick();
   await priceCell.locator('input').press('Control+a');
   await priceCell.locator('input').pressSequentially('6500*2');
   assert.equal(await priceCell.locator('input').inputValue(),'6500*2');
   await priceCell.locator('input').blur();
   console.log('BEFORE SAVE',await priceCell.locator('input').inputValue());
   await rateGrid.getByRole('button',{name:/Lưu thay đổi/}).click();
   await rateGrid.getByRole('button',{name:/Lưu thay đổi.*0/}).waitFor();
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-column-key=price] input')].some(x=>/^13[., ]?000$/.test(x.value)));
   await page.goto(quickUrl);
   await page.getByRole('button',{name:role==='ADMIN'?'Hạng mục con & đơn giá':'Hạng mục con',exact:true}).first().click();
   await page.getByRole('dialog',{name:'Danh mục hạng mục con'}).getByText(/Khung mẫu mới.*13[., ]?000/).waitFor();
   console.log('PASS existing Khối lượng Quick Edit price tab formula updates same catalog store');


   const roomGridUrl='http://127.0.0.1:4815/.catalog-ui-test/?room-grid=1';
   const openRoomGrid=async()=>{
     await page.goto(roomGridUrl);
     try {await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().press('Enter',{timeout:12000});}catch(e){console.error('ROOM BODY',await page.locator('body').innerText(),errors);throw e;}
     await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
     return page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   };
   const roomGrid=await openRoomGrid();
   const choice=roomGrid.locator('[data-column-key=childCatalogChoice]').first();
   await choice.locator('option').filter({hasText:'Khung mẫu mới · m²'}).waitFor({state:'attached'});
   await choice.dblclick();
   await choice.locator('select').selectOption({label:'Khung mẫu mới · m²'});
   await roomGrid.getByRole('button',{name:/Lưu thay đổi/}).click();
   await page.waitForFunction(()=>sessionStorage.getItem('test-room'));
   const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-room')));
   const stage=saved.subItems[0];
   assert.ok(stage.childCatalogId);
   assert.equal(stage.id,'quick-stage');assert.equal(stage.workVolume,15);assert.equal(saved.quantityFormulaSettings['sub:quick-stage'].expression,'5*3');assert.equal(stage.name,'Khung mẫu');
   await openRoomGrid();
   await page.waitForFunction(id=>document.querySelector('[data-column-key=childCatalogChoice] select')?.value===id,stage.childCatalogId);
   console.log('PASS actual Mặt bằng Quick Edit links selected catalog, reopens it, preserves quantity/formula/stage identity');
   
   let catalogId;
   for(const room of ['r1','r2']){
    await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room='+room);
    await page.getByRole('button',{name:'Chọn từ danh mục',exact:true}).click();
    const picker=page.getByRole('combobox',{name:'Chọn hạng mục con trong danh mục'});
    await picker.selectOption({label:'Khung mẫu mới · m²'});
    await page.getByText('Đã liên kết danh mục',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Tên hạng mục con',{exact:true}).inputValue(),'Khung mẫu');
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
   await panel.getByText(/Khung mẫu mới · m²/).waitFor();
   assert(!/12[., ]?000/.test(await panel.innerText()));
   assert.equal(await panel.getByRole('button',{name:'Thêm hạng mục con'}).count(),0);
   assert.equal(await panel.getByRole('button',{name:'Đơn giá cũ chưa chuyển danh mục'}).count(),0);
   await page.screenshot({path:'.catalog-ui-output/VIEWER-MOBILE.png'});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS actual Khối lượng catalog panel '+role+' '+width+'px, loopback Firestore');
  await ctx.close();
 }
}finally{await browser.close();}
