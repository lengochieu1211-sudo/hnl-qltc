import assert from 'node:assert/strict';
import fs from 'node:fs';import net from 'node:net';import {spawn} from 'node:child_process';import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let log='';for(const s of [server.stdout,server.stderr])s.on('data',d=>log+=String(d));
let browser;const results=[];fs.mkdirSync('runtime-evidence/warehouse-pagination',{recursive:true});
const url=origin+'/scripts/fixtures/warehouse-catalog/pagination.html';
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}
 assert(ready,'Vite not ready '+log.slice(-1500));browser=await chromium.launch({headless:true});
 for(const width of [320,360,393,1280]){
  const context=await browser.newContext({viewport:{width,height:852},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  const blocked=[],errors=[];await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===origin||u.protocol==='data:'||u.protocol==='blob:')return route.continue();blocked.push(u.origin);return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url,{waitUntil:'domcontentloaded'});
  const top=page.locator('[data-hnl-warehouse-pagination="top"]'),bottom=page.locator('[data-hnl-warehouse-pagination="bottom"]'),cards=page.locator('[data-hnl-warehouse-voucher-id]'),size=top.getByRole('combobox');
  await top.waitFor({state:'visible',timeout:60000});assert.equal(await cards.count(),30);assert.match(await top.innerText(),/1–30 \/ 59 phiếu/);
  assert.equal(await top.getByRole('button').count(),width<640?0:4,'mobile bottom-only; desktop keeps both bars');
  const topGeometry=await top.evaluate(el=>{const box=el.getBoundingClientRect(),rects=[...el.children].map(c=>c.getBoundingClientRect());return {centers:rects.map(r=>r.y+r.height/2),inside:rects.every(r=>r.left>=box.left-1&&r.right<=box.right+1)};});
  assert(Math.max(...topGeometry.centers)-Math.min(...topGeometry.centers)<=2&&topGeometry.inside,'top summary wraps/clips at '+width);
  const geometry=await bottom.locator('[data-hnl-warehouse-page-buttons]').evaluate(el=>{const box=el.getBoundingClientRect(),rects=[...el.children].map(c=>c.getBoundingClientRect());return {centers:rects.map(r=>r.y+r.height/2),inside:rects.every(r=>r.left>=box.left-1&&r.right<=box.right+1),width:el.clientWidth,scrollWidth:el.scrollWidth,buttonHeights:[...el.querySelectorAll('button')].map(c=>c.getBoundingClientRect().height),fontSizes:[...el.querySelectorAll('button')].map(c=>parseFloat(getComputedStyle(c).fontSize))};});
  assert(geometry.buttonHeights.every(h=>h>=36)&&geometry.fontSizes.every(f=>f>=12),'navigation buttons too small');
  assert(Math.max(...geometry.centers)-Math.min(...geometry.centers)<=2,'controls wrap at '+width);
  assert(geometry.inside,'controls clipped at '+width+' '+JSON.stringify(geometry));
  assert.equal(await bottom.count(),1);assert.equal(await bottom.getByRole('combobox').count(),0);
  const all=page.locator('[data-hnl-warehouse-select-filtered]');assert.equal((await all.innerText()).trim(),'Chọn cả 59 phiếu');await top.screenshot({path:'runtime-evidence/warehouse-pagination/top-'+width+'.png'});await bottom.screenshot({path:'runtime-evidence/warehouse-pagination/bottom-'+width+'.png'});
  await page.getByText('Chọn tất cả trên trang (30)',{exact:true}).click();assert.equal(await page.getByRole('button',{name:'Xóa đã chọn (30)'}).count(),1);
  await bottom.getByRole('button',{name:'Sau',exact:true}).click();assert.equal(await cards.count(),29);assert.match(await top.innerText(),/31–59 \/ 59 phiếu/);
  await all.click();assert.equal(await page.getByRole('button',{name:'Xóa đã chọn (59)'}).count(),1);
  await page.getByRole('button',{name:'Bỏ chọn',exact:true}).click();assert.equal(await page.getByRole('button',{name:/Xóa đã chọn/}).count(),0);
  await size.selectOption('50');assert.equal(await cards.count(),50);await bottom.getByRole('button',{name:'Cuối',exact:true}).click();assert.equal(await cards.count(),9);
  await size.selectOption('100');assert.equal(await cards.count(),59);assert.equal(await bottom.count(),0);
  await size.selectOption('30');const search=page.locator('[data-hnl-warehouse-voucher-search] input');await search.fill('Tấm nhóm A');
  await page.waitForFunction(()=>document.querySelectorAll('[data-hnl-warehouse-voucher-id]').length===19);assert.match(await top.innerText(),/1–19 \/ 19 phiếu/);assert.equal(await bottom.count(),0);assert.equal(await all.count(),0);
  await search.fill('PAGE-0059');await page.waitForFunction(()=>document.querySelectorAll('[data-hnl-warehouse-voucher-id]').length===1);
  assert.equal(await cards.first().getAttribute('data-hnl-warehouse-voucher-id'),'PAGE-0059');
  await search.fill('');await page.locator('[data-page-viewer]').click();assert.equal(await all.count(),0);assert.equal(await page.getByRole('button',{name:/^Xóa phiếu/}).count(),0);
  assert.equal(await page.locator('body').getAttribute('data-unexpected-write'),null);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  results.push({width,topGeometry,geometry,paging:'PASS',selection:'PASS',search:'PASS',viewer:'PASS',businessWrites:0});await context.close();
 }
 console.log('WAREHOUSE COMPACT PAGINATION GOLDEN PASS '+JSON.stringify(results));
}finally{fs.writeFileSync('runtime-evidence/warehouse-pagination/results.json',JSON.stringify({head:process.env.GITHUB_SHA||'',results},null,2));await browser?.close();server.kill();}
