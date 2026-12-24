// Run actual room modal with a touch pointer, not merely a narrow desktop viewport.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 for(const [width,touch] of [[320,true],[360,true],[393,true],[430,true],[768,true],[1280,false]]){
  const ctx=await browser.newContext({viewport:{width,height:850},hasTouch:touch,isMobile:touch});
  const page=await ctx.newPage();
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?room=r1');
  const picker=page.getByRole('combobox',{name:'Chọn hạng mục con trong danh mục'});
  await picker.locator('option:not([disabled])').filter({hasText:/^Khung mẫu mới$/}).waitFor({state:'attached'});
  await picker.selectOption({label:'Khung mẫu mới'});
  const stage=picker.locator('xpath=ancestor::*[@data-hnl-room-subitem-card]');
  const hiddenLabel=await picker.evaluate(el=>{const l=el.labels?.[0],r=l?.getBoundingClientRect();return {text:l?.textContent?.trim(),position:l?getComputedStyle(l).position:null,width:r?.width,height:r?.height,margin:getComputedStyle(el).marginTop};});
  assert.equal(hiddenLabel.text,'Hạng mục con:','Accessible label remains associated');
  if(!touch&&width>=1280){
    assert.notEqual(hiddenLabel.position,'absolute','Wide PC label fills existing empty column, without adding a row');
    assert.ok(hiddenLabel.width>40&&hiddenLabel.height>8,'PC child label visible');
  }else{
    assert.equal(hiddenLabel.position,'absolute','Narrow/touch label does not occupy a visible row');
    assert.ok(hiddenLabel.width<=1&&hiddenLabel.height<=1,'Narrow/touch label remains visually hidden');
  }
  assert.equal(hiddenLabel.margin,'0px','No empty margin above dropdown');
  console.log('PASS responsive child selector label (visible only at wide PC grid) '+width+'px');
  const team=stage.locator('[data-hnl-room-team-contact-row] select');
  const contact=stage.getByRole('button',{name:'Liên hệ',exact:true});
  await contact.waitFor();
  const teamBounds=await team.boundingBox(),contactBounds=await contact.boundingBox(),cardBounds=await stage.boundingBox();
  assert.ok(teamBounds&&contactBounds&&cardBounds);
  assert.ok(Math.abs((teamBounds.y+teamBounds.height/2)-(contactBounds.y+contactBounds.height/2))<=2,'Team and original contact button align on the same row');
  assert.ok(contactBounds.x>=teamBounds.x+teamBounds.width-1&&contactBounds.x+contactBounds.width<=cardBounds.x+cardBounds.width+1,'Contact button and team control fit without clipping');
  await contact.click();await page.getByText('Liên hệ nhanh',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Đóng',exact:true}).last().click();
  await page.getByText('Liên hệ nhanh',{exact:true}).waitFor({state:'hidden'});
  const controlStyle=locator=>locator.evaluate(el=>{
   const c=getComputedStyle(el);
   return Object.fromEntries(['fontFamily','fontSize','fontWeight','lineHeight','height','appearance','borderRadius','borderWidth','borderColor','paddingTop','paddingBottom','paddingLeft','paddingRight','color','backgroundColor','backgroundImage','backgroundSize','backgroundPosition'].map(key=>[key,c[key]]));
  });
  assert.deepEqual(await controlStyle(picker),await controlStyle(team),'Same control styling as Đội thi công at '+width);
  console.log('PASS shared child/team select style '+width+'px '+JSON.stringify(await controlStyle(picker)));
  const calc=page.locator('[data-hnl-subitem-editable-quantity] > [data-hnl-catalog-unit-inline=true]').first();
  await calc.waitFor();
  assert.equal(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches),touch,'Expected actual touch/fine-pointer mode');
  const boxes=()=>calc.evaluate(el=>{
    const box=x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,font:getComputedStyle(x).fontSize};};
    const input=el.querySelector('input'),unit=el.querySelector('[data-hnl-room-catalog-unit=true]'),help=el.querySelector('.hnl-quantity-touch-help');
    return {input:box(input),unit:box(unit),help:box(help),overflow:el.scrollWidth>el.clientWidth+1};
  });
  const before=await boxes(),cy=r=>r.y+r.h/2;
  assert.ok(Math.abs(cy(before.input)-cy(before.unit))<=2,'Unit center aligns to field');
  assert.ok(before.input.x+before.input.w<=before.unit.x+1,'Unit follows input');
  assert.ok(!before.overflow,'No horizontal overflow');
  assert.ok(before.input.w>=50,'Usable quantity input even on narrow phone');
  const mainInput=page.locator('[data-hnl-main-quantity-row=true] [data-hnl-quantity-input-wrap=true] input').first();
  const mainBounds=await mainInput.boundingBox();
  assert.ok(mainBounds&&Math.abs(mainBounds.height-before.input.h)<=1,'Main and child quantity inputs have same height');
  assert.ok(Math.abs(mainBounds.height-(touch?26:30))<=1,'Main/child quantity height matches PROD at '+width+'px');
  const qtyLabel=stage.locator('[data-hnl-subitem-editable-quantity] > span:first-child').first();
  const qtyLabelBounds=await qtyLabel.boundingBox();
  assert.ok(qtyLabelBounds&&Math.abs(qtyLabelBounds.y+qtyLabelBounds.height/2-cy(before.input))<=2,'Child quantity label centered on control');
  assert.match(await page.locator('[data-hnl-room-delete-primary]').first().getAttribute('class'),/text-rose-500/);
  assert.match(await stage.getByTitle('Xóa hạng mục này',{exact:true}).getAttribute('class'),/text-rose-500/);
  if(!touch&&width>=1280){
    const nameBounds=await picker.boundingBox(),teamBounds=await team.boundingBox();
    assert.ok(nameBounds&&teamBounds&&Math.abs(nameBounds.x-before.input.x)<=2&&Math.abs(teamBounds.x-before.input.x)<=2,'Child name, quantity and team inputs vertically aligned');
    const label=await picker.evaluate(el=>{const l=el.labels[0],r=l.getBoundingClientRect(),c=getComputedStyle(l);return {x:r.x,y:r.y,width:r.width,height:r.height,font:c.fontSize};});
    assert.ok(label.x+label.width<=nameBounds.x+1&&Math.abs(cy({y:label.y,h:label.height})-(nameBounds.y+nameBounds.height/2))<=2,'PC name label stays in the blank left column');
    assert.ok(Math.abs(label.x-qtyLabelBounds.x)<=2,'PC child label aligns with quantity label');
  }
  console.log('PASS same main/child input height, aligned labels and red trash '+width+'px '+JSON.stringify({main:mainBounds.height,child:before.input.h}));
  if(touch){
   assert.ok(before.help.w>0&&Math.abs(cy(before.input)-cy(before.help))<=2,'Help remains on first row');
   assert.ok(before.unit.x+before.unit.w<=before.help.x+1,'Help follows unit');
   await calc.locator('.hnl-quantity-touch-help').click();
   await calc.getByRole('note').filter({hasText:'Diện tích'}).waitFor();
   const after=await boxes();
   assert.ok(Math.abs(before.input.y-after.input.y)<=1&&Math.abs(before.input.w-after.input.w)<=1,'Help does not shift the input');
  }else assert.equal(before.help.w,0);
  assert.equal(before.input.font,touch?'12px':'11px');
  await page.screenshot({path:'.catalog-ui-output/QUANTITY-'+width+'.png'});
  console.log('PASS actual room quantity input/ĐVT/help alignment '+width+'px '+JSON.stringify(before));
  await ctx.close();
 }
}finally{await browser.close();}
