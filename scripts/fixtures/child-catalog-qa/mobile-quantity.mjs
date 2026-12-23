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
