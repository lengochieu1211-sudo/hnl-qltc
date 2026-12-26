import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import * as XLSX from 'xlsx';
const testProjectRates=process.env.HNL_QA_TEST_PROJECT_RATES==='1';
const testTeamActions=process.env.HNL_QA_TEST_TEAM_ACTIONS==='1';
const testRateBackup=process.env.HNL_QA_TEST_RATE_BACKUP==='1';
const testWebPayment=process.env.HNL_QA_TEST_WEB_PAYMENT==='1';
const project='demo-hnl-qltc-dev',pid='qa-persist-payment-project',web='http://127.0.0.1:4179';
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
const dir='runtime-evidence/payment-persistence';fs.mkdirSync(dir,{recursive:true});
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
 const room=(id,qty,status)=>({id,floorId:floor.id,floorName:floor.floorName,roomName:id,workCategory:category.title,workCategoryId:category.id,teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²',x:10,y:10,width:10,height:10,frameStatus:status,boardStatus:'Chưa làm',subItems:[{id:'SUB-'+id,name:'Lắp khung',category:category.title,workCategoryId:category.id,status,inspectionStatus:'Chưa nghiệm thu',teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:process.env.HNL_QA_TEST_CALC_FIXES==='1'?'Theo chính':'m²'}]});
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

 const preview=()=>page.locator('[data-hnl-team-payment-preview="true"]');
 const grid=()=>preview().locator('[data-hnl-team-payment-preview-table="true"]');
 const paymentTab=()=>page.locator('[data-hnl-crew-payment-tab="true"]');
 const period=()=>preview().getByLabel('Kỳ thanh toán');
 const firstDetail=()=>grid().locator('[data-hnl-payment-preview-kind="detail"]').filter({hasText:'QA-R101'});
 const item=()=>grid().locator('[data-hnl-payment-preview-kind="item"]').filter({hasText:'Lắp khung'});
 const extra=()=>grid().locator('[data-hnl-payment-preview-kind="extra"]').first();
 const advance=()=>grid().locator('[data-hnl-payment-preview-kind="summaryInput"]');
 const cell=(row,c)=>c==='B'?row.locator('th [data-hnl-payment-cell]'):row.locator('[data-hnl-payment-preview-col="'+c+'"] [data-hnl-payment-cell]');
 const edit=async(row,c,value,expected)=>{
   const el=cell(row,c);await el.dblclick({timeout:30000});
   const field=preview().locator('[data-hnl-payment-edit-input]');await field.fill(value);await field.press('Enter');
   await el.waitFor({state:'visible',timeout:30000});
   for(let i=0;i<100;i++){if((await el.innerText()).trim()===expected&&!await el.isDisabled())break;await wait(100)}
   pass('Saved '+c+' '+value,(await el.innerText()).trim(),expected);
 };
 const reopen=async()=>{
   const nav=page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="crew"]');
   if(await nav.isVisible())await nav.click({timeout:90000});else await page.locator('[data-hnl-nav-tab="crew"]:visible').first().click({timeout:90000});
   const dir=page.locator('#crew-subtab-navigation button').nth(1);
   await dir.click({timeout:90000});
   await page.locator('[data-hnl-team-statistics-action] button').first().click({timeout:60000});
   await paymentTab().click();
   await grid().waitFor({timeout:60000});
 };
 const cloudCells=async()=>{const r=await fetch(root+'/projects/'+pid+'/team_payment_cells?pageSize=100',{headers});assert(r.ok);const j=await r.json();return (j.documents??[]).map(d=>Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,decode(v)])))};
 const businessBefore=await get(docPath('rooms','QA-R101'));
 await paymentTab().click();await grid().waitFor({timeout:60000});await period().fill('2026-12-15');
 if(process.env.HNL_QA_TEST_CALC_FIXES==='1'){
   // Only loopback emulator, seed a real legacy oversized draft at its exact
   // stable cell identity, then correct it in the actual payment editor.
   pass('Inherited unit displayed as parent m²',(await item().locator('[data-hnl-payment-preview-col="C"]').innerText()).trim(),'m²');
   await edit(item(),'F','125000','125.000');
   const beforePrice=(await cloudCells()).find(r=>r.teamId===team.id&&r.period==='2026-12-15'&&r.kind==='money');
   assert(beforePrice);
   const {createHash}=await import('node:crypto');
   const id='cell-'+createHash('sha256').update(JSON.stringify([team.id,beforePrice.period,beforePrice.cellKey])).digest('hex');
   const legacy=1000000000001;
   const response=await fetch(root+'/'+docPath('team_payment_cells',id)+'?updateMask.fieldPaths=value&updateMask.fieldPaths=revision',{
     method:'PATCH',headers,body:JSON.stringify({fields:{value:encode(legacy),revision:encode(beforePrice.revision+1)}})
   });
   assert(response.ok,await response.text());
   await preview().getByRole('alert').filter({hasText:'Có đơn giá đã lưu vượt giới hạn'}).waitFor({timeout:30000});
   pass('Legacy oversized price retained and shown',(await cell(item(),'F').innerText()).trim(),'1.000.000.000.001');
   pass('Legacy invalid gross stays blank',(await firstDetail().locator('[data-hnl-payment-preview-col="G"]').innerText()).trim(),'');
   await page.screenshot({path:dir+'/legacy-oversized-price.png'});
   const blocked=await page.evaluate(async({pid,uid,teamId,key,legacy})=>{
     const m=await import('/src/lib/teamPaymentDraftStore.ts');
     try{await m.persistPaymentCells(pid,uid,teamId,[{period:'2026-12-15',key,type:'money',before:legacy,after:legacy+1}]);return false}catch{return true}
   },{pid,uid,teamId:team.id,key:beforePrice.cellKey,legacy});
   pass('New oversized price write rejected',blocked,true);
   await edit(item(),'F','=0,29*100','29');
   pass('Exact decimal formula saved through actual editor',(await cloudCells()).find(r=>r.cellKey===beforePrice.cellKey&&r.period==='2026-12-15')?.value,29);
   await preview().getByRole('alert').filter({hasText:'Có đơn giá đã lưu vượt giới hạn'}).waitFor({state:'hidden'});
   pass('Valid price calculates actual gross',(await firstDetail().locator('[data-hnl-payment-preview-col="G"]').innerText()).trim(),'348');
   await cell(item(),'F').focus();await page.keyboard.press('Control+z');
   for(let i=0;i<100&&!dialogs.some(d=>d.includes('Không thể hoàn tác về đơn giá không hợp lệ'));i++)await wait(100);
   pass('Historic invalid value undo explained without write',dialogs.some(d=>d.includes('Không thể hoàn tác về đơn giá không hợp lệ')),true);
   pass('Blocked undo preserves corrected cloud value',(await cloudCells()).find(r=>r.cellKey===beforePrice.cellKey&&r.period==='2026-12-15')?.value,29);
   await edit(item(),'F','30','30');
   await cell(item(),'F').focus();await page.keyboard.press('Control+z');
   for(let i=0;i<100&&(await cell(item(),'F').innerText()).trim()!=='29';i++)await wait(100);
   pass('Valid price undo remains available',(await cell(item(),'F').innerText()).trim(),'29');
   await page.keyboard.press('Control+y');
   for(let i=0;i<100&&(await cell(item(),'F').innerText()).trim()!=='30';i++)await wait(100);
   pass('Valid price redo remains available',(await cell(item(),'F').innerText()).trim(),'30');
   await edit(item(),'F','29','29');
   await page.reload();await reopen();await period().fill('2026-12-15');
   // The payment grid mounts while rate loading / selected-period sync is still
   // in progress. Require persisted cloud value and wait for actual UI hydration.
   pass('Corrected value remains in cloud after reload',(await cloudCells()).find(r=>r.cellKey===beforePrice.cellKey&&r.period==='2026-12-15')?.value,29);
   await preview().getByText('Đang tải đơn giá hiện hành…',{exact:true}).waitFor({state:'hidden',timeout:30000});
   for(let i=0;i<150&&(await cell(item(),'F').innerText()).trim()!=='29';i++)await wait(100);
   pass('Exact corrected price retained after reload',(await cell(item(),'F').innerText()).trim(),'29');
   // Actual browser disconnect after confirmed saved data. The old listener
   // may still have cached values; they must not authorize edits or export.
   const beforeOffline=await cloudCells();
   let offlineDownloads=0;
   const trackOfflineDownload=()=>{offlineDownloads++;};
   page.on('download',trackOfflineDownload);
   await context.setOffline(true);
   await grid().waitFor({state:'hidden',timeout:30000});
   pass('Previously verified payment table is unavailable offline',await grid().isVisible(),false);
   const dialogStart=dialogs.length;
   const excelButton=page.locator('[data-hnl-team-statistics-excel]');
   // If the role gate closes the dialog entirely there is no export entry;
   // otherwise the actual Excel action must fail closed.
   if(await excelButton.isVisible()){
     await excelButton.click();
     for(let i=0;i<100&&!dialogs.slice(dialogStart).some(d=>d.includes('Chưa đồng bộ xong thanh toán'));i++)await wait(100);
     pass('Offline Excel export reports unconfirmed payment',dialogs.slice(dialogStart).some(d=>d.includes('Chưa đồng bộ xong thanh toán')),true);
   }else{
     pass('Offline role gate removes Excel action',await excelButton.isVisible(),false);
   }
   await wait(250);
   pass('Offline Excel action never downloads stale payment',offlineDownloads,0);
   pass('Offline attempt does not mutate server payment cells',await cloudCells(),beforeOffline);
   page.off('download',trackOfflineDownload);
   await page.screenshot({path:dir+'/payment-offline-blocked.png'});
   await context.setOffline(false);
   // Role may be temporarily unresolved while reconnecting, but the existing
   // team-statistics dialog still owns pointer events. Wait for its payment tab.
   const closeStats=page.locator('[data-hnl-team-statistics-close]');
   if(await closeStats.isVisible()){
     await paymentTab().waitFor({state:'visible',timeout:60000});
     if(await paymentTab().getAttribute('aria-pressed')!=='true')await paymentTab().click({timeout:60000});
   }else{
     await reopen();
   }
   await grid().waitFor({timeout:60000});
   await period().fill('2026-12-15');
   for(let i=0;i<150&&(await cell(item(),'F').innerText()).trim()!=='29';i++)await wait(100);
   pass('Reconnect hydrates saved payment from server',(await cell(item(),'F').innerText()).trim(),'29');
   await page.screenshot({path:dir+'/payment-reconnected.png'});
   // A valid-looking row at a different hashed Firestore document ID must
   // block the actual payment UI, not be silently treated as a saved cell.
   const beforeMalformed=await cloudCells();
   const malformedId='cell-'+'0'.repeat(64);
   const malformedKey=JSON.stringify(['item','A10-SYNTHETIC-CORRUPT','price']);
   assert.notEqual(malformedId,'cell-'+createHash('sha256').update(JSON.stringify([team.id,'2026-12-14',malformedKey])).digest('hex'));
   const malformedPath=docPath('team_payment_cells',malformedId);
   let malformedDownloads=0;
   const trackMalformedDownload=()=>{malformedDownloads++;};
   page.on('download',trackMalformedDownload);
   await seed(malformedPath,{teamId:team.id,period:'2026-12-14',cellKey:malformedKey,kind:'money',value:99000,revision:1});
   try{
     await grid().waitFor({state:'hidden',timeout:30000});
     await page.getByText('Không đọc được thanh toán đã lưu. Tải lại phần mềm.',{exact:true}).waitFor({timeout:30000});
     pass('Hash-mismatched server row blocks payment table',await grid().isVisible(),false);
     const malformedDialogStart=dialogs.length;
     await page.locator('[data-hnl-team-statistics-excel]').click();
     for(let i=0;i<100&&!dialogs.slice(malformedDialogStart).some(d=>d.includes('Chưa đồng bộ xong thanh toán'));i++)await wait(100);
     pass('Hash-mismatched row blocks actual Excel export',dialogs.slice(malformedDialogStart).some(d=>d.includes('Chưa đồng bộ xong thanh toán')),true);
     pass('No export from malformed payment collection',malformedDownloads,0);
     pass('Malformed row not silently rewritten',(await get(malformedPath))?.value,99000);
     await page.screenshot({path:dir+'/payment-hash-mismatch-blocked.png'});
   }finally{
     page.off('download',trackMalformedDownload);
     // Delete only the deliberately injected, emulator-only fixture.
     const deleted=await fetch(root+'/'+malformedPath,{headers,method:'DELETE'});
     assert(deleted.ok,await deleted.text());
   }
   await grid().waitFor({timeout:60000});
   await period().fill('2026-12-15');
   for(let i=0;i<150&&(await cell(item(),'F').innerText()).trim()!=='29';i++)await wait(100);
   pass('Verified payment returns after malformed synthetic row removed',(await cell(item(),'F').innerText()).trim(),'29');
   pass('Original payment cells untouched by malformed-row audit',await cloudCells(),beforeMalformed);
   await page.screenshot({path:dir+'/payment-hash-mismatch-recovered.png'});
   const correctedDownload=page.waitForEvent('download',{timeout:60000});
   await page.locator('[data-hnl-team-statistics-excel]').click();
   await (await correctedDownload).saveAs(dir+'/corrected-calc.xlsx');
   const correctedBook=XLSX.read(fs.readFileSync(dir+'/corrected-calc.xlsx'),{type:'buffer',cellFormula:true});
   const correctedSheet=correctedBook.Sheets['Thanh Toán'];
   const correctedRow=Number(Object.keys(correctedSheet).find(k=>/^B\d+$/.test(k)&&correctedSheet[k].v==='Lắp khung')?.slice(1));
   pass('Corrected price exported as numeric',[correctedSheet['F'+correctedRow]?.v,correctedSheet['G'+(correctedRow+1)]?.v],[29,348]);
   await page.screenshot({path:dir+'/corrected-calc.png'});
   await edit(item(),'F','125000','125.000');
 }
 if(process.env.HNL_QA_TEST_CALC_FIXES_ONLY!=='1'){
 await edit(firstDetail(),'H','50','50%');
 await edit(firstDetail(),'D','=2+3','5');
 await edit(item(),'F','125000','125.000');
 await edit(extra(),'B','Phát sinh thử','Phát sinh thử');
 await edit(extra(),'C','m²','m²');
 await edit(extra(),'D','3','3');
 await edit(extra(),'F','20000','20.000');
 await edit(extra(),'H','80','80%');
 await edit(advance(),'G','250000','250.000');
 const saved=await cloudCells();
 pass('All nine yellow-cell edits persisted by team and selected period',saved.filter(r=>r.teamId===team.id&&r.period==='2026-12-15'&&r.value!==null).length,9);
 pass('Business room record is unchanged',await get(docPath('rooms','QA-R101')),businessBefore);
 await cell(advance(),'G').focus();await page.keyboard.press('Control+z');
 for(let i=0;i<100&&(await cell(advance(),'G').innerText()).trim()!=='0';i++)await wait(100);
 pass('Undo persisted zero/default',(await cell(advance(),'G').innerText()).trim(),'0');
 await page.keyboard.press('Control+y');
 for(let i=0;i<100&&(await cell(advance(),'G').innerText()).trim()!=='250.000';i++)await wait(100);
 pass('Redo persisted advance',(await cell(advance(),'G').innerText()).trim(),'250.000');
 await period().fill('2026-12-16');
 pass('Other date does not inherit previous advance',(await cell(advance(),'G').innerText()).trim(),'0');
 await edit(advance(),'G','123000','123.000');
 await period().fill('2026-12-15');
 pass('Old period remains independent',(await cell(advance(),'G').innerText()).trim(),'250.000');
 await page.reload();await reopen();await period().fill('2026-12-15');
 for(const [row,c,expected] of [[firstDetail(),'H','50%'],[firstDetail(),'D','5'],[item(),'F','125.000'],[extra(),'B','Phát sinh thử'],[extra(),'C','m²'],[extra(),'D','3'],[extra(),'F','20.000'],[extra(),'H','80%'],[advance(),'G','250.000']])
   pass('After reload '+c+' '+expected,(await cell(row,c).innerText()).trim(),expected);
 await page.screenshot({path:dir+'/reloaded-desktop.png'});
 const resultFile=page.waitForEvent('download',{timeout:60000});
 await page.locator('[data-hnl-team-statistics-excel]').click();
 const out=await resultFile;await out.saveAs(dir+'/payment-reloaded.xlsx');
 const workbook=XLSX.read(fs.readFileSync(dir+'/payment-reloaded.xlsx'),{type:'buffer',cellFormula:true});
 pass('All original sheets plus payment remain after reload',[workbook.SheetNames.length,workbook.SheetNames.at(-1)],[10,'Thanh Toán']);
 const ws=workbook.Sheets['Thanh Toán'];
 const rowFor=(value)=>Number(Object.keys(ws).find(k=>/^B\d+$/.test(k)&&ws[k].v===value)?.slice(1));
 const detailRow=rowFor('Tầng QA / QA-R101'),extraRow=rowFor('Phát sinh thử'),itemRow=rowFor('Lắp khung'),advanceRow=rowFor('TỔNG ĐÃ ỨNG KỲ TRƯỚC');
 assert([detailRow,extraRow,itemRow,advanceRow].every(Number.isFinite),'Missing payment rows: '+JSON.stringify(XLSX.utils.sheet_to_json(ws,{header:1})));
 pass('Excel after reload contains all persisted edited values',[ws['H'+detailRow].v,ws['D'+detailRow].v,ws['F'+itemRow].v,ws['C'+extraRow].v,ws['D'+extraRow].v,ws['F'+extraRow].v,ws['H'+extraRow].v,ws['G'+advanceRow].v],[0.5,5,125000,'m²',3,20000,0.8,250000]);
 await page.locator('[data-hnl-team-statistics-close]').click();
 await page.locator('[data-hnl-crew-directory-data] button').first().click();
 await page.getByRole('menuitem',{name:'Bảng chỉnh nhanh',exact:true}).click();
 const quick=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
 await quick.getByRole('button',{name:'Thanh toán',exact:true}).click();
 await page.locator('[data-hnl-payment-quick-scope]').getByLabel('Kỳ thanh toán').fill('2026-12-15');
 await quick.locator('[data-hnl-quick-wrap-label]').first().waitFor();
 const qr=quick.locator('tbody tr').filter({has:page.locator('[data-hnl-quick-wrap-label]').filter({hasText:'QA-R101'})}).first();
 for(const [col,value] of [['H','80'],['D','1,5']]){
   const c=qr.locator('[data-column-key="'+col+'"]');await c.dblclick();await c.locator('input').fill(value);await c.locator('input').press('Tab');
 }
 await quick.getByRole('button',{name:/Lưu bản nháp/}).click();
 for(let i=0;i<100;i++){
   const rows=await cloudCells();
   if(rows.some(r=>r.period==='2026-12-15'&&r.kind==='percent'&&r.value===0.8&&r.cellKey.includes('QA-R101'))&&rows.some(r=>r.period==='2026-12-15'&&r.kind==='qty'&&r.value===1.5&&r.cellKey.includes('QA-R101')))break;
   await wait(100);
 }
 let qrCloud=await cloudCells();
 pass('Quick grid commits same room percent and qty atomically',[qrCloud.find(r=>r.period==='2026-12-15'&&r.kind==='percent'&&r.cellKey.includes('QA-R101'))?.value,qrCloud.find(r=>r.period==='2026-12-15'&&r.kind==='qty'&&r.cellKey.includes('QA-R101'))?.value],[0.8,1.5]);
 await quick.getByRole('button',{name:'Đóng',exact:true}).click();await quick.waitFor({state:'hidden'});
 await reopen();await period().fill('2026-12-15');
 pass('Normal payment table immediately agrees with quick grid',[(await cell(firstDetail(),'H').innerText()).trim(),(await cell(firstDetail(),'D').innerText()).trim()],['80%','1,5']);
 const pc=page;
 const phone=await browser.newContext({viewport:{width:393,height:852}});
 await phone.addInitScript(()=>localStorage.setItem('app_number_format_preset','dot_comma'));
 await phone.route('**/*',r=>{try{return ['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort()}catch{return r.abort()}});
 page=await phone.newPage();await page.goto(web);
 await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('ADMIN')});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 await reopen();await period().fill('2026-12-15');
 pass('Second phone browser sees saved percent',(await cell(firstDetail(),'H').innerText()).trim(),'80%');
 pass('Second phone browser sees saved advance',(await cell(advance(),'G').innerText()).trim(),'250.000');
 await page.screenshot({path:dir+'/synced-phone.png'});
 await edit(advance(),'G','251000','251.000');
 const phonePage=page;page=pc;
 for(let i=0;i<100&&(await cell(advance(),'G').innerText()).trim()!=='251.000';i++)await wait(100);
 pass('PC sees second-device edit without reload',(await cell(advance(),'G').innerText()).trim(),'251.000');
 page=phonePage;
 await edit(advance(),'G','250000','250.000');
 // A second Admin client tries same-cell stale update after the first device committed.
 const conflict=await page.evaluate(async({pid,uid,teamId})=>{
   const m=await import('/src/lib/teamPaymentDraftStore.ts');
   try{await m.persistPaymentCells(pid,uid,teamId,[{period:'2026-12-15',key:'advance',type:'advance',before:0,after:999}]);return false}catch{return true}
 },{pid,uid,teamId:team.id});
 pass('Stale same-cell write is rejected',conflict,true);
 await seed(docPath('teams','TEAM-ISOLATION'),{id:'TEAM-ISOLATION',name:'Đội khác',leader:'QA',defaultCount:1});
 const otherTeam=await page.evaluate(async({pid,uid})=>{
   const m=await import('/src/lib/teamPaymentDraftStore.ts');
   await m.persistPaymentCells(pid,uid,'TEAM-ISOLATION',[{period:'2026-12-15',key:'advance',type:'advance',before:undefined,after:7}]);return true;
 },{pid,uid});
 pass('Separate team key can hold independent value',otherTeam,true);
 pass('Original team untouched by other team',(await cloudCells()).find(r=>r.teamId===team.id&&r.period==='2026-12-15'&&r.cellKey==='advance')?.value,250000);
 await phone.close();page=pc;
 await seed(docPath('members','viewer@hnl.test'),{email:'viewer@hnl.test',role:'VIEWER',active:true,assignedAt:Date.now()});
 const viewer=await browser.newContext();await viewer.route('**/*',r=>{try{return ['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort()}catch{return r.abort()}});
 page=await viewer.newPage();await page.goto(web);
 const token=await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('VIEWER');return m.auth.currentUser.getIdToken()});
 const denied=await fetch(root+'/projects/'+pid+'/team_payment_cells',{headers:{Authorization:'Bearer '+token}});
 pass('Viewer cannot read private payment cells',denied.status,403);
 const deniedWrite=await fetch(root+'/projects/'+pid+'/team_payment_cells/cell-'+'a'.repeat(64),{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({fields:{kind:{stringValue:'advance'}}})});
 pass('Viewer cannot write payment cells',deniedWrite.status,403);
 await viewer.close();
 const editorCtx=await browser.newContext();await editorCtx.route('**/*',r=>{try{return ['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort()}catch{return r.abort()}});
 page=await editorCtx.newPage();await page.goto(web);
 const editorToken=await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('EDITOR');return m.auth.currentUser.getIdToken()});
 const outsiderRead=await fetch(root+'/projects/'+pid+'/team_payment_cells',{headers:{Authorization:'Bearer '+editorToken}});
 pass('Nonmember cannot read private payment drafts',outsiderRead.status,403);
 await seed(docPath('members','editor@hnl.test'),{email:'editor@hnl.test',role:'EDITOR',active:true,assignedAt:Date.now()});
 const editorRead=await fetch(root+'/projects/'+pid+'/team_payment_cells',{headers:{Authorization:'Bearer '+editorToken}});
 pass('Project editor cannot read private payment drafts',editorRead.status,403);
 await editorCtx.close();
 }
 report.status='PASS';
 }catch(e){report.status='FAIL';report.error=String(e?.stack||e);if(page){console.log('SYNTHETIC_UI_DIAGNOSTIC '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,10000));await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});}throw e}
 finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill('SIGTERM')}
