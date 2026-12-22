import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
const read=locator=>locator.evaluate(el=>{
 const s=getComputedStyle(el),r=el.getBoundingClientRect();
 return Object.fromEntries(['fontSize','fontWeight','borderRadius','backgroundColor','color','borderWidth','borderColor','paddingTop','paddingBottom','paddingLeft','paddingRight','minHeight','lineHeight','height','boxShadow'].map(key=>[key,s[key]]).concat([['x',r.x],['width',r.width]]));
});
const comparable=({x,width,...style})=>style;
try{
 for(const [width,theme] of [[1280,'light'],[393,'light'],[1280,'dark'],[393,'dark']]){
  const ctx=await browser.newContext({viewport:{width,height:850},hasTouch:width<500,isMobile:width<500});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage();
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN');
  // Measure end states deterministically instead of mid-transition hover colors.
  await page.addStyleTag({content:'*,*::before,*::after { transition-duration:0s !important; animation-duration:0s !important; }'});

  const lightBackground=await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);
  await page.locator('html').evaluate((el,theme)=>{el.dataset.hnlTheme=theme;},theme);
  if(theme==='dark')assert.notEqual(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),lightBackground,'Dark theme CSS must actually be applied');
  await page.getByRole('button',{name:'Thêm hạng mục · chọn cách thêm',exact:true}).first().click();
  await page.getByText('Tạo hạng mục mới',{exact:true}).first().click();
  const primary=await read(page.getByRole('button',{name:'Lưu & đóng',exact:true}));
  const secondary=await read(page.getByRole('button',{name:'Lưu & thêm tiếp',exact:true}));
  await page.getByRole('button',{name:'✕',exact:true}).click();
  const launcher=page.getByRole('button',{name:'Hạng mục con & đơn giá',exact:true});
  const launchStyle=await read(launcher);
  const inlineEdit=await read(page.getByRole('button',{name:'Sửa hạng mục khối lượng Mẫu nhóm khung'}));
  await launcher.click();
  const sheet=page.getByRole('dialog',{name:'Danh mục hạng mục con'});
  const addButton=sheet.getByRole('button',{name:'Thêm hạng mục con',exact:true});
  const legacyButton=sheet.getByRole('button',{name:'Đơn giá cũ chưa chuyển danh mục',exact:true});
  await addButton.click({trial:true});
  await page.mouse.move(0,0);
  await addButton.evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
  await sheet.getByRole('row').filter({hasText:'Giá cũ mẫu'}).getByText(/[0-9] đ/).first().waitFor();
  const addStyle=await read(addButton),legacyStyle=await read(legacyButton);
  const toolbarBits=({x,width,paddingLeft,paddingRight,minHeight,...style})=>style;
  assert.deepEqual(comparable(launchStyle),comparable(inlineEdit),'Catalog launcher is the existing transparent inline row action style');
  assert.equal(launchStyle.backgroundColor,'rgba(0, 0, 0, 0)');
  assert.equal(launchStyle.borderWidth,'0px');
  assert.deepEqual(toolbarBits(addStyle),toolbarBits(primary));
  assert.deepEqual(toolbarBits(legacyStyle),toolbarBits(secondary));
  for(const style of [launchStyle,addStyle,legacyStyle])assert.ok(style.x>=0&&style.x+style.width<=width+1);
  const listBox=await sheet.boundingBox();
  if(width===1280)assert.ok(listBox.height<490&&Math.abs(listBox.y+listBox.height/2-425)<1,'Short desktop list hugs content and is centered');
  else assert.ok(listBox.y<85&&listBox.height>700,'Mobile retains original bottom sheet');
  console.log('PASS content-fit catalog list '+width+'px '+theme+' '+listBox.height.toFixed(1)+'px');
  await page.screenshot({path:'.catalog-ui-output/CATALOG-COMMON-TOOLBAR-'+width+'-'+theme+'.png'});
  await addButton.click();
  const names=['Tên','ĐVT','Đơn giá hiện hành (đ)'];const boxes=[];
  for(const label of names)boxes.push(await sheet.getByLabel(label,{exact:true}).boundingBox());
  assert.ok(boxes.every(b=>b&&b.x>=0&&b.x+b.width<=width+1));
  if(width===1280){assert.ok(boxes[0].width>=280&&boxes[0].width<=400);assert.ok(boxes[1].width<boxes[0].width);assert.equal(boxes[0].y,boxes[1].y);assert.equal(boxes[0].y,boxes[2].y);}
  else {assert.ok(boxes[0].width>=width-70);assert.ok(boxes[0].y<boxes[1].y&&boxes[1].y<boxes[2].y);}
  const editBox=await sheet.boundingBox();
  if(width===1280)assert.ok(editBox.height>listBox.height&&editBox.height<580&&Math.abs(editBox.y+editBox.height/2-425)<1,'Desktop editor grows only to fit actual fields');
  else assert.equal(editBox.height,listBox.height);
  console.log('PASS content-fit catalog form '+width+'px '+theme+' '+editBox.height.toFixed(1)+'px');
  console.log('PASS compact catalog form '+width+'px '+theme+' [name, unit, rate] '+boxes.map(b=>b.width.toFixed(1)).join('/'));
  const save=await read(sheet.getByRole('button',{name:'Lưu',exact:true}));
  const cancel=await read(sheet.getByRole('button',{name:'Hủy',exact:true}));
  console.log(JSON.stringify({width,theme,primary,secondary,save,cancel}));
  await page.screenshot({path:'.catalog-ui-output/CATALOG-STANDARD-FORM-CTA-'+width+'-'+theme+'.png'});
  if(process.env.REQUIRE_FORM_PARITY==='true'){
   assert.deepEqual(comparable(save),comparable(primary),'Lưu must reuse the parent form CTA style');
   assert.deepEqual(comparable(cancel),comparable(secondary),'Hủy must reuse the parent form secondary style');
   assert.ok(cancel.x<save.x,'Form actions should be secondary then primary');
   assert.ok(cancel.x>=0&&save.x+save.width<=width+1,'Buttons must stay inside the viewport');
   if(width===1280){
    const scroller=sheet.locator('[data-hnl-settings-sheet-scrollbody="project-child-catalog"]');
    const size=await scroller.evaluate(el=>{
     const row=el.querySelector('[data-hnl-current-child]');
     if(!row)throw new Error('Seeded child is missing');
     row.parentElement.append(...Array.from({length:32},()=>row.cloneNode(true)));
     el.scrollTop=el.scrollHeight;
     return {height:el.clientHeight,content:el.scrollHeight,scrolled:el.scrollTop,overflow:getComputedStyle(el).overflowY};
    });
    assert.equal(size.overflow,'auto');assert.ok(size.content>size.height&&size.scrolled>0,'Many items are scrollable within the dialog');
    const tallBox=await sheet.boundingBox();
    assert.ok(tallBox.height<=802&&tallBox.y>=24,'Tall catalog stays inside viewport');
   }
  }
  await ctx.close();
 }
}finally{await browser.close();}
