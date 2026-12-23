import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,ignoreDefaultArgs:['--hide-scrollbars'],...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 for(const [width,height,mode] of [[1280,720,'card'],[1024,600,'details'],[393,852,'list']]){
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<500,isMobile:width<500});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN&volume-scroll=1');
  await page.getByLabel('Kiểu hiển thị khối lượng').selectOption(mode);
  const entry=page.locator('[data-hnl-child-catalog-entry="SCROLL_45"]');
  await entry.waitFor();
  await entry.scrollIntoViewIfNeeded();
  await entry.click({trial:true});
  const measure=()=>entry.evaluate(el=>({y:window.scrollY,x:window.scrollX,rectTop:el.getBoundingClientRect().top,rectLeft:el.getBoundingClientRect().left,
   table:el.closest('[data-hnl-volume-catalog-scroll]')?.scrollLeft??0}));
  const before=await measure();assert(before.y>200,'scroll down before opening child catalog');
  await entry.click();
  const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con'});
  await panel.waitFor();
  await panel.getByText('Chưa có hạng mục con',{exact:false}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Đóng Danh mục hạng mục con');
  const open=await measure();
  for(const k of ['y','x','rectTop','rectLeft','table'])assert(Math.abs(open[k]-before[k])<=2,'opening preserved '+k+': '+JSON.stringify({before,open}));
  await page.screenshot({path:'.catalog-ui-output/CATALOG-SCROLL-OPEN-'+width+'-'+mode+'.png'});
  await panel.getByRole('button',{name:'Đóng Danh mục hạng mục con'}).click();await panel.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-hnl-child-catalog-entry')==='SCROLL_45');
  const closed=await measure();
  for(const k of ['y','x','rectTop','rectLeft','table'])assert(Math.abs(closed[k]-before[k])<=2,'closing preserved '+k+': '+JSON.stringify({before,closed}));
  await page.screenshot({path:'.catalog-ui-output/CATALOG-SCROLL-CLOSED-'+width+'-'+mode+'.png'});
  assert.deepEqual(errors,[]);console.log('PASS long main list open/close focus & scroll stable '+width+' '+mode,JSON.stringify({before,open,closed}));
  await ctx.close();
 }
}finally{await browser.close()}
