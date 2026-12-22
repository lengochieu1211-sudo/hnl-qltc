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
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role='+role);
  const card=page.locator('[data-hnl-volume-catalog-row=PARENT]').first();
  const entry=card.getByRole('button',{name:role==='ADMIN'?'Hạng mục con & đơn giá':'Hạng mục con',exact:true});
  const title=card.getByText('Mẫu nhóm khung',{exact:true}).first();
  await entry.waitFor();
  const linkBox=await entry.boundingBox(),titleBox=await title.boundingBox();
  assert.ok(linkBox&&titleBox&&Math.abs(linkBox.y-titleBox.y)<54,'Launcher must sit near the saved item title');
  const entryPx=await sizes(entry,11,13,'launcher');
  assert.match(await entry.innerText(),role==='ADMIN'?/Hạng mục con & đơn giá/:/^Hạng mục con$/);
  const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
  if(role==='ADMIN'){
   await card.getByRole('button',{name:'Sửa hạng mục khối lượng Mẫu nhóm khung'}).click();
   const draft=page.getByPlaceholder('Ví dụ: Trần thạch cao khung chìm');
   await draft.fill('Tên nháp không tự lưu');
   const edit=page.locator('[data-hnl-child-catalog-context=parent-edit]');
   await page.screenshot({path:'.catalog-ui-output/PARENT-EDITOR-'+width+'.png'});
   await edit.getByRole('button',{name:role==='ADMIN'?'Hạng mục con & đơn giá':'Hạng mục con',exact:true}).click();
   await panel.getByText('Mẫu nhóm khung',{exact:true}).waitFor();
   const headPx=await sizes(panel.getByRole('heading').first(),16,18,'existing shared sheet heading');
   const add=panel.getByRole('button',{name:'Thêm hạng mục con'});
   const addPx=await sizes(add,12,14,'add action');
   await add.click();
   for(const name of ['Tên','ĐVT','Đơn giá hiện hành (đ)'])await sizes(panel.getByLabel(name,{exact:true}),12,14,name);
   const bounds=await panel.getByLabel('Đơn giá hiện hành (đ)').boundingBox();
   assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width+1,'Price field stays within viewport');
   await page.screenshot({path:'.catalog-ui-output/PARENT-CATALOG-'+width+'.png'});
   await panel.getByRole('button',{name:'Hủy sửa danh mục',exact:true}).click();
   await panel.getByRole('button',{name:'Đóng Danh mục hạng mục con',exact:true}).click();
   await page.getByRole('heading',{name:'Sửa hạng mục khối lượng',exact:true}).waitFor();
   assert.equal(await draft.inputValue(),'Tên nháp không tự lưu');
   await page.getByRole('button',{name:'✕',exact:true}).first().click();
   await card.getByRole('button',{name:'Xem chi tiết'}).click();
   await page.locator('[data-hnl-child-catalog-context=parent-detail]').getByRole('button',{name:role==='ADMIN'?'Hạng mục con & đơn giá':'Hạng mục con',exact:true}).click();
   await panel.getByText('Mẫu nhóm khung',{exact:true}).waitFor();
   console.log('PASS visible card/edit/detail controls and typography '+width+'px '+JSON.stringify({entryPx,headPx,addPx}));
   await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1');
   await page.getByRole('button',{name:'Chọn từ danh mục',exact:true}).click();
   const picker=page.getByRole('combobox',{name:'Chọn hạng mục con trong danh mục'});
   await picker.waitFor();
   const roomPickerPx=await sizes(picker,11,mobile?13:11,'room catalog chooser');
   const roomBox=await picker.boundingBox();
   assert.ok(roomBox&&roomBox.x>=0&&roomBox.x+roomBox.width<=width+1,'Room chooser stays within viewport');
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
    await sizes(floorPicker,10,13,'room spreadsheet chooser');
    console.log('PASS PC both Quick Edit additions use shared compact grid fonts.');
   }

  }else{
   await entry.click();
   await panel.getByText(/Chỉ xem/).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Thêm hạng mục con'}).count(),0);
   assert.equal(await panel.getByText(/\d+\s*đ/).count(),0);
   console.log('PASS 393px Viewer only sees child metadata, never money/add');
  }
  assert.deepEqual(errors,[]);
  await ctx.close();
 }
}finally{await browser.close();}
