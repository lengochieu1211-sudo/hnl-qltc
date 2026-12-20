import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4272';
const link=origin+'/scripts/fixtures/room-rank-isolated/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4272','--strictPort'],{stdio:'inherit'});
let browser;
try{
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(link)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250));}
 assert(ready);
 browser=await chromium.launch();
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const p=await ctx.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>{errors.push(d.message());return d.dismiss()});
  const group=(title)=>p.locator('[data-hnl-room-category-group="'+title+'"]');
  const titles=()=>p.locator('[data-hnl-room-category-group]').evaluateAll(all=>all.map(e=>e.dataset.hnlRoomCategoryGroup));
  const up=(title)=>group(title).locator('[aria-label="Sắp thứ tự hạng mục chính"] button[aria-label="Di chuyển lên"]');
  const save=()=>p.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();
  const done=()=>p.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).waitFor({state:'hidden'});
  const shownChildren=()=>group('Trần').locator('[data-hnl-room-subitem-card]').evaluateAll(all=>all.map(e=>e.dataset.hnlRoomSubitemCard));
  const data=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('room-order-fixture')));
  await p.goto(link); await group('Không có con').waitFor({timeout:30000});
  assert.deepEqual(await titles(),['Trần','Vách','Không có con']);
  await up('Không có con').click();await up('Không có con').click();await up('Vách').click();
  assert.deepEqual(await titles(),['Không có con','Vách','Trần']);
  await group('Trần').locator('[aria-label="Sắp thứ tự hạng mục con"] button[aria-label="Di chuyển lên"]').nth(1).click();
  assert.deepEqual(await shownChildren(),['S2','S1']);
  await save();await done();
  let saved=await data();
  assert.deepEqual(saved.categoryOrder,['id:C3','id:C2','id:C1']);
  assert.deepEqual(saved.subItems.map(i=>i.id),['S1','S2','S3']);
  assert.deepEqual(saved.childItemOrder,['S2','S1','S3']);
  assert.deepEqual([saved.frameStatus,saved.boardStatus,saved.targetFrameDate,saved.targetBoardDate],
    ['Chưa làm','Đã hoàn thành','2026-12-21','2026-12-22']);
  assert.deepEqual(saved.categoryVolumes,{Trần:25,Vách:12,'Không có con':9});
  assert.equal(saved.workCategoryId,'C1');
  await p.reload();await group('Không có con').waitFor();
  assert.deepEqual(await shownChildren(),['S2','S1']);
  assert.deepEqual(await titles(),['Không có con','Vách','Trần']);
  await save();await done();assert.equal(await p.locator('body').getAttribute('data-fixture-rank-sent'),'false');
  saved=await data();assert.deepEqual(saved.categoryOrder,['id:C3','id:C2','id:C1']);
  assert.deepEqual(saved.subItems.map(i=>i.id),['S1','S2','S3']);
  assert.deepEqual(saved.childItemOrder,['S2','S1','S3']);
  assert.deepEqual([saved.frameStatus,saved.boardStatus,saved.targetFrameDate,saved.targetBoardDate],
    ['Chưa làm','Đã hoàn thành','2026-12-21','2026-12-22']);
  assert.deepEqual(errors,[]);
  console.log('PASS '+width+'px mounted RoomHighlightModal: assigned empty group, group/child reorder, save and reload, original quantities and identity, ordinary save omits rank.');
  await ctx.close();
 }
}finally{await browser?.close();server.kill();}
