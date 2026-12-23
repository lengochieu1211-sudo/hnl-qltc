import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
const sizes = async(locator,min,max,n)=>{
 const font=await locator.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
 assert.ok(font>=min&&font<=max,`${n}: expected ${min}–${max}px, saw ${font}`);
 return font;
};
try {
 for(const [width,role] of [[1280,'ADMIN'],[393,'ADMIN'],[393,'VIEWER']]){
  const mobile=width<500;
  const ctx=await browser.newContext({viewport:{width,height:850},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?layout=1&role='+role);
  const card=page.locator('[data-hnl-volume-catalog-row=PARENT]').first();
  const catalogTest='[data-hnl-child-catalog-entry]';
  assert.equal(await card.locator(catalogTest).count(),role==='ADMIN'?1:0,'One action per saved main item for managers only');
  const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
  if(role==='ADMIN'){
   const entry=card.locator('[data-hnl-volume-row-actions]').getByRole('button',{name:'Hạng mục con',exact:true});
   const entryPx=await sizes(entry,11,12,'launcher');
   const ordering=card.locator('[aria-label^="Sắp xếp thứ tự hạng mục"]');
   const orderBounds=await ordering.boundingBox(),entryBounds=await entry.boundingBox();
   assert.ok(orderBounds&&entryBounds&&((entryBounds.y>=orderBounds.y+orderBounds.height+4)||(entryBounds.x>=orderBounds.x+orderBounds.width+8)),'Reorder and catalog controls must be spatially separate');
   await page.screenshot({path:'.catalog-ui-output/PARENT-ACTIONS-'+width+'.png'});
   await card.screenshot({path:'.catalog-ui-output/PARENT-ACTION-CARD-'+width+'.png'});
   await entry.click();
   const headPx=await sizes(panel.getByRole('heading').first(),16,18,'existing shared sheet heading');
   const add=panel.getByRole('button',{name:'Thêm hạng mục con'});
   const addPx=await sizes(add,12,14,'add action');
   await add.click({trial:true});
   await panel.getByRole('row').filter({hasText:'Giá mới mẫu'}).getByText(/[0-9] đ/).first().waitFor();
   await page.screenshot({path:'.catalog-ui-output/CURRENT-CHILD-LIST-'+width+'.png'});
   await add.click();
   for(const name of ['Tên','ĐVT','Đơn giá hiện hành (đ)'])await sizes(panel.getByLabel(name,{exact:true}),12,14,name);
   const bounds=await panel.getByLabel('Đơn giá hiện hành (đ)').boundingBox();
   assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width+1,'Price field stays within viewport');
   await page.screenshot({path:'.catalog-ui-output/PARENT-CATALOG-'+width+'.png'});
   await panel.getByRole('button',{name:'Hủy',exact:true}).click();
   await panel.getByRole('button',{name:'Đóng Danh mục hạng mục con',exact:true}).click();
   await card.getByRole('button',{name:'Sửa hạng mục khối lượng Mẫu nhóm khung'}).click();
   await page.getByRole('heading',{name:'Sửa hạng mục khối lượng',exact:true}).waitFor();
   assert.equal(await page.locator('[data-hnl-child-catalog-context=parent-edit] [data-hnl-child-catalog-entry]').count(),1);
   await page.getByRole('button',{name:'✕',exact:true}).first().click();
   await card.getByRole('button',{name:'Xem chi tiết'}).click();
   assert.equal(await page.locator('[data-hnl-child-catalog-context=parent-detail]').count(),0,'Managers have no duplicate launcher in detail');
   console.log('PASS one existing row-action launcher separate from order controls '+width+'px '+JSON.stringify({entryPx,headPx,addPx}));
   await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1');
   const addStage=page.locator(mobile?'[data-hnl-room-add-subitem-mobile]':'[data-hnl-room-add-subitem-inline]').first();
   await addStage.click();
   const newStage=page.locator('[data-hnl-room-subitem-card]').last();
   const newId=await newStage.getAttribute('data-hnl-room-subitem-card');
   const picker=newStage.getByRole('combobox',{name:'Chọn hạng mục con trong danh mục'});
   await picker.locator('option').filter({hasText:'Ốp tấm đang dùng'}).waitFor({state:'attached'});
   await picker.selectOption({label:'Ốp tấm đang dùng'});
   await newStage.locator('[data-hnl-room-catalog-unit]').filter({hasText:'Bộ'}).waitFor();
   assert.equal(await newStage.locator('[data-hnl-sub-count-unit]').count(),0);
   assert.equal(await page.locator('body').getAttribute('data-saved'),null,'Choosing a legacy item must not save the room');
   await newStage.scrollIntoViewIfNeeded();
   await page.screenshot({path:'.catalog-ui-output/ROOM-AUTO-UNIT-'+width+'.png'});
   await newStage.screenshot({path:'.catalog-ui-output/ROOM-PICKED-CARD-'+width+'.png'});
   await page.locator('form').first().evaluate(form=>form.requestSubmit());
   await page.waitForFunction(()=>!!document.body.dataset.saved);
   const roomData=JSON.parse(await page.locator('body').getAttribute('data-saved'));
   const selected=roomData.subItems.find(s=>s.id===newId);
   assert.equal(selected.name,'Ốp tấm đang dùng');
   assert.equal(selected.volumeUnit,'Bộ');
   assert.equal(selected.childCatalogId,undefined);
   assert.equal(roomData.subItems[0].id,'stage-r1');
   assert.equal(roomData.subItems[0].workVolume,15);
   console.log('PASS '+width+'px current room suggestion + automatic matching unit, no implicit catalog ID or write');
   const styleOf=loc=>loc.evaluate(el=>{
    const css=getComputedStyle(el);
    return Object.fromEntries(['height','appearance','fontSize','fontWeight','lineHeight','paddingTop','paddingBottom','paddingLeft','paddingRight','borderRadius','borderWidth','borderColor','color','backgroundColor','boxShadow'].map(k=>[k,css[k]]));
   });
   const childStyle=await styleOf(picker),parentStyle=await styleOf(newStage.locator('xpath=ancestor::*[@data-hnl-room-category-group]').locator('[data-hnl-room-parent-category-choice]'));
   const teamStyle=await styleOf(newStage.locator('[data-hnl-room-team-contact-row] select'));
   assert.deepEqual(childStyle,teamStyle,'Child selector matches the existing team selector, not the main category');
   assert.ok(Number(childStyle.fontWeight)<Number(parentStyle.fontWeight),'Child selector remains subordinate to main category');
   const roomPickerPx=parseFloat(childStyle.fontSize);
   const roomBox=await picker.boundingBox();
   assert.ok(roomBox&&roomBox.x>=0&&roomBox.x+roomBox.width<=width+1,'Room chooser stays within viewport');
   const parentWidth=await newStage.locator('xpath=ancestor::*[@data-hnl-room-category-group]').locator('[data-hnl-room-parent-category-choice]').evaluate(el=>el.getBoundingClientRect().width);
   if(mobile)assert.ok(roomBox.width>=255,'Mobile stage choice stays comfortably wide');
   else assert.ok(roomBox.width>=320&&roomBox.width<=385,'Desktop stage choice no longer spans the entire form column: '+roomBox.width);
   console.log('PASS child selection width '+width+'px '+roomBox.width.toFixed(1)+'px; parent '+parentWidth.toFixed(1)+'px');
   console.log('PASS '+width+'px room catalog selector is '+roomPickerPx+'px.');
   if(!mobile){
    await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN');
    await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
    await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
    await page.getByRole('button',{name:'Đơn giá hạng mục con',exact:true}).click();
    const price=page.locator('[data-column-key=price] input').first();await price.waitFor();
    await sizes(price,10,13,'price spreadsheet cell');
    await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room-grid=1');
    await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().press('Enter');
    await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
    const floorPicker=page.locator('[data-column-key=childCatalogChoice] select').first();
    await floorPicker.waitFor();
    await page.screenshot({path:'.catalog-ui-output/ROOM-QUICK-GRID-'+width+'.png'});
    await sizes(floorPicker,10,13,'room spreadsheet chooser');
    console.log('PASS PC both Quick Edit additions use shared compact grid fonts.');
   }

  }else{
   await card.getByRole('button',{name:'Xem chi tiết'}).click();
   assert.equal(await page.locator(catalogTest).count(),1);
   await page.locator('[data-hnl-child-catalog-context=parent-detail]').getByRole('button',{name:'Hạng mục con',exact:true}).click();
   await panel.getByText(/Chỉ xem/).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Thêm hạng mục con'}).count(),0);
   assert.equal(await panel.getByText(/\d+\s*đ/).count(),0);
   console.log('PASS 393px Viewer only sees child metadata, never money/add');
  }
  assert.deepEqual(errors,[]);
  await ctx.close();
 }
}finally{await browser.close();}
