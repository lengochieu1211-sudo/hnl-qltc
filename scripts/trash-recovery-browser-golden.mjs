import assert from 'node:assert/strict';
import fs from 'node:fs';import net from 'node:net';import {spawn} from 'node:child_process';import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const url=`http://127.0.0.1:${port}/scripts/fixtures/trash-recovery/index.html`;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let log='';for(const stream of [server.stdout,server.stderr])stream.on('data',d=>log+=String(d));let browser;let checks=0;fs.mkdirSync('runtime-evidence',{recursive:true});
try {
 let running=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){running=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(running,log.slice(-2000));
 browser=await chromium.launch({headless:true});
 for(const size of [{width:1280,height:800},{width:393,height:852},{width:360,height:640},{width:320,height:640}]) {
  const label=`${size.width}x${size.height}`;const ctx=await browser.newContext({viewport:size,isMobile:size.width<500,hasTouch:size.width<500,locale:'vi-VN'});const page=await ctx.newPage();const errors=[];const keyWarnings=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/same key|duplicate key|unique.*key/i.test(m.text()))keyWarnings.push(m.text());});
  // Only fixture Vite server is reachable. No Cloud writes or production connection.
  await page.route('**/*',route=>route.request().url().startsWith(`http://127.0.0.1:${port}/`)?route.continue():route.abort());
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const sheet=page.locator('[data-hnl-settings-sheet="trash-recovery-card"]');const section=sheet.locator('[data-hnl-warehouse-deleted-recovery="true"]');const empty=section.locator('[data-hnl-warehouse-empty-recovery="true"]');
  const equipment=sheet.locator('[data-hnl-equipment-trash-common="true"]');
  const open=()=>page.locator('#trash-recovery-card summary').click();
  const close=()=>sheet.getByRole('button',{name:'Đóng Thùng rác'}).click();
  for(let i=0;i<6;i++){
   await open();await sheet.waitFor({state:'visible'});await empty.waitFor({state:'visible'});assert.equal(await sheet.count(),1,label+' sheet');assert.equal(await section.count(),1,label+' warehouse group');assert.equal(await equipment.count(),1,label+' equipment sibling');assert.equal(await empty.count(),1,label+' empty');assert.equal(await sheet.getByRole('button',{name:'Kiểm tra lại toàn bộ',exact:true}).count(),1);checks++;
   await close();await sheet.waitFor({state:'detached'});assert.equal(await page.locator('[data-hnl-warehouse-deleted-recovery="true"]').count(),0);checks++;
  }
  await open();await empty.waitFor({state:'visible'});
  await sheet.locator('[data-error]').click();await section.getByRole('alert').waitFor();assert.equal(await empty.count(),0);assert.equal(await section.getByRole('status').count(),0);assert.equal(await sheet.locator('[data-count]').innerText(),'unknown');checks++;
  await sheet.locator('[data-slow]').click();await section.getByRole('status').waitFor();assert.equal(await empty.count(),0);assert.equal(await sheet.locator('[data-count]').innerText(),'unknown');checks++;
  await sheet.locator('[data-switch]').click();await empty.waitFor();await page.waitForTimeout(1300);assert.equal(await empty.count(),1);assert.equal(await section.getByRole('button',{name:'Khôi phục'}).count(),0);checks++;
  // Return to a fresh A fixture; inject duplicate rows and verify one render.
  await page.reload({waitUntil:'domcontentloaded'});await open();await empty.waitFor();await sheet.locator('[data-rows]').click();await section.getByRole('button',{name:'Khôi phục'}).waitFor();assert.equal(await section.getByRole('button',{name:'Khôi phục'}).count(),1);assert.equal(await empty.count(),0);assert.equal(await sheet.locator('[data-count]').innerText(),'1');checks++;
  // Populated real components: text must retain full row width on narrow screens.
  await equipment.locator('[data-hnl-trash-row="equipment"]').last().waitFor();
  assert.equal(await equipment.locator('[data-hnl-trash-row="equipment"]').count(),3);
  const layouts = await sheet.locator('[data-hnl-trash-row]').evaluateAll(nodes => nodes.map(row=>{
    const info=row.querySelector('[data-hnl-trash-info]');const actions=row.querySelector('[data-hnl-trash-actions]');
    const a=info.getBoundingClientRect(),b=actions.getBoundingClientRect(),r=row.getBoundingClientRect();
    return {infoWidth:a.width,rowWidth:r.width,below:b.top>=a.bottom-1,side:b.left>=a.right-1,overflow:row.scrollWidth-row.clientWidth,infoOverflow:info.scrollWidth-info.clientWidth,buttons:[...actions.querySelectorAll('button')].map(el=>({height:el.getBoundingClientRect().height,width:el.getBoundingClientRect().width,overflow:el.scrollWidth-el.clientWidth}))};
  }));
  assert.equal(layouts.length,4,label+' populated groups');
  for(const x of layouts){assert(x.overflow<=1 && x.infoOverflow<=1,label+' no text overflow');assert(x.buttons.every(b=>b.height>=39 && b.width>=44 && b.overflow<=1),label+' usable actions');if(size.width<640){assert(x.below && x.infoWidth>=x.rowWidth-24,label+' full-width mobile text');}else{assert(x.side,label+' desktop horizontal');}}
  checks++;
  await equipment.locator('[data-hnl-trash-row="equipment"]').first().scrollIntoViewIfNeeded();
  await page.screenshot({path:`runtime-evidence/trash-recovery-populated-${label}.png`});
  await sheet.locator('[data-empty]').click();await empty.waitFor();assert.equal(await section.getByRole('status').count(),0);assert.equal(await sheet.locator('[data-count]').innerText(),'0');checks++;
  // A real sibling pair and frequent independent parent/state updates. Check
  // global DOM counts (including stale portal nodes), not only visible rows.
  await equipment.waitFor();
  await page.evaluate(()=>{
    const counts={warehouse:0,equipment:0};
    const sample=()=>{counts.warehouse=Math.max(counts.warehouse,document.querySelectorAll('[data-hnl-warehouse-deleted-recovery="true"]').length);counts.equipment=Math.max(counts.equipment,document.querySelectorAll('[data-hnl-equipment-trash-common="true"]').length);};
    sample();new MutationObserver(sample).observe(document.body,{childList:true,subtree:true});
    Object.assign(window,{__trashStressCounts:counts});
  });
  await sheet.locator('[data-stress]').click();
  await page.waitForFunction(()=>document.querySelector('[data-stress-done]')?.textContent==='done:100');
  assert.deepEqual(await page.evaluate(()=>window.__trashStressCounts),{warehouse:1,equipment:1},label+' no accumulated DOM');checks++;
  for(let i=0;i<3;i++){
    await sheet.locator('[data-admin]').click();await section.waitFor({state:'detached'});await equipment.waitFor({state:'detached'});
    await sheet.locator('[data-admin]').click();await empty.waitFor();await equipment.waitFor();assert.equal(await section.count(),1);assert.equal(await equipment.count(),1);checks++;
  }
  await sheet.locator('[data-online]').click();await section.getByRole('status').waitFor();assert.equal(await empty.count(),0);assert.equal(await equipment.count(),1);checks++;
  await sheet.locator('[data-online]').click();await empty.waitFor();assert.equal(await section.count(),1);assert.equal(await equipment.count(),1);assert.deepEqual(keyWarnings,[],label+' duplicate React keys');checks++;
  const overflow=await sheet.evaluate(el=>el.scrollWidth-el.clientWidth);assert(overflow<=1,label+' sheet horizontal overflow');assert.deepEqual(errors,[],label+' browser errors');checks++;
  await page.screenshot({path:`runtime-evidence/trash-recovery-${label}.png`});await ctx.close();
 }
 // Negative control: old sibling keys must be detected by React itself.
 const negative=await browser.newPage();const warnings=[];negative.on('console',m=>{if(/same key|duplicate key/i.test(m.text()))warnings.push(m.text());});
 await negative.route('**/*',route=>route.request().url().startsWith(`http://127.0.0.1:${port}/`)?route.continue():route.abort());
 await negative.goto(url+'?legacyKeys=1',{waitUntil:'domcontentloaded'});await negative.locator('#trash-recovery-card summary').click();
 for(let i=0;i<30 && warnings.length===0;i++) await new Promise(resolve=>setTimeout(resolve,100));
 assert(warnings.length>0,'old duplicate sibling keys must emit React warning');await negative.close();
 console.log(`PR583 TRASH RESPONSIVE PC/MOBILE BROWSER GOLDEN PASS ${checks}/${checks}; 4 viewports, 6 open/close cycles each, 100 parent updates each, populated equipment/voucher geometry, sibling keys, role and network, error/loading/stale/duplicate rows; synthetic only`);
}finally{await browser?.close();server.kill();}
