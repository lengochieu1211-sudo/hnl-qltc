import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port,url=origin+'/scripts/fixtures/room-unit-layout-dev/index.html',out='runtime-evidence/structure-quick-view';
mkdirSync(out,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser;const report=[];
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch();
 for(const [width,height,dark] of [[1366,768,false],[393,852,false],[1366,768,true],[393,852,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const profile=width+(dark?'-dark':'-light');
  const check=async(table,count,columns)=>{
   await table.waitFor({state:'visible'});
   const result=await table.evaluate(el=>({title:el.tHead.rows[0].cells[0].textContent,columns:el.tHead.rows[0].cells.length,nums:[...el.tBodies[0].rows].map(r=>Number(r.cells[0].textContent)),aligned:[...el.tBodies[0].rows,...(el.tFoot?[...el.tFoot.rows]:[])].every(r=>[...r.cells].reduce((n,c)=>n+c.colSpan,0)===el.tHead.rows[0].cells.length),sticky:getComputedStyle(el.tHead.rows[0].cells[0]).position}));
   assert.equal(result.title,'STT');assert.equal(result.columns,columns);assert.deepEqual(result.nums,Array.from({length:count},(_,i)=>i+1));assert(result.aligned);assert.equal(result.sticky,'sticky');
  };
  for(const grouped of [0,1]){
   await page.goto(url+'?mode=volume-stt&grouped='+grouped+'&dark='+(dark?1:0));
   await page.getByRole('button',{name:'Xem chi tiết',exact:true}).first().click();
   const table=page.locator('[data-hnl-volume-detail-table]');
   await assertDarkTheme(page,dark);await check(table,2,grouped?8:7);await assertHeaderTone(table,profile);if(dark)await assertDarkReadable(table.locator('thead th'),profile+' volume');
   assert.match(await table.locator('tfoot').innerText(),/65/);
   const names=()=>table.locator('tbody tr').evaluateAll((rows,grouped)=>rows.map(r=>r.cells[2+grouped].textContent.trim()),grouped);
   assert.deepEqual(await names(),['Phòng A','Phòng B']);
   if(width>=640)await page.getByTitle('Sắp xếp theo căn / phòng',{exact:true}).click();else await page.getByLabel('Chọn tiêu chí sắp xếp').filter({visible:true}).selectOption('room');
   await page.getByTitle('Đổi chiều sắp xếp',{exact:true}).filter({visible:true}).click();
   await check(table,2,grouped?8:7);assert.deepEqual(await names(),['Phòng B','Phòng A']);
   await page.getByPlaceholder('Tìm Căn / Phòng, tầng hoặc đội...').fill('Phòng B');await check(table,1,grouped?8:7);assert.match(await table.locator('tfoot').innerText(),/40/);
   await page.screenshot({path:out+'/stt-volume-'+profile+'-'+grouped+'.png'});
   await page.getByPlaceholder('Tìm Căn / Phòng, tầng hoặc đội...').fill('zz-no-match');assert.equal(await table.count(),0);
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  }
  await page.goto(url+'?mode=structure-view&grouped=0&role=VIEWER&dark='+(dark?1:0));
  await page.getByRole('button',{name:/Kế hoạch tiến độ tầng/}).click();
  const floorTable=page.locator('[data-hnl-floor-progress-table]');
  if(width>=768){await check(floorTable,6,4);await assertHeaderTone(floorTable,profile);assert(await floorTable.evaluate(el=>[...el.tBodies[0].rows].every(row=>getComputedStyle(row.cells[0]).backgroundColor===getComputedStyle(row).backgroundColor)),'STT row selection tone');if(dark)await assertDarkReadable(floorTable.locator('thead th'),profile+' floor');assert(await floorTable.locator('input[type=date]').evaluateAll(els=>els.every(el=>el.disabled)));}
  else{assert.equal(await floorTable.isVisible(),false);assert.equal(await page.locator('input[type=date]:visible').count()>=2,true);}
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  await page.screenshot({path:out+'/stt-floor-'+profile+'.png'});
  report.push({width,height,dark,volume:true,grouped:true,sort:true,filter:true,totals:true,floorProgress:true,viewer:true,writes:0});await ctx.close();
 }
 writeFileSync(out+'/operational-stt-report.json',JSON.stringify({status:'PASS',checks:report},null,2));console.log('PASS actual volume detail and floor progress STT, PC/mobile light/dark, sort/filter/totals, zero writes');
}finally{await browser?.close();server.kill('SIGTERM');}
