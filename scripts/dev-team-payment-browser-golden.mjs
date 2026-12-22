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
 const payload={inventory:[{...equipment,id:'QA-EQUIPMENT-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined},equipment],materialNorms:[],workVolumes:[category],floorPlans:[floor],defects:[],roomProgressList:[room('QA-R101',12,'Đang làm'),room('QA-R102',8,'Đã hoàn thành'),room('QA-R103',50,'Chưa làm')],checklist:[],crewRecords:[],teams:[team]};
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
  pass('Footer visual order uses just rate and Excel',await actions.getByRole('button').allTextContents().then(rows=>rows.map(x=>x.trim())),['Đơn giá thi công','Tải Excel']);
  for(const width of [1440,393,320]){
   await page.setViewportSize({width,height:800});
   const buttonStyles=await actions.getByRole('button').evaluateAll(nodes=>nodes.map(node=>{
    const s=getComputedStyle(node);const icon=node.querySelector('svg')?.getBoundingClientRect();
    return [s.fontSize,s.fontWeight,s.borderRadius,Math.round(icon?.width||0),node.offsetHeight];
   }));
   pass('Rate and Excel buttons share bold 13px text, corner radius and icons at '+width,
     buttonStyles.length===2&&buttonStyles.every(s=>s[0]==='13px'&&s[1]==='700'&&s[2]===buttonStyles[0][2]&&s[3]===16&&s[4]>=44),true);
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
   pass('Visible 44px hit targets and single same row at '+width,
    buttons.length===2&&buttons.every(b=>b.height>=44&&b.x>=0&&b.right<=width+1)&&Math.abs(buttons[0].y-buttons[1].y)<=1
    &&header.width>=44&&header.height>=44&&header.y>=0&&header.y+44<footer.y,true);
   if(width<1000)pass('Mobile equal width at '+width,Math.abs(buttons[0].width-buttons[1].width)<=1,true);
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
  for(let i=1;i<=8;i++)assert((await fetch(root+'/'+docPath('defects','QA-FILTER-DEF-'+i),{method:'DELETE',headers})).ok);
  await page.setViewportSize({width:1440,height:900});
  for(let i=1;i<=6;i++){
   const id='QA-SORT-LOG-'+i;
   await seed(docPath('crew_records',id),{id,teamId:team.id,teamName:team.name,date:'2026-12-'+(10+i),workerCount:1,floorId:floor.id,floorName:floor.floorName,taskDescription:'Nhật ký QA '+i,createdAt:Date.now(),updatedAt:Date.now()});
  }
  await page.getByRole('button',{name:/^Lịch sử nhật ký/}).click();
  const historySort=page.locator('[data-hnl-team-history-sort]');
  await historySort.getByText('Sắp xếp nhanh:',{exact:true}).waitFor({timeout:30000});
  pass('Crew history quick sort aligns left on desktop',await historySort.evaluate(el=>{
   const bar=[...el.children].find(c=>c.getBoundingClientRect().width>0);
   return !!bar&&Math.abs(bar.getBoundingClientRect().left-el.getBoundingClientRect().left-4)<=2;
  }),true);
  for(let i=1;i<=6;i++)assert((await fetch(root+'/'+docPath('crew_records','QA-SORT-LOG-'+i),{method:'DELETE',headers})).ok);
  await page.getByRole('button',{name:/^Căn \/ Phòng đang làm/}).click();
 }

 if(testProjectRates){
  await page.locator('[data-hnl-open-project-team-rates="team"]').click();
  const rateSheet=page.locator('[data-hnl-settings-sheet="project-team-rates"]');
  const grid=rateSheet.locator('[data-hnl-project-team-rate-table]');
  await grid.waitFor({timeout:30000});
  pass('Shared rates table groups item once',await grid.locator('tbody tr').count(),1);
  pass('No price input until the pencil is pressed',await rateSheet.getByLabel('Đơn giá (VNĐ)').count(),0);
  pass('Rate actions use the common pencil icon',await rateSheet.locator('[data-hnl-rate-edit-action] svg').first().count(),1);
  await rateSheet.getByRole('button',{name:/Nhập giá Trần QA \/ Lắp khung/}).click();
  pass('Unsaved rate does not offer stop',await rateSheet.getByRole('button',{name:'Ngừng áp giá',exact:true}).count(),0);
  pass('Rate edit confirms and cancels via icons',[await rateSheet.locator('[data-hnl-rate-edit-commit] svg').count(),await rateSheet.locator('[data-hnl-rate-edit-cancel] svg').count()],[1,1]);
  const priceInput=rateSheet.getByRole('textbox',{name:'Đơn giá (VNĐ)'});
  pass('Desktop amount is 12px type and 32px high',await priceInput.evaluate(el=>[getComputedStyle(el).fontSize,el.offsetHeight]),['12px',32]);
  const rateLabelGap=()=>priceInput.evaluate(el=>Math.round(el.getBoundingClientRect().top-el.previousElementSibling.getBoundingClientRect().bottom));
  pass('Desktop unit price label has a 4px gap',await rateLabelGap(),4);
  const priceIcons=rateSheet.locator(':is([data-hnl-rate-edit-commit], [data-hnl-rate-edit-cancel]) svg');
  const exactIconSize=()=>priceIcons.evaluateAll(all=>all.map(el=>[Math.round(el.getBoundingClientRect().width),Math.round(el.getBoundingClientRect().height)]));
  pass('Both editor glyphs are 14px, not oversized',await exactIconSize(),[[14,14],[14,14]]);
  pass('Rate actions use Khu / Khối green and gray tiles',await rateSheet.locator('[data-hnl-inline-edit-action]').evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el,'::before');return [s.width,s.backgroundColor]})),[['26px','rgb(5, 150, 105)'],['26px','rgb(226, 232, 240)']]);
  const html=page.locator('html');
  const oldIconSize=await html.getAttribute('data-hnl-icon-size');
  try {
    await html.evaluate(el=>el.setAttribute('data-hnl-icon-size','large'));
    pass('Large icon mode does not enlarge the two rate glyphs',await exactIconSize(),[[14,14],[14,14]]);
  } finally {
    await html.evaluate((el,v)=>v===null?el.removeAttribute('data-hnl-icon-size'):el.setAttribute('data-hnl-icon-size',v),oldIconSize);
  }
  pass('No price application date or future schedule controls',await rateSheet.locator('input[type=date],input[type=checkbox]').count(),0);
  await priceInput.fill('=25.000*4');
  await rateSheet.getByRole('button',{name:'Lưu đơn giá'}).click();
  await grid.getByText('100.000',{exact:false}).waitFor({timeout:30000});
  const readRates=async()=>{
    const r=await fetch(root+'/projects/'+pid+'/team_payment_rates',{headers});
    assert(r.ok);return (await r.json()).documents??[];
  };
  const first=await readRates();
  pass('Only one current record created',first.length,1);
  await rateSheet.getByRole('button',{name:/Nhập giá Trần QA \/ Lắp khung/}).click();
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','comma_dot');window.dispatchEvent(new Event('app_settings_changed'));});
  await priceInput.fill('125,000');
  await rateSheet.getByRole('button',{name:'Lưu đơn giá'}).click();
  await grid.getByText('125,000',{exact:false}).waitFor({timeout:30000});
  pass('Grouped unit price follows the current comma-dot preset',await grid.getByText('125,000',{exact:false}).count(),1);
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','dot_comma');window.dispatchEvent(new Event('app_settings_changed'));});
  await grid.getByText('125.000',{exact:false}).waitFor({timeout:30000});
  const second=await readRates();

  pass('Overwrite same stable ID, no new history document',[second.length,second[0].name,decode(second[0].fields.revision)],[1,first[0].name,2]);
  const quickGrid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
  const setProjectPrice=async(value,display)=>{
   pass('Unit price sheet no longer has separate quick edit button',await rateSheet.getByRole('button',{name:'Bảng chỉnh nhanh',exact:true}).count(),0);
   await rateSheet.getByRole('button',{name:'Đóng Đơn giá thi công'}).click();
   await page.locator('[data-hnl-team-statistics-close]').click();
   await page.locator('[data-hnl-crew-directory-data] [data-hnl-action-menu-trigger]').click();
   await page.getByRole('menuitem',{name:'Bảng chỉnh nhanh',exact:true}).click();
   await quickGrid.getByRole('button',{name:'Đơn giá thi công',exact:true}).click();
   pass('Price quick edit is project-wide without team or period selectors',await quickGrid.locator('[data-hnl-payment-quick-scope]').count(),0);
   const row=quickGrid.locator('tbody tr').filter({has:page.locator('input[value="Lắp khung"]')}).first();
   const cell=row.locator('[data-column-key="price"]');
   await cell.dblclick();
   await cell.locator('input').fill(value);
   await cell.locator('input').press('Tab');
   await quickGrid.getByRole('button',{name:/Lưu giá chung/}).click();
   await quickGrid.locator('[data-column-key="price"] input').first().waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(expected=>Array.from(document.querySelectorAll('[data-hnl-pc-v32-window="quick-grid"] [data-column-key="price"] input')).some(el=>el.value.replace(/\D/g,'')===expected),display.replace(/\D/g,''));
   await quickGrid.getByRole('button',{name:'Đóng',exact:true}).click();
   await quickGrid.waitFor({state:'hidden'});
   await page.locator('[data-hnl-team-statistics-action] button').first().click();
   await page.locator('[data-hnl-open-project-team-rates="team"]').click();
   await grid.getByText(display,{exact:false}).waitFor({timeout:30000});
  };
  await setProjectPrice('=125.000+100','125.100');
  const quickRates=await readRates();
  pass('Quick project rate updates the same stable record',[quickRates.length,quickRates[0].name,decode(quickRates[0].fields.amount)],[1,first[0].name,125100]);
  await setProjectPrice('125000','125.000');
  await rateSheet.getByRole('button',{name:/Nhập giá Trần QA \/ Lắp khung/}).click();
  const form=rateSheet.locator('form').filter({has:page.getByRole('textbox',{name:'Đơn giá (VNĐ)',exact:true})});
  const formControls=[
   priceInput,
   form.getByRole('button',{name:'Lưu đơn giá',exact:true}),
   form.getByRole('button',{name:'Hủy',exact:true}),
   form.getByRole('button',{name:'Ngừng áp giá',exact:true}),
  ];
  const formGeometry=async()=>{
   await formControls[3].click({trial:true});
   const boxes=await Promise.all(formControls.map(control=>control.boundingBox()));
   const outer=await form.boundingBox();
   assert(outer&&boxes.every(Boolean),'the field and three actions are visible');
   pass('Rate controls stay inside form at '+page.viewportSize().width,
     boxes.every(box=>box.x>=outer.x-1&&box.x+box.width<=outer.x+outer.width+1),true);
   return boxes;
  };
  for(const width of [1440,800]){
   await page.setViewportSize({width,height:900});
   const boxes=await formGeometry();
   pass('PC price field and three actions on one line at '+width,
     boxes.every((box,i)=>Math.abs(box.y-boxes[0].y)<=1&&(!i||box.x>=boxes[i-1].x+boxes[i-1].width-1)),true);
   await page.screenshot({path:dir+'/project-rate-desktop-'+width+'.png'});
  }
  for(const width of [393,320]){
   await page.setViewportSize({width,height:852});
   const boxes=await formGeometry();
   pass('Phone rate input, Save and Cancel share a row; Stop stays separate at '+width,
     boxes.slice(1,3).every((box,i)=>Math.abs(box.y+box.height-boxes[0].y-boxes[0].height)<=1&&box.height>=44&&box.x>=boxes[i].x+boxes[i].width-1)
       && boxes[3].y>=boxes[0].y+boxes[0].height-1,true);
  }
  await page.setViewportSize({width:393,height:852});
  pass('Phone glyphs are compact while hit targets stay accessible',await exactIconSize(),[[14,14],[14,14]]);
  pass('Phone unit price label has a 4px gap',await rateLabelGap(),4);
  pass('Phone unit-price input matches the 13px settings typography',await priceInput.evaluate(el=>getComputedStyle(el).fontSize),'13px');
  for (const label of ['Tìm hạng mục hoặc đơn vị']){
   pass('Phone '+label+' stays consistent at 13px',await rateSheet.getByLabel(label).evaluate(el=>getComputedStyle(el).fontSize),'13px');
  }
  const overflow = await rateSheet.evaluate(el=>el.scrollWidth>el.clientWidth+1);
  pass('Phone rate sheet does not overflow horizontally',overflow,false);
  await page.screenshot({path:dir+'/project-rate-phone.png'});
  await rateSheet.getByRole('button',{name:'Hủy',exact:true}).click();
  await page.setViewportSize({width:1440,height:900});
  await rateSheet.getByRole('button',{name:'Đóng Đơn giá thi công'}).click();
  await rateSheet.waitFor({state:'hidden'});
  await page.locator('[data-hnl-team-statistics-excel]').waitFor({timeout:30000});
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
  const paymentCell=grid.locator('[data-hnl-payment-preview-kind="summaryFinal"] [data-hnl-payment-preview-col="G"]');
  const editor=preview.locator('[data-hnl-payment-edit-input]');
  const dialog=page.locator('[data-hnl-team-statistics-dialog]');
  const undoTitle='Hoàn tác thao tác trước (Ctrl + Z)';
  const redoTitle='Khôi phục thao tác (Ctrl + Y)';
  const systemUndo=page.getByTitle(undoTitle,{exact:true});
  const anyUndoEnabled=()=>systemUndo.evaluateAll(nodes=>nodes.some(el=>!el.disabled));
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
  pass('Confirmed advance changes preview and payment due',[await advanceCell.innerText(),await paymentCell.innerText()],['250.000','2.000.000']);
  pass('System undo is enabled after saving payment draft',await anyUndoEnabled(),true);
  await advanceButton.focus();
  await page.keyboard.press('Control+z');
  pass('Ctrl+Z routes to payment draft with no mirrored button',await advanceCell.innerText(),'0');
  await page.keyboard.press('Control+y');
  pass('Ctrl+Y restores payment draft with no mirrored button',await advanceCell.innerText(),'250.000');
  await period.fill('2026-12-16');
  pass('Another payment period defaults to zero and has its own undo',[await advanceCell.innerText(),await anyUndoEnabled()],['0',false]);
  await period.fill('2026-12-15');
  pass('Original period retains own confirmed advance',await advanceCell.innerText(),'250.000');
  await tab.locator('..').getByRole('button',{name:/Lịch sử nhật ký/}).click();
  pass('Leaving payment keeps team dialog free of history buttons',await dialog.getByTitle(undoTitle,{exact:true}).count(),0);
  await tab.click();
  await item.getByText('125.000',{exact:true}).waitFor({timeout:30000});
  await page.waitForFunction(title=>[...document.querySelectorAll('button')].some(el=>el.title===title&&!el.disabled),undoTitle,{timeout:30000});
  pass('Returning to payment keeps its confirmed amount',[await advanceCell.innerText(),await paymentCell.innerText()],['250.000','2.000.000']);
  pass('Returning to payment keeps its draft and history',await anyUndoEnabled(),true);
  await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','comma_dot');window.dispatchEvent(new Event('app_settings_changed'));});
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
  pass('Blur commits a valid payment input without extra buttons',await advanceCell.innerText(),'260,000');
  await advanceButton.focus();
  await page.keyboard.press('Control+z');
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
   const put=async (col,value)=>{
    await button(col).dblclick();
    await page.locator('[data-hnl-payment-edit-input]').fill(value);
    await page.locator('[data-hnl-payment-edit-input]').press('Enter');
   };
   const rowExtra=find('PHÁT SINH KHÁC')+1;
   await put('F'+active,'130.000');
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
   await quickScope.getByLabel('Đội',{exact:true}).waitFor({state:'visible'});
   await quickPayment.getByRole('button',{name:'Đóng',exact:true}).click();
   await quickPayment.waitFor({state:'hidden'});
   await action.first().click();
   await page.locator('[data-hnl-crew-payment-tab]').click();
   await grid.waitFor({state:'visible'});
   pass('Quick payment saves percent and quantity into the same draft',[
    (await button('H'+(active+1)).innerText()).trim(),(await button('D'+(active+1)).innerText()).trim()],['80%','1,5']);
   await button('H'+(active+1)).focus();
   await page.keyboard.press('Control+z');
   pass('Quick payment batch undoes together',[(await button('H'+(active+1)).innerText()).trim(),(await button('D'+(active+1)).innerText()).trim()],['90%','']);
   await page.keyboard.press('Control+y');
   await put('B'+rowExtra,'=TÊN THỬ');
   await put('C'+rowExtra,'m²');
   await put('D'+rowExtra,'2');
   await put('F'+rowExtra,'10.000');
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
   await seed(docPath('teams',secondTeam.id),secondTeam);
   const secondRoom=room('QA-R201',6,'Đang làm');
   const overrideTeam={teamId:secondTeam.id,assignedTeam:secondTeam.name};
   const nested=v=>Array.isArray(v)?{arrayValue:{values:v.map(nested)}}:v&&typeof v==='object'?{mapValue:{fields:fields(v)}}:encode(v);
   const fields=obj=>Object.fromEntries(Object.entries(obj).filter(([,v])=>v!==undefined).map(([k,v])=>[k,nested(v)]));
   const added=await fetch(root+'/'+docPath('rooms',secondRoom.id),{method:'PATCH',headers,
     body:JSON.stringify({fields:fields({...secondRoom,...overrideTeam,subItems:secondRoom.subItems.map(item=>({...item,...overrideTeam}))})})});
   assert(added.ok,'Second team fixture room failed');
   await page.getByText(secondTeam.name,{exact:true}).first().waitFor({timeout:30000});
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
     await page.waitForFunction(()=>!document.querySelector('[data-hnl-payment-quick-scope] select')?.disabled);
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
  // Close the previous client so its pending reconciliation cannot write its old
  // snapshot back. Simulate a newer, revisioned cloud rename and use a clean
  // client rather than trusting the old client's persisted cache.
  await context.close();
  // Only synthetic emulator room documents: preserve each child ID and change its name.
  for(const id of ['QA-R101','QA-R102','QA-R103']){
    const url=root+'/'+docPath('rooms',id);
    const existing=await fetch(url,{headers}).then(r=>r.json());
    const sub=existing.fields.subItems.arrayValue.values[0].mapValue.fields;
    pass('Rename fixture child ID '+id,sub.id.stringValue,'SUB-'+id);
    sub.name={stringValue:'Lắp khung trần mới'};
    const revision=Number(existing.fields.revision?.integerValue??0)+1;
    const updatedAt=Math.max(Date.now(),Number(existing.fields.updatedAt?.integerValue??0)+1);
    const patch=await fetch(url+'?updateMask.fieldPaths=subItems&updateMask.fieldPaths=revision&updateMask.fieldPaths=updatedAt',{method:'PATCH',headers,body:JSON.stringify({fields:{subItems:existing.fields.subItems,revision:encode(revision),updatedAt:encode(updatedAt)}})});
    assert(patch.ok,'Emulator rename patch '+id);
    const fresh=await fetch(url,{headers}).then(r=>r.json());
    pass('Server readback new child name '+id,fresh.fields.subItems.arrayValue.values[0].mapValue.fields.name.stringValue,'Lắp khung trần mới');
  }
  const clean=await browser.newContext({viewport:{width:1440,height:900}});
  await clean.addInitScript(()=>localStorage.setItem('app_number_format_preset','dot_comma'));
  await clean.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(h)?r.continue():r.abort()}catch{return r.abort()}});
  page=await clean.newPage();page.on('dialog',async d=>{console.log('SYNTHETIC_DIALOG '+d.message());await d.accept()});page.on('pageerror',e=>console.log('SYNTHETIC_PAGE_ERROR '+e.message));
  await page.goto(web);await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('ADMIN')});
  await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
  const reauth=await page.evaluate(async()=>{const {auth}=await import('/src/lib/firebaseBase.ts');return auth.currentUser?.uid});
  pass('Fresh client same isolated project admin',reauth,uid);
  await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);
  await page.reload();
  await page.locator('[data-hnl-nav-tab="crew"]:visible').click({timeout:90000});
  await page.locator('#crew-subtab-navigation button').nth(1).click({timeout:90000});
  await page.locator('[data-hnl-team-statistics-action] button').first().click({timeout:60000});
  await page.locator('[data-hnl-open-project-team-rates="team"]').click({timeout:30000});
  const renamed=page.locator('[data-hnl-settings-sheet="project-team-rates"] [data-hnl-project-team-rate-table] tbody tr').filter({hasText:'Lắp khung trần mới'});
  await renamed.getByText('125.000',{exact:false}).waitFor({timeout:60000});
  pass('Renamed child price remains visible in actual rate sheet',await renamed.count(),1);
  const rateSearch=page.getByRole('searchbox',{name:'Tìm hạng mục hoặc đơn vị'});
  await rateSearch.fill('moi TRAN');
  await renamed.waitFor({timeout:30000});
  pass('Shared search matches an unaccented out-of-order query',await renamed.count(),1);
  await rateSearch.fill('khong-co-hang-muc-123');
  await renamed.waitFor({state:'hidden',timeout:30000});
  await rateSearch.fill('');
  await renamed.waitFor({timeout:30000});
  await page.screenshot({path:dir+'/project-rate-renamed.png'});
  if(testRateBackup){
    const rateSheet=page.locator('[data-hnl-settings-sheet="project-team-rates"]');
    pass('Rate editor has no JSON controls',await rateSheet.locator('[data-hnl-rate-backup-panel]').count(),0);
    await rateSheet.getByRole('button',{name:'Đóng Đơn giá thi công'}).click();
    await page.locator('[data-hnl-team-statistics-close]').click();
    await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="config"]').click({timeout:30000});
    await page.locator('[data-hnl-settings-surface]').waitFor({timeout:30000});
    await page.getByText('Trung tâm đồng bộ & sao lưu',{exact:true}).click({timeout:30000});
    await page.getByRole('button',{name:/Xuất bản sao JSON/}).click({timeout:30000});
    const scope=page.locator('[data-hnl-viewport-overlay="json-export-scope"]');
    await scope.getByRole('button',{name:/Dự án hiện tại/}).click();
    const downloadPromise=page.waitForEvent('download',{timeout:90000});
    const failure=page.getByRole('alertdialog').filter({hasText:'Xuất JSON chưa hoàn tất'}).waitFor({timeout:90000}).then(async()=>{throw Error('JSON_EXPORT_FAILED: '+await page.locator('#json-export-progress-detail').innerText())});
    const outcome=Promise.race([downloadPromise,failure]);
    await scope.getByRole('button',{name:'Xuất JSON',exact:true}).click();
    const actualDownload=await outcome;
    const jsonPath=dir+'/team-rate-backup.json';await actualDownload.saveAs(jsonPath);
    const data=JSON.parse(fs.readFileSync(jsonPath,'utf8'));
    const records=data.teamPaymentRateBackup.projects.find(p=>p.projectId===pid).records;
    pass('Canonical JSON includes original isolated contract price',data.data.workVolumes.find(row=>row.id===category.id)?.unitPrice,987654);
    pass('Actual main project JSON exports exactly one stable price',[data.teamPaymentRateBackup.schemaVersion,records.length,records[0].amount,records[0].stageRefs.length],[1,1,125000,3]);
    const ratePath=docPath('team_payment_rates',records[0].id);
    const before=await get(ratePath);
    await page.reload();
    await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="config"]').click({timeout:90000});
    await page.getByText('Trung tâm đồng bộ & sao lưu',{exact:true}).click({timeout:30000});
    await page.locator('[data-hnl-open-rate-restore-from-project-backup]').click({timeout:30000});
    const panel=page.locator('[data-hnl-rate-backup-panel]');
    const file=panel.getByLabel('Tệp sao lưu JSON');
    const choose=async value=>file.setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
    await choose(data);
    await panel.locator('[data-hnl-rate-backup-status="same"]').waitFor({timeout:30000});
    pass('Equal existing price is never restored',await panel.getByRole('button',{name:'Khôi phục giá thiếu'}).count(),0);
    const different=structuredClone(data);different.teamPaymentRateBackup.projects[0].records[0].amount=999;
    await choose(different);
    await panel.locator('[data-hnl-rate-backup-status="keep"]').waitFor({timeout:30000});
    pass('Different backup price never overwrites current price',await get(ratePath),before);
    await page.setViewportSize({width:320,height:720});
    await panel.locator('[data-hnl-rate-backup-status="keep"]').scrollIntoViewIfNeeded();
    pass('Rate comparison fits 320px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await page.screenshot({path:dir+'/rate-backup-compare-phone.png'});
    await page.setViewportSize({width:1440,height:900});
    // Synthetic isolated emulator only: simulate a lost price document.
    const deleted=await fetch(root+'/'+ratePath,{method:'DELETE',headers});assert(deleted.ok);
    await choose(data);
    await panel.locator('[data-hnl-rate-backup-status="missing"]').waitFor({timeout:30000});
    pass('Preview creates no document',await get(ratePath),null);
    await panel.getByRole('button',{name:'Khôi phục giá thiếu'}).click();
    await panel.locator('[data-hnl-rate-backup-status="same"]').waitFor({timeout:30000});
    const restored=await get(ratePath);
    pass('Explicit restore recreates original ID, price, current child name, revision one',
      [restored.amount,restored.childName,restored.revision],[125000,'Lắp khung trần mới',1]);
    pass('Second restore is unavailable',await panel.getByRole('button',{name:'Khôi phục giá thiếu'}).count(),0);
    await page.screenshot({path:dir+'/rate-backup-compare-desktop.png'});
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
  await page.locator('[data-hnl-nav-tab="crew"]:visible').click({timeout:90000});
  await page.locator('#crew-subtab-navigation button').nth(1).click({timeout:90000});
  await page.locator('[data-hnl-team-statistics-action] button').first().click({timeout:60000});
  await page.locator('[data-hnl-open-project-team-rates="team"]').click({timeout:30000});
  const sheet=page.locator('[data-hnl-settings-sheet="project-team-rates"]');
  await sheet.locator('[data-hnl-project-team-rate-table]').waitFor({timeout:30000});
  await page.setViewportSize({width:393,height:420});
  await sheet.locator('[data-hnl-rate-edit-action]').first().click();
  await sheet.getByRole('textbox',{name:'Đơn giá (VNĐ)'}).blur();
  const scroller=sheet.locator('[data-hnl-settings-sheet-scrollbody="project-team-rates"]');
  await scroller.evaluate(el=>{el.scrollTop=0});
  const b=await scroller.boundingBox();
  assert(b&&b.height>110,'Rate sheet scroll body visible');
  await swipe(Math.round(b.x+b.width-35),Math.round(b.y+b.height-32),Math.round(b.y+38));
  pass('Opened team rates scroll vertically on touch',await scroller.evaluate(el=>el.scrollTop>10),true);
  await sheet.getByRole('button',{name:'Hủy',exact:true}).click();
  await sheet.getByRole('button',{name:'Đóng Đơn giá thi công'}).click();
  await sheet.waitFor({state:'hidden'});
  await page.setViewportSize({width:393,height:740});
  await page.locator('[data-hnl-team-statistics-close]').click();
  await page.locator('[data-hnl-nav-tab="more"]:visible').click({timeout:60000});
  await page.locator('[data-hnl-nav-tab="config"]:visible').click({timeout:60000});
  await settings.waitFor({timeout:60000});
  await page.evaluate(()=>window.scrollTo(0,0));
  await swipe(140,540,275);
  pass('Mobile Settings still scrolls after closing rates',await page.evaluate(()=>window.scrollY>50),true);
  await page.screenshot({path:dir+'/settings-touch-after-rate-close.png'});
 }
 report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e?.stack||e);if(page)console.log('SYNTHETIC_UI_DIAGNOSTIC '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,10000));if(page)await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});throw e}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill('SIGTERM')}
