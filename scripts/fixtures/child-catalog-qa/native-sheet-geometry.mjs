import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';

// Reuse the actual CSS string injected by the already-installed DEV EXE,
// after all stylesheet imports have loaded. This detects the cascade
// conflict that plain browser testing does not exercise.
const nativeSource=fs.readFileSync('desktop-wrapper/DesktopWebShellForm.cs','utf8');
const start=nativeSource.indexOf("style.id='hnl-native-rail-toolbar-style'");
assert(start>=0);
const fragment=nativeSource.slice(start,nativeSource.indexOf('(document.head||html).appendChild(style);',start));
const injection=fragment.slice(fragment.indexOf('style.textContent='));
const css=[...injection.matchAll(/'([^']*)'/g)].map(x=>x[1]).join('');
assert(css.includes('[data-hnl-settings-sheet]{top:max(5dvh,var(--hnl-native-rail-top))!important}'), 'exact legacy native rule');
const browser=await chromium.launch({headless:true,ignoreDefaultArgs:['--hide-scrollbars'],...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
const dir='.catalog-ui-output';
const applyNative=async(page,inset)=> {
 await page.evaluate(inset=>{const h=document.documentElement;h.dataset.hnlNativeRailToolbar='true';h.style.setProperty('--hnl-native-rail-top',inset+'px');},inset);
 await page.addStyleTag({content:css});
};
async function check(sheet,height,inset,label,centered=true){
 await sheet.waitFor({state:'visible'});
 await sheet.getByRole('button',{name:/^Đóng /}).last().waitFor({state:'visible'});
 const metrics=await sheet.evaluate(el=>{
  const r=el.getBoundingClientRect(),h=el.querySelector('header').getBoundingClientRect(),x=el.querySelector('button[title="Đóng"]').getBoundingClientRect(),s=el.querySelector('[data-hnl-settings-sheet-scrollbody]');
  return {top:r.top,bottom:r.bottom,center:(r.top+r.bottom)/2,headerTop:h.top,headerBottom:h.bottom,xTop:x.top,xBottom:x.bottom,
   left:r.left,right:r.right,viewport:innerWidth,bodyH:s.clientHeight,bodySH:s.scrollHeight,computedTop:getComputedStyle(el).top,transform:getComputedStyle(el).transform};
 });
 assert(metrics.top>=inset-2,label+' sheet clipped: '+JSON.stringify(metrics));
 assert(metrics.bottom<=height+1,label+' bottom clipped: '+JSON.stringify(metrics));
 assert(metrics.xTop>=inset-2&&metrics.xBottom<=height+1,label+' X clipped: '+JSON.stringify(metrics));
 assert(metrics.headerTop>=inset-2&&metrics.headerBottom<=height+1,label+' header clipped');
 assert(metrics.left>=-1&&metrics.right<=metrics.viewport+1,label+' horizontally outside viewport');
 if(centered)assert(Math.abs(metrics.center-(height+inset)/2)<=2,label+' not centered in usable native viewport '+JSON.stringify(metrics));
 const body=sheet.locator('[data-hnl-settings-sheet-scrollbody]');
 const remaining=await body.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollHeight-el.clientHeight-el.scrollTop;});
 assert(remaining<=2,label+' last row unreachable '+remaining);
 await sheet.page().screenshot({path:dir+'/NATIVE-SHEET-'+label+'.png'});
 console.log('PASS native sheet '+label,JSON.stringify(metrics));
}
try{
 for(const [width,height,dpr,inset] of [[1359,695,1,32],[1087,556,1.25,26],[1024,540,1.5,22],[900,540,1.5,22]]){
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  if(width>=1024){
   await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?child-progress&role=ADMIN');
   await applyNative(page,inset);
   const entry=page.locator('[data-hnl-child-catalog-entry="PARENT"]');await entry.scrollIntoViewIfNeeded();
   await entry.click({trial:true});
   const initialY=await page.evaluate(()=>scrollY);
   await entry.click();
   const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con'});
   await panel.getByText('Giá cũ mẫu',{exact:true}).first().waitFor();
   await check(panel,height,inset,width+'-'+dpr+'-catalog');
   const row=panel.locator('[data-hnl-current-child]').filter({hasText:'Giá cũ mẫu'});
   await row.getByRole('button',{name:'Xem chi tiết',exact:true}).click();
   const detail=page.getByRole('dialog',{name:'Chi tiết khối lượng · Giá cũ mẫu'});
   await check(detail,height,inset,width+'-'+dpr+'-catalog-detail');
   await detail.getByRole('button',{name:'Quay lại Danh mục hạng mục con'}).click();
   await check(panel,height,inset,width+'-'+dpr+'-catalog-return');
   await panel.getByRole('button',{name:'Đóng Danh mục hạng mục con'}).click();
   await panel.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.getAttribute('data-hnl-child-catalog-entry')==='PARENT');
   assert(Math.abs((await page.evaluate(()=>scrollY))-initialY)<=2,'return maintains scroll');
  }
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?native-settings&role=ADMIN');
  await page.locator('[data-hnl-settings-sheet-trigger="formatting-settings-card"]').waitFor();
  await applyNative(page,inset);
  for(const key of ['formatting-settings-card','image-quality-card','native-standard-sheet']){
   const trigger=page.locator('[data-hnl-settings-sheet-trigger="'+key+'"]');
   await trigger.scrollIntoViewIfNeeded();await trigger.click({trial:true});const y=await page.evaluate(()=>scrollY);
   await trigger.click();const sheet=page.getByRole('dialog',{name:key,exact:true});
   await check(sheet,height,inset,width+'-'+dpr+'-'+key,key!=='native-standard-sheet');
   await sheet.getByRole('button',{name:'Đóng '+key}).click();await sheet.waitFor({state:'hidden'});
   await page.waitForFunction(key=>document.activeElement?.getAttribute('data-hnl-settings-sheet-trigger')===key,key);
   assert(Math.abs((await page.evaluate(()=>scrollY))-y)<=2,'settings close maintains scroll');
  }
  assert.deepEqual(errors,[]);
  await ctx.close();
 }
}finally{await browser.close();}
