import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import * as XLSX from 'xlsx';
const testProjectRates=process.env.HNL_QA_TEST_PROJECT_RATES==='1';
const testTeamActions=process.env.HNL_QA_TEST_TEAM_ACTIONS==='1';
const testRateBackup=process.env.HNL_QA_TEST_RATE_BACKUP==='1';
const testWebPayment=process.env.HNL_QA_TEST_WEB_PAYMENT==='1';
const project='demo-hnl-qltc-dev',pid='qa-isolated-team-voucher-project',web='http://127.0.0.1:4179';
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
const dir='runtime-evidence/prod-team-voucher';fs.mkdirSync(dir,{recursive:true});
const report={status:'PENDING',project,checks:[]};
function pass(name,got,want){assert.deepEqual(got,want,name);report.checks.push(name);console.log('PASS '+name)}
let server,browser,page;const dialogs=[];

const wait=ms=>new Promise(r=>setTimeout(r,ms));
try{
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4179','--strictPort'],{env,stdio:'ignore'});
 let up=false;for(let i=0;i<120;i++){try{if((await fetch(web)).ok){up=true;break}}catch{}await wait(250)}assert(up,'Vite startup');
 browser=await chromium.launch();const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.addInitScript(()=>localStorage.setItem('app_number_format_preset','dot_comma'));
 await context.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(h)?r.continue():r.abort()}catch{return r.abort()}});
 page=await context.newPage();page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
 await page.goto(web);await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('ADMIN')});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 const who=await page.evaluate(async()=>{const {auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,project:auth.app.options.projectId,emulator:FIREBASE_EMULATOR_ENABLED,envProject:FIREBASE_EMULATOR_PROJECT_ID}});
 assert(who.uid);assert.equal(who.email,'admin@hnl.test');assert.equal(who.project,project);assert.equal(who.envProject,project);assert(who.emulator);
 const uid=who.uid;await seed('projects/'+pid,{id:pid,name:'QA Isolated Team Payment',ownerUid:uid,ownerEmail:who.email,schemaVersion:3,dataSchemaVersion:6,createdAt:Date.now(),updatedAt:Date.now()});

 const team={id:'TEAM-QA-PAY',name:'Đội QA Thanh Toán',leader:'QA',defaultCount:2};
 const category={id:'CAT-QA',workCategoryId:'CAT-QA',title:'Trần QA',floor:'Tầng QA',floorId:'F-QA',category:'Trần',unit:'m²',planned:70,actual:0,unitPrice:987654,status:'Đang thi công'};
 const floor={id:'F-QA',floorName:'Tầng QA',imageUrl:'',uploadedAt:'2026-12-21'};
 const room=(id,qty,status)=>({id,floorId:floor.id,floorName:floor.floorName,roomName:id,workCategory:category.title,workCategoryId:category.id,teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²',x:10,y:10,width:10,height:10,frameStatus:status,boardStatus:'Chưa làm',subItems:[{id:'SUB-'+id,name:'Lắp khung',category:category.title,workCategoryId:category.id,status,inspectionStatus:'Chưa nghiệm thu',teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²'}]});
 const equipment={id:'QA-EQUIPMENT-ISSUE',type:'out',itemKind:'equipment',materialName:'Áo công nhân ngắn tay',unit:'Cái',quantity:33,sourceTeamId:team.id,date:'2026-12-15',location:'Kho QA',handler:'QA'};
 const material={id:'QA-MATERIAL-ISSUE',type:'out',itemKind:'material',materialName:'Vật tư thử',unit:'Cái',quantity:5,sourceTeamId:team.id,date:'2026-12-15',location:'Kho QA',handler:'QA',notes:'Phiếu vật tư gốc'};
 const payload={inventory:[{...equipment,id:'QA-EQUIPMENT-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined},equipment,{...material,id:'QA-MATERIAL-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined,quantity:10},material],materialNorms:[],workVolumes:[category],floorPlans:[floor],defects:[],roomProgressList:[room('QA-R101',12,'Đang làm'),room('QA-R102',8,'Đã hoàn thành'),room('QA-R103',50,'Chưa làm')],checklist:[],crewRecords:[],teams:[team]};
 if(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1'){
   // The rate sizing test needs fixtures, not the unrelated full project restore path.
   // The root endpoint is hard-coded to the loopback emulator and browser login/rules stay active.
   const encodeValue=v=>Array.isArray(v)?{arrayValue:{values:v.map(encodeValue)}}:
     v && typeof v==='object'?{mapValue:{fields:encodeFields(v)}}:encode(v);
   const encodeFields=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encodeValue(v)]));
   // V6 live projects use schemaVersion 3 root + subcollections; contract prices are private financial records.
   const businessVolumes=payload.workVolumes.map(({unitPrice,...row})=>row);
   const privateFinancials=payload.workVolumes.map(row=>({id:row.id,projectId:pid,workVolumeId:row.id,unitPrice:row.unitPrice,updatedAt:Date.now()}));
   for(const [collection,docs] of [['teams',payload.teams],['rooms',payload.roomProgressList],['work_volumes',businessVolumes],['work_volume_financials',privateFinancials],['floor_plans',payload.floorPlans],['inventory',payload.inventory]]){
     for(const doc of docs){
       const r=await fetch(root+'/'+docPath(collection,doc.id),{method:'PATCH',headers,body:JSON.stringify({fields:encodeFields(doc)})});
       assert(r.ok,'Synthetic rate fixture '+collection+'/'+doc.id+' '+await r.text());
     }
   }
 } else {
 await page.evaluate(async({pid,payload})=>{
   const {saveProjectToCloud,auth,FIREBASE_EMULATOR_ENABLED}=await import('/src/lib/firebaseBase.ts');
   if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('NOT_EMULATOR');
   await saveProjectToCloud({id:pid,name:'QA Isolated Team Payment',payload});
 },{pid,payload});
 }
 pass('Cloud team fixture persisted',(await get(docPath('teams',team.id)))?.name,team.name);
 pass('Cloud room fixture persisted',(await get(docPath('rooms','QA-R103')))?.roomName,'QA-R103');
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 await page.waitForFunction(id=>sessionStorage.getItem('active_project_id')===id,pid,{timeout:60000});
 if(process.env.HNL_QA_TEST_HEADER_RENAME==='1'){
  await page.setViewportSize({width:320,height:750});
  const header=page.locator('[data-hnl-global-header]');
  const name=header.locator('[data-hnl-project-name-display]');
  await name.getByText('QA Isolated Team Payment',{exact:true}).waitFor({timeout:60000});
  const editor=header.locator('[data-hnl-project-name-editor]');
  const input=editor.getByRole('textbox',{name:'Tên dự án'});
  const save=editor.getByRole('button',{name:'Lưu tên dự án'});
  const cancel=editor.getByRole('button',{name:'Hủy đổi tên dự án'});
  await name.click();await input.fill('QA Draft - do not save');
  await input.evaluate(el=>el.blur());
  pass('Mobile project name never saves on blur',await input.inputValue(),'QA Draft - do not save');
  pass('Both mobile name actions stay within small viewport',
    await Promise.all([save,cancel].map(locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&el.offsetWidth>=34}))),[true,true]);
  await cancel.click();await name.getByText('QA Isolated Team Payment',{exact:true}).waitFor();
  await name.click();await input.fill('QA Renamed Synthetic');
  await save.click();await name.getByText('QA Renamed Synthetic',{exact:true}).waitFor();
  pass('Only explicit save applies the current project name',await name.getByText('QA Renamed Synthetic',{exact:true}).count(),1);
  await name.click();await input.fill('QA Isolated Team Payment');await save.click();
  await name.getByText('QA Isolated Team Payment',{exact:true}).waitFor();
  await page.setViewportSize({width:1440,height:900});
 }

 await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="crew"]').click({timeout:90000});
 const directory=page.locator('#crew-subtab-navigation button').nth(1);
 await directory.click({timeout:90000});
 const action=page.locator('[data-hnl-team-statistics-action] button');
 for(let i=0;i<30&&!(await action.count());i++){
   if(await directory.isVisible()&&await directory.getAttribute('aria-pressed')!=='true')await directory.click();
   await wait(1000);
 }
 assert(await action.count()===1,'Expected exactly one synthetic team card. UI '+(await page.locator('body').innerText()).slice(0,2000));
 await action.first().click({timeout:30000});
 await page.locator('[data-hnl-team-statistics-excel]').waitFor({timeout:60000});
 await page.screenshot({path:dir+'/team-statistics.png'});
 const originalRows=await ledger();
 const history=()=>page.locator('[data-hnl-settings-sheet="team-issued-vouchers"]');
 const openFromTeam=async(kind,id)=>{
   if(await history().isVisible()) {await history().locator('[data-hnl-sheet-header-back]').click();await history().waitFor({state:'hidden'});}
   if(kind==='equipment')await page.locator('[data-hnl-crew-equipment-tab]').click();
   else await page.getByRole('button',{name:/^Vật tư đối chiếu/}).click();
   const quantity=page.locator('[data-hnl-team-'+kind+'-history-quantity]').first();
   await quantity.click({timeout:30000});
   await history().locator('[data-hnl-team-'+kind+'-voucher="'+id+'"]').click({timeout:30000});
 };
 for(const [width,kind,id,qty] of [[1440,'material',material.id,5],[393,'equipment',equipment.id,33],[1440,'equipment',equipment.id,33],[393,'material',material.id,5]]){
   await page.setViewportSize({width,height:850});
   await openFromTeam(kind,id);
   const form=page.locator('[data-hnl-original-voucher-editor="'+id+'"]');
   await form.waitFor({state:'visible',timeout:30000});
   pass('Original '+kind+' editor exact voucher ID at '+width,await form.count(),1);
   pass('Admin never sees read-only sheet when original editor allowed',await page.locator('[data-hnl-warehouse-direct-voucher="true"]').count(),0);
   pass('Original quantity in editor',await form.locator('input').evaluateAll((els,q)=>els.some(e=>e.value===String(q)),qty),true);
   pass('Existing save action',await form.getByRole('button',{name:'Lưu thay đổi',exact:true}).count(),1);
   // Alter a draft and leave; no write shall occur without explicit Save.
   const note=form.getByPlaceholder('Ghi chú xuất cho tổ đội nào, hóa đơn đi kèm...');
   await note.fill('QA draft must not persist');
   await page.getByRole('button',{name:'Quay lại Thống kê đội',exact:true}).click();
   await form.waitFor({state:'hidden'});
   await history().waitFor({state:'visible',timeout:30000});
   pass('Back returns exact team voucher list and does not modify original '+id,await ledger(),originalRows);
   await page.screenshot({path:dir+'/return-'+kind+'-'+width+'.png'});
 }
 // The same authorized workflow remains read-only to an actual VIEWER in the real app.
 await seed(docPath('members','viewer@hnl.test'),{email:'viewer@hnl.test',role:'VIEWER',active:true,assignedAt:Date.now()});
 await context.close();
 const viewer=await browser.newContext({viewport:{width:1440,height:900}});
 await viewer.route('**/*',r=>{try{return ['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort()}catch{return r.abort()}});
 page=await viewer.newPage();await page.goto(web);
 await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('VIEWER')});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);
 await page.reload();
 await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="crew"]').click({timeout:90000});
 await page.locator('#crew-subtab-navigation button').nth(1).click({timeout:90000});
 await page.locator('[data-hnl-team-statistics-action] button').first().click({timeout:60000});
 await openFromTeam('equipment',equipment.id);
 await page.locator('[data-hnl-warehouse-direct-voucher-id="'+equipment.id+'"]').waitFor({state:'visible',timeout:30000});
 pass('Viewer can view exact voucher but cannot open edit form',await page.locator('[data-hnl-original-voucher-editor]').count(),0);
 pass('Viewer cannot mutate ledger',await ledger(),originalRows);
 await viewer.close();
 report.status='PASS';
 }catch(e){report.status='FAIL';report.error=String(e?.stack||e);if(page){console.log('SYNTHETIC_UI_DIAGNOSTIC '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,10000));await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});}throw e}
 finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill('SIGTERM')}
