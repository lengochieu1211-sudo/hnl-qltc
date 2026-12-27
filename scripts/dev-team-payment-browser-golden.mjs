import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import * as XLSX from 'xlsx';
const testProjectRates=process.env.HNL_QA_TEST_PROJECT_RATES==='1';
const testTeamActions=process.env.HNL_QA_TEST_TEAM_ACTIONS==='1';
const testRateBackup=process.env.HNL_QA_TEST_RATE_BACKUP==='1';
const testWebPayment=process.env.HNL_QA_TEST_WEB_PAYMENT==='1';
const project='demo-hnl-qltc-dev',pid='qa-isolated-team-payment-project',web='http://127.0.0.1:4179';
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
const dir='runtime-evidence/dev-team-payment';fs.mkdirSync(dir,{recursive:true});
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
 await page.goto(web);await page.locator('[data-hnl-dev-test-role="ADMIN"]').click({timeout:60000});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 const who=await page.evaluate(async()=>{const {auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,project:auth.app.options.projectId,emulator:FIREBASE_EMULATOR_ENABLED,envProject:FIREBASE_EMULATOR_PROJECT_ID}});
 assert(who.uid);assert.equal(who.email,'admin@hnl.test');assert.equal(who.project,project);assert.equal(who.envProject,project);assert(who.emulator);
 const uid=who.uid;await seed('projects/'+pid,{id:pid,name:'QA Isolated Team Payment',ownerUid:uid,ownerEmail:who.email,createdAt:Date.now(),updatedAt:Date.now(),...(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1'?{schemaVersion:3,dataSchemaVersion:6}:{})});
 // Direct fixtures store business records in subcollections. Mark the root with
 // the same schema version as the real writer so canonical server-only backup
 // reconstructs those collections rather than treating the root as legacy data.
 if(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1')pass('Direct fixture has canonical subcollection schema',(await get('projects/'+pid))?.schemaVersion,3);

 const team={id:'TEAM-QA-PAY',name:'Đội QA Thanh Toán',leader:'QA',defaultCount:2};
 const category={id:'CAT-QA',workCategoryId:'CAT-QA',title:'Trần QA',floor:'Tầng QA',floorId:'F-QA',category:'Trần',unit:'m²',planned:70,actual:0,unitPrice:987654,status:'Đang thi công'};
 const catalogId='QA-CHILD-FRAME';
 const floor={id:'F-QA',floorName:'Tầng QA',imageUrl:'',uploadedAt:'2026-12-21'};
 const room=(id,qty,status)=>({id,floorId:floor.id,floorName:floor.floorName,roomName:id,workCategory:category.title,workCategoryId:category.id,teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²',x:10,y:10,width:10,height:10,frameStatus:status,boardStatus:'Chưa làm',subItems:[{id:'SUB-'+id,name:'Lắp khung',category:category.title,workCategoryId:category.id,status,inspectionStatus:'Chưa nghiệm thu',teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²',...(testProjectRates?{childCatalogId:catalogId}:{})}]});
 const equipment={id:'QA-EQUIPMENT-ISSUE',type:'out',itemKind:'equipment',materialName:'Áo công nhân ngắn tay',unit:'Cái',quantity:33,sourceTeamId:team.id,date:'2026-12-15',location:'Kho QA',handler:'QA'};
 const payload={inventory:[{...equipment,id:'QA-EQUIPMENT-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined},equipment],materialNorms:[],workVolumes:[category],floorPlans:[floor],defects:[],roomProgressList:[room('QA-R101',12,'Đang làm'),room('QA-R102',8,'Đã hoàn thành'),room('QA-R103',50,'Chưa làm')],checklist:[],crewRecords:[],teams:[team]};
 if(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1'){
   // The rate sizing test needs fixtures, not the unrelated full project restore path.
   // The root endpoint is hard-coded to the loopback emulator and browser login/rules stay active.
   const encodeValue=v=>Array.isArray(v)?{arrayValue:{values:v.map(encodeValue)}}:
     v && typeof v==='object'?{mapValue:{fields:encodeFields(v)}}:encode(v);
   const encodeFields=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encodeValue(v)]));
   // Seed a coherent V6 snapshot, including financial isolation and the immutable
   // derived warehouse identity. A direct emulator fixture must match the real
   // storage contract before exercising full JSON merge under Firestore Rules.
   const fixtureTime=Date.now();
   const businessVolumes=payload.workVolumes.map(({unitPrice,...row})=>row);
   const privateFinancials=payload.workVolumes.map(row=>({id:row.id,projectId:pid,workVolumeId:row.id,unitPrice:row.unitPrice}));
   const equipmentKey='equipment-ao-cong-nhan-ngan-tay--cai';
   const ledgerRows=payload.inventory.map(row=>({...row,materialKey:equipmentKey,materialId:null}));
   const balances=[{id:equipmentKey,projectId:pid,itemKind:'equipment',materialId:null,materialName:equipment.materialName,unit:equipment.unit,onHand:0,updatedByUid:uid}];
   for(const [collection,docs] of [['teams',payload.teams],['rooms',payload.roomProgressList],['work_volumes',businessVolumes],['work_volume_financials',privateFinancials],['floor_plans',payload.floorPlans],['inventory',ledgerRows],['inventory_balances',balances]]){
     for(const doc of docs){
       const r=await fetch(root+'/'+docPath(collection,doc.id),{method:'PATCH',headers,body:JSON.stringify({fields:encodeFields({...doc,updatedAt:fixtureTime,revision:1})})});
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
 if(testProjectRates){
   // Explicitly linked synthetic stages use catalog pricing; unlinked historical
   // rows intentionally keep their separate legacy price and billing identity.
   await page.evaluate(async({pid,uid,catalogId})=>{
     const {auth,FIREBASE_EMULATOR_ENABLED}=await import('/src/lib/firebaseBase.ts');
     if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('NOT_EMULATOR');
     const {writeProjectChildCatalog}=await import('/src/lib/projectChildCatalogStore.ts');
     await writeProjectChildCatalog(pid,uid,{id:catalogId,parentId:'CAT-QA',name:'Lắp khung',originName:'Lắp khung',unit:'m²',archived:false,revision:1});
   },{pid,uid,catalogId});
 }
 const navigateVolume=async()=>{
   const target=page.locator('[data-hnl-nav-tab="volume"]:visible');
   const more=page.locator('[data-hnl-nav-tab="more"]:visible');
   // A fresh client initially has neither navigation control while the
   // authenticated shell loads. Choose desktop/mobile only after it mounts.
   await target.or(more).first().waitFor({state:'visible',timeout:60000});
   if(!(await target.count()))await more.click({timeout:60000});
   await target.click({timeout:90000});
   await page.locator('[data-hnl-child-catalog-entry="CAT-QA"]:visible').waitFor({timeout:60000});
 };
 const openCatalog=async()=>{
   await page.locator('[data-hnl-child-catalog-entry="CAT-QA"]:visible').click({timeout:30000});
   const sheet=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
   await sheet.getByRole('button',{name:'Thêm hạng mục con',exact:true}).click({trial:true,timeout:60000});
   return sheet;
 };
 const closeCatalog=async(sheet)=>{
   await sheet.getByRole('button',{name:'Đóng Danh mục hạng mục con',exact:true}).click();
   await sheet.waitFor({state:'hidden'});
 };
 const openTeam=async()=>{
   await page.locator('[data-hnl-nav-tab="crew"]:visible').click({timeout:90000});
   await page.locator('#crew-subtab-navigation button').nth(1).click({timeout:90000});
   await page.locator('[data-hnl-team-statistics-team-id="'+team.id+'"] button').click({timeout:60000});
   await page.locator('[data-hnl-team-statistics-excel]').waitFor({timeout:60000});
 };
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
  pass('Both compact mobile name actions stay within small viewport',
    await Promise.all([save,cancel].map(locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&el.offsetWidth>=24&&el.offsetWidth<=30&&el.offsetHeight>=24&&el.offsetHeight<=30}))),[true,true]);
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
 if(process.env.HNL_QA_TEST_COMPACT_EQUIPMENT==='1'){
  await page.locator('[data-hnl-crew-equipment-tab]').click();
  const reportBox=page.locator('[data-hnl-team-equipment-report]');
  const tableBox=reportBox.locator('[data-hnl-team-equipment-table]');
  const quantity=tableBox.getByRole('button',{name:'Xem phiếu xuất Áo công nhân ngắn tay · 33',exact:true});
  await quantity.waitFor({timeout:30000});
  for(const width of [1440,393,320]){
   await page.setViewportSize({width,height:900});
   await quantity.click({trial:true});
   const layout=await tableBox.evaluate(el=>({box:el.getBoundingClientRect().width,parent:el.parentElement.getBoundingClientRect().width,scroll:el.scrollWidth,client:el.clientWidth,left:Math.abs(el.getBoundingClientRect().left-el.parentElement.getBoundingClientRect().left)}));
   pass('Equipment table is left aligned at '+width,layout.left<=1,true);
   pass('Equipment table fits without horizontal overflow at '+width,layout.scroll<=layout.client+1,true);
   pass('Equipment table is compact on PC and full width on phones at '+width,width===1440?layout.box<=513&&layout.parent-layout.box>=100:Math.abs(layout.parent-layout.box)<=1,true);
   await page.screenshot({path:dir+'/team-equipment-compact-'+width+'.png'});
  }
  await quantity.click();
  const history=page.locator('[data-hnl-settings-sheet="team-issued-vouchers"]');
  await history.getByText('Chi tiết xuất kho',{exact:true}).waitFor({timeout:30000});
  pass('Equipment quantity still opens matching voucher history',await history.locator('[data-hnl-team-equipment-voucher="QA-EQUIPMENT-ISSUE"]').count()>0,true);
  await history.locator('[data-hnl-sheet-header-back]').click();
  await history.waitFor({state:'hidden'});
  await page.setViewportSize({width:1440,height:900});
 }
 if(testTeamActions){
  const actions=page.locator('[data-hnl-team-statistics-actions="true"]');
  const close=page.locator('[data-hnl-team-statistics-close="true"]');
  const body=page.locator('[data-hnl-crew-team-modal-body="true"]');
  pass('One close action outside the footer', [await close.count(),await actions.locator('[data-hnl-team-statistics-close]').count()],[1,0]);
  pass('Footer has only Excel; catalog owns prices',await actions.getByRole('button').allTextContents().then(rows=>rows.map(x=>x.trim())),['Tải Excel']);
  for(const width of [1440,393,320]){
   await page.setViewportSize({width,height:800});
   const buttonStyles=await actions.getByRole('button').evaluateAll(nodes=>nodes.map(node=>{
    const s=getComputedStyle(node);const icon=node.querySelector('svg')?.getBoundingClientRect();
    return [s.fontSize,s.fontWeight,s.borderRadius,Math.round(icon?.width||0),node.offsetHeight];
   }));
   pass('Excel button retains bold 13px text, rounded corners and icon at '+width,
     buttonStyles.length===1&&buttonStyles.every(s=>s[0]==='13px'&&s[1]==='700'&&parseFloat(s[2])>0&&s[3]===16&&s[4]>=44),true);
  }
  for(const width of [1440,393,320]){
   await page.setViewportSize({width,height:width>=1000?900:720});
   await actions.waitFor({state:'visible'});
   // Visible is not the same as settled: the modal can animate on a PC/mobile
   // breakpoint switch. Wait for Playwright's stable/clickable geometry without
   // clicking either control before measuring the hit target and alignment.
   await close.click({trial:true});
   for(const button of await actions.getByRole('button').all()) await button.click({trial:true});
   const buttons=await actions.getByRole('button').evaluateAll(list=>list.map(el=>{
    const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,right:b.right};
   }));
   const header=await close.boundingBox();
   const footer=await actions.boundingBox();
   assert(header&&footer);
   console.log('TEAM_ACTIONS_GEOMETRY',JSON.stringify({width,buttons,header,footer}));
   pass('Visible 44px Excel hit target and separate close at '+width,
    buttons.length===1&&buttons.every(b=>b.height>=44&&b.x>=0&&b.right<=width+1)
    &&header.width>=44&&header.height>=44&&header.y>=0&&header.y+44<footer.y,true);
   if(width<640)pass('Mobile single action fills footer at '+width,await actions.evaluate(el=>{const b=el.querySelector('button').getBoundingClientRect(),s=getComputedStyle(el);return Math.abs(b.width-(el.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)))<=1}),true);
   // Set the scroll fixture height before measuring: the whole modal is
   // centered, so resizing its body moves the header, scrolling does not.
   const originalMaxHeight=await body.evaluate(el=>{
    const before=el.style.maxHeight;el.style.maxHeight='45px';el.scrollTop=0;return before;
   });
   const headerY=(await close.boundingBox()).y;
   const scrolled=await body.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop;});
   assert(scrolled>0,'fixture needs a scrollable team report');
   pass('Header close stays fixed during content scroll at '+width,Math.abs((await close.boundingBox()).y-headerY)<=1,true);
   await body.evaluate((el,value)=>{el.scrollTop=0;el.style.maxHeight=value;},originalMaxHeight);
   await page.screenshot({path:dir+'/team-actions-'+width+'.png'});
  }
  await page.setViewportSize({width:1440,height:900});
  for(let i=1;i<=8;i++){
   const id='QA-FILTER-DEF-'+i;
   await seed(docPath('defects',id),{id,teamId:team.id,assignedTo:team.name,status:'Mới phát hiện',title:'Defect QA '+i,description:'Defect thử bố cục '+i,floorId:floor.id,floorName:floor.floorName,roomId:'QA-R101',createdAt:Date.now(),updatedAt:Date.now()});
  }
  await page.getByRole('button',{name:/^Danh sách Defect/}).click();
  const defectFilters=page.getByRole('group',{name:'Lọc Defect của đội'});
  await defectFilters.getByRole('button',{name:'Tất cả (8)',exact:true}).waitFor({timeout:30000});
  const defectSort=page.locator('[data-hnl-team-defect-sort]');
  for(const width of [1440,1280,393,320]){
    await page.setViewportSize({width,height:720});
    const open=defectFilters.getByRole('button',{name:/^Cần sửa/});
    await open.click({trial:true});
    const size=await defectFilters.evaluate(el=>({box:el.getBoundingClientRect().width,outer:el.parentElement.getBoundingClientRect().width,buttons:[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect().width)}));
    pass('Three Defect filters visible at '+width,size.buttons.length,3);
    const [filters,sort]=await Promise.all([defectFilters.boundingBox(),defectSort.boundingBox()]);assert(filters&&sort);
    if(width>=1280){
     pass('Desktop Defect filters fit label widths instead of stretching at '+width,size.box<=340&&size.outer-size.box>=100&&size.buttons.every(x=>x<=115),true);
     pass('Desktop Defect filters and Quick Sort align in one row at '+width,sort.x>=filters.x+filters.width-1&&Math.abs(sort.y+sort.height/2-filters.y-filters.height/2)<=2,true);
    } else {
     pass('Phone Defect filters still share the row at '+width,Math.abs(size.box-size.outer)<=1&&Math.max(...size.buttons)-Math.min(...size.buttons)<=1,true);
     pass('Phone Quick Sort stays below all three filters at '+width,sort.y>=filters.y+filters.height-1,true);
    }
  }
  await defectFilters.getByRole('button',{name:/^Cần sửa/}).click();
  pass('Defect scope selection is unchanged',await defectFilters.getByRole('button',{name:/^Cần sửa/}).getAttribute('aria-pressed'),'true');
  await defectFilters.getByRole('button',{name:/^Tất cả/}).click();
  const tombstoneFixture=async (collection,ids)=>{
   const before=await Promise.all(ids.map(id=>get(docPath(collection,id))));
   const writes=ids.map((id,i)=>{
    const old=before[i];assert(old,'Fixture vanished '+id);
    const deletedAt=Math.max(Date.now(),Number(old.updatedAt||0)+1);
    const patch={deleted:true,deletedAt,updatedAt:deletedAt,revision:Math.max(Number(old.revision||0)+1,1),deletedByUid:uid,deletedBy:uid,updatedByUid:uid,updatedByEmail:who.email,updatedByDeviceId:'qa-fixture',updatedByDeviceName:'QA Fixture'};
    return {update:{name:'projects/'+project+'/databases/(default)/documents/'+docPath(collection,id),fields:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,encode(v)]))},updateMask:{fieldPaths:Object.keys(patch)}};
   });
   const response=await fetch(root+':commit',{method:'POST',headers,body:JSON.stringify({writes})});
   assert(response.ok,'Atomic fixture tombstones '+collection+': '+await response.text());
   const readback=await Promise.all(ids.map(id=>get(docPath(collection,id))));
   pass('Fixture tombstones confirmed by emulator '+collection,readback.map(doc=>Boolean(doc?.deleted&&doc.deletedAt)),ids.map(()=>true));
  };
  await tombstoneFixture('defects',Array.from({length:8},(_,i)=>'QA-FILTER-DEF-'+(i+1)));
  await page.setViewportSize({width:1440,height:900});
  const historyRows=Array.from({length:6},(_,index)=>{
   const i=index+1,id='QA-SORT-LOG-'+i;
   return {id,teamId:team.id,teamName:team.name,date:'2026-12-'+(10+i),workerCount:1,floorId:floor.id,floorName:floor.floorName,taskDescription:'Nhật ký QA '+i,createdAt:Date.now(),updatedAt:Date.now()};
  });
  const historyCommit=await fetch(root+':commit',{method:'POST',headers,body:JSON.stringify({writes:historyRows.map(doc=>({update:{name:'projects/'+project+'/databases/(default)/documents/'+docPath('crew_records',doc.id),fields:Object.fromEntries(Object.entries(doc).map(([k,v])=>[k,encode(v)]))}}))})});
  assert(historyCommit.ok,'Atomic history fixture: '+await historyCommit.text());
  const historyReadback=await Promise.all(historyRows.map(doc=>get(docPath('crew_records',doc.id))));
  pass('All six history fixture records confirmed by emulator',historyReadback.map(doc=>doc?.taskDescription),historyRows.map(doc=>doc.taskDescription));
  const historyTab=page.getByRole('button',{name:'Lịch sử nhật ký (6)',exact:true});
  try{await historyTab.waitFor({state:'visible',timeout:10000});}catch{await page.reload();await openTeam();await historyTab.waitFor({state:'visible',timeout:60000});}
  await historyTab.click();
  const historySort=page.locator('[data-hnl-team-history-sort]');
  await historySort.getByText('Sắp xếp nhanh:',{exact:true}).waitFor({timeout:30000});
  pass('Crew history quick sort aligns left on desktop',await historySort.evaluate(el=>{
   const bar=[...el.children].find(c=>c.getBoundingClientRect().width>0);
   return !!bar&&Math.abs(bar.getBoundingClientRect().left-el.getBoundingClientRect().left-4)<=2;
  }),true);
  await tombstoneFixture('crew_records',historyRows.map(doc=>doc.id));
  const zeroHistory=page.getByRole('button',{name:'Lịch sử nhật ký (0)',exact:true});
  try{await zeroHistory.waitFor({state:'visible',timeout:10000});}catch{await page.reload();await openTeam();await zeroHistory.waitFor({state:'visible',timeout:60000});}
  await page.getByRole('button',{name:/^Căn \/ Phòng đang làm/}).click();
 }

 if(testProjectRates){
  const modalClose=page.locator('[data-hnl-team-statistics-close]');
  await modalClose.click();
  await modalClose.waitFor({state:'hidden'});
  await navigateVolume();
  let rateSheet=await openCatalog();
  const currentRow=()=>rateSheet.locator('[data-hnl-current-child="catalog"]').filter({has:page.getByRole('button',{name:'Sửa Lắp khung',exact:true})});
  const priceInput=()=>rateSheet.locator('[data-hnl-child-edit-price] input');
  const waitPrice=async(display)=>currentRow().locator('[role=cell]').nth(3).filter({hasText:display+' đ'}).waitFor({timeout:60000});
  const editRate=async()=>{
   const pencil=currentRow().getByRole('button',{name:'Sửa Lắp khung',exact:true});
   await pencil.click({timeout:60000});
   await priceInput().waitFor();
  };
  const readRates=async()=>{
    const r=await fetch(root+'/projects/'+pid+'/work_child_catalog_rates',{headers});
    assert(r.ok);return (await r.json()).documents??[];
  };
  const rawRoomStages=async()=>Promise.all(['QA-R101','QA-R102','QA-R103'].map(async id=>{
   const r=await fetch(root+'/'+docPath('rooms',id),{headers});assert(r.ok);
   const d=await r.json();return d.fields.subItems;
  }));
  const roomStagesBefore=await rawRoomStages();
  pass('Single shared child catalog row',await rateSheet.locator('[data-hnl-current-child]').count(),1);
  const row=currentRow();
  await row.getByText('70',{exact:true}).waitFor();
  pass('Catalog summary shows original 70 m² assigned and 8 completed',await row.locator('[data-hnl-child-progress-summary]').evaluate(el=>[el.querySelector('span b')?.textContent,el.querySelector('button')?.textContent]),['70','8']);
  pass('No editable price before pressing the common pencil',await priceInput().count(),0);
  pass('Single common pencil glyph',await row.locator('[data-hnl-child-catalog-edit] svg').count(),1);
  await editRate();
  pass('One pencil opens approved name, unit, weight and price controls',[
    await rateSheet.getByLabel('Tên',{exact:true}).count(),await rateSheet.getByLabel('ĐVT',{exact:true}).count(),
    await rateSheet.getByLabel('Tỷ trọng Lắp khung',{exact:true}).count(),await priceInput().count()],[1,1,1,1]);
  pass('No price schedule or duplicate legacy edit controls',await rateSheet.locator('form input[type=date], form input[type=checkbox], [data-hnl-open-project-team-rates]').count(),0);
  await priceInput().fill('=25.000*4');
  await rateSheet.getByRole('button',{name:'Lưu',exact:true}).click();
  await waitPrice('100.000');
  const first=await readRates();
  pass('Real catalog save creates exactly one stable rate with raw expression',
    [first.length,first[0].name.split('/').at(-1),decode(first[0].fields.amount),decode(first[0].fields.expression)],
    [1,catalogId,100000,'=25.000*4']);
  await editRate();
  await priceInput().focus();
  pass('Raw source formula reopens unchanged',await priceInput().inputValue(),'=25.000*4');
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','comma_dot');window.dispatchEvent(new Event('app_settings_changed'));});
  await priceInput().fill('125,000');
  await rateSheet.getByRole('button',{name:'Lưu',exact:true}).click();
  await waitPrice('125,000');
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','dot_comma');window.dispatchEvent(new Event('app_settings_changed'));});
  // The formatter is globally reactive in mounted screens, but a deliberate
  // reload/reopen also guards against reading the stale formatted text.
  await closeCatalog(rateSheet);
  rateSheet=await openCatalog();
  await waitPrice('125.000');
  const second=await readRates();
  pass('Same catalog ID, one current record, incremented revision',
    [second.length,second[0].name,decode(second[0].fields.revision)],[1,first[0].name,2]);
  const setProjectPrice=async(value,display,previousRaw)=>{
   pass('No duplicate Quick Edit launcher inside catalog dialog',await rateSheet.getByRole('button',{name:'Bảng chỉnh nhanh',exact:true}).count(),0);
   await closeCatalog(rateSheet);
   await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
   await page.getByRole('menuitem',{name:'Bảng chỉnh nhanh',exact:true}).click();
   const quickGrid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   await quickGrid.getByRole('button',{name:'Hạng mục con',exact:true}).click();
   await page.locator('[data-hnl-child-rate-quick-grid]').waitFor({state:'attached'});
   await quickGrid.locator('[data-column-key="price"] input').first().waitFor({state:'visible',timeout:60000});
   pass('Central child rate grid is project-wide without team or period selectors',await quickGrid.locator('[data-hnl-payment-quick-scope]').count(),0);
   const quickRow=quickGrid.locator('tbody tr').filter({has:page.locator('input[value="Lắp khung"]')});
   const cell=quickRow.locator('[data-column-key="price"]');
   await cell.dblclick();
   const input=cell.locator('input');
   await input.focus();
   await page.waitForFunction(({id,raw})=>{
    const i=Array.from(document.querySelectorAll('[data-hnl-pc-v32-window="quick-grid"] [data-column-key="price"] input')).find(x=>x.closest('[data-row-key]')?.dataset.rowKey===id);
    return i&&document.activeElement===i&&i.value===raw&&!i.readOnly;
   },{id:catalogId,raw:previousRaw});
   await input.press('Control+a');
   await input.fill(value);
   pass('Quick rate raw input exactly matches entered expression',await input.inputValue(),value);
   await input.press('Tab');
   await quickGrid.getByRole('button',{name:/^Lưu thay đổi/}).click();
   await quickGrid.getByRole('button',{name:/Lưu thay đổi.*0/}).waitFor({timeout:60000});
   await page.waitForFunction(expected=>Array.from(document.querySelectorAll('[data-hnl-pc-v32-window="quick-grid"] [data-column-key="price"] input')).some(el=>el.value.replace(/\D/g,'')===expected),display.replace(/\D/g,''));
   await quickGrid.getByRole('button',{name:'Đóng',exact:true}).click();
   await quickGrid.waitFor({state:'hidden'});
   rateSheet=await openCatalog();
   await waitPrice(display);
  };
  await setProjectPrice('=125.000+100','125.100','125000');
  const quickRates=await readRates();
  pass('Quick edit writes formula to the same catalog record',
    [quickRates.length,quickRates[0].name,decode(quickRates[0].fields.amount),decode(quickRates[0].fields.expression)],
    [1,first[0].name,125100,'=125.000+100']);
  await editRate();
  await priceInput().focus();
  pass('Catalog pencil reopens formula written through Quick Edit',await priceInput().inputValue(),'=125.000+100');
  await rateSheet.getByRole('button',{name:'Hủy',exact:true}).click();
  await setProjectPrice('125000','125.000','=125.000+100');
  // Exercise the actual project-bound Quick Edit entry point against Firestore.
  // A one-child fixture must total 100%; the pure golden covers multi-child
  // precision and complete-group checks without altering this payment fixture.
  const rateBeforeWeight=await readRates(),weightDoc=docPath('work_child_progress_weights',category.id);
  pass('No implicit progress weight created by price edits',await get(weightDoc),null);
  await closeCatalog(rateSheet);
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
  await page.getByRole('menuitem',{name:'Bảng chỉnh nhanh',exact:true}).click();
  const weightGrid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
  await weightGrid.getByRole('button',{name:'Hạng mục con',exact:true}).click();
  const weightCell=weightGrid.locator('[data-row-key="'+catalogId+'"][data-column-key="weight"]');
  await weightCell.locator('input').waitFor({state:'visible',timeout:60000});
  pass('Quick Edit shows new optional progress weight column',await weightCell.locator('input').inputValue(),'');
  const fillWeight=async(value)=>{
    await weightCell.dblclick();
    const input=weightCell.locator('input');
    await input.fill(value);
    await input.press('Tab');
  };
  await fillWeight('99%');
  const oldDialogs=dialogs.length;
  await weightGrid.getByRole('button',{name:/^Lưu thay đổi/}).click();
  for(let i=0;i<100&&dialogs.length===oldDialogs;i++)await wait(100);
  pass('Partial group rejects save and retains the Excel-style draft',dialogs.slice(oldDialogs).some(x=>/tổng 100%/.test(x)),true);
  pass('Partial weight did not create a document',await get(weightDoc),null);
  pass('Rejected weight retained draft',await weightCell.locator('input').inputValue(),'99%');
  // Workbook import is separate from report exports; use the actual toolbar
  // download bytes with hidden identity metadata and re-upload to the same UI.
  await weightGrid.getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();
  const excelControls=page.locator('[data-hnl-child-catalog-excel]');
  await excelControls.waitFor();
  const exportCatalogWorkbook=async(path)=>{
    const downloaded=page.waitForEvent('download',{timeout:60000});
    await excelControls.getByRole('button',{name:'Xuất Excel',exact:true}).click();
    const download=await downloaded;await download.saveAs(path);
    return XLSX.read(fs.readFileSync(path),{type:'buffer',cellFormula:true,cellStyles:true});
  };
  const importCatalogWorkbook=async(path,status)=>{
    await excelControls.locator('input[type=file]').setInputFiles(path);
    await excelControls.getByRole('status').filter({hasText:status}).waitFor({timeout:60000});
  };
  const templatePath=dir+'/catalog-quick-template-empty.xlsx';
  const workbook=await exportCatalogWorkbook(templatePath);
  const sheet=workbook.Sheets['Hạng mục con - Chỉnh sửa'];assert(sheet);
  pass('Catalog Excel template contains the stable identity, price and weight columns',
    [sheet.K1.v,sheet.J1.v,sheet.K2?.v??''],['Tỷ trọng (%)','Đơn giá hiện hành (VNĐ)','']);
  await importCatalogWorkbook(templatePath,'Excel không có thay đổi.');
  pass('Unchanged editable Excel template does not create a weight doc',await get(weightDoc),null);
  const invalidPath=dir+'/catalog-quick-weight-invalid.xlsx';
  sheet.K2={t:'n',v:99};fs.writeFileSync(invalidPath,XLSX.write(workbook,{bookType:'xlsx',type:'buffer'}));
  await importCatalogWorkbook(invalidPath,'tổng 100%');
  pass('Invalid editable Excel weight leaves catalog untouched',await get(weightDoc),null);
  const validPath=dir+'/catalog-quick-weight-valid.xlsx';
  sheet.K2={t:'n',v:100};fs.writeFileSync(validPath,XLSX.write(workbook,{bookType:'xlsx',type:'buffer'}));
  await importCatalogWorkbook(validPath,'Đã cập nhật Excel qua kiểm tra danh mục.');
  await weightCell.locator('input').waitFor({state:'visible',timeout:60000});
  await page.waitForFunction(id=>document.querySelector('[data-row-key="'+id+'"][data-column-key="weight"] input')?.value==='100',catalogId,{timeout:60000});
  const storedWeights=await fetch(root+'/'+weightDoc,{headers});
  assert(storedWeights.ok);
  const fields=(await storedWeights.json()).fields;
  pass('Quick Edit saves only exact group percent to the catalog weight doc',
    [decode(fields.parentId),decode(fields.revision),fields.childIds.arrayValue.values.map(decode),fields.basisPoints.arrayValue.values.map(decode)],
    [category.id,1,[catalogId],[10000]]);
  pass('Weight-only transaction preserves unit prices and all room sub-items',
    [await readRates(),await rawRoomStages()],[rateBeforeWeight,roomStagesBefore]);
  const confirmedPath=dir+'/catalog-quick-template-confirmed.xlsx';
  const confirmed=await exportCatalogWorkbook(confirmedPath);
  pass('Confirmed Excel export preserves exact 100% weight',Number(confirmed.Sheets['Hạng mục con - Chỉnh sửa'].K2.v),100);
  await importCatalogWorkbook(confirmedPath,'Excel không có thay đổi.');
  pass('Unchanged confirmed Excel import retains weight revision one',(await get(weightDoc))?.revision,1);
  await weightGrid.getByRole('button',{name:'Đóng',exact:true}).click();
  await weightGrid.waitFor({state:'hidden'});
  rateSheet=await openCatalog();
  await waitPrice('125.000');
  await editRate();
  pass('Single pencil sees the same confirmed weight written by Quick Edit',await rateSheet.getByLabel('Tỷ trọng Lắp khung',{exact:true}).inputValue(),'100');
  await rateSheet.getByRole('button',{name:'Hủy',exact:true}).click();
  for(const width of [1440,393,320]){
   await page.setViewportSize({width,height:width>=1000?900:852});
   await editRate();
   const form=rateSheet.locator('form');
   const controls=[form.locator('[data-hnl-child-edit-name] input'),form.getByLabel('ĐVT',{exact:true}),
     form.getByLabel('Tỷ trọng Lắp khung',{exact:true}),priceInput(),
     form.getByRole('button',{name:'Hủy',exact:true}),form.getByRole('button',{name:'Lưu',exact:true})];
   await controls[0].click({trial:true});
   const boxes=await Promise.all(controls.map(c=>c.boundingBox()));
   const sheetBox=await rateSheet.boundingBox();assert(sheetBox&&boxes.every(Boolean));
   pass('Approved fields/actions stay horizontally inside catalog at '+width,
     boxes.every(b=>b.x>=Math.max(0,sheetBox.x-1)&&b.x+b.width<=Math.min(width+1,sheetBox.x+sheetBox.width+1)),true);
   const typography=await form.locator('[data-hnl-child-catalog-fields] input').evaluateAll(nodes=>nodes.map(el=>[parseFloat(getComputedStyle(el).fontSize),el.offsetHeight]));
   pass('Shared compact field typography and matching heights at '+width,
     typography.length===4&&typography.every(([f,h])=>f>=12&&f<=14&&h===typography[0][1]),true);
   pass('Save and Cancel align, fit and have visible hit targets at '+width,
     Math.abs(boxes[4].y-boxes[5].y)<=1&&boxes[4].x+boxes[4].width<=boxes[5].x+1&&boxes[4].height>=32&&boxes[5].height>=32,true);
   pass('Catalog is contained without page overflow at '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await page.screenshot({path:dir+'/catalog-rate-editor-'+width+'.png'});
   await priceInput().fill('999999');
   await form.getByRole('button',{name:'Hủy',exact:true}).click();
   await waitPrice('125.000');
   pass('Cancel did not change saved rate at '+width,decode((await readRates())[0].fields.amount),125000);
  }
  await page.setViewportSize({width:1440,height:900});
  pass('Price saves and cancellation preserve original room stages/quantity exactly',await rawRoomStages(),roomStagesBefore);
  await closeCatalog(rateSheet);
  await openTeam();
 }

 if(testWebPayment){
  const tab=page.locator('[data-hnl-crew-payment-tab="true"]');
  pass('Thanh toán follows Lịch sử nhật ký',
    await tab.evaluate(el=>el.previousElementSibling?.textContent?.trim().startsWith('Lịch sử nhật ký')),true);
  await tab.click();
  const preview=page.locator('[data-hnl-team-payment-preview="true"]');
  const grid=preview.locator('[data-hnl-team-payment-preview-table="true"]');
  const item=grid.locator('[data-hnl-payment-preview-kind="item"]').filter({hasText:'Lắp khung'});
  await item.getByText('125.000',{exact:true}).waitFor({timeout:30000});
  pass('Preview renders nine Excel columns',await grid.locator('thead th').count(),9);
  pass('Preview uses verified item rate and calculated amounts',
    await Promise.all(['F','G','I'].map(c=>item.locator('[data-hnl-payment-preview-col="'+c+'"]').innerText())),['125.000','2.500.000','2.250.000']);
  const pendingRow=grid.locator('[data-hnl-payment-preview-kind="detail"]').filter({hasText:'QA-R103'});
  pass('Unstarted room stays at 0%; default advance is zero',[
    await pendingRow.locator('[data-hnl-payment-preview-col="H"]').innerText(),
    await grid.locator('[data-hnl-payment-preview-kind="summaryInput"] [data-hnl-payment-preview-col="G"]').innerText(),
    await grid.locator('[data-hnl-payment-preview-kind="summaryFinal"] [data-hnl-payment-preview-col="G"]').innerText(),
    await preview.locator('input, select, textarea').count()],['0%','0','2.250.000',1]);
  pass('Compact payment title',await preview.getByRole('heading',{name:'Phiếu tạm ứng',exact:true}).count(),1);
  pass('Preview shows only one date control and no repeated date by team name',
    [(await preview.locator('[data-hnl-payment-heading] p').innerText()).includes('/'),await preview.locator('input[type="date"]').count()],[false,1]);
  pass('Remove the explanatory line while keeping the provisional label',
    [await preview.getByText(/Căn chưa thi công: 0%|Không dùng để nghiệm thu|Ô vàng sửa trong Excel/).count(),await preview.getByText(/· Tạm tính$/).count()],[0,1]);
  pass('Redundant draft and swipe notes are removed',await preview.getByText(/Mặc định 0, chỉ lưu trong phiên|Vuốt ngang bảng để xem đơn giá/).count(),0);
  const period=preview.getByLabel('Kỳ thanh toán');
  const dateFont=()=>period.evaluate(el=>[getComputedStyle(el).fontSize,getComputedStyle(el,'::-webkit-datetime-edit').fontSize]);
  pass('Desktop payment period text matches the adjacent 13px value',await dateFont(),['13px','13px']);
  pass('Payment period is still a native date input',await period.getAttribute('type'),'date');
  const paymentToolbarLayout=()=>preview.locator('[data-hnl-payment-toolbar]').evaluate(el=>{
   const box=node=>node.getBoundingClientRect();
   const left=box(el.querySelector('[data-hnl-payment-heading]'));
   const right=box(el.querySelector('[data-hnl-payment-advance-editor]'));
   const reload=[...el.querySelectorAll('button')].find(b=>b.textContent.trim()==='Tải lại giá');
   const centers=[el.querySelector('h3'),el.querySelector('[data-hnl-payment-heading] p'),reload,el.querySelector('label span'),el.querySelector('[data-hnl-payment-period]')].map(node=>{const {top,bottom}=box(node);return (top+bottom)/2;});
   return {oneRow:left.right<=right.left&&Math.max(...centers)-Math.min(...centers)<=2,stacked:left.bottom<right.top,fit:el.scrollWidth<=el.clientWidth+1};
  });
  for(const width of [1440,1280,1024]){
   await page.setViewportSize({width,height:900});
   pass('Desktop payment header is one row at '+width,await paymentToolbarLayout(),{oneRow:true,stacked:false,fit:true});
  }
  await page.setViewportSize({width:1440,height:900});
  pass('All payment column titles are horizontally and vertically centered', await grid.locator('thead th').evaluateAll(cells=>cells.length===9&&cells.every(el=>{const css=getComputedStyle(el);return css.textAlign==='center'&&css.verticalAlign==='middle';})),true);
  pass('Payment serial numbers are centered even when descriptions wrap', await grid.locator('tbody [data-hnl-payment-preview-col="A"]').evaluateAll(cells=>cells.some(el=>el.textContent.trim())&&cells.every(el=>{const css=getComputedStyle(el);return css.textAlign==='center'&&css.verticalAlign==='middle';})),true);
  const advanceCell=grid.locator('[data-hnl-payment-preview-kind="summaryInput"] [data-hnl-payment-preview-col="G"]');
  const advanceButton=advanceCell.locator('[data-hnl-payment-cell]');
  const awaitAdvance=async expected=>{await page.waitForFunction(value=>{
   const b=document.querySelector('[data-hnl-payment-preview-kind="summaryInput"] [data-hnl-payment-preview-col="G"] button');
   return b&&!b.disabled&&b.textContent.trim()===value;
  },expected,{timeout:60000});};
  const paymentCell=grid.locator('[data-hnl-payment-preview-kind="summaryFinal"] [data-hnl-payment-preview-col="G"]');
  const editor=preview.locator('[data-hnl-payment-edit-input]');
  const dialog=page.locator('[data-hnl-team-statistics-dialog]');
  const undoTitle='Hoàn tác thao tác trước (Ctrl + Z)';
  const redoTitle='Khôi phục thao tác (Ctrl + Y)';
  const systemUndo=page.getByTitle(undoTitle,{exact:true});
  const anyUndoEnabled=()=>systemUndo.evaluateAll(nodes=>nodes.some(el=>!el.disabled));
  const waitPaymentHistoryReady=async(title)=>{
    await page.waitForFunction(label=>[...document.querySelectorAll('button[title]')].some(el=>el.title===label&&!el.disabled)&&!document.querySelector('[data-hnl-payment-edit-input]'),title,{timeout:60000});
  };
  pass('No undo or redo button anywhere inside team statistics',
    [await dialog.getByTitle(undoTitle,{exact:true}).count(),await dialog.getByTitle(redoTitle,{exact:true}).count()],[0,0]);
  pass('System undo controls remain rendered outside the dialog',await systemUndo.count()>0,true);
  await period.fill('2026-12-15');
  await advanceButton.click();
  pass('Single desktop click does not open cell editor',await editor.count(),0);
  const cellWidth=()=>advanceCell.evaluate(el=>el.getBoundingClientRect().width);
  const tableWidth=()=>grid.evaluate(el=>el.getBoundingClientRect().width);
  const beforeEdit=[await cellWidth(),await tableWidth()];
  const restingFont=await advanceButton.evaluate(el=>getComputedStyle(el).fontSize);
  await advanceButton.dblclick();
  pass('Desktop payment editor inherits the resting text size',await editor.evaluate(el=>getComputedStyle(el).fontSize),restingFont);
  await editor.fill('=123.456.789+987.654.321');
  pass('Desktop payment editor does not expand the column or table after typing',[await cellWidth(),await tableWidth()].every((width,i)=>Math.abs(width-beforeEdit[i])<=1),true);
  await editor.fill('=125.000*2');
  await editor.press('Enter');
  await awaitAdvance('250.000');
  pass('Confirmed advance changes preview and payment due',[await advanceCell.innerText(),await paymentCell.innerText()],['250.000','2.000.000']);
  pass('System undo is enabled after saving payment draft',await anyUndoEnabled(),true);
  await waitPaymentHistoryReady(undoTitle);
  // Keyboard confirmation must restore focus to the actual confirmed cell
  // even if the realtime observer briefly remounts the table.
  const confirmedFocus=async expected=>{
    // Playwright's poll treats an async predicate's Promise as truthy before
    // it resolves; use a synchronous RAF poll and require stable focus for
    // 80ms with no focus() calls, resetting the timer on each missing frame.
    await page.evaluate(()=>{delete window.__hnlQaConfirmedFocus;});
    const handle=await page.waitForFunction(value=>{
      const button=document.querySelector('[data-hnl-payment-preview-kind="summaryInput"] [data-hnl-payment-preview-col="G"] button');
      if(!button||button.disabled||button!==document.activeElement||button.textContent.trim()!==value){
        delete window.__hnlQaConfirmedFocus;
        return false;
      }
      const prev=window.__hnlQaConfirmedFocus;
      const now=performance.now();
      if(!prev||prev.value!==value){window.__hnlQaConfirmedFocus={value,started:now};return false;}
      return now-prev.started>=80;
    },expected,{timeout:60000,polling:'raf'});
    try{return await handle.jsonValue();}finally{await handle.dispose();await page.evaluate(()=>{delete window.__hnlQaConfirmedFocus;});}
  };
  pass('Payment history focus is restored to the confirmed cell',await confirmedFocus('250.000'),true);
  await page.keyboard.press('Control+z');
  await awaitAdvance('0');
  pass('Ctrl+Z routes to payment draft with no mirrored button',await advanceCell.innerText(),'0');
  await waitPaymentHistoryReady(redoTitle);
  await page.keyboard.press('Control+y');
  await awaitAdvance('250.000');
  pass('Ctrl+Y restores payment draft with no mirrored button',await advanceCell.innerText(),'250.000');
  await period.fill('2026-12-16');
  await awaitAdvance('0');
  pass('Another payment period defaults to zero and has its own undo',[await advanceCell.innerText(),await anyUndoEnabled()],['0',false]);
  await period.fill('2026-12-15');
  await awaitAdvance('250.000');
  pass('Original period retains own confirmed advance',await advanceCell.innerText(),'250.000');
  await tab.locator('..').getByRole('button',{name:/Lịch sử nhật ký/}).click();
  pass('Leaving payment keeps team dialog free of history buttons',await dialog.getByTitle(undoTitle,{exact:true}).count(),0);
  await tab.click();
  pass('Returning to payment keeps its draft and history',await anyUndoEnabled(),true);
  await item.getByText('125.000',{exact:true}).waitFor({timeout:30000});
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','comma_dot');window.dispatchEvent(new Event('app_settings_changed'));});
  await awaitAdvance('250,000');
  pass('Payment displays grouped currency using the selected preset',[await advanceCell.innerText(),await paymentCell.innerText()],['250,000','2,000,000']);
  await advanceButton.dblclick();
  await editor.fill('250.500');
  await editor.press('Enter');
  pass('Decimal amount is not reinterpreted as grouped whole VND',await editor.getAttribute('aria-invalid'),'true');
  await editor.press('Escape');
  pass('Cancel preserves prior amount',await advanceCell.innerText(),'250,000');
  await advanceButton.dblclick();
  await editor.fill('=520,000/0');
  await editor.press('Enter');
  pass('Invalid arithmetic stays in edit mode without replacing the amount',await editor.getAttribute('aria-invalid'),'true');
  await editor.press('Escape');
  pass('Invalid arithmetic preserves prior amount',await advanceCell.innerText(),'250,000');
  await advanceButton.dblclick();
  await editor.fill('=520,000/2');
  await editor.evaluate(el=>el.blur());
  await awaitAdvance('260,000');
  pass('Blur commits a valid payment input without extra buttons',await advanceCell.innerText(),'260,000');
  await waitPaymentHistoryReady(undoTitle);
  // A real single click on the enabled result must not enter the editor.
  // Playwright waits for the actionable button, unlike focus() on a node
  // that can become disabled while the server observer updates.
  await advanceButton.click();
  pass('Payment history click retains confirmed focus',await confirmedFocus('260,000'),true);
  pass('Payment history single click does not open editor',await editor.count(),0);
  await page.keyboard.press('Control+z');
  await awaitAdvance('250,000');
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','dot_comma');window.dispatchEvent(new Event('app_settings_changed'));});
  await page.screenshot({path:dir+'/team-payment-preview-desktop.png'});
  await page.setViewportSize({width:393,height:852});
  const sizes=await grid.evaluate(el=>({grid:el.scrollWidth, viewport:el.parentElement.clientWidth, outer:document.documentElement.scrollWidth, screen:window.innerWidth}));
  pass('Phone payment table scrolls horizontally without widening the page',sizes.grid>sizes.viewport&&sizes.outer<=sizes.screen+1,true);
  pass('Phone payment header stays stacked without overflow',await paymentToolbarLayout(),{oneRow:false,stacked:true,fit:true});
  pass('Phone payment period text is 13px, including date segments',await dateFont(),['13px','13px']);
  pass('Phone payment header stays stacked without overflow',await paymentToolbarLayout(),{oneRow:false,stacked:true,fit:true});
  await advanceButton.evaluate(el=>el.dispatchEvent(new PointerEvent('click',{bubbles:true,pointerType:'touch',detail:1})));

  pass('Touch opens yellow-cell editor once',await editor.count(),1);
  await page.setViewportSize({width:393,height:380});
  const tabRail=page.locator('[data-hnl-pc-deep-tabs="crew-team-detail"]');
  await tabRail.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{
    const row=document.querySelector('[data-hnl-payment-edit-input]')?.parentElement;
    const frame=document.querySelector('[data-hnl-payment-keyboard-frame="true"]');
    if(!row||!frame)return false;
    const a=row.getBoundingClientRect(), b=frame.getBoundingClientRect();
    const clip=window.visualViewport, top=Math.max(b.top,clip?.offsetTop||0);
    const bottom=Math.min(b.bottom,(clip?.offsetTop||0)+(clip?.height||innerHeight),innerHeight);
    return a.top>=top&&a.bottom<=bottom&&a.right<=Math.min(b.right+1,innerWidth)&&a.left>=Math.max(b.left-1,0);
  });
  pass('Phone keeps editor in the original yellow cell when keyboard shrinks viewport',
    await advanceCell.locator('[data-hnl-payment-edit-input]').count(),1);
  pass('Phone inline editor uses keyboard Done without duplicate actions',
    [await editor.getAttribute('enterkeyhint'),await preview.getByRole('button',{name:/Lưu ô|Hủy sửa ô/}).count()],['done',0]);
  await editor.fill('=125.000*2');
  await editor.press('Enter');
  await editor.waitFor({state:'hidden'});
  await awaitAdvance('250.000');
  await page.setViewportSize({width:393,height:852});
  await tabRail.waitFor({state:'visible'});
  await page.screenshot({path:dir+'/team-payment-preview-phone.png'});
  await page.setViewportSize({width:320,height:720});
  const closePayment=page.locator('[data-hnl-team-statistics-close]');
  const excelPayment=page.locator('[data-hnl-team-statistics-excel]');
  await closePayment.click({trial:true});
  await excelPayment.click({trial:true});
  const geometry=await page.evaluate(()=>{
    const rect=sel=>document.querySelector(sel).getBoundingClientRect();
    const close=rect('[data-hnl-team-statistics-close]'), excel=rect('[data-hnl-team-statistics-excel]'), tab=rect('[data-hnl-crew-payment-tab]'),rail=rect('[data-hnl-pc-deep-tabs="crew-team-detail"]');
    return {closeVisible:close.top>=0&&close.bottom<=innerHeight,excelVisible:excel.top>=0&&excel.bottom<=innerHeight,activeTabVisible:tab.left>=rail.left-1&&tab.right<=rail.right+1};
  });
  pass('320px payment close and Excel fully visible and active tab in view',geometry,{closeVisible:true,excelVisible:true,activeTabVisible:true});
  const small=await grid.evaluate(el=>({grid:el.scrollWidth,viewport:el.parentElement.clientWidth,outer:document.documentElement.scrollWidth,screen:window.innerWidth}));
  pass('320px payment preview scrolls inside modal only',small.grid>small.viewport&&small.outer<=small.screen+1,true);
  await page.screenshot({path:dir+'/team-payment-preview-320.png'});
  await page.setViewportSize({width:1440,height:900});
 }
 const downloadPromise=page.waitForEvent('download',{timeout:60000});
 await page.locator('[data-hnl-team-statistics-excel]').click();
 const download=await downloadPromise;
 const out=dir+'/team-payment.xlsx';await download.saveAs(out);
 assert(fs.statSync(out).size>2000);
 const wb=XLSX.read(fs.readFileSync(out),{type:'buffer',cellFormula:true,cellStyles:true});
 pass('Ten worksheets and last payment',[wb.SheetNames.length,wb.SheetNames.at(-1)],[10,'Thanh Toán']);
 const ws=wb.Sheets['Thanh Toán'];
 const find=(value)=>Number(Object.keys(ws).find(k=>/^B\d+$/.test(k)&&ws[k].v===value)?.slice(1));
 if(testWebPayment){
  const advance=find('TỔNG ĐÃ ỨNG KỲ TRƯỚC'), period=find('Kỳ thanh toán'), payable=find('GIÁ TRỊ ĐƯỢC THANH TOÁN KỲ NÀY');
  pass('Excel carries the chosen period and same confirmed advance',[ws['C'+period].v,ws['G'+advance].v,ws['G'+payable].v],['15/12/2026',250000,2000000]);
  assert.match(ws['G'+payable].f,/ROUND/);
 }
 const active=find('Lắp khung'),pending=find('Tầng QA / QA-R103 (Chưa thi công)');
 assert(active>0&&pending>0,'Expected one item and room-level 0% row, got '+JSON.stringify(XLSX.utils.sheet_to_json(ws,{header:1})));
 pass('One item total assigned quantity and computed ratio',[ws['E'+active].v,ws['H'+active].v],[70,testProjectRates?0.9:'']);
 assert.match(ws['H'+active].f||'',new RegExp('I'+active+'/G'+active));
 pass('Exactly one item heading',Object.keys(ws).filter(k=>/^B\d+$/.test(k)&&ws[k].v==='Lắp khung').length,1);
 pass('Active room rates are independent editable inputs',[ws['H'+(active+1)].v,ws['H'+(active+2)].v,ws['H'+(active+1)].f],[0.9,0.9,undefined]);
 pass('Not started assigned quantity zero rate and zero amounts',[ws['E'+pending].v,ws['H'+pending].v,ws['G'+pending].v,ws['I'+pending].v],[50,0,0,0]);
 pass('No copied contract prices; exact optional project rate',ws['F'+active]?.v||'',testProjectRates?125000:'');
 if(testProjectRates){
  pass('Price caches real amounts but preserves zero on future room',
    [ws['G'+active].v,ws['I'+active].v,ws['G'+pending].v],[2500000,2250000,0]);
  pass('Room price cells remain blank',ws['F'+(active+1)]?.v||'','');
  if(testWebPayment){
   const grid=page.locator('[data-hnl-team-payment-preview-table]');
   const button=col=>grid.locator('[data-hnl-payment-cell="'+col+'"]');
   const put=async (col,value,expectedText)=>{
    await button(col).click({trial:true});
    await button(col).dblclick();
    await page.locator('[data-hnl-payment-edit-input]').fill(value);
    await page.locator('[data-hnl-payment-edit-input]').press('Enter');
    await page.locator('[data-hnl-payment-edit-input]').waitFor({state:'hidden'});
    // The editor may disappear temporarily during server re-confirmation.
    // Verify the actual committed cell, not just absence of an editor.
    await page.waitForFunction(({col,expectedText})=>{
     const b=document.querySelector('[data-hnl-payment-cell="'+col+'"]');
     return b&&!b.disabled&&b.textContent.trim()===expectedText;
    },{col,expectedText},{timeout:60000});
    await button(col).click({trial:true});
   };
   const rowExtra=find('PHÁT SINH KHÁC')+1;
   await put('F'+active,'130.000','130.000');
   pass('Item percentage is read-only in the preview',await button('H'+active).count(),0);

   pass('Payment preview has no duplicate quick edit button',await page.locator('[data-hnl-team-payment-preview]').getByRole('button',{name:'Bảng chỉnh nhanh',exact:true}).count(),0);
   await page.locator('[data-hnl-team-statistics-close]').click();
   await page.locator('[data-hnl-crew-directory-data] button').first().click();
   await page.getByRole('menuitem',{name:'Bảng chỉnh nhanh',exact:true}).click();
   await page.locator('[data-hnl-pc-v32-window="quick-grid"]').getByRole('button',{name:'Thanh toán',exact:true}).click();
   const quickScope=page.locator('[data-hnl-payment-quick-scope]');
   await quickScope.getByLabel('Kỳ thanh toán').fill('2026-12-15');
   const quickPayment=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
   await quickPayment.locator('[data-hnl-quick-wrap-label]').first().waitFor();
   pass('Locked payment labels wrap without clipping or widening their cells',
     await quickPayment.locator('[data-hnl-quick-wrap-label]').evaluateAll(nodes=>nodes.length>0&&nodes.every(el=>getComputedStyle(el).whiteSpace==='normal'&&el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1&&el.textContent===el.title)),true);
   const qr=quickPayment.locator('tbody tr').filter({has:page.locator('[data-hnl-quick-wrap-label]').filter({hasText:'QA-R101'})}).first();
   for(const [col,value] of [['H','=40+40%'],['D','=3/2']]){
    const cell=qr.locator('[data-column-key="'+col+'"]');
    await cell.dblclick();
    await cell.locator('input').fill(value);
    await cell.locator('input').press('Tab');
   }
   pass('Quick payment does not create new rows or remove rooms',
    [await quickPayment.getByRole('button',{name:/Thêm dòng/}).count(),await quickPayment.getByRole('button',{name:/Xóa dòng/}).count()],[0,0]);
   pass('Dirty payment grid locks team and period',[await quickScope.getByLabel('Đội',{exact:true}).isDisabled(),await quickScope.getByLabel('Kỳ thanh toán').isDisabled()],[true,true]);
   await quickPayment.getByRole('button',{name:/Lưu bản nháp/}).click();
   await quickScope.getByLabel('Đội',{exact:true}).click({trial:true});
   await quickPayment.getByRole('button',{name:'Đóng',exact:true}).click();
   await quickPayment.waitFor({state:'hidden'});
   await action.first().click();
   await page.locator('[data-hnl-crew-payment-tab]').click();
   await grid.waitFor({state:'visible'});
   pass('Quick payment saves percent and quantity into the same draft',[
    (await button('H'+(active+1)).innerText()).trim(),(await button('D'+(active+1)).innerText()).trim()],['80%','1,5']);
   await button('H'+(active+1)).focus();
   await page.keyboard.press('Control+z');
   await button('H'+(active+1)).filter({hasText:'90%'}).click({trial:true});
   pass('Quick payment batch undoes together',[(await button('H'+(active+1)).innerText()).trim(),(await button('D'+(active+1)).innerText()).trim()],['90%','']);
   // Wait for real redo confirmation before opening an additional-payment cell.
   await page.waitForFunction(()=>[...document.querySelectorAll('button[title]')].some(el=>el.title==='Khôi phục thao tác (Ctrl + Y)'&&!el.disabled),null,{timeout:60000});
   await page.keyboard.press('Control+y');
   await button('H'+(active+1)).filter({hasText:'80%'}).click({trial:true});
   await button('D'+(active+1)).filter({hasText:'1,5'}).click({trial:true});
   pass('Quick payment redo batch restores both confirmed cells',[(await button('H'+(active+1)).innerText()).trim(),(await button('D'+(active+1)).innerText()).trim()],['80%','1,5']);
   await put('B'+rowExtra,'=TÊN THỬ','=TÊN THỬ');
   await put('C'+rowExtra,'m²','m²');
   await put('D'+rowExtra,'2','2');
   await put('F'+rowExtra,'10.000','10.000');
   const testFile=page.waitForEvent('download',{timeout:60000});
   await page.locator('[data-hnl-team-statistics-excel]').click();
   const d=await testFile;await d.saveAs(dir+'/payment-edited.xlsx');
   const edited=XLSX.read(fs.readFileSync(dir+'/payment-edited.xlsx'),{type:'buffer',cellFormula:true}).Sheets['Thanh Toán'];
   pass('Confirmed cell edits are native numbers or literal text in Excel',
    [edited['F'+active].v,edited['H'+(active+1)].v,edited['H'+(active+2)].v,edited['D'+active].v,edited['D'+(active+1)].v,edited['G'+rowExtra].v,edited['B'+rowExtra].v,Boolean(edited['B'+rowExtra].f)],
    [130000,0.8,0.9,1.5,1.5,20000,'=TÊN THỬ',false]);
   const room1Gross=edited['G'+(active+1)].v,room2Gross=edited['G'+(active+2)].v;
   const expectedPaid=room1Gross*0.8+room2Gross*0.9;
   assert.ok(Math.abs(edited['H'+active].v-expectedPaid/(room1Gross+room2Gross))<1e-9);
   assert.match(edited['H'+active].f||'',new RegExp('I'+active+'/G'+active));
   pass('A room edit leaves other room and future room unchanged',[edited['H'+(active+2)].v,edited['H'+pending].v,edited['I'+pending].v],[0.9,0,0]);
   pass('Grand total and payable caches follow edits while keeping formulas',
    [edited['G'+find('TỔNG GIÁ TRỊ')].v,edited['G'+find('GIÁ TRỊ ĐƯỢC THANH TOÁN KỲ NÀY')].v,Boolean(edited['G'+find('GIÁ TRỊ ĐƯỢC THANH TOÁN KỲ NÀY')].f)],
    [2620000,Math.round((expectedPaid+20000-250000)/1000)*1000,true]);

   // Late, isolated second team so prior single-team fixtures remain valid.
   await page.locator('[data-hnl-team-statistics-close]').click();
   const secondTeam={id:'TEAM-QA-SECOND',name:'Đội QA Thứ Hai',leader:'QA 2',defaultCount:2};
   await seed(docPath('teams',secondTeam.id),{...secondTeam,...(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1'?{updatedAt:Date.now(),revision:1}:{})});
   const secondRoom=room('QA-R201',6,'Đang làm');
   const overrideTeam={teamId:secondTeam.id,assignedTeam:secondTeam.name};
   const nested=v=>Array.isArray(v)?{arrayValue:{values:v.map(nested)}}:v&&typeof v==='object'?{mapValue:{fields:fields(v)}}:encode(v);
   const fields=obj=>Object.fromEntries(Object.entries(obj).filter(([,v])=>v!==undefined).map(([k,v])=>[k,nested(v)]));
   const added=await fetch(root+'/'+docPath('rooms',secondRoom.id),{method:'PATCH',headers,
     body:JSON.stringify({fields:fields({...secondRoom,...overrideTeam,...(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1'?{updatedAt:Date.now(),revision:1}:{}),subItems:secondRoom.subItems.map(item=>({...item,...overrideTeam}))})})});
   assert(added.ok,'Second team fixture room failed');
   // A mounted but hidden Quick Edit table may contain the same name before
   // the directory card. Wait for the visible stable team-ID action instead.
   await page.locator('[data-hnl-team-statistics-team-id="'+secondTeam.id+'"]:visible button:visible').waitFor({timeout:60000});
   await page.locator('[data-hnl-crew-directory-data] [data-hnl-action-menu-trigger]').click();
   await page.getByRole('menuitem',{name:'Bảng chỉnh nhanh',exact:true}).click();
   await quickPayment.getByRole('button',{name:'Thanh toán',exact:true}).click();
   const teamPicker=quickScope.getByLabel('Đội',{exact:true});
   const quickDate=quickScope.getByLabel('Kỳ thanh toán');
   pass('With several teams no team is preselected',await teamPicker.inputValue(),'');
   await quickPayment.getByText('Chọn đội để xem bảng Thanh toán.',{exact:true}).waitFor();
   const amountCell=quickPayment.locator('tbody tr').filter({has:page.locator('[data-hnl-quick-wrap-label]').filter({hasText:'ĐÃ ỨNG KỲ TRƯỚC'})}).locator('[data-column-key="G"]');
   const editQuickAdvance=async(value,save)=>{
     await amountCell.dblclick();
     await amountCell.locator('input').fill(value);
     await amountCell.locator('input').press('Tab');
     if(save)await quickPayment.getByRole('button',{name:/^Lưu bản nháp/}).click();
     else {await quickPayment.getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();}
     await page.waitForFunction(()=>{const picker=document.querySelector('[data-hnl-payment-quick-scope] select');return picker&&!picker.disabled;});
   };
   const currentAmount=()=>amountCell.locator('input').inputValue();
   await teamPicker.selectOption(secondTeam.id);
   await quickDate.fill('2026-12-15');
   await quickPayment.locator('[data-hnl-quick-wrap-label]').filter({hasText:'QA-R201'}).first().waitFor();
   pass('The same work label is scoped to the selected team rooms',await quickPayment.locator('[data-hnl-quick-wrap-label]').filter({hasText:'QA-R101'}).count(),0);
   await editQuickAdvance('=30.000+4.000',true);
   await quickDate.fill('2026-12-16');
   await editQuickAdvance('=50.000+6.000',true);
   await quickDate.fill('2026-12-15');
   pass('Second team first period retains only its own advance',(await currentAmount()).replace(/\D/g,''),'34000');
   await editQuickAdvance('90000',false);
   pass('Discard keeps the saved advance for that team and period',(await currentAmount()).replace(/\D/g,''),'34000');
   await teamPicker.selectOption(team.id);await quickDate.fill('2026-12-15');
   pass('First team retains its own advance for the same period',(await currentAmount()).replace(/\D/g,''),'250000');
   await teamPicker.selectOption(secondTeam.id);await quickDate.fill('2026-12-16');
   pass('Second team second period is independent',(await currentAmount()).replace(/\D/g,''),'56000');
   await quickPayment.getByRole('button',{name:'Đóng',exact:true}).click();
   await quickPayment.waitFor({state:'hidden'});
   await page.locator('[data-hnl-team-statistics-team-id="'+secondTeam.id+'"] button').click();
   await page.locator('[data-hnl-crew-payment-tab]').click();
   await grid.waitFor({state:'visible'});
   await grid.locator('[data-hnl-payment-preview-kind="summaryInput"] [data-hnl-payment-preview-col="G"] button').filter({hasText:'56.000'}).click({trial:true});
   pass('Team B preview shows the final chosen period advance',(await grid.locator('[data-hnl-payment-preview-kind="summaryInput"] [data-hnl-payment-preview-col="G"]').innerText()).trim(),'56.000');
   const download=page.waitForEvent('download',{timeout:60000});
   await page.locator('[data-hnl-team-statistics-excel]').click();
   const file=await download;await file.saveAs(dir+'/payment-second-team.xlsx');
   const excelTeamB=XLSX.read(fs.readFileSync(dir+'/payment-second-team.xlsx'),{type:'buffer'}).Sheets['Thanh Toán'];
   const bAdvance=Object.keys(excelTeamB).find(key=>/^B\d+$/.test(key)&&String(excelTeamB[key]?.v).includes('ĐÃ ỨNG KỲ TRƯỚC'));
   assert(bAdvance,'Advance row missing in Team B Excel');
   pass('Team B Excel exports only the selected team and period advance',excelTeamB['G'+bAdvance.slice(1)].v,56000);
  }
  await page.locator('[data-hnl-team-statistics-close]').click();
  const configTab=page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="config"]');
  await configTab.click({timeout:30000});
  await page.locator('[data-hnl-settings-surface]').waitFor();
  pass('Settings has no duplicate price editor shortcut',await page.locator('[data-hnl-open-project-team-rates="settings"]').count(),0);
  // Rename through the actual catalog pencil, not by mutating room records:
  // this preserves stage IDs, raw quantities, draft billing keys and price IDs.
  await navigateVolume();
  let renamedSheet=await openCatalog();
  const readStageFields=async()=>{
   const r=await fetch(root+'/'+docPath('rooms','QA-R101'),{headers});assert(r.ok);
   return (await r.json()).fields.subItems.arrayValue.values[0].mapValue.fields;
  };
  const beforeRename=await readStageFields();
  await renamedSheet.getByRole('button',{name:'Sửa Lắp khung',exact:true}).click();
  await renamedSheet.getByLabel('Tên',{exact:true}).fill('Lắp khung trần mới');
  await renamedSheet.getByRole('button',{name:'Lưu',exact:true}).click();
  await renamedSheet.getByRole('button',{name:'Sửa Lắp khung trần mới',exact:true}).waitFor({timeout:60000});
  const renamedRate=await get(docPath('work_child_catalog_rates',catalogId));
  pass('Display rename keeps same catalog rate amount',renamedRate.amount,125000);
  const renamedMeta=await get(docPath('work_child_catalog',catalogId));
  pass('Catalog rename preserves historical origin name and identity',[renamedMeta.name,renamedMeta.originName],['Lắp khung trần mới','Lắp khung']);
  pass('Catalog rename is presentation only, retaining original stage data',
    await readStageFields(),beforeRename);
  await closeCatalog(renamedSheet);
  await context.close();
  const clean=await browser.newContext({viewport:{width:1440,height:900}});
  await clean.addInitScript(()=>localStorage.setItem('app_number_format_preset','dot_comma'));
  await clean.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(h)?r.continue():r.abort()}catch{return r.abort()}});
  page=await clean.newPage();page.on('dialog',async d=>{const message=d.message();dialogs.push(message);console.log('SYNTHETIC_DIALOG '+message);await d.accept()});
  page.on('console',msg=>{if(msg.type()==='error'&&/restore|khôi phục|sync error/i.test(msg.text()))console.log('SYNTHETIC_BROWSER_ERROR '+msg.text());});
  await page.goto(web);await page.locator('[data-hnl-dev-test-role="ADMIN"]').click({timeout:60000});
  await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
  const reauth=await page.evaluate(async()=>{const {auth}=await import('/src/lib/firebaseBase.ts');return auth.currentUser?.uid});
  pass('Fresh client same isolated project admin',reauth,uid);
  await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);
  await page.reload();
  await navigateVolume();
  renamedSheet=await openCatalog();
  const renamed=renamedSheet.locator('[data-hnl-current-child="catalog"]').filter({has:page.getByRole('button',{name:'Sửa Lắp khung trần mới',exact:true})});
  await renamed.locator('[role=cell]').nth(3).filter({hasText:'125.000 đ'}).waitFor({timeout:60000});
  pass('Fresh client sees one renamed catalog row and same price',await renamed.count(),1);
  await page.screenshot({path:dir+'/project-rate-renamed.png'});
  await closeCatalog(renamedSheet);
  if(testRateBackup){
    // Central catalog rates now belong to the project catalog JSON section.
    await page.locator('[data-hnl-nav-tab="config"]:visible').click({timeout:30000});
    await page.getByText('Trung tâm đồng bộ & sao lưu',{exact:true}).click({timeout:30000});
    await page.getByRole('button',{name:/Xuất bản sao JSON/}).click({timeout:30000});
    const scope=page.locator('[data-hnl-viewport-overlay="json-export-scope"]');
    await scope.getByRole('button',{name:/Dự án hiện tại/}).click();
    const downloadPromise=page.waitForEvent('download',{timeout:90000});
    await scope.getByRole('button',{name:'Xuất JSON',exact:true}).click();
    const exportFailure=page.getByRole('alertdialog',{name:'Xuất JSON chưa hoàn tất'}).waitFor({timeout:90000}).then(async()=>{throw Error('Canonical JSON export refused: '+await page.locator('#json-export-progress-detail').innerText());});
    const actualDownload=await Promise.race([downloadPromise,exportFailure]);
    const jsonPath=dir+'/team-rate-backup.json';await actualDownload.saveAs(jsonPath);
    const data=JSON.parse(fs.readFileSync(jsonPath,'utf8'));
    pass('Actual canonical backup includes every real fixture room',data.data.roomProgressList.map(r=>r.id).sort(),testWebPayment?['QA-R101','QA-R102','QA-R103','QA-R201']:['QA-R101','QA-R102','QA-R103']);
    pass('Legacy project ID and real records survive canonical backup', [data.project.id,data.data.inventory.map(r=>r.id).sort(),data.data.teams.map(r=>r.id).sort(),data.data.workVolumes.map(r=>r.id),data.data.floorPlans.map(r=>r.id),typeof data.data.tombstones], [pid,['QA-EQUIPMENT-ISSUE','QA-EQUIPMENT-RECEIPT'],testWebPayment?['TEAM-QA-PAY','TEAM-QA-SECOND']:['TEAM-QA-PAY'],['CAT-QA'],['F-QA'],'object']);
    if(process.env.HNL_QA_RATE_SIZING_DIRECT_FIXTURE==='1') pass('Canonical backup preserves private contract price separately from child rate',data.data.workVolumes[0].unitPrice,987654);
    const section=data.projectChildCatalogBackup;
    const record=section.projects.find(p=>p.projectId===pid);
    pass('Actual project JSON preserves catalog metadata and stable priced child',
      [section.schemaVersion,record.items.length,record.rates.length,record.rates[0].childId,record.rates[0].amount],
      [1,1,1,catalogId,125000]);
    const ratePath=docPath('work_child_catalog_rates',catalogId);
    const before=await get(ratePath);
    const choose=async value=>{
      const input=page.locator('[data-hnl-pc-v35-trigger="json-import"] input');
      await input.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
      await page.getByRole('heading',{name:/Đồng bộ & nhập dự án/}).waitFor({timeout:60000});
      await page.getByRole('button',{name:'Đối chiếu trước khi nhập',exact:true}).click();
      const review=page.locator('[data-hnl-child-rate-restore-review]');
      await review.waitFor({timeout:60000});
      const row=review.locator('[data-hnl-child-rate-restore-row]').filter({hasText:'Lắp khung trần mới'});
      await row.waitFor();
      return row;
    };
    const cancel=()=>page.getByRole('button',{name:'Hủy bỏ',exact:true}).click();
    let reviewRow=await choose(data);
    pass('Catalog comparison protects an existing price with no write',
      [(await reviewRow.innerText()).includes('Giữ nguyên'),await get(ratePath)],[true,before]);
    await cancel();
    const different=structuredClone(data);
    different.projectChildCatalogBackup.projects.find(p=>p.projectId===pid).rates[0].amount=999;
    reviewRow=await choose(different);
    pass('Differing JSON price is identified and current price protected',
      [(await reviewRow.innerText()).includes('999 đ'),(await reviewRow.innerText()).includes('125.000 đ'),(await reviewRow.innerText()).includes('Giữ nguyên'),await get(ratePath)],[true,true,true,before]);
    await page.setViewportSize({width:320,height:720});
    await reviewRow.scrollIntoViewIfNeeded();
    pass('Catalog comparison remains within the page at 320px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await page.screenshot({path:dir+'/rate-backup-compare-phone.png'});
    await page.setViewportSize({width:1440,height:900});
    await cancel();
    // Isolated emulator only: simulate a missing catalog price without deleting
    // its stable child metadata or touching a real project.
    assert((await fetch(root+'/'+ratePath,{method:'DELETE',headers})).ok);
    reviewRow=await choose(data);
    pass('Missing-price review offers addition but writes nothing',
      [(await reviewRow.innerText()).includes('Bổ sung'),await get(ratePath)],[true,null]);
    const restoreDialogStart=dialogs.length;
    await page.getByRole('button',{name:'Tiến hành đồng bộ & nhập',exact:true}).click();
    let restored;
    for(let i=0;i<90;i++){
      const errors=dialogs.slice(restoreDialogStart).filter(m=>/lỗi khi đồng bộ dự án/i.test(m));
      assert(!errors.length,'Full JSON restore error: '+errors.join(' | '));
      restored=await get(ratePath);if(restored?.amount===125000)break;await wait(1000);
    }
    assert(restored?.amount===125000,'Catalog rate restore never reached server');
    pass('Catalog JSON restores same absent child price, original ID and revision one',
      [restored.amount,restored.parentId,restored.revision],[125000,'CAT-QA',1]);
    await page.getByRole('heading',{name:/Đồng bộ & nhập dự án/}).waitFor({state:'hidden',timeout:90000});
    await page.screenshot({path:dir+'/rate-backup-compare-restored.png'});
  }

 }
 assert(ws['G'+pending].f&&ws['I'+pending].f);
 if(process.env.HNL_QA_TEST_SETTINGS_TOUCH==='1'){
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await page.setViewportSize({width:393,height:740});
  await page.reload();
  const settings=page.locator('[data-hnl-settings-surface]');
  await page.locator('[data-hnl-nav-tab="more"]:visible').click({timeout:60000});
  await page.locator('[data-hnl-nav-tab="config"]:visible').click({timeout:60000});
  await settings.waitFor({timeout:60000});
  const swipe=async(x,start,end)=>{
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:start}]});
   for(let i=1;i<=12;i++){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:Math.round(start+(end-start)*i/12)}]});
    await wait(20);
   }
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await wait(370);
  };
  await page.evaluate(()=>window.scrollTo(0,0));
  await swipe(140,540,275);
  pass('Mobile Settings scrolls down from a swipe',await page.evaluate(()=>window.scrollY>50),true);
  const down=await page.evaluate(()=>window.scrollY);
  await swipe(140,275,570);
  pass('Mobile Settings scrolls back up',await page.evaluate(start=>window.scrollY<start-40,down),true);
  pass('Phone Settings has no duplicate rate shortcut',await settings.locator('[data-hnl-open-project-team-rates="settings"]').count(),0);
  await navigateVolume();
  const sheet=await openCatalog();
  await page.setViewportSize({width:393,height:420});
  await sheet.locator('[data-hnl-child-catalog-edit]').first().click();
  await sheet.locator('[data-hnl-child-edit-price] input').blur();
  const scroller=sheet.locator('[data-hnl-settings-sheet-scrollbody="project-child-catalog"]');
  await scroller.evaluate(el=>{el.scrollTop=0});
  const b=await scroller.boundingBox();
  assert(b&&b.height>110,'Catalog sheet scroll body visible');
  await swipe(Math.round(b.x+b.width-35),Math.round(b.y+b.height-32),Math.round(b.y+38));
  pass('Opened catalog editor scrolls vertically on touch',await scroller.evaluate(el=>el.scrollTop>10),true);
  await sheet.getByRole('button',{name:'Hủy',exact:true}).click();
  await closeCatalog(sheet);
  await page.setViewportSize({width:393,height:740});
  await page.locator('[data-hnl-nav-tab="more"]:visible').click({timeout:60000});
  await page.locator('[data-hnl-nav-tab="config"]:visible').click({timeout:60000});
  await settings.waitFor({timeout:60000});
  await page.evaluate(()=>window.scrollTo(0,0));
  await swipe(140,540,275);
  pass('Mobile Settings still scrolls after closing rates',await page.evaluate(()=>window.scrollY>50),true);
  await page.screenshot({path:dir+'/settings-touch-after-rate-close.png'});
 }
 if(testProjectRates){
  // A20 true UI entry point: seed two source parents using the real browser
  // SDK, then exercise the source picker and verify actual committed copies.
  const sourceId='qa-a20-copy-source';
  const titles=['A20 nguồn không giá','A20 nguồn có giá'];
  // Use a coherent canonical source root and index, not the full-project
  // writer (whose metadata creation is intentionally best-effort for UPSERT).
  await seed('projects/'+sourceId,{id:sourceId,name:'QA A20 nguồn',ownerUid:uid,ownerEmail:who.email,canonicalProjectId:sourceId,schemaVersion:3,dataSchemaVersion:6,createdAt:Date.now(),updatedAt:Date.now()});
  pass('A20 source root owner matches signed-in ADMIN',(await get('projects/'+sourceId))?.ownerUid,uid);
  for(let i=0;i<titles.length;i++){
   const id='a20-source-'+i;
   await seed('projects/'+sourceId+'/work_volumes/'+id,{id,workCategoryId:id,title:titles[i],category:'Trần',floor:'Nguồn',unit:'m²',planned:100,actual:0,status:'Chưa thi công',revision:1,createdAt:Date.now(),updatedAt:Date.now(),deleted:false,deletedAt:null});
  }
  await page.evaluate(async({sourceId,titles,uid})=>{
   const {auth,FIREBASE_EMULATOR_ENABLED}=await import('/src/lib/firebaseBase.ts');
   if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev'||auth.currentUser?.uid!==uid)throw Error('NOT_EMULATOR_OR_WRONG_USER');
   const {writeProjectChildCatalog,writeProjectChildCatalogRate}=await import('/src/lib/projectChildCatalogStore.ts');
   const {saveProjectChildProgressWeights}=await import('/src/lib/projectChildProgressWeightStore.ts');
   const workVolumes=titles.map((title,i)=>({id:'a20-source-'+i,workCategoryId:'a20-source-'+i,title,category:'Trần',floor:'Nguồn',floorIds:['foreign-floor'],unit:'m²',planned:100,actual:0,unitPrice:88000,status:'Chưa thi công',createdAt:Date.now(),updatedAt:Date.now(),revision:1}));
   for(const work of workVolumes){
    const children=['Khung','Tấm'].map((name,i)=>({id:work.id+'-child-'+i,parentId:work.id,name,originName:name,unit:'m²',archived:false,revision:1}));
    for(const child of children)await writeProjectChildCatalog(sourceId,uid,child);
    await writeProjectChildCatalogRate(sourceId,uid,children[0],13000,0,{expression:'6500*2',expressionPreset:'dot_comma'});
    await writeProjectChildCatalogRate(sourceId,uid,children[1],0,0);
    await saveProjectChildProgressWeights(sourceId,uid,{parentId:work.id,revision:1,basisPoints:{[children[0].id]:4000,[children[1].id]:6000}},0,children);
   }
  },{sourceId,titles,uid});
  // Source fixture's main financials must exist explicitly in the V6
  // Admin-only collection; saveProjectToCloud may skip initial prices for
  // a newly discovered project. Seed only synthetic loopback fixture data.
  for(let i=0;i<titles.length;i++){
   const sourceRatePath='projects/'+sourceId+'/work_volume_financials/a20-source-'+i;
   await seed(sourceRatePath,{id:'a20-source-'+i,unitPrice:88000,deleted:false,updatedAt:Date.now(),updatedByUid:uid});
   pass('A20 source main financial fixture confirmed '+i,(await get(sourceRatePath))?.unitPrice,88000);
  }
  // Ensure the synthetic project's discovery-only user index is present.
  // The source root and membership are still checked by the real app;
  // update only the test fixture index key, preserving the existing target.
  const indexGet=await fetch(root+'/users/'+uid,{headers});
  assert(indexGet.ok,'A20 actual synthetic user index exists');
  const indexData=await indexGet.json();
  const existingProjects=indexData.fields?.projects?.mapValue?.fields||{};
  existingProjects[sourceId]={mapValue:{fields:{id:encode(sourceId),name:encode('QA A20 nguồn'),role:encode('ADMIN'),updatedAt:encode(Date.now())}}};
  const indexResp=await fetch(root+'/users/'+uid+'?updateMask.fieldPaths=projects',{method:'PATCH',headers,body:JSON.stringify({fields:{projects:{mapValue:{fields:existingProjects}}}})});
  assert(indexResp.ok,'A20 source discovery fixture '+await indexResp.text());
  // Assert the serialized root and discovery entry before asking the real API.
  const indexRead=await (await fetch(root+'/users/'+uid,{headers})).json();
  pass('A20 synthetic source discovery entry persisted',indexRead.fields?.projects?.mapValue?.fields?.[sourceId]?.mapValue?.fields?.id?.stringValue,sourceId);
  let discoverable=false;
  for(let i=0;i<20&&!discoverable;i++){
    discoverable=await page.evaluate(async id=>{
      const {auth,FIREBASE_EMULATOR_ENABLED,fetchCurrentUserProjectsFromCloud}=await import('/src/lib/firebaseBase.ts');
      if(!FIREBASE_EMULATOR_ENABLED||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('NOT_EMULATOR');
      return (await fetchCurrentUserProjectsFromCloud()).some(row=>row.id===id&&row.role==='ADMIN');
    },sourceId);
    if(!discoverable)await wait(250);
  }
  pass('A20 source is discoverable by actual verified project API',discoverable,true);
  await page.setViewportSize({width:1440,height:900});
  await navigateVolume();
  const openSource=async title=>{
   await page.getByRole('button',{name:'Thêm hạng mục · chọn cách thêm',exact:true}).click({timeout:60000});
   await page.getByText('Lấy từ công trình/mẫu',{exact:true}).click({timeout:60000});
   const picker=page.locator('[data-hnl-pc-v32-window="source-picker"]');
   await picker.locator('select option[value="'+sourceId+'"]').waitFor({state:'attached',timeout:60000});
   await picker.locator('select').selectOption(sourceId);
   await picker.locator('[data-hnl-pc-v32-region="source-results"] label').filter({hasText:title}).locator('input').check({timeout:60000});
   await picker.getByRole('button',{name:'Thêm 1 mục vào giỏ',exact:true}).click();
   return picker;
  };
  const decodeDeep=v=>v?.arrayValue?((v.arrayValue.values||[]).map(decodeDeep)):v?.mapValue?Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decodeDeep(x)])):decode(v);
  const listRecords=async collectionName=>{
   const response=await fetch(root+'/projects/'+pid+'/'+collectionName+'?pageSize=100',{headers});
   assert(response.ok,'A20 fixture read '+collectionName);
   const payload=await response.json();assert(!payload.nextPageToken);
   return (payload.documents||[]).map(d=>({id:d.name.split('/').at(-1),data:Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,decodeDeep(v)]))}));
  };
  const inspect=async title=>{
   const parents=(await listRecords('work_volumes')).filter(row=>row.data.title===title);
   if(parents.length!==1)return null;
   const {id,data:parent}=parents[0];
   const [children,weights,rates,prices]=await Promise.all(['work_child_catalog','work_child_progress_weights','work_child_catalog_rates','work_volume_financials'].map(listRecords));
   return {id,parent,rows:children.filter(row=>row.data.parentId===id).map(row=>({id:row.id,name:row.data.name,unit:row.data.unit})),
    weight:weights.find(row=>row.id===id)?.data,rates:rates.filter(row=>row.data.parentId===id).map(row=>row.data),price:prices.find(row=>row.id===id)?.data};
  };
  for(let i=0;i<titles.length;i++){
   const picker=await openSource(titles[i]);
   const option=picker.getByRole('checkbox',{name:'Lấy đơn giá (chính và con)'});
   pass('A20 price checkbox defaults OFF on reopening '+i,await option.isChecked(),false);
   if(i===1){await page.setViewportSize({width:393,height:852});await option.check();}
   await page.screenshot({path:dir+'/a20-copy-'+(i?'mobile-price':'desktop-default')+'.png'});
   await picker.getByRole('button',{name:'Lấy 1 mục',exact:true}).click();
   await picker.waitFor({state:'hidden',timeout:90000});
   const saved=await inspect(titles[i]);assert(saved,'A20 parent must exist once');
   pass('A20 exact new parent metadata and zero quantities '+i,[saved.parent.planned,saved.parent.actual,saved.parent.floorIds.length,saved.id.startsWith('work-template-')],[0,0,0,true]);
   pass('A20 remapped child units and two names '+i,saved.rows.map(r=>r.name+':'+r.unit).sort(),['Khung:m²','Tấm:m²']);
   pass('A20 remapped 40/60 weights '+i,Object.fromEntries(saved.rows.map(row=>[row.name,saved.weight.basisPoints[saved.weight.childIds.indexOf(row.id)]])),{Khung:4000,Tấm:6000});
   pass('A20 optional isolated prices '+i,saved.rates.map(r=>r.amount).sort((a,b)=>a-b),i?[0,13000]:[]);
   if(i)pass('A20 child formula and main current price copied',[saved.rates.find(r=>r.amount===13000).expression,saved.price.unitPrice],['6500*2',88000]);
   else pass('A20 no main price copied when unchecked',saved.price,undefined);
   await page.reload();await navigateVolume();
   await page.locator('[data-hnl-child-catalog-entry="'+saved.id+'"]:visible').waitFor({timeout:60000});
   await page.setViewportSize({width:1440,height:900});
  }
 }
 report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e?.stack||e);if(page)console.log('SYNTHETIC_UI_DIAGNOSTIC '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,2500));if(page)await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});throw e}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill('SIGTERM')}
