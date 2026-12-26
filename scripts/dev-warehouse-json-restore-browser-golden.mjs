import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const project='demo-hnl-qltc-dev',pid='qa-isolated-stock-project',web='http://127.0.0.1:4179';
assert.equal(process.env.DEV_AUTO_TEST_ENV,'isolated-emulator');
assert.equal(process.env.VITE_APP_ENV,'DEV');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,project);
const env={...process.env,VITE_APP_ENV:'DEV',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1',VITE_RUNTIME_BACKEND:'firebase-only'};
for(const k of Object.keys(env)) if(/^VITE_(FIREBASE_API_KEY|FIREBASE_AUTH_DOMAIN|FIREBASE_APP_ID|R2_GATEWAY_URL|HNL_AI_GATEWAY_URL)$/.test(k)) delete env[k];
const root='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
const encode=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
const decode=v=>v? v.integerValue!==undefined?Number(v.integerValue):v.doubleValue??v.stringValue??v.booleanValue??null:null;
const docPath=(c,id)=>'projects/'+pid+'/'+c+'/'+id;
async function seed(path,data){const res=await fetch(root+'/'+path,{method:'PATCH',headers,body:JSON.stringify({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))})});assert(res.ok,'Fixture seed failed '+path+' '+res.status+' '+await res.text())}
async function get(path){const res=await fetch(root+'/'+path,{headers});if(res.status===404)return null;assert(res.ok,'fixture read '+res.status);const j=await res.json();return Object.fromEntries(Object.entries(j.fields||{}).map(([k,v])=>[k,decode(v)]))}
async function ledger(){const r=await fetch(root+'/projects/'+pid+'/inventory?pageSize=100',{headers});assert(r.ok);const j=await r.json();assert(!j.nextPageToken);return (j.documents||[]).map(d=>Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,decode(v)])))}
const dir='runtime-evidence/dev-warehouse-json-restore';fs.mkdirSync(dir,{recursive:true});
const report={status:'PENDING',project,checks:[]};
function pass(name,got,want){assert.deepEqual(got,want,name);report.checks.push(name);console.log('PASS '+name)}
let server,browser,page;const dialogs=[];
const balance=(mid,name,qty,uid)=>({id:'id-'+mid.toLowerCase(),projectId:pid,itemKind:'material',materialId:mid,materialName:name,unit:'Thanh',onHand:qty,revision:1,updatedAt:Date.now(),updatedByUid:uid});
const norm=(id,mid,name)=>({id,materialId:mid,materialName:name,category:'QA',unit:'Thanh',quotaQuantity:0,revision:1,createdAt:Date.now(),updatedAt:Date.now()});
const voucher=(id,mid,name,qty,uid,old=false)=>({id,type:'in',itemKind:'material',...(old?{}:{materialId:mid,materialKey:'id-'+mid.toLowerCase()}),materialName:name,unit:'Thanh',quantity:qty,date:'2026-01-01',handler:'QA',location:'QA',notes:'ISOLATED',revision:1,createdAt:Date.now(),updatedAt:Date.now(),createdByUid:uid,updatedByUid:uid,deleted:false});
const items={a:['NORM-QA-A','MAT-QA-A','QA Alpha'],b:['NORM-QA-B','MAT-QA-B','QA Beta'],c:['NORM-QA-C','MAT-QA-C','QA Legacy'],d:['NORM-QA-D1','MAT-QA-D1','QA Ambiguous'],e:['NORM-QA-D2','MAT-QA-D2','QA Ambiguous']};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function openForm(nid,qty){
 const form=page.locator('form[data-hnl-pc-v3-form="warehouse"]');
 if(await form.isVisible()) await page.getByRole('button',{name:'✕',exact:true}).click();
 await page.locator('[data-hnl-primary-action="warehouse-create"]').click();
 await form.waitFor({timeout:30000});
 await form.locator('[data-hnl-v35-voucher-toggle="voucher-type"]').getByRole('button',{name:'Xuất kho'}).click();
 await form.locator('select').filter({has:page.locator('option[value="'+nid+'"]')}).selectOption(nid,{timeout:30000});
 await form.locator('label').filter({hasText:'Số Lượng'}).locator('..').locator('input').fill(String(qty));
 return form;
}
async function submit(form,pattern,shot){
 const before=dialogs.length;
 await form.locator('button[value="close"]').click();
 for(let i=0;i<100&&dialogs.length===before;i++)await wait(200);
 assert(dialogs.length>before,'No actual form alert');
 assert.match(dialogs.at(-1),pattern);
 await page.screenshot({path:dir+'/'+shot+'.png'});
 return dialogs.at(-1);
}
try{
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4179','--strictPort'],{env,stdio:'ignore'});
 let up=false;for(let i=0;i<120;i++){try{if((await fetch(web)).ok){up=true;break}}catch{}await wait(250)}assert(up,'Vite startup');
 browser=await chromium.launch();const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(h)?r.continue():r.abort()}catch{return r.abort()}});
 page=await context.newPage();page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
 await page.goto(web);await page.locator('[data-hnl-dev-test-role="ADMIN"]').click({timeout:60000});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 const who=await page.evaluate(async()=>{const {auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,project:auth.app.options.projectId,emulator:FIREBASE_EMULATOR_ENABLED,envProject:FIREBASE_EMULATOR_PROJECT_ID}});
 assert(who.uid);assert.equal(who.email,'admin@hnl.test');assert.equal(who.project,project);assert.equal(who.envProject,project);assert(who.emulator);
 const uid=who.uid;await seed('projects/'+pid,{id:pid,name:'QA Isolated Stock Form',ownerUid:uid,ownerEmail:who.email,createdAt:Date.now(),updatedAt:Date.now()});
 // A09: call the exact production preflight and shared cloud writer with actual
 // authenticated SDK + isolated Firestore Rules. No mocked root existence or write.
 const collision='qa-json-create-occupied',race='qa-json-create-race',missing='qa-json-create-missing';
 await seed('projects/'+collision,{id:collision,name:'Existing protected project',schemaVersion:3,ownerUid:uid,ownerEmail:who.email,createdAt:100,updatedAt:200});
 await seed('projects/'+collision+'/teams/protected',{id:'protected',name:'Protected team',deleted:false,updatedAt:200,revision:1});
 const guarded=await page.evaluate(async ({collision,race,missing})=>{
   const {saveProjectToCloud,getCurrentRealFirebaseUser,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID,auth}=await import('/src/lib/firebaseBase.ts');
   const {prepareJsonRestoreProject}=await import('/src/lib/projectJsonRestorePlan.ts');
   if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev'||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev')throw Error('NOT_EMULATOR');
   const actor=getCurrentRealFirebaseUser();
   if(!actor)throw Error('Missing authenticated fixture actor');
   const payload=(name,team)=>({projectName:name,updatedAt:Date.now(),inventory:[],materialNorms:[],workVolumes:[],floorPlans:[],defects:[],roomProgressList:[],checklist:[],crewRecords:[],teams:team?[{id:team,name:team,updatedAt:Date.now()}]:[]});
   const candidate=(id,name,team)=>({id,name,updatedAt:Date.now(),normalizedData:payload(name,team),itemCounts:{defects:0}});
   const attempt=async fn=>{try{await fn();return {ok:true}}catch(e){return {ok:false,error:String(e?.message||e)}}};
   const plan=(id,action,resume)=>attempt(()=>prepareJsonRestoreProject({candidate:candidate(id,'Restore incoming','incoming'),action},{},actor,resume));
   const write=(id,name,team)=>attempt(()=>saveProjectToCloud({id,name,payload:payload(name,team)},{createOnly:true}));
   const knownCollision=await plan(collision,'CREATE_PRESERVE_ID');
   const merge=await plan(collision,'SMART_MERGE');
   const overwrite=await plan(collision,'OVERWRITE_FILE');
   const resume=await plan(collision,'CREATE_PRESERVE_ID',{uid:actor.uid,targetId:collision,action:'CREATE_PRESERVE_ID',phase:'primary-confirmed'});
   const missingOverwrite=await plan(missing,'OVERWRITE_FILE');
   const newCopy=await plan(collision,'IMPORT_AS_NEW_COPY');
   // A stale UI / read-before-write can reach writer even if initial preflight was bypassed.
   const staleCollision=await write(collision,'Do not overwrite','incoming');
   const racePlans=await Promise.all([plan(race,'CREATE_PRESERVE_ID'),plan(race,'CREATE_PRESERVE_ID')]);
   // Both preflights observed the ID missing; actual transaction claim admits only one.
   const raceWrites=await Promise.all([write(race,'Race A','team-a'),write(race,'Race B','team-b')]);
   return {knownCollision,merge,overwrite,resume,missingOverwrite,newCopy,staleCollision,racePlans,raceWrites};
 },{collision,race,missing});
 assert(!guarded.knownCollision.ok);assert.match(guarded.knownCollision.error,/ID dự án đã tồn tại trên Cloud/);
 pass('Existing ADMIN project rejected during CREATE_PRESERVE_ID preflight',guarded.knownCollision.ok,false);
 pass('Explicit merge/overwrite and confirmed prior phase permitted',[guarded.merge.ok,guarded.overwrite.ok,guarded.resume.ok,guarded.newCopy.ok],[true,true,true,true]);
 assert(!guarded.missingOverwrite.ok);assert.match(guarded.missingOverwrite.error,/Không tìm thấy dự án/);
 pass('Existing ID at writer boundary blocks all mutation',guarded.staleCollision.ok,false);
 assert.match(guarded.staleCollision.error,/ID dự án đã tồn tại trên Cloud/);
 const protectedRoot=await get('projects/'+collision);
 pass('Protected root metadata unchanged',[protectedRoot.name,protectedRoot.createdAt,protectedRoot.updatedAt],['Existing protected project',100,200]);
 pass('Protected existing team remains and incoming team absent',[(await get('projects/'+collision+'/teams/protected')).name,await get('projects/'+collision+'/teams/incoming')],['Protected team',null]);
 pass('Both concurrent CREATE preflights observed missing root',guarded.racePlans.map(r=>r.ok),[true,true]);
 pass('Exactly one concurrent create writer succeeded',guarded.raceWrites.filter(r=>r.ok).length,1);
 const winning=guarded.raceWrites[0].ok?0:1;
 assert.match(guarded.raceWrites[1-winning].error,/ID dự án đã tồn tại trên Cloud/);
 const raceRoot=await get('projects/'+race);
 pass('Concurrent create retained winner metadata/owner',[raceRoot.name,raceRoot.ownerUid],['Race '+(winning?'B':'A'),uid]);
 pass('Concurrent create wrote only winner team',[(await get('projects/'+race+'/teams/team-'+(winning?'b':'a'))).name,await get('projects/'+race+'/teams/team-'+(winning?'a':'b'))],['team-'+(winning?'b':'a'),null]);
 pass('Missing overwrite did not reserve root',await get('projects/'+missing),null);
 if(process.env.HNL_QA_A09_ONLY!=='1'){
 const normRows=[items.a,items.b,items.c].map(([id,mid,name])=>norm(id,mid,name));
 const inputRows=[['NK-QA-A1',items.a,1137,false],['NK-QA-A2',items.a,1000,false],['NK-QA-B',items.b,999,false],['NK-QA-C',items.c,2137,true]].map(([id,arr,q,old])=>voucher(id,arr[1],arr[2],q,uid,old));
 async function restore(rows,norms=normRows,authoritative=false){
   // Actual JSON serialization and actual shared saveProjectToCloud restore path
   // used by App.handleRestoreData; no substitute storage or test-only balance writes.
   const payload=JSON.parse(JSON.stringify({inventory:rows,materialNorms:norms,workVolumes:[],floorPlans:[],defects:[],roomProgressList:[],checklist:[],crewRecords:[],teams:[]}));
   return page.evaluate(async ({pid,payload,authoritative})=>{
     const {saveProjectToCloud,auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');
     if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev'||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev')throw Error('NOT_EMULATOR');
     try{await saveProjectToCloud({id:pid,name:'QA Isolated Stock Form',payload},{authoritativeBackupRestore:authoritative});return {ok:true}}
     catch(e){return {ok:false,error:String(e?.message||e)}}
   },{pid,payload,authoritative});
 }
 let res=await restore(inputRows);
 assert(res.ok,res.error);
 pass('JSON restore ledger count',(await ledger()).length,4);
 pass('JSON restored balance A',(await get(docPath('inventory_balances','id-mat-qa-a'))).onHand,2137);
 pass('JSON restored balance B',(await get(docPath('inventory_balances','id-mat-qa-b'))).onHand,999);
 pass('Unique missing-ID JSON resolves and creates balance',(await get(docPath('inventory_balances','id-mat-qa-c'))).onHand,2137);
 res=await restore([voucher('NK-QA-D',items.d[1],items.d[2],10,uid,true)],[...normRows,norm(...items.d),norm(...items.e)]);
 assert(!res.ok);assert.match(res.error,/nhiều materialId|WAREHOUSE_JSON_RESTORE_BLOCKED/);
 pass('Ambiguous import does not create ledger',(await ledger()).length,4);
 pass('Ambiguous import does not create catalog',await get(docPath('material_norms',items.d[0])),null);
 res=await restore([{...voucher('XK-QA-OVER',items.b[1],items.b[2],1000,uid),type:'out'}]);
 assert(!res.ok);assert.match(res.error,/Tồn kho âm/);
 pass('JSON overstock rejects atomically',[(await ledger()).length,(await get(docPath('inventory_balances','id-mat-qa-b'))).onHand],[4,999]);
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="warehouse"]').click({timeout:90000});
 await page.locator('[data-hnl-primary-action="warehouse-create"]').waitFor({timeout:90000});
 await page.getByText(items.a[2],{exact:true}).first().waitFor({timeout:90000});
 let form=await openForm(items.a[0],1000);
 await submit(form,/Đã thêm phiếu xuất kho thành công/,'json-restored-out-success');
 pass('Actual form 2137 - 1000',(await get(docPath('inventory_balances','id-mat-qa-a'))).onHand,1137);
 const out=(await ledger()).filter(v=>v.type==='out');
 pass('Exactly one new OUT, correct identity',[out.length,out[0]?.quantity,out[0]?.materialId,out[0]?.unit],[1,1000,items.a[1],'Thanh']);
 form=await openForm(items.b[0],1000);await submit(form,/Không thể xuất vượt tồn kho|INSUFFICIENT_STOCK/,'999-blocked');
 pass('999 stock unchanged',(await get(docPath('inventory_balances','id-mat-qa-b'))).onHand,999);
 pass('999 no voucher',(await ledger()).length,5);
 if(await form.isVisible())await page.getByRole('button',{name:'✕',exact:true}).click();
 // Full replace restores the original backup and tombstones the post-backup OUT
 // in the same stock transaction, all on emulator. No live project is accessed.
 res=await restore(inputRows,normRows,true);
 assert(res.ok,res.error);
 pass('Full replace stock restored',(await get(docPath('inventory_balances','id-mat-qa-a'))).onHand,2137);
 pass('Full replace tombstones only later voucher',(await ledger()).filter(v=>v.deleted===true).length,1);
 // Inject a broken legacy state only in emulator; restore must not silently fix it.
 const old=items.d;
 await seed(docPath('material_norms',old[0]),norm(...old));
 await seed(docPath('inventory','NK-QA-LEGACY'),voucher('NK-QA-LEGACY',old[1],old[2],50,uid));
 res=await restore([voucher('NK-QA-DNEW',old[1],old[2],1,uid)],[...normRows,norm(...old)]);
 assert(!res.ok);assert.match(res.error,/Thiếu bản ghi số dư/);
 pass('Existing missing balance left unchanged',[await get(docPath('inventory_balances','id-mat-qa-d1')),await get(docPath('inventory','NK-QA-DNEW'))],[null,null]);
 }
  report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e?.stack||e);console.error(e);if(page)await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});process.exitCode=1}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close().catch(()=>{});if(server&&server.exitCode===null)server.kill('SIGTERM')}
