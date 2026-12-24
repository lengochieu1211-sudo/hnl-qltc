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
   const editName=page.locator('[data-hnl-volume-name-row]');
   const editAction=editName.getByRole('button',{name:'Hạng mục con',exact:true});
   for(const w of [width,...(mobile?[320]:[])]){
    await page.setViewportSize({width:w,height:850});
    const b=await editAction.boundingBox(), row=await editName.boundingBox(), label=await editName.locator('label').boundingBox();
    assert.ok(b&&row&&label&&Math.abs(b.x+b.width-row.x-row.width)<3&&b.x>=label.x+label.width-1,'Child action stays on name row, right aligned, with no label overlap');
    await sizes(editAction,11,12,'edit launcher');
    const launchStyle=await editAction.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopWidth}));
    assert.notEqual(launchStyle.bg,'rgba(0, 0, 0, 0)','Form launcher has subtle secondary background');
    assert.equal(launchStyle.border,'1px','Form launcher gets a thin border');
    const due=page.locator('[data-hnl-volume-due-date]'),price=page.locator('[data-hnl-volume-unit-price]');
    const dueCss=await due.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,padding:getComputedStyle(el).paddingLeft,border:getComputedStyle(el).borderLeftWidth}));
    assert.equal(dueCss.bg,'rgba(0, 0, 0, 0)','Date section has no isolated background');
    assert.equal(dueCss.padding,'0px');assert.equal(dueCss.border,'0px');
    const dateBox=await due.locator('input').boundingBox(),priceBox=await price.locator('input').boundingBox(),dueBox=await due.boundingBox();
    assert.ok(dateBox&&priceBox&&dueBox&&Math.abs(dateBox.x-dueBox.x)<=1&&Math.abs(dateBox.width-dueBox.width)<=1,'Date field fills its column');
    if(w>=1024)assert.ok(Math.abs(dateBox.y-priceBox.y)<=2&&Math.abs(dateBox.height-priceBox.height)<=1,'Date and unit price align on PC');
    const quickStyles=await due.locator('[data-hnl-volume-due-quick] button').evaluateAll(els=>els.map(el=>{const c=getComputedStyle(el);return [c.backgroundColor,c.color,c.borderColor,c.fontSize,c.height];}));
    assert.equal(quickStyles.length,4);assert.ok(quickStyles.every(s=>JSON.stringify(s)===JSON.stringify(quickStyles[0])),'All quick dates use matching style');
    await due.getByRole('button',{name:'+3 ngày',exact:true}).click();
    assert.ok(await due.locator('input').inputValue(),'Quick date changes the form draft');
    const afterPick=await due.locator('input').boundingBox(), afterPrice=await price.locator('input').boundingBox();
    if(w>=1024)assert.ok(Math.abs(afterPick.y-afterPrice.y)<=2&&Math.abs(afterPick.height-afterPrice.height)<=1,'Selected date must stay aligned');
    await due.getByRole('button',{name:'✕ Xóa hạn',exact:true}).click();
    assert.equal(await due.locator('input').inputValue(),'','Clear date works');
    const afterClear=await due.locator('input').boundingBox(), clearedPrice=await price.locator('input').boundingBox();
    if(w>=1024)assert.ok(Math.abs(afterClear.y-clearedPrice.y)<=2,'Cleared date must stay aligned');
    console.log('PASS compact form date and child launcher '+w+'px');
    await page.screenshot({path:'.catalog-ui-output/PARENT-EDIT-NAME-ACTION-'+w+'.png'});
   }
   await page.setViewportSize({width,height:850});
   await page.getByRole('button',{name:'✕',exact:true}).first().click();
   await card.getByRole('button',{name:'Xem chi tiết'}).click();
   assert.equal(await page.locator('[data-hnl-child-catalog-context=parent-detail]').count(),0,'Managers have no duplicate launcher in detail');
   console.log('PASS one existing row-action launcher separate from order controls '+width+'px '+JSON.stringify({entryPx,headPx,addPx}));
   await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1');
   const existing=page.locator('[data-hnl-room-subitem-card="stage-r1"]');
   const contact=existing.getByRole('button',{name:'Liên hệ',exact:true});
   await contact.waitFor();
   const nameSelect=existing.getByRole('combobox',{name:'Chọn hạng mục con trong danh mục'});
   await nameSelect.locator('option:not([disabled])').filter({hasText:/^Khung mẫu mới$/}).waitFor({state:'attached'});
   if(!mobile){
     const name=await nameSelect.boundingBox(), row=await existing.locator('[data-hnl-room-team-contact-row]').boundingBox(),btn=await contact.boundingBox(),team=await existing.locator('[data-hnl-room-team-contact-row] select').boundingBox();
     assert.ok(name&&row&&btn&&team);
     assert.ok(Math.abs(name.x-row.x)<=2&&Math.abs(name.x+name.width-row.x-row.width)<=2,'Complete contact row aligns with child selector');
     assert.ok(Math.abs(btn.height-team.height)<=2&&btn.width<=108&&btn.x>=team.x+team.width,'Old contact button is compact and aligns with team row');
   }
   await contact.click();await page.getByText('Liên hệ nhanh',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Đóng',exact:true}).last().click();
   await page.getByText('Liên hệ nhanh',{exact:true}).waitFor({state:'hidden'});
   console.log('PASS original contact menu opens and closes '+width+'px');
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
   else {
    const bounds=async(loc)=>{const b=await loc.boundingBox();assert.ok(b);return b;};
    const teamRow=await bounds(newStage.locator('[data-hnl-room-team-contact-row]'));
    const teamSelect=await bounds(newStage.locator('[data-hnl-room-team-contact-row] select'));
    const qtyInput=await bounds(newStage.locator('[data-hnl-subitem-editable-quantity] input'));
    const progress=await bounds(newStage.locator('[data-hnl-subitem-progress]'));
    const inspection=await bounds(newStage.locator('[data-hnl-subitem-inspection]'));
    const date=await bounds(newStage.locator('[data-hnl-subitem-target-date]'));
    const center=b=>b.y+b.height/2,near=(a,b,t=2)=>Math.abs(a-b)<=t;
    assert.ok(roomBox.width>=320&&near(roomBox.x,teamSelect.x)&&near(roomBox.x,qtyInput.x)&&near(roomBox.x+roomBox.width,teamRow.x+teamRow.width),'Desktop name, quantity and team field tracks align');
    assert.ok(qtyInput.width<=160,'Accepted design retains compact child quantity');
    assert.ok(near(center(roomBox),center(progress),3)&&near(center(qtyInput),center(inspection),3)&&near(center(teamSelect),center(date),3),'Three left/right rows align on PC');
   }
   console.log('PASS child selection width '+width+'px '+roomBox.width.toFixed(1)+'px; parent '+parentWidth.toFixed(1)+'px');
   console.log('PASS '+width+'px room catalog selector is '+roomPickerPx+'px.');
   if(!mobile){
    await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN');
    await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
    await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
    await page.locator('[data-hnl-pc-v32-window="quick-grid"]').getByRole('button',{name:'Hạng mục con',exact:true}).click();
    const price=page.locator('[data-column-key=price] input').first();await price.waitFor();
    await sizes(price,10,13,'price spreadsheet cell');
    await sizes(page.locator('[data-column-key=name] input').first(),10,13,'name spreadsheet cell');
    await page.screenshot({path:'.catalog-ui-output/QUICK-CHILD-EDIT-'+width+'.png'});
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
 // Verify the reported regression in the actual room editor, not only the button height.
 for(const width of [1024,1152,1280,1366,1440,1920]){
  const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:false,deviceScaleFactor:1});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage();
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1');
  const card=page.locator('[data-hnl-room-subitem-card="stage-r1"]');
  const contact=card.getByRole('button',{name:'Liên hệ',exact:true});
  await contact.waitFor();
  for(const fontSize of ['','12px','13px']){
   await contact.evaluate((el,size)=>{el.style.fontSize=size;},fontSize);
   const result=await contact.evaluate(el=>{
    const span=el.querySelector('span'),svg=el.querySelector('svg'),range=document.createRange();
    range.selectNodeContents(span);
    const rects=[...range.getClientRects()],button=el.getBoundingClientRect(),label=span.getBoundingClientRect(),icon=svg.getBoundingClientRect(),row=el.closest('[data-hnl-room-team-contact-row]').getBoundingClientRect();
    const team=el.closest('[data-hnl-room-team-contact-row]').querySelector('select').getBoundingClientRect();
    return {lines:rects.length,nowrap:getComputedStyle(span).whiteSpace,buttonWidth:button.width,iconWidth:icon.width,labelWithin:label.left>=button.left&&label.right<=button.right+1&&label.top>=button.top-1&&label.bottom<=button.bottom+1,rowWithin:button.right<=row.right+1,iconBefore:icon.right<=label.left+1,teamBefore:window.innerWidth<1280||team.right<=button.left+1};
   });
   assert.equal(result.lines,1,'Liên hệ must occupy exactly one text line '+width+' '+fontSize+' '+JSON.stringify(result));
   assert.ok(result.nowrap==='nowrap'&&result.labelWithin&&result.rowWithin&&result.iconBefore&&result.teamBefore&&result.iconWidth>=12,'Contact icon/label must fit without overlapping the team control '+width+' '+fontSize+' '+JSON.stringify(result));
  }
  await contact.evaluate(el=>{el.style.fontSize='';});
  if(width===1366||width===1440)await card.screenshot({path:'.catalog-ui-output/CONTACT-NOWRAP-'+width+'.png'});
  console.log('PASS actual room contact one line at '+width+'px; default/12/13px font sizes');
  await ctx.close();
 }
}finally{await browser.close();}
