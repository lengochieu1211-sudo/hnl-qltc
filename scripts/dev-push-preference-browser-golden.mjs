import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const project='demo-hnl-qltc-dev',web='http://127.0.0.1:4179',root='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
assert.equal(process.env.VITE_APP_ENV,'DEV');assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');assert.equal(process.env.DEV_AUTO_TEST_ENV,'isolated-emulator');
const env={...process.env,VITE_APP_ENV:'DEV',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1',VITE_RUNTIME_BACKEND:'firebase-only'};
for(const k of Object.keys(env))if(/^VITE_(FIREBASE_API_KEY|FIREBASE_AUTH_DOMAIN|FIREBASE_APP_ID|R2_GATEWAY_URL|HNL_AI_GATEWAY_URL|HNL_PUSH_.*)$/.test(k))delete env[k];
const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
const encode=v=>typeof v==='string'?{stringValue:v}:Number.isInteger(v)?{integerValue:String(v)}:{booleanValue:v};
async function seed(pid,uid,email){const data={id:pid,name:'QA Push '+pid,ownerUid:uid,ownerEmail:email,createdAt:Date.now(),updatedAt:Date.now(),schemaVersion:3,dataSchemaVersion:6};let r=await fetch(root+'/projects/'+pid,{method:'PATCH',headers,body:JSON.stringify({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))})});assert(r.ok,'Isolated project fixture failed');}
const dir='runtime-evidence/dev-push-preference';fs.mkdirSync(dir,{recursive:true});let server,browser;
const tests=[];function pass(name){console.log('PASS '+name);tests.push(name);}
try{
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4179','--strictPort'],{env,stdio:'ignore'});
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(web)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch({headless:true});
 for(const width of [1440,393]){
  const ctx=await browser.newContext({viewport:{width,height:850},locale:'vi-VN'});
  const forbidden=[];await ctx.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;if(['localhost','127.0.0.1'].includes(h))return r.continue();forbidden.push(h);return r.abort();}catch{return r.abort();}});
  // Never grant notification permission or create a token during a configuration-only test.
  await ctx.addInitScript(()=>{window.__pushPermissionCalls=0;if(window.Notification)Notification.requestPermission=()=>{window.__pushPermissionCalls++;return Promise.resolve('denied');}});
  const page=await ctx.newPage();page.on('dialog',d=>d.accept());
  await page.goto(web);await page.locator('[data-hnl-dev-test-role="ADMIN"]').click({timeout:60000});
  await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
  const user=await page.evaluate(async()=>{const {auth}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,p:auth.app.options.projectId}});
  assert.equal(user.p,project);assert(user.uid);
  let pid='qa-push-'+width,other=pid+'-other';await seed(pid,user.uid,user.email);await seed(other,user.uid,user.email);
  async function switchTo(id){await page.evaluate(p=>{sessionStorage.setItem('active_project_id',p);localStorage.setItem('active_project_id',p)},id);await page.reload();await page.waitForFunction(p=>sessionStorage.getItem('active_project_id')===p,id,{timeout:60000});}
  async function openCard(){
    const config=page.locator('[data-hnl-nav-tab="config"]:visible'),more=page.locator('[data-hnl-nav-tab="more"]:visible');
    await config.or(more).first().waitFor({timeout:60000});if(!await config.count())await more.click();
    await config.click({timeout:60000});
    await page.locator('[data-hnl-settings-sheet-trigger="system-push-preferences"]:visible').click({timeout:60000});
    const panel=page.locator('[data-hnl-push-preferences]:visible');await panel.waitFor({timeout:60000});return panel;
  }
  await switchTo(pid);
  // Emulator must never resolve or navigate a system click even with a valid opaque ID.
  await page.goto(web+'/?hnlPushEvent='+'a'.repeat(64));
  await page.locator('[data-hnl-nav-tab]:visible').first().waitFor({timeout:60000});
  assert.equal(await page.locator('[data-hnl-push-event-opener]').count(),0);
  const branch=await page.evaluate(async()=>{
    const {parsePushTarget,consumePushEvent}=await import('/src/lib/pushEventRoute.ts');
    return {route:parsePushTarget({ok:true,group:'warehouse_in',collection:'inventory',projectId:'qa',recordId:'r'}),rejected:parsePushTarget({ok:true,group:'defect',collection:'inventory',projectId:'qa',recordId:'r'}),malformed:consumePushEvent(new URL(location.origin+'/?hnlPushEvent=javascript%3Aalert'))};
  });
  assert.deepEqual(branch,{route:{projectId:'qa',tab:'warehouse'},rejected:null,malformed:{eventId:null,cleaned:'/'}});
  pass(width+' system click emulator fail-closed and actual browser route mapping');
  // Exercise the real browser IndexedDB transaction used by the service worker.
  const grants=await page.evaluate(async()=>{
    const {setPushIdentity,setPushGrant}=await import('/src/lib/pushDeviceGrants.ts');
    const keyA='a'.repeat(64),keyB='b'.repeat(64);
    const read=key=>new Promise((resolve,reject)=>{const r=indexedDB.open('hnl-push-grants-v1',1);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('grants','readonly'),g=tx.objectStore('grants').get(key);tx.oncomplete=()=>{db.close();resolve(g.result??null);};tx.onabort=()=>{db.close();reject(tx.error);};};});
    await setPushIdentity('fixture-A');
    await setPushGrant(keyA,'fixture-A',['crew']);
    await setPushGrant(keyB,'fixture-A',['warehouse_in']);
    await setPushIdentity('fixture-A'); // duplicate auth observer must not discard active grants.
    const sameUser=(await read(keyA))?.groups?.[0]==='crew';
    await setPushGrant(keyA,'fixture-A',[]);
    const localOff=(await read(keyA))===null&&(await read(keyB))?.groups?.[0]==='warehouse_in';
    await setPushIdentity('fixture-B');
    const switched=(await read(keyB))===null;
    let staleBlocked=false;try{await setPushGrant(keyA,'fixture-A',['crew']);}catch{staleBlocked=true;}
    let staleIdentityBlocked=false;try{await setPushIdentity('fixture-A',()=>false);}catch{staleIdentityBlocked=true;}
    const identityStayed=(await read('activeUid'))==='fixture-B';
    await setPushIdentity('fixture-A');
    const noResurrection=(await read(keyA))===null&&(await read(keyB))===null;
    await setPushGrant(keyA,'fixture-A',['crew']);
    await setPushIdentity('');
    const logout=(await read(keyA))===null&&(await read('activeUid'))==='';
    return {sameUser,localOff,switched,staleBlocked,staleIdentityBlocked,identityStayed,noResurrection,logout};
  });
  assert.deepEqual(grants,{sameUser:true,localOff:true,switched:true,staleBlocked:true,staleIdentityBlocked:true,identityStayed:true,noResurrection:true,logout:true});
  pass(width+' real IndexedDB opt-out, stale identity/ack and logout invalidation');

  let panel=await openCard();assert.equal(await panel.locator('input[type=checkbox]').count(),7);assert.equal(await panel.locator('input:checked').count(),0);pass(width+' fresh all off');
  await panel.getByText('Bảng theo dõi nhân công',{exact:true}).click();await panel.getByText('Xuất kho (vật tư, thiết bị)',{exact:true}).click();assert.equal(await panel.locator('input:checked').count(),2);
  await panel.getByRole('button',{name:'Lưu',exact:true}).click();await panel.getByRole('status').getByText(/chưa kết nối máy chủ thông báo/i).waitFor();assert.equal(await page.evaluate(()=>window.__pushPermissionCalls),0);pass(width+' two groups selected, no OS permission requested, draft only');
  await page.screenshot({path:dir+'/'+width+'-selected.png'});await switchTo(pid);panel=await openCard();assert.equal(await panel.locator('input:checked').count(),2);pass(width+' saved per-project choice');
  await switchTo(other);panel=await openCard();assert.equal(await panel.locator('input:checked').count(),0);pass(width+' different project defaults off');
  await switchTo(pid);panel=await openCard();await panel.getByText('Bảng theo dõi nhân công',{exact:true}).click();await panel.getByText('Xuất kho (vật tư, thiết bị)',{exact:true}).click();await panel.getByRole('button',{name:'Lưu',exact:true}).click();await panel.getByRole('status').waitFor();assert.equal(await panel.locator('input:checked').count(),0);pass(width+' clear all');
  // No live requests. Some stock UI requests optional font/CDN assets, denied above; push endpoints never requested.
  assert(!forbidden.some(h=>/firebase|googleapis|workers\.dev|web\.app/i.test(h)));
  await ctx.close();
 }
 fs.writeFileSync(dir+'/report.json',JSON.stringify({status:'PASS',tests},null,2));
}catch(e){fs.writeFileSync(dir+'/report.json',JSON.stringify({status:'FAIL',tests,error:String(e.stack||e)},null,2));throw e;}
finally{if(browser)await browser.close();if(server)server.kill('SIGTERM');}
