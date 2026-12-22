import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import * as XLSX from 'xlsx';
const testProjectRates=process.env.HNL_QA_TEST_PROJECT_RATES==='1';
const testTeamActions=process.env.HNL_QA_TEST_TEAM_ACTIONS==='1';
const testRateBackup=process.env.HNL_QA_TEST_RATE_BACKUP==='1';
const testWebPayment=process.env.HNL_QA_TEST_WEB_PAYMENT==='1';
const project='demo-hnl-qltc-dev',pid='qa-ui-photo-footer-project',web='http://127.0.0.1:4179';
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
const dir='runtime-evidence/prod-photo-footer';fs.mkdirSync(dir,{recursive:true});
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


 const before=await ledger();
 const go=async tab=>{
   const nav=page.locator('[data-hnl-nav-tab="'+tab+'"]:visible').first();
   await nav.click({timeout:90000});
 };
 const verifyFooter=async(kind,action,width)=>{
   const form=page.locator('[data-hnl-pc-v3-form="'+kind+'"]');
   const footer=form.locator('[data-hnl-pc-v35-actions="'+action+'"]');
   await footer.getByRole('button',{name:'Lưu & đóng',exact:true}).click({trial:true});
   const geometry=await form.evaluate((el,{kind,action})=>{
     const body=el.querySelector('[data-hnl-form-content-scroll="'+kind+'"]');
     const foot=el.querySelector('[data-hnl-pc-v35-actions="'+action+'"]');
     if(!body||!foot)throw Error('Missing scroll body or footer');
     body.scrollTop=0;
     const before=foot.getBoundingClientRect(),b=body.getBoundingClientRect();
     body.scrollTop=body.scrollHeight;
     const after=foot.getBoundingClientRect(),content=body.firstElementChild.getBoundingClientRect();
     return {overlap:b.bottom-before.top,footShift:Math.abs(before.top-after.top),scrolled:body.scrollTop,
       finalContent:content.bottom-b.bottom,valid:Array.from(foot.querySelectorAll('button')).every(btn=>btn.form===el),
       transparent:getComputedStyle(foot).backgroundColor==='rgba(0, 0, 0, 0)'};
   },{kind,action});
   assert(geometry.overlap<=1&&geometry.footShift<=1&&geometry.scrolled>0&&geometry.finalContent<=1&&geometry.valid&&geometry.transparent,kind+' footer obscures last field or interferes with form: '+JSON.stringify(geometry));
   pass(kind+' stable transparent footer and fully accessible last field at '+width,true,true);
   await page.screenshot({path:dir+'/'+kind+'-'+width+'.png'});
 };
 for(const [width,height] of [[1280,540],[393,640]]){
   await page.setViewportSize({width,height});
   await go('crew');
   await page.locator('#crew-subtab-navigation button').first().click({timeout:30000});
   await page.getByRole('button',{name:'Ghi nhận quân số',exact:true}).click({timeout:30000});
   await verifyFooter('crew-log','crew-save',width);
   await page.getByRole('heading',{name:/Ghi Nhận Quân Số Mới/}).locator('..').locator('button').click();
   await page.locator('[data-hnl-pc-v3-form="crew-log"]').waitFor({state:'hidden'});
   await go('warehouse');await page.getByRole('button',{name:'Tạo phiếu',exact:true}).click({timeout:30000});
   await verifyFooter('warehouse','warehouse-save',width);
   await page.getByRole('heading',{name:'Tạo phiếu nhập / xuất kho',exact:true}).locator('..').locator('button').click();
   await page.locator('[data-hnl-pc-v3-form="warehouse"]').waitFor({state:'hidden'});
 }
 pass('Closing forms without submit preserves inventory',await ledger(),before);
 report.status='PASS';
 }catch(e){report.status='FAIL';report.error=String(e?.stack||e);if(page){console.log('SYNTHETIC_UI_DIAGNOSTIC '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,10000));await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});}throw e}
 finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill('SIGTERM')}
