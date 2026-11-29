import assert from 'node:assert/strict';
import fs from 'node:fs'; import net from 'node:net'; import {spawn} from 'node:child_process'; import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let log='';for(const s of [server.stdout,server.stderr])s.on('data',d=>log+=String(d));
let browser;const results=[];fs.mkdirSync('runtime-evidence',{recursive:true});
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(origin+'/scripts/fixtures/warehouse-catalog/performance.html')).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}
 assert(ready,'Vite not ready: '+log.slice(-1500));browser=await chromium.launch({headless:true});
 for(const size of [{width:1280,height:800},{width:393,height:852}]){
  const label=size.width+'x'+size.height,context=await browser.newContext({viewport:size,locale:'vi-VN',isMobile:size.width<500,hasTouch:size.width<500});
  const blocked=[],errors=[];await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===origin||u.protocol==='data:'||u.protocol==='blob:')return route.continue();blocked.push(u.origin);return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/scripts/fixtures/warehouse-catalog/performance.html?count=50000',{waitUntil:'domcontentloaded'});
  const cards=page.locator('[data-hnl-warehouse-voucher-id]'),nav=page.locator('[data-hnl-warehouse-pagination="top"]');
  const readyCards=async()=>{await nav.waitFor({state:'visible',timeout:60000});await cards.nth(29).waitFor({state:'attached',timeout:60000});assert.equal(await cards.count(),30);assert.equal(await page.locator('[data-hnl-warehouse-pagination]').count(),1,'Only the top pagination is allowed');};
  let start=performance.now();await page.locator('[data-perf-open]').click();await readyCards();const firstMs=Math.round(performance.now()-start);
  assert.match(await nav.innerText(),/1–30 \/ 50000 phiếu/);
  const first=await cards.first().getAttribute('data-hnl-warehouse-voucher-id');
  await nav.locator('[data-hnl-warehouse-page-next]').click();await page.waitForFunction(()=>document.querySelector('[data-hnl-warehouse-pagination="top"] [data-hnl-warehouse-page]')?.textContent?.startsWith('2/'));
  assert.equal(await cards.count(),30);assert.equal(await page.locator('[data-hnl-warehouse-pagination]').count(),1,'Second page must not duplicate pagination');assert.notEqual(await cards.first().getAttribute('data-hnl-warehouse-voucher-id'),first);
  await nav.locator('[data-hnl-warehouse-page-size]').selectOption('100');await cards.nth(99).waitFor({state:'attached'});assert.equal(await cards.count(),100);assert.equal(await page.locator('[data-hnl-warehouse-pagination]').count(),1,'100-per-page must not duplicate pagination');
  await nav.locator('[data-hnl-warehouse-page-size]').selectOption('30');await readyCards();
  const search=page.locator('[data-hnl-warehouse-voucher-search] input');await search.fill('PERF-050000');await page.waitForFunction(()=>document.querySelectorAll('[data-hnl-warehouse-voucher-id]').length===1);
  assert.equal(await cards.first().getAttribute('data-hnl-warehouse-voucher-id'),'PERF-050000');
  await search.fill('');await readyCards();await page.locator('[data-perf-close]').click();await nav.waitFor({state:'detached'});
  start=performance.now();await page.locator('[data-perf-open]').click();await readyCards();const reopenMs=Math.round(performance.now()-start);
  await page.locator('[data-perf-sync]').click();await page.waitForFunction(()=>document.querySelector('[data-hnl-warehouse-voucher-id]')?.getAttribute('data-hnl-warehouse-voucher-id')==='PERF-NEW-SYNC');
  assert.match(await nav.innerText(),/50001 phiếu/);assert.equal(await cards.count(),30);
  assert.equal(await page.getByRole('button',{name:/^Xóa phiếu/}).count(),0,'VIEWER delete button exposed');
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[],'fixture attempted non-loopback request');
  const result={viewport:label,count:50000,firstMs,reopenMs,afterSync:50001,visibleCards:30,paginationBars:1,searchOldest:true,viewerReadOnly:true,externalRequests:blocked.length};
  results.push(result);console.log('WAREHOUSE BROWSER BENCHMARK '+JSON.stringify(result));
  await page.screenshot({path:'runtime-evidence/warehouse-perf-'+label+'.png'});await context.close();
 }
 console.log('WAREHOUSE BROWSER GOLDEN PASS');
}finally{fs.writeFileSync('runtime-evidence/warehouse-performance.json',JSON.stringify({head:process.env.GITHUB_SHA||'',results},null,2));await browser?.close();server.kill();}
