import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 for(const [width,height] of [[1280,850],[393,852],[320,800]]){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{errors.push(d.message());d.dismiss();});
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?empty-link-disclosure=1');
  const section=page.locator('[data-hnl-empty-category-links]');
  const summary=section.locator('summary');
  const icon=summary.locator('svg.hnl-disclosure-chevron');
  const detach=section.getByRole('button',{name:'Gỡ khỏi phòng'});
  await summary.waitFor();
  assert.equal(await icon.count(),1);assert.equal(await icon.getAttribute('aria-hidden'),'true');
  assert.ok(!(await section.evaluate(el=>el.open)));assert.ok(!(await detach.isVisible()));
  assert.equal(await summary.evaluate(el=>getComputedStyle(el).listStyleType),'none');
  const position=()=>summary.evaluate(el=>{const b=el.getBoundingClientRect(),i=el.querySelector('svg').getBoundingClientRect(),t=el.querySelector('span').getBoundingClientRect();return {right:b.right,iconRight:i.right,textRight:t.right,iconLeft:i.left,rotate:getComputedStyle(el.querySelector('svg')).rotate,transform:getComputedStyle(el.querySelector('svg')).transform};});
  const closed=await position();assert.ok(closed.iconRight<=closed.right+1&&closed.textRight<=closed.iconLeft+1);
  await summary.click();await detach.waitFor({state:'visible'});
  await page.waitForFunction(()=>{const icon=document.querySelector('[data-hnl-empty-category-links] svg.hnl-disclosure-chevron');const cs=getComputedStyle(icon);return cs.rotate==='180deg'||cs.transform.startsWith('matrix(-1, 0, 0, -1')});
  assert.ok(await section.evaluate(el=>el.open));
  await page.screenshot({path:'.catalog-ui-output/EMPTY-LINK-DISCLOSURE-'+width+'.png'});
  await summary.focus();await summary.press('Enter');await detach.waitFor({state:'hidden'});
  assert.ok(!(await section.evaluate(el=>el.open)));
  assert.deepEqual(errors,[]);console.log('PASS empty room link common chevron, no native marker, right alignment, click/keyboard toggle '+width);
  await ctx.close();
 }
}finally{await browser.close();}
