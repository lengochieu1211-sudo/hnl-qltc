import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import * as XLSX from 'xlsx';
const testProjectRates=process.env.HNL_QA_TEST_PROJECT_RATES==='1';
const testTeamActions=process.env.HNL_QA_TEST_TEAM_ACTIONS==='1';
const testRateBackup=process.env.HNL_QA_TEST_RATE_BACKUP==='1';
const testWebPayment=process.env.HNL_QA_TEST_WEB_PAYMENT==='1';
const project='demo-hnl-qltc-dev',pid='qa-isolated-deep-tab-project',web='http://127.0.0.1:4179';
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
const dir='runtime-evidence/deep-tab-navigation';fs.mkdirSync(dir,{recursive:true});
const report={status:'PENDING',project,checks:[]};
function pass(name,got,want){assert.deepEqual(got,want,name);report.checks.push(name);console.log('PASS '+name)}
let server,browser,page;const dialogs=[];

const wait=ms=>new Promise(r=>setTimeout(r,ms));
try{
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4179','--strictPort'],{env,stdio:'ignore'});
 let up=false;for(let i=0;i<120;i++){try{if((await fetch(web)).ok){up=true;break}}catch{}await wait(250)}assert(up,'Vite startup');
 browser=await chromium.launch({ignoreDefaultArgs:['--hide-scrollbars']});const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.addInitScript(()=>localStorage.setItem('app_number_format_preset','dot_comma'));
 await context.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(h)?r.continue():r.abort()}catch{return r.abort()}});
 page=await context.newPage();page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
 await page.goto(web);await page.locator('[data-hnl-dev-test-role="ADMIN"]').click({timeout:60000});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 const who=await page.evaluate(async()=>{const {auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,project:auth.app.options.projectId,emulator:FIREBASE_EMULATOR_ENABLED,envProject:FIREBASE_EMULATOR_PROJECT_ID}});
 assert(who.uid);assert.equal(who.email,'admin@hnl.test');assert.equal(who.project,project);assert.equal(who.envProject,project);assert(who.emulator);
 const uid=who.uid;await seed('projects/'+pid,{id:pid,name:'QA Deep Navigation',ownerUid:uid,ownerEmail:who.email,createdAt:Date.now(),updatedAt:Date.now()});

 const team={id:'TEAM-QA-PAY',name:'Đội QA Thanh Toán',leader:'QA',defaultCount:2};
 const category={id:'CAT-QA',workCategoryId:'CAT-QA',title:'Trần QA',floor:'Tầng QA',floorId:'F-QA',category:'Trần',unit:'m²',planned:70,actual:0,unitPrice:987654,status:'Đang thi công'};
 const floor={id:'F-QA',floorName:'Tầng QA',imageUrl:'',uploadedAt:'2026-12-21'};
 const room=(id,qty,status)=>({id,floorId:floor.id,floorName:floor.floorName,roomName:id,workCategory:category.title,workCategoryId:category.id,teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²',x:10,y:10,width:10,height:10,frameStatus:status,boardStatus:'Chưa làm',subItems:[{id:'SUB-'+id,name:'Lắp khung',category:category.title,workCategoryId:category.id,status,inspectionStatus:'Chưa nghiệm thu',teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²'}]});
 const equipment={id:'QA-EQUIPMENT-ISSUE',type:'out',itemKind:'equipment',materialName:'Áo công nhân ngắn tay',unit:'Cái',quantity:33,sourceTeamId:team.id,date:'2026-12-15',location:'Kho QA',handler:'QA'};
 const payload={inventory:[{...equipment,id:'QA-EQUIPMENT-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined},equipment],materialNorms:[],workVolumes:[category],floorPlans:[floor],defects:[],roomProgressList:[room('QA-R101',12,'Đang làm'),room('QA-R102',8,'Đã hoàn thành'),room('QA-R103',50,'Chưa làm')],checklist:[],crewRecords:[],teams:[team]};
 if(true){
   // The rate sizing test needs fixtures, not the unrelated full project restore path.
   // The root endpoint is hard-coded to the loopback emulator and browser login/rules stay active.
   const encodeValue=v=>Array.isArray(v)?{arrayValue:{values:v.map(encodeValue)}}:
     v && typeof v==='object'?{mapValue:{fields:encodeFields(v)}}:encode(v);
   const encodeFields=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encodeValue(v)]));
   for(const [collection,docs] of [['teams',payload.teams],['rooms',payload.roomProgressList],['work_volumes',payload.workVolumes],['floor_plans',payload.floorPlans],['inventory',payload.inventory]]){
     for(const doc of docs){
       const r=await fetch(root+'/'+docPath(collection,doc.id),{method:'PATCH',headers,body:JSON.stringify({fields:encodeFields(doc)})});
       assert(r.ok,'Synthetic rate fixture '+collection+'/'+doc.id+' '+await r.text());
     }
   }
 } else {
 await page.evaluate(async({pid,payload})=>{
   const {saveProjectToCloud,auth,FIREBASE_EMULATOR_ENABLED}=await import('/src/lib/firebaseBase.ts');
   if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('NOT_EMULATOR');
   await saveProjectToCloud({id:pid,name:'QA Deep Navigation',payload});
 },{pid,payload});
 }
 pass('Cloud team fixture persisted',(await get(docPath('teams',team.id)))?.name,team.name);
 pass('Cloud room fixture persisted',(await get(docPath('rooms','QA-R103')))?.roomName,'QA-R103');
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 await page.waitForFunction(id=>sessionStorage.getItem('active_project_id')===id,pid,{timeout:60000});

 const failures=[];
 const visible=(selector)=>page.locator(selector+':visible').first();
 const snap=()=>page.evaluate(()=>({x:window.scrollX,y:window.scrollY,overflow:document.body.style.overflow,rootWidth:document.documentElement.clientWidth,viewport:innerWidth}));
 async function settle(){await page.waitForTimeout(260)}
 async function go(tab){
   const b=visible('[data-hnl-nav-tab="'+tab+'"]');
   if(!(await b.count())){const more=visible('[data-hnl-nav-tab="more"]');if(await more.count())await more.click();}
   await b.click({timeout:15000});
   await page.locator('main[data-hnl-active-tab="'+tab+'"][data-hnl-mounted-tab="'+tab+'"]').waitFor({timeout:25000});
   await settle();
 }
 async function assertPageFits(name){
   const v=await page.evaluate(()=>({w:innerWidth,h:innerHeight,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
   assert(Math.max(v.scroll,v.body)<=v.w+12,name+' page horizontal overflow: '+JSON.stringify(v));
 }
 async function record(name,fn){
   try{await fn();report.checks.push({name,status:'PASS'});console.log('PASS '+name);}
   catch(e){failures.push({name,error:String(e.stack||e)});console.error('FAIL '+name,String(e));await page.screenshot({path:dir+'/'+name.replace(/[^a-zA-Z0-9-]/g,'_')+'-failed.png'}).catch(()=>{});}
   // Never save or accept any business edit. Reset to an ordinary app route.
   await page.reload({waitUntil:'domcontentloaded'});await page.locator('main[data-hnl-active-tab]').waitFor({timeout:45000});await settle();
 }
 for(const [width,height] of [[1365,768],[1024,600],[393,852]]){
   await page.setViewportSize({width,height});await settle();
   const label=width+'x'+height;
   await record(label+'-primary-navigation',async()=>{
     const tabs=['home','floorplan','crew','warehouse','volume','chat','config'];
     for(const tab of tabs){await go(tab);await assertPageFits(label+' '+tab);await page.screenshot({path:dir+'/'+label+'-'+tab+'.png'});}
     for(const tab of tabs.slice().reverse()){await go(tab);await assertPageFits(label+' return '+tab);}
   });
   await record(label+'-crew-all-six-tabs',async()=>{
     await go('crew');await page.locator('#crew-subtab-navigation button').nth(1).click({timeout:15000});
     const action=page.locator('[data-hnl-team-statistics-action] button:visible').first();
     await action.waitFor({timeout:25000});await action.scrollIntoViewIfNeeded();await action.click({trial:true});
     const origin=await snap();await action.click();
     const modal=page.locator('[data-hnl-crew-team-modal-body="true"]:visible');await modal.waitFor({timeout:25000});
     for(const name of [/^Căn \/ Phòng đang làm/,/^Danh sách Defect/,/^Vật tư đối chiếu/,/^Thiết bị đã cấp/,/^Lịch sử nhật ký/,/^Thanh toán$/]){
       const b=page.getByRole('button',{name}).filter({has:page.locator('span')});
       const matches=page.getByRole('button',{name}).and(page.locator('button[aria-pressed]'));
       assert.equal(await matches.count(),1,'Unique team tab '+name);await matches.click();await settle();assert.equal(await matches.getAttribute('aria-pressed'),'true','Team tab activated '+name);
       const state=await snap();assert(Math.abs(state.y-origin.y)<=2,'Background scroll jumped '+name+' '+JSON.stringify({origin,state}));
       const box=await modal.boundingBox();assert(box&&box.y>=-2&&box.y+box.height<=height+2,'Team detail outside viewport '+name);
     }
     await page.locator('[data-hnl-crew-equipment-tab]').click();
     const q=page.getByRole('button',{name:/Xem phiếu xuất Áo công nhân ngắn tay/});
     await q.click({timeout:15000});const history=page.locator('[data-hnl-settings-sheet="team-issued-vouchers"]:visible');await history.waitFor();
     assert.equal(await history.locator('[data-hnl-team-equipment-voucher="QA-EQUIPMENT-ISSUE"]').count(),1,'Exact team equipment voucher');
     await history.locator('[data-hnl-sheet-header-back]').click();await history.waitFor({state:'hidden'});
     assert.equal(await page.locator('[data-hnl-crew-equipment-tab]').getAttribute('aria-pressed'),'true');
     await page.locator('[data-hnl-team-statistics-close]').click();await modal.waitFor({state:'hidden'});
     const returned=await snap();assert(Math.abs(returned.y-origin.y)<=2,'Team close jumped page '+JSON.stringify({origin,returned}));
   });
   await record(label+'-settings-all-sheets',async()=>{
     await go('config');const triggers=page.locator('[data-hnl-settings-sheet-trigger]:visible');const keys=await triggers.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-hnl-settings-sheet-trigger')));
     assert(keys.length>=5,'Expected all normal Settings feature sheets');
     for(const key of keys){
       const trigger=page.locator('[data-hnl-settings-sheet-trigger="'+key+'"]');await trigger.scrollIntoViewIfNeeded();await trigger.click({trial:true});
       const old=await snap();const before=await trigger.boundingBox();await trigger.click();
       const sheet=page.locator('[data-hnl-settings-sheet="'+key+'"]:visible');await sheet.waitFor({timeout:20000});await settle();
       const now=await snap();const after=await trigger.boundingBox();assert(Math.abs(old.y-now.y)<=2&&Math.abs(before.y-after.y)<=2&&Math.abs(before.x-after.x)<=2,'Settings open moved source '+key+' '+JSON.stringify({old,now,before,after}));
       const sc=sheet.locator('[data-hnl-settings-sheet-scrollbody]');assert.equal(await sc.count(),1);await sc.evaluate(el=>el.scrollTop=el.scrollHeight);const remain=await sc.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);assert(remain<=2,'Settings body clipped '+key);
       await sheet.getByRole('button',{name:/^Đóng /}).last().click();await sheet.waitFor({state:'hidden'});await settle();
       const restored=await snap();const final=await trigger.boundingBox();assert(Math.abs(restored.y-old.y)<=2&&Math.abs(final.y-before.y)<=2&&Math.abs(final.x-before.x)<=2,'Settings return jumped '+key);
       assert.equal(restored.overflow,old.overflow,'Body scroll lock leaked '+key);
       console.log('PASS settings '+label+' '+key);
     }
   });
   await record(label+'-volume-child-details',async()=>{
     await go('volume');const b=page.locator('[data-hnl-child-catalog-entry="CAT-QA"]:visible').first();await b.waitFor({timeout:20000});await b.scrollIntoViewIfNeeded();await b.click({trial:true});
     const start=await snap();await b.click();const sheet=page.locator('[data-hnl-settings-sheet="project-child-catalog"]:visible');await sheet.waitFor();
     await sheet.getByRole('button',{name:'Xem chi tiết'}).first().click({timeout:15000});await sheet.getByText(/Chi tiết khối lượng/).first().waitFor();
     await sheet.locator('[data-hnl-sheet-header-back]').click();await sheet.getByText('Danh mục hạng mục con',{exact:true}).first().waitFor();
     assert(Math.abs((await snap()).y-start.y)<=2,'Nested child catalog jumped background');
     await sheet.getByRole('button',{name:'Đóng Danh mục hạng mục con'}).click();await sheet.waitFor({state:'hidden'});
     assert(Math.abs((await snap()).y-start.y)<=2,'Child catalog close jumped background');
   });
 }
 report.failures=failures;report.status=failures.length?'FAIL':'PASS';
 assert.equal(failures.length,0,'Deep navigation failures: '+JSON.stringify(failures));
}catch(error){report.status='FAIL';report.error=String(error.stack||error);console.error(report.error);process.exitCode=1;}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));await browser?.close();server?.kill('SIGTERM');}
