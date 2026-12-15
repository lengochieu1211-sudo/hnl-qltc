import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
const origin='http://127.0.0.1:4197',url=origin+'/scripts/fixtures/room-recovery-phase1/index.html';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4197','--strictPort'],{stdio:'inherit'});
let browser;
const evidence=[];
try{
 let ready=false;
 for(let i=0;i<100;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250));}
 assert(ready,'fixture not ready');
 browser=await chromium.launch();
 for(const [width,height] of [[1280,800],[393,852]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.request().url().startsWith(origin+'/')&&['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
  await page.goto(url);
  await page.waitForFunction(()=>!!window.recoveryFixture);
  const stage=await page.evaluate(async()=>{
   const f=window.recoveryFixture,scope={projectId:'SYNTHETIC-P',uid:'SYNTHETIC-U'};
   const data={diffs:{addedOrModified:{rooms:[{id:'R1',quantityFormulaSettings:{'main:id:A':{expression:'S*2',value:20}}}],inventory:[{id:'I1',quantity:2}]},deletedIds:{rooms:[{id:'R2',revision:3}]}}};
   let called=0;
   await f.queueRoomWriteWithRecovery(scope,data,()=>true,()=>{called++;return {queuedRecords:3,commitPromises:[Promise.resolve(),Promise.reject(Error('simulated server rejection'))]}});
   await new Promise(r=>setTimeout(r,40));
   const rows=await f.listRoomWriteRecovery(scope);
   if(rows.length!==1||called!==1)throw Error('reject evidence missing');
   if((await f.listRoomWriteRecovery({...scope,uid:'OTHER'})).length||(await f.listRoomWriteRecovery({...scope,projectId:'OTHER'})).length)throw Error('scope leak');
   if(!f.hasRoomRecoveryDiff(data.diffs)||!f.hasRoomRecoveryDiff({addedOrModified:{},deletedIds:{rooms:['R']}})||f.hasRoomRecoveryDiff({addedOrModified:{inventory:[{id:'I'}]},deletedIds:{}}))throw Error('room diff selection');
   let check=0;
   try{await f.queueRoomWriteWithRecovery(scope,{changedScope:true},()=>++check===1,()=>{called++;throw Error('must not enqueue after scope change')});throw Error('scope change accepted')}catch(e){if(!String(e.message).includes('Bản phục hồi đã lưu'))throw e}
   if(called!==1)throw Error('changed account enqueued');
   return {rejectEvidence:rows.length,scopeGuard:true};
  });
  assert.equal(stage.rejectEvidence,1);
  await page.reload();await page.waitForFunction(()=>!!window.recoveryFixture);
  const after=await page.evaluate(async()=>{
   const f=window.recoveryFixture,scope={projectId:'SYNTHETIC-P',uid:'SYNTHETIC-U'};
   const rows=await f.listRoomWriteRecovery(scope);
   if(rows.length!==2)throw Error('lost IndexedDB evidence after reload');
   const original=rows.find(row=>JSON.parse(row.payload).diffs);
   const saved=JSON.parse(original.payload).diffs;
   if(saved.addedOrModified.rooms[0].quantityFormulaSettings['main:id:A'].expression!=='S*2'||saved.deletedIds.rooms[0].id!=='R2')throw Error('formula/deletion lost');
   await f.queueRoomWriteWithRecovery(scope,{accepted:true},()=>true,()=>({queuedRecords:1,commitPromises:[Promise.resolve()]}));
   for(let i=0;i<80;i++){if((await f.listRoomWriteRecovery(scope)).length===2)break;await new Promise(r=>setTimeout(r,20));}
   const remaining=await f.listRoomWriteRecovery(scope);
   if(remaining.length!==2||remaining.some(row=>JSON.parse(row.payload).accepted))throw Error('ACK cleanup incorrect');
   return {reload:true,formula:true,deleteIntent:true,ackOnly:true,retained:remaining.length};
  });
  assert.deepEqual(errors,[]);
  evidence.push({width,height,...stage,...after});
  await context.close();
 }
 mkdirSync('room-recovery-evidence',{recursive:true});
 writeFileSync('room-recovery-evidence/result.json',JSON.stringify({checks:evidence,cloudWrites:0,fixtureOnly:true},null,2));
 console.log('PHASE1 actual Chromium IndexedDB reload, reject/partial ACK, scope guard and ACK-only cleanup PASS',JSON.stringify(evidence));
}finally{await browser?.close();server.kill('SIGTERM')}
