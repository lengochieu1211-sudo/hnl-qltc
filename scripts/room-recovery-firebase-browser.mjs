import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {google} from 'googleapis';
const live=process.env.RECOVERY_TEST_LIVE==='true';
const project=live?'hnl-qltc-dev':'demo-hnl-room-recovery';
const origin='http://127.0.0.1:4198',url=origin+'/scripts/fixtures/room-recovery-firebase/index.html';
const nonce=String(process.env.GITHUB_RUN_ID||Date.now())+'-'+Date.now().toString(36);
const pid='dev-room-recovery-'+nonce;
const report={project,pid,mode:live?'LIVE_DEV_CUSTOM_AUTH':'DISPOSABLE_EMULATOR_AUTH',checks:[],cleanup:[]};
const pass=(s)=>{report.checks.push(s);console.log('PASS ROOM RECOVERY '+s)};
const sa=live?JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8')):null;
if(live&&(sa.project_id!==project||process.env.VITE_FIREBASE_PROJECT_ID!==project||process.env.VITE_APP_ENV!=='DEV'))throw Error('Wrong DEV project');
const roles=['admin','editor','viewer'].map(role=>({role,uid:'dev-recovery-'+role+'-'+nonce,email:'dev-recovery-'+role+'-'+nonce+'@example.test'}));
const password='Synthetic-'+crypto.randomUUID()+'!';
function mint(id){if(!live)return '';const now=Math.floor(Date.now()/1000),b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),s=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:sa.client_email,sub:sa.client_email,aud:'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',iat:now,exp:now+3600,uid:id.uid,claims:{email:id.email,email_verified:true,hnlDevGolden:true}});return s+'.'+crypto.sign('RSA-SHA256',Buffer.from(s),sa.private_key).toString('base64url')}
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4198','--strictPort'],{stdio:'ignore',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:live?'false':'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1'}});
let browser;const contexts=[];
const call=(p,name,...args)=>p.evaluate(({name,args})=>window.fixture[name](...args),{name,args});
const until=async(fn,label)=>{for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100))}throw Error(label)};
try{
 await until(async()=>{try{return (await fetch(url)).ok}catch{return false}},'Vite not ready');
 browser=await chromium.launch();
 const pages=[];
 for(const id of roles){
  const ctx=await browser.newContext({viewport:id.role==='editor'?{width:393,height:852}:{width:1280,height:800},acceptDownloads:true});contexts.push(ctx);
  await ctx.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===origin)return route.continue();if(!live&&u.hostname==='127.0.0.1'&&['8080','9099'].includes(u.port))return route.continue();if(live&&['identitytoolkit.googleapis.com','securetoken.googleapis.com','firestore.googleapis.com'].includes(u.hostname)&&!u.href.includes('com-example-qlct-61329'))return route.continue();return route.abort();});
  const p=await ctx.newPage();await p.goto(url);await p.waitForFunction(()=>!!window.fixture);
  const uid=await call(p,'login',id.email,password,mint(id));if(live)assert.equal(uid,id.uid);id.actualUid=uid;
  await call(p,'ready',pid);pages.push(p);
 }
 const [a,b,v]=pages;const now=Date.now();
 await call(a,'seed',pid,...roles.map(x=>x.email),now);
 const initial=await call(b,'read',pid);assert.equal(initial.revision,1);assert.equal((await call(v,'read',pid)).id,'ROOM-1');pass('authenticated ADMIN/EDITOR/VIEWER isolated room read');
 // Successful offline queue; real SDK promises, not mocked.
 await call(b,'offline');assert.equal(await call(b,'enqueue',pid,{...initial,notes:'offline-ok',revision:2,updatedAt:now+1}),1);
 assert.equal((await call(b,'rows',pid)).length,1);
 assert.equal((await call(a,'read',pid)).revision,1);pass('offline intent persisted before actual server write');
 await call(b,'online');assert.deepEqual(await call(b,'settle'),['ACK']);
 await until(async()=>(await call(b,'rows',pid)).length===0,'ACK cleanup missing');
 const second=await call(a,'read',pid);assert.equal(second.notes,'offline-ok');assert.equal(second.revision,2);assert.equal(second.quantityFormulaSettings['main:id:A'].expression,'S*2');pass('reconnect ACK and cross-user exact room/formula readback');
 // Two clients same observed revision: online ADMIN wins, stale EDITOR rejected.
 await call(b,'offline');assert.equal(await call(b,'enqueue',pid,{...second,notes:'editor-stale-intent',revision:3,updatedAt:now+2}),1);
 assert.equal(await call(a,'enqueue',pid,{...second,notes:'admin-wins',revision:3,updatedAt:now+3}),1);assert.deepEqual(await call(a,'settle'),['ACK']);
 await call(b,'online');assert.deepEqual(await call(b,'settle'),['permission-denied']);
 const authoritative=await call(v,'read',pid);assert.equal(authoritative.notes,'admin-wins');assert.equal(authoritative.revision,3);
 assert.equal((await call(b,'rows',pid)).length,1);pass('two-account stale write rejected by actual Rules; Cloud unchanged and journal retained');
 // Reload the real browser and read preserved intent.
 await b.reload();await b.waitForFunction(()=>!!window.fixture);await call(b,'ready',pid);
 const rows=await call(b,'rows',pid);assert.equal(rows.length,1);assert.equal(JSON.parse(rows[0].payload).diffs.addedOrModified.rooms[0].notes,'editor-stale-intent');
 assert.equal((await call(b,'crossScope',pid,roles[0].actualUid)).length,0);
 assert.equal((await call(b,'crossScope',pid+'-other',roles[1].actualUid)).length,0);
 if(!live){
   const button=b.getByRole('button',{name:'Xuất bản phục hồi JSON'});await button.waitFor({state:'visible'});
   const [download]=await Promise.all([b.waitForEvent('download'),button.click()]);
   const payload=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
   assert.equal(payload.format,'HNL_ROOM_RECOVERY_EXPORT_V1');assert.equal(payload.uid,roles[1].actualUid);assert.equal(payload.projectId,pid);assert.equal(JSON.parse(payload.entries[0].payload).diffs.addedOrModified.rooms[0].notes,'editor-stale-intent');
   pass('actual recovery banner export JSON exact intent after reload');
 }else pass('live custom-auth journal readback after reload; Google-only app banner tested in emulator, not bypassed');
 assert.equal(await call(v,'enqueue',pid,{...authoritative,notes:'viewer-deny',revision:4,updatedAt:now+4}),1);assert.deepEqual(await call(v,'settle'),['permission-denied']);
 assert.equal((await call(a,'read',pid)).notes,'admin-wins');pass('VIEWER write denied by actual Rules; no Cloud overwrite');
 report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e?.message||e).slice(0,500);console.error(report.error);process.exitCode=1}
finally{
 for(const ctx of contexts)await ctx.close().catch(()=>{});
 await browser?.close().catch(()=>{});server.kill('SIGTERM');
 if(live){
  try{
   const client=await new google.auth.GoogleAuth({credentials:sa,scopes:['https://www.googleapis.com/auth/cloud-platform']}).getClient();const result=await client.getAccessToken();const headers={Authorization:'Bearer '+(typeof result==='string'?result:result.token)};
   for(const path of ['rooms/ROOM-1','members/'+roles[1].email,'members/'+roles[2].email,'']){
    const dest='https://firestore.googleapis.com/v1/projects/hnl-qltc-dev/databases/(default)/documents/projects/'+encodeURIComponent(pid)+(path?'/'+path.split('/').map(encodeURIComponent).join('/'):'');
    const res=await fetch(dest,{method:'DELETE',headers});if(![200,404].includes(res.status))throw Error('DEV cleanup HTTP '+res.status);report.cleanup.push({path,status:res.status});
   }
   for(const id of roles){const res=await fetch('https://identitytoolkit.googleapis.com/v1/projects/hnl-qltc-dev/accounts:delete',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({localId:id.uid})});if(!res.ok&&res.status!==404)throw Error('Auth cleanup HTTP '+res.status);report.cleanup.push({role:id.role,status:res.status});}
   pass('isolated DEV test records and Auth accounts removed');
  }catch(e){report.status='FAIL';report.cleanupError=String(e?.message||e);process.exitCode=1;}
 }
 fs.mkdirSync('runtime-evidence',{recursive:true});fs.writeFileSync('runtime-evidence/room-recovery-firebase.json',JSON.stringify(report,null,2));console.log('ROOM RECOVERY '+report.status+' '+report.checks.length+' checks');
}
