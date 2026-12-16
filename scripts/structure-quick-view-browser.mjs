import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port,url=origin+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=structure-view',out='runtime-evidence/structure-quick-view';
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
  const open=async()=>{await page.locator('[data-hnl-pc-v35-trigger="manage-structure"]').click();await page.locator('[data-hnl-structure-manager]').waitFor();};
  const profile=width+(dark?'-dark':'-light');
  await page.goto(url+'&dark='+(dark?'1':'0'));await open();await assertDarkTheme(page,dark);
  const modal=page.locator('[data-hnl-structure-manager]'),groups=modal.locator('[data-hnl-structure-group-card]'),floors=modal.locator('[data-hnl-managed-floor-card]');
  const groupView=modal.getByLabel('Kiểu hiển thị Khu/Khối'),floorView=modal.getByLabel('Kiểu hiển thị tầng');
  const baseline=await page.locator('body').getAttribute('data-fixture-structure');
  assert(baseline);assert.equal(await groups.count(),6);assert.equal(await floors.count(),7);
  if(dark)await assertDarkReadable(modal.locator('[data-hnl-quick-view-sort-toolbar] select'),profile+' structure view');
  assert.equal(await groupView.inputValue(),'large');assert.equal(await floorView.inputValue(),'large');
  await floors.first().getByRole('checkbox').check();
  const ids=async loc=>loc.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-structure-group-card')||el.getAttribute('data-hnl-managed-floor-card')));
  const beforeG=await ids(groups),beforeF=await ids(floors);
  for(const mode of ['medium','list','large']){
   await groupView.selectOption(mode);await floorView.selectOption(mode);
   assert.equal(await modal.locator('[data-hnl-structure-group-view]').getAttribute('data-hnl-structure-group-view'),mode);
   assert.equal(await modal.locator('[data-hnl-managed-floor-view]').getAttribute('data-hnl-managed-floor-view'),mode);
   assert.deepEqual(await ids(groups),beforeG);assert.deepEqual(await ids(floors),beforeF);
   assert.equal(await floors.first().getByRole('checkbox').isChecked(),true);
   assert.equal(await floors.first().locator('summary[title="Sửa tên / Nhân bản / Xóa"]').count(),1);
   assert.equal(await page.locator('body').getAttribute('data-fixture-structure'),baseline);
   const fit=await modal.evaluate(el=>Array.from(el.querySelectorAll('[data-hnl-quick-view-sort-toolbar],[data-hnl-managed-floor-card],[data-hnl-structure-group-card]')).every(row=>row.scrollWidth<=row.clientWidth+2));
   assert(fit,profile+': structure card or toolbar overflow');
   await page.screenshot({path:out+'/'+profile+'-'+mode+'.png'});
  }
  await groupView.selectOption('medium');await floorView.selectOption('list');
  await modal.getByRole('button',{name:'Thu gọn tất cả',exact:true}).click();assert.equal(await floors.count(),0);
  await modal.getByRole('button',{name:'Mở tất cả',exact:true}).click();assert.deepEqual(await ids(floors),beforeF);
  assert.equal(await floors.first().getByRole('checkbox').isChecked(),true);
  await modal.getByRole('button',{name:'Bỏ chọn',exact:true}).click();
  await groups.first().getByTitle('Sửa tên Khu/Khối').click();await groups.first().getByTitle('Hủy',{exact:true}).click();
  await floors.first().locator('summary').click();await floors.first().getByRole('button',{name:'Đổi tên',exact:true}).click();await floors.first().getByTitle('Hủy',{exact:true}).click();
  assert.equal(await page.locator('body').getAttribute('data-fixture-structure'),baseline);
  await page.reload();await open();assert.equal(await groupView.inputValue(),'medium');assert.equal(await floorView.inputValue(),'list');
  await page.goto(url+'&count=5');await open();
  assert.equal(await groupView.count(),0);assert.equal(await floorView.count(),0);
  assert.equal(await modal.locator('[data-hnl-structure-group-view]').getAttribute('data-hnl-structure-group-view'),'medium');
  assert.equal(await modal.locator('[data-hnl-managed-floor-view]').getAttribute('data-hnl-managed-floor-view'),'list');
  await page.goto(url+'&grouped=0');await open();assert.equal(await groupView.count(),0);assert.equal(await floorView.inputValue(),'list');assert.equal(await floors.count(),6);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  await page.goto(url+'&role=VIEWER');await page.waitForFunction(()=>!!document.body.dataset.fixtureStructure,{},{timeout:20000});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().waitFor({state:'visible',timeout:20000});
  assert.equal(await page.locator('[data-hnl-pc-v35-trigger="manage-structure"]').count(),0);
  assert.deepEqual(errors,[]);report.push({width,height,dark,modes:true,stableIdsAndSelection:true,threshold:true,localPreferences:true,collapse:true,renameCancel:true,ungrouped:true,viewerDenied:true,businessWrites:0});await ctx.close();
 }
 writeFileSync(out+'/report.json',JSON.stringify({status:'PASS',checks:report},null,2));console.log('PASS actual structure manager PC/mobile, threshold, local views, stable selection, permissions, zero business writes');
}finally{await browser?.close();server.kill('SIGTERM');}
