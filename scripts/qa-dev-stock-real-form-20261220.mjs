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
const dir='runtime-evidence/dev-stock-real-form';fs.mkdirSync(dir,{recursive:true});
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
 for(const [id,mid,name] of Object.values(items))await seed(docPath('material_norms',id),norm(id,mid,name));
 for(const [id,arr,q,old] of [['NK-QA-A1',items.a,1137,false],['NK-QA-A2',items.a,1000,false],['NK-QA-B',items.b,999,false],['NK-QA-C',items.c,2137,true],['NK-QA-D',items.d,2137,true]])await seed(docPath('inventory',id),voucher(id,arr[1],arr[2],q,uid,old));
 await seed(docPath('inventory_balances','id-mat-qa-b'),balance(items.b[1],items.b[2],999,uid));
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="warehouse"]').click({timeout:90000});
 await page.locator('[data-hnl-primary-action="warehouse-create"]').waitFor({timeout:90000});
 // Wait for actual inventory subscription, not a replacement UI.
 await page.getByText(items.a[2],{exact:true}).first().waitFor({timeout:90000});
 pass('Initial ledger count',(await ledger()).length,5);
 let form=await openForm(items.a[0],1000);
 await submit(form,/INSUFFICIENT_STOCK.*0/,'missing-balance-blocked');
 pass('Missing record blocks safely',await get(docPath('inventory_balances','id-mat-qa-a')),null);
 pass('No new voucher on missing balance',(await ledger()).length,5);
 // Same scoped derived repair as planned, performed ONLY in emulator. Existing rows unchanged.
 await seed(docPath('inventory_balances','id-mat-qa-a'),balance(items.a[1],items.a[2],2137,uid));
 await submit(form,/Đã thêm phiếu xuất kho thành công/,'repaired-success');
 pass('Real form 2137 - 1000',(await get(docPath('inventory_balances','id-mat-qa-a'))).onHand,1137);
 const out=(await ledger()).filter(v=>v.type==='out');
 pass('Exactly one new OUT, correct identity',[out.length,out[0]?.quantity,out[0]?.materialId,out[0]?.unit],[1,1000,items.a[1],'Thanh']);
 form=await openForm(items.b[0],1000);await submit(form,/Không thể xuất vượt tồn kho|INSUFFICIENT_STOCK/,'999-blocked');
 pass('999 stock unchanged',(await get(docPath('inventory_balances','id-mat-qa-b'))).onHand,999);
 pass('999 no voucher',(await ledger()).length,6);
 // Missing ID/key legacy voucher must not auto-credit a canonical bucket.
 form=await openForm(items.c[0],1000);await submit(form,/INSUFFICIENT_STOCK|Không thể xuất vượt tồn kho/,'legacy-blocked');
 pass('Legacy no canonical credit/no new voucher',[await get(docPath('inventory_balances','id-mat-qa-c')),(await ledger()).length],[null,6]);
 form=await openForm(items.d[0],1000);await submit(form,/khớp nhiều materialId|không được first-match|Không thể xuất vượt tồn kho/,'ambiguous-blocked');
 pass('Ambiguous no bucket/voucher',[await get(docPath('inventory_balances','id-mat-qa-d1')),await get(docPath('inventory_balances','id-mat-qa-d2')),(await ledger()).length],[null,null,6]);
 report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e?.stack||e);console.error(e);if(page)await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});process.exitCode=1}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close().catch(()=>{});if(server&&server.exitCode===null)server.kill('SIGTERM')}
