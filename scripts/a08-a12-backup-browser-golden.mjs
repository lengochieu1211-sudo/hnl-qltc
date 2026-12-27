import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const project='demo-hnl-qltc-dev',web='http://127.0.0.1:4189',root='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
assert.equal(process.env.DEV_AUTO_TEST_ENV,'isolated-emulator');
assert.equal(process.env.VITE_APP_ENV,'DEV');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,project);
const env={...process.env,VITE_APP_ENV:'DEV',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1',VITE_RUNTIME_BACKEND:'firebase-only'};
for(const k of Object.keys(env))if(/^VITE_(FIREBASE_API_KEY|FIREBASE_AUTH_DOMAIN|FIREBASE_APP_ID|R2_GATEWAY_URL|HNL_AI_GATEWAY_URL)$/.test(k))delete env[k];
const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
const encode=v=>v===null?{nullValue:null}:v instanceof Date?{timestampValue:v.toISOString()}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:typeof v==='object'?{mapValue:{fields:fields(v)}}:typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
const fields=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encode(v)]));
const decode=v=>v?.mapValue?Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,x])=>[k,decode(x)])):v?.arrayValue?(v.arrayValue.values??[]).map(decode):v?.integerValue!==undefined?Number(v.integerValue):v?.doubleValue??v?.booleanValue??v?.stringValue??v?.timestampValue??null;
const docPath=(pid,c,id)=>'projects/'+pid+'/'+c+'/'+id;
async function seed(path,data){const r=await fetch(root+'/'+path,{method:'PATCH',headers,body:JSON.stringify({fields:fields(data)})});assert(r.ok,'Synthetic fixture '+path+': '+await r.text());}
async function read(path){const r=await fetch(root+'/'+path,{headers});if(r.status===404)return null;assert(r.ok,'Fixture read '+path+': '+r.status);const d=await r.json();return Object.fromEntries(Object.entries(d.fields??{}).map(([k,v])=>[k,decode(v)]));}
const dir='runtime-evidence/a08-a12-backup';fs.mkdirSync(dir,{recursive:true});
const report={status:'PENDING',project,checks:[]};
function pass(name,actual,expected){assert.deepEqual(actual,expected,name);report.checks.push(name);console.log('PASS '+name)}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const specimens=[
 {id:'legacy-qa-backup-a08',name:'QA A08 Legacy',location:'Khu vực A08 LEGACY',tag:'legacy',rate:120000,advance:35000,qty:17,privatePrice:77123},
 {id:'proj_qa-backup-a12',name:'QA A12 Modern',location:'Khu vực A12 MODERN',tag:'modern',rate:210000,advance:46000,qty:23,privatePrice:88234},
];
const [active,other]=specimens,ids=specimens.map(x=>x.id).sort();
const projectKey=(base,id)=>base+'_'+(id.startsWith('proj_')?id:'proj_'+id);
const keys=['teamPaymentRateBackup','projectChildCatalogBackup','projectAuxiliaryBackup'];
let server,browser,page;const dialogs=[];
const fx=f=>({parent:'PARENT-'+f.tag,child:'CHILD-'+f.tag,room:'ROOM-'+f.tag,stage:'STAGE-'+f.tag,team:'TEAM-'+f.tag,floor:'FLOOR-'+f.tag,group:'GROUP-'+f.tag,childName:'Khung QA '+f.tag,deviceName:'Thiet bi QA '+f.tag});
const structure=f=>({enabled:true,label:'Khu QA '+f.tag,groups:[{id:fx(f).group,name:'Nhóm QA '+f.tag,order:0}],defaultGroupId:fx(f).group});
const sortIds=xs=>xs.map(x=>x.projectId??x.id).sort();
function checkSections(data,expected){
 pass('Full coverage marker',data.backupCoverage,'full-project-v1');
 for(const key of keys){
  const section=data[key];assert(section,key+' absent');
  pass(key+' schema version',section.schemaVersion,1);
  pass(key+' exact project IDs',sortIds(section.projects),expected.map(x=>x.id).sort());
 }
 for(const f of expected){
  const x=fx(f),legacy=data.teamPaymentRateBackup.projects.find(p=>p.projectId===f.id),catalog=data.projectChildCatalogBackup.projects.find(p=>p.projectId===f.id),aux=data.projectAuxiliaryBackup.projects.find(p=>p.projectId===f.id);
  pass('Legacy price section '+f.tag,legacy.records.map(r=>[r.id,r.amount]),[['OLD-RATE-'+f.tag,1000+f.qty]]);
  pass('Catalog exact child identity '+f.tag,catalog.items.map(r=>[r.id,r.parentId,r.name]),[[x.child,x.parent,x.childName]]);
  pass('Catalog price formula '+f.tag,catalog.rates.map(r=>[r.childId,r.amount,r.expression,r.expressionPreset]),[[x.child,f.rate,String(f.rate/2)+'*2','dot_comma']]);
  pass('Catalog weight config '+f.tag,catalog.progressWeights,[{parentId:x.parent,revision:1,basisPoints:{[x.child]:10000}}]);
  pass('Payment exact team/period/amount '+f.tag,aux.payment.map(r=>[r.teamId,r.period,r.key,r.value]),[[x.team,'2026-12-15','advance',f.advance]]);
  pass('Warehouse order date '+f.tag,aux.orders.map(r=>[r.projectId,r.itemKey,r.expectedDeliveryDate]),[[f.id,'hnl-warehouse-order-expected-date','2027-01-'+(f.tag==='legacy'?'11':'22')]]);
  pass('Equipment master '+f.tag,aux.equipment.map(r=>[r.projectId,r.name,r.notes]),[[f.id,x.deviceName,'QA notes '+f.tag]]);
 }
}
function checkPrimary(data,f){
 const x=fx(f);
 pass('Project location '+f.tag,data.projectLocation,f.location);
 pass('Project contractor/inspector '+f.tag,[data.contractorName,data.inspectorName],['Contractor '+f.tag,'Inspector '+f.tag]);
 pass('Structure retained '+f.tag,data.sharedSettings?.structure,structure(f));
 pass('Nonbackup shared settings excluded '+f.tag,Object.prototype.hasOwnProperty.call(data.sharedSettings??{},'qaPrivateSentinel'),false);
 pass('Floor/group retained '+f.tag,data.floorPlans.map(r=>[r.id,r.structureGroupId]),[[x.floor,x.group]]);
 pass('Work volume and finance '+f.tag,data.workVolumes.map(r=>[r.id,r.planned,r.unitPrice]),[[x.parent,f.qty,f.privatePrice]]);
 pass('Room ID, stage ID and quantity '+f.tag,data.roomProgressList.map(r=>[r.id,r.subItems[0].id,r.subItems[0].workVolume,r.subItems[0].childCatalogId]),[[x.room,x.stage,f.qty,x.child]]);
 pass('Team identity '+f.tag,data.teams.map(r=>r.id),[x.team]);
}
function checkDump(data,expected){
 pass('Exact manifest IDs',sortIds(JSON.parse(data.construction_projects_list)),expected.map(f=>f.id).sort());
 for(const f of expected){
  const get=(base,parse=false)=>{const key=projectKey(base,f.id);assert(Object.hasOwn(data,key),'Missing backup key '+key);return parse?JSON.parse(data[key]):data[key]};
  pass('Canonical scoped project name '+f.tag,get('construction_project_name'),f.name);
  checkPrimary({projectLocation:get('construction_project_location'),contractorName:get('construction_contractor'),inspectorName:get('construction_inspector'),sharedSettings:get('construction_shared_settings',true),floorPlans:get('construction_floor_plans',true),workVolumes:get('construction_work_volumes',true),roomProgressList:get('construction_room_progress',true),teams:get('construction_teams',true)},f);
  if(!f.id.startsWith('proj_'))pass('No older suffix alias '+f.tag,Object.hasOwn(data,'construction_project_location_'+f.id),false);
 }
 checkSections(data,expected);
 for(const f of specimens.filter(f=>!expected.some(x=>x.id===f.id)))pass('Other project not leaked '+f.tag,Object.hasOwn(data,projectKey('construction_project_location',f.id)),false);
}
try{
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4189','--strictPort'],{env,stdio:'ignore'});
 let up=false;for(let i=0;i<120;i++){try{if((await fetch(web)).ok){up=true;break}}catch{}await wait(250)}assert(up,'Vite startup');
 browser=await chromium.launch();const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.addInitScript(()=>localStorage.setItem('app_number_format_preset','dot_comma'));
 await context.route('**/*',r=>{try{return ['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort()}catch{return r.abort()}});
 page=await context.newPage();page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
 await page.goto(web);await page.locator('[data-hnl-dev-test-role="ADMIN"]').click({timeout:60000});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 const who=await page.evaluate(async()=>{const {auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,project:auth.app.options.projectId,emulator:FIREBASE_EMULATOR_ENABLED,envProject:FIREBASE_EMULATOR_PROJECT_ID}});
 assert(who.uid&&who.emulator);assert.equal(who.email,'admin@hnl.test');assert.equal(who.project,project);assert.equal(who.envProject,project);
 for(const f of specimens){
  const x=fx(f),now=Date.now();
  await seed('projects/'+f.id,{id:f.id,name:f.name,ownerUid:who.uid,ownerEmail:who.email,createdAt:now,updatedAt:now,schemaVersion:3,dataSchemaVersion:6,projectLocation:f.location,contractorName:'Contractor '+f.tag,inspectorName:'Inspector '+f.tag});
  await seed(docPath(f.id,'settings','shared'),{structure:structure(f),updatedAt:now,updatedByUid:who.uid,qaPrivateSentinel:'SYNTHETIC-NOT-FOR-EXPORT'});
  for(const [c,id,row] of [
   ['teams',x.team,{id:x.team,name:'Đội '+f.tag,leader:'QA',defaultCount:2}],
   ['work_volumes',x.parent,{id:x.parent,workCategoryId:x.parent,title:'Trần '+f.tag,category:'Trần',unit:'m²',floor:'Tầng '+f.tag,floorId:x.floor,planned:f.qty,actual:0,status:'Đang thi công'}],
   ['work_volume_financials',x.parent,{id:x.parent,projectId:f.id,workVolumeId:x.parent,unitPrice:f.privatePrice}],
   ['floor_plans',x.floor,{id:x.floor,floorName:'Tầng '+f.tag,imageUrl:'',uploadedAt:'2026-12-21',structureGroupId:x.group}],
   ['rooms',x.room,{id:x.room,floorId:x.floor,floorName:'Tầng '+f.tag,roomName:'Căn '+f.tag,workCategory:'Trần '+f.tag,workCategoryId:x.parent,teamId:x.team,assignedTeam:'Đội '+f.tag,workVolume:f.qty,volumeUnit:'m²',x:10,y:10,width:10,height:10,frameStatus:'Đang làm',boardStatus:'Chưa làm',subItems:[{id:x.stage,name:x.childName,category:'Trần '+f.tag,workCategoryId:x.parent,childCatalogId:x.child,status:'Đang làm',inspectionStatus:'Chưa nghiệm thu',teamId:x.team,assignedTeam:'Đội '+f.tag,workVolume:f.qty,volumeUnit:'m²'}]}],
   ['team_payment_rates','OLD-RATE-'+f.tag,{categoryId:x.parent,childName:'Giá cũ '+f.tag,unit:'m²',amount:1000+f.qty,createdAt:new Date(now)}],
   ['warehouse_order_drafts','hnl-warehouse-order-expected-date',{itemKey:'hnl-warehouse-order-expected-date',projectId:f.id,quantity:0,kgPerUnit:null,quantityExpression:'',kgPerUnitExpression:'',expectedDeliveryDate:'2027-01-'+(f.tag==='legacy'?'11':'22'),updatedAt:now,updatedByUid:who.uid}],
  ])await seed(docPath(f.id,c,id),{...row,updatedAt:now,revision:1});
  await page.evaluate(async({f,x,uid})=>{
   const {auth,FIREBASE_EMULATOR_ENABLED}=await import('/src/lib/firebaseBase.ts');
   if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev'||auth.currentUser?.uid!==uid)throw Error('NOT_EMULATOR');
   const {writeProjectChildCatalog,writeProjectChildCatalogRate}=await import('/src/lib/projectChildCatalogStore.ts');
   const {saveProjectChildProgressWeights}=await import('/src/lib/projectChildProgressWeightStore.ts');
   const {persistPaymentCells}=await import('/src/lib/teamPaymentDraftStore.ts');
   const {saveEquipmentCatalogBatch}=await import('/src/lib/equipmentCatalog.ts');
   const child={id:x.child,parentId:x.parent,name:x.childName,originName:x.childName,unit:'m²',archived:false,revision:1};
   await writeProjectChildCatalog(f.id,uid,child);
   await writeProjectChildCatalogRate(f.id,uid,child,f.rate,0,{expression:String(f.rate/2)+'*2',expressionPreset:'dot_comma'});
   await saveProjectChildProgressWeights(f.id,uid,{parentId:x.parent,revision:1,basisPoints:{[x.child]:10000}},0,[child]);
   await persistPaymentCells(f.id,uid,x.team,[{period:'2026-12-15',key:'advance',type:'advance',after:f.advance}]);
   await saveEquipmentCatalogBatch(f.id,[{name:x.deviceName,unit:'Cái',category:'Thiết bị',brand:'QA',model:'QA',specifications:'QA',notes:'QA notes '+f.tag}]);
  },{f,x,uid:who.uid});
  pass('Server readback catalog rate '+f.tag,(await read(docPath(f.id,'work_child_catalog_rates',x.child)))?.amount,f.rate);
 }
 await page.evaluate(id=>{localStorage.setItem('active_project_id',id);sessionStorage.setItem('active_project_id',id)},active.id);
 await page.reload();
 await page.waitForFunction(async ids=>{const {getProjectsList}=await import('/src/App.tsx');return JSON.stringify(getProjectsList().map(p=>p.id).sort())===JSON.stringify(ids)},ids,{timeout:60000});
 await page.getByRole('button',{name:'Tiếp tục dự án',exact:true}).click({timeout:60000});
 await page.waitForFunction(id=>sessionStorage.getItem('active_project_id')===id,active.id,{timeout:60000});
 await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="config"]').click({timeout:60000});
 await page.getByText('Trung tâm đồng bộ & sao lưu',{exact:true}).click({timeout:60000});
 const exportScope=async(scope,selected=[])=>{
  await page.getByRole('button',{name:/Xuất bản sao JSON/}).click({timeout:60000});
  const picker=page.locator('[data-hnl-viewport-overlay="json-export-scope"]');
  await picker.getByRole('button',{name:scope==='active'?/^Dự án hiện tại/:scope==='selected'?/^Chọn nhiều dự án/:/^Tất cả dự án/}).click();
  if(scope==='selected'){
    // UI intentionally prevents unchecking the last selected project. Select
    // the requested targets first, then deselect the others.
    for(const f of selected)await picker.locator('label').filter({hasText:f.name}).locator('input[type="checkbox"]').setChecked(true);
    for(const f of specimens.filter(f=>!selected.some(x=>x.id===f.id)))await picker.locator('label').filter({hasText:f.name}).locator('input[type="checkbox"]').setChecked(false);
    for(const f of specimens)assert.equal(await picker.locator('label').filter({hasText:f.name}).locator('input[type="checkbox"]').isChecked(),selected.some(x=>x.id===f.id));
  }
  const promise=page.waitForEvent('download',{timeout:120000});
  await picker.getByRole('button',{name:'Xuất JSON',exact:true}).click();
  const downloaded=await promise,p=dir+'/export-'+scope+'.json';await downloaded.saveAs(p);
  const data=JSON.parse(fs.readFileSync(p,'utf8'));
  await page.getByRole('heading',{name:'Xuất tệp JSON thành công!',exact:true}).waitFor({timeout:60000});
  await page.screenshot({path:dir+'/export-'+scope+'.png'});
  await page.getByRole('button',{name:'Xác Nhận & Đóng',exact:true}).click();
  return data;
 };
 const single=await exportScope('active');
 pass('Active export preserves actual legacy ID',[single.backupType,single.project.id],['single-project',active.id]);checkPrimary(single.data,active);checkSections(single,[active]);
 checkDump(await exportScope('selected',[other]),[other]);
 checkDump(await exportScope('all'),specimens);
 const beforeVersions=await page.evaluate(async()=>{const {getAllBackupVersions}=await import('/src/utils/backupDb.ts');return (await getAllBackupVersions()).map(v=>v.id)});
 await page.getByRole('button',{name:'Tạo điểm phục hồi',exact:true}).click({timeout:60000});
 // Wait for the actual finished UI row before reading IndexedDB, and await the
 // asynchronous database lookup explicitly (waitForFunction may treat a Promise as truthy).
 await page.getByText('Thủ Công (Bút bấm)',{exact:true}).waitFor({timeout:120000});
 let version;
 for(let i=0;i<120;i++){
   version=await page.evaluate(async before=>{const {getAllBackupVersions}=await import('/src/utils/backupDb.ts');return (await getAllBackupVersions()).find(v=>v.type==='manual'&&!before.includes(v.id))},beforeVersions);
   if(version)break;
   await wait(500);
 }
 assert(version);pass('Local version owner and scope',[version.ownerUid,version.backupType],[who.uid,'full-system']);checkDump(version.data,specimens);
 fs.writeFileSync(dir+'/local-version.json',JSON.stringify(version,null,2));
 await page.getByText('Thủ Công (Bút bấm)',{exact:true}).waitFor({timeout:60000});
 await page.screenshot({path:dir+'/manual-version.png'});
 const activeChild=fx(active),changedPrice=active.rate+1111;
 await page.evaluate(async({projectId,x,uid,changedPrice})=>{
  const {auth,FIREBASE_EMULATOR_ENABLED}=await import('/src/lib/firebaseBase.ts');
  if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev'||auth.currentUser?.uid!==uid)throw Error('NOT_EMULATOR');
  const {writeProjectChildCatalogRate}=await import('/src/lib/projectChildCatalogStore.ts');
  await writeProjectChildCatalogRate(projectId,uid,{id:x.child,parentId:x.parent,name:x.childName,originName:x.childName,unit:'m²',archived:false,revision:1},changedPrice,1);
 },{projectId:active.id,x:activeChild,uid:who.uid,changedPrice});
 const snapshot=()=>Promise.all(specimens.map(f=>read(docPath(f.id,'work_child_catalog_rates',fx(f).child))));
 const before=await snapshot();pass('New live catalog price saved',before[0].amount,changedPrice);
 const manualRow=page.getByText('Thủ Công (Bút bấm)',{exact:true}).locator('xpath=ancestor::div[.//button[normalize-space()="Khôi phục bản này"]][1]');
 await manualRow.getByRole('button',{name:'Khôi phục bản này',exact:true}).click();
 const restoreHeading=page.getByRole('heading',{name:/Đồng bộ & nhập dự án/});
 await restoreHeading.waitFor({timeout:60000});
 for(const f of specimens)await page.getByText('ID: '+f.id,{exact:true}).waitFor({timeout:60000});
 pass('Version opening does not write protected prices',await snapshot(),before);
 await page.getByRole('button',{name:'Đối chiếu trước khi nhập',exact:true}).click();
 const reviews=page.locator('[data-hnl-child-rate-restore-review]');
 await reviews.first().waitFor({timeout:120000});
 pass('Version review identifies exact two projects',await reviews.evaluateAll(nodes=>nodes.map(n=>n.dataset.hnlChildRateRestoreReview).sort()),ids);
 const changed=page.locator('[data-hnl-child-rate-restore-review="'+active.id+'"] [data-hnl-child-rate-restore-row="'+activeChild.child+'"]');
 await changed.waitFor({timeout:60000});const reviewText=await changed.innerText();
 pass('Review protects changed existing price',[reviewText.includes(active.rate.toLocaleString('vi-VN')+' đ'),reviewText.includes(changedPrice.toLocaleString('vi-VN')+' đ'),reviewText.includes('Giữ nguyên')],[true,true,true]);
 pass('Comparison preflight does not write values',await snapshot(),before);
 const weightReview=page.locator('[data-hnl-child-rate-restore-review="'+active.id+'"] [data-hnl-weight-restore-parent="'+activeChild.parent+'"]');
 await weightReview.waitFor({timeout:60000});
 const weightText=await weightReview.innerText();
 pass('A13 actual weight review shows both 100% values and protection',[weightText.includes('Giữ nguyên'),(weightText.match(/100%/g)||[]).length],[true,2]);
 const aux=page.locator('[data-hnl-child-rate-restore-review="'+active.id+'"] [data-hnl-aux-restore-review]');
 await aux.waitFor({timeout:60000});
 pass('A14 actual auxiliary comparison preserves existing equipment and order',(await aux.innerText()).includes('giữ nguyên 1'),true);
 const collision=await page.evaluate(async({data,pid,uid,label})=>{
  const {auth,FIREBASE_EMULATOR_ENABLED,getCurrentRealFirebaseUser}=await import('/src/lib/firebaseBase.ts');
  if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev'||auth.currentUser?.uid!==uid)throw Error('NOT_EMULATOR');
  const {extractProjectsFromImportData}=await import('/src/utils/dataNormalizer.ts');
  const {prepareJsonRestoreProject}=await import('/src/lib/projectJsonRestorePlan.ts');
  const {equipmentCatalogId}=await import('/src/lib/equipmentCatalog.ts');
  const backup=structuredClone(data),target=backup.projectAuxiliaryBackup.projects.find(p=>p.projectId===pid);
  const name='QA new equipment alias conflict';
  target.equipment.push({...target.equipment[0],id:equipmentCatalogId(name),name,displayName:label});
  const candidate=extractProjectsFromImportData(backup).find(p=>p.id===pid);
  try{await prepareJsonRestoreProject({candidate,action:'SMART_MERGE'},backup,getCurrentRealFirebaseUser());return 'unexpected success';}catch(e){return String(e.message||e);}
 },{data:version.data,pid:active.id,uid:who.uid,label:activeChild.deviceName});
 pass('A14 conflicting equipment in backup rejected during no-write preflight',collision.includes('trùng tên/nhãn hiện hành'),true);
 pass('A14 collision preflight leaves live prices unchanged',await snapshot(),before);

 await page.setViewportSize({width:320,height:720});await changed.scrollIntoViewIfNeeded();
 pass('320px review no page overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:dir+'/version-restore-review-320.png'});
 await page.setViewportSize({width:1440,height:900});
 // Cancel the actual UI preflight; full commit semantics have separate JSON QA.
 await page.getByRole('button',{name:'Hủy bỏ',exact:true}).click();
 await restoreHeading.waitFor({state:'hidden',timeout:60000});pass('Cancel recovery leaves both rates intact',await snapshot(),before);
 report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e?.stack||e);report.dialogs=dialogs;if(page){console.log('A08-A12_UI_DIAGNOSTIC '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,5000));console.log('A08-A12_DIALOGS '+JSON.stringify(dialogs));await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});}throw e}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill('SIGTERM')}

