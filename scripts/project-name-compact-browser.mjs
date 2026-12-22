import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const project='demo-hnl-qltc-dev', pid='qa-persist-payment-project', web='http://127.0.0.1:4179';
assert.equal(process.env.DEV_AUTO_TEST_ENV,'isolated-emulator');
assert.equal(process.env.VITE_APP_ENV,'DEV');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,project);
const env={...process.env,VITE_APP_ENV:'DEV',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1',VITE_RUNTIME_BACKEND:'firebase-only'};
for(const k of Object.keys(env)) if(/^VITE_(FIREBASE_API_KEY|FIREBASE_AUTH_DOMAIN|FIREBASE_APP_ID|R2_GATEWAY_URL|HNL_AI_GATEWAY_URL)$/.test(k)) delete env[k];
const root='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents';
const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
const dir='runtime-evidence/project-name-compact';fs.mkdirSync(dir,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const report={status:'PENDING',project,checks:[]};
const pass=(name,detail)=>{report.checks.push({name,detail});console.log('PASS '+name,JSON.stringify(detail));};
const dimensions=loc=>loc.evaluate(el=>{const r=el.getBoundingClientRect(), c=getComputedStyle(el), svg=el.querySelector('svg'), sr=svg?.getBoundingClientRect();return {width:r.width,height:r.height,font:c.fontSize,weight:c.fontWeight,padding:c.padding,border:c.borderRadius,bg:c.backgroundColor,color:c.color,icon:sr?[sr.width,sr.height]:null,fits:r.left>=0&&r.right<=innerWidth};});
const compare=(a,b)=>{for(const k of ['height','font','weight','padding','border']) assert.equal(a[k],b[k],k);};
async function groupMetrics(page,width){
 await page.setViewportSize({width,height:850});
 await page.goto(web+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=structure-view');
 await page.locator('[data-hnl-pc-v35-trigger="manage-structure"]').click({timeout:30000});
 const group=page.locator('[data-hnl-structure-group-card]').first();
 await group.getByTitle('Sửa tên Khu/Khối').click();
 const input=group.locator('input[type="text"],input:not([type])').first();
 const save=group.getByTitle('Lưu tên Khu/Khối'),cancel=group.getByTitle('Hủy',{exact:true});
 await input.waitFor();await page.mouse.move(0,0);
 const result={input:await dimensions(input),save:await dimensions(save),cancel:await dimensions(cancel)};
 await page.screenshot({path:dir+'/reference-khu-khoi-'+width+'.png'});
 await cancel.click();return result;
}
let server,browser;
try{
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4179','--strictPort'],{env,stdio:'ignore'});
 let up=false;for(let i=0;i<120;i++){try{if((await fetch(web)).ok){up=true;break}}catch{}await wait(250)}assert(up,'Vite startup');
 browser=await chromium.launch();const context=await browser.newContext({viewport:{width:1440,height:900},locale:'vi-VN'});
 await context.route('**/*',r=>{try{const h=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(h)?r.continue():r.abort()}catch{return r.abort()}});
 const page=await context.newPage();page.on('dialog',d=>d.accept());
 await page.goto(web);await page.evaluate(async()=>{const m=await import('/src/lib/firebaseBase.ts');if(!m.FIREBASE_EMULATOR_ENABLED)throw Error('NOT_EMULATOR');await m.signInWithEmulatorTestAccount('ADMIN')});
 await page.locator('[data-hnl-auth-gate="signed-out"]').waitFor({state:'hidden',timeout:60000});
 const who=await page.evaluate(async()=>{const {auth,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID}=await import('/src/lib/firebaseBase.ts');return {uid:auth.currentUser?.uid,email:auth.currentUser?.email,project:auth.app.options.projectId,emulator:FIREBASE_EMULATOR_ENABLED,envProject:FIREBASE_EMULATOR_PROJECT_ID}});
 assert(who.uid);assert.equal(who.email,'admin@hnl.test');assert.equal(who.project,project);assert.equal(who.envProject,project);assert(who.emulator);
 const projectName='QA Isolated Team Payment';
 const fields={id:{stringValue:pid},name:{stringValue:projectName},ownerUid:{stringValue:who.uid},ownerEmail:{stringValue:who.email},schemaVersion:{integerValue:'3'},dataSchemaVersion:{integerValue:'6'},createdAt:{integerValue:String(Date.now())},updatedAt:{integerValue:String(Date.now())}};
 const seeded=await fetch(root+'/projects/'+pid,{method:'PATCH',headers,body:JSON.stringify({fields})});assert(seeded.ok,'seed '+await seeded.text());
 const team={id:'TEAM-QA-PAY',name:'Đội QA Thanh Toán',leader:'QA',defaultCount:2};
 const category={id:'CAT-QA',workCategoryId:'CAT-QA',title:'Trần QA',floor:'Tầng QA',floorId:'F-QA',category:'Trần',unit:'m²',planned:70,actual:0,unitPrice:987654,status:'Đang thi công'};
 const floor={id:'F-QA',floorName:'Tầng QA',imageUrl:'',uploadedAt:'2026-12-21'};
 const room=(id,qty,status)=>({id,floorId:floor.id,floorName:floor.floorName,roomName:id,workCategory:category.title,workCategoryId:category.id,teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²',x:10,y:10,width:10,height:10,frameStatus:status,boardStatus:'Chưa làm',subItems:[{id:'SUB-'+id,name:'Lắp khung',category:category.title,workCategoryId:category.id,status,inspectionStatus:'Chưa nghiệm thu',teamId:team.id,assignedTeam:team.name,workVolume:qty,volumeUnit:'m²'}]});
 const equipment={id:'QA-EQUIPMENT-ISSUE',type:'out',itemKind:'equipment',materialName:'Áo công nhân ngắn tay',unit:'Cái',quantity:33,sourceTeamId:team.id,date:'2026-12-15',location:'Kho QA',handler:'QA'};
 const material={id:'QA-MATERIAL-ISSUE',type:'out',itemKind:'material',materialName:'Vật tư thử',unit:'Cái',quantity:5,sourceTeamId:team.id,date:'2026-12-15',location:'Kho QA',handler:'QA',notes:'Phiếu vật tư gốc'};
 const payload={inventory:[{...equipment,id:'QA-EQUIPMENT-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined},equipment,{...material,id:'QA-MATERIAL-RECEIPT',type:'in',date:'2026-12-14',sourceTeamId:undefined,quantity:10},material],materialNorms:[],workVolumes:[category],floorPlans:[floor],defects:[],roomProgressList:[room('QA-R101',12,'Đang làm'),room('QA-R102',8,'Đã hoàn thành'),room('QA-R103',50,'Chưa làm')],checklist:[],crewRecords:[],teams:[team]};
 // Header rename does not need any inventory or warehouse restore fixtures.
 payload.inventory=[];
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
 const cloudName=async()=>{const res=await fetch(root+'/projects/'+pid,{headers});assert(res.ok);return (await res.json()).fields.name.stringValue;};
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 const header=page.locator('[data-hnl-global-header]'),name=header.locator('[data-hnl-project-name-display]'),editor=header.locator('[data-hnl-project-name-editor]');
 const input=editor.getByRole('textbox',{name:'Tên dự án'}),save=editor.getByRole('button',{name:'Lưu tên dự án'}),cancel=editor.getByRole('button',{name:'Hủy đổi tên dự án'});
 await page.setViewportSize({width:393,height:850});
 await name.getByText(projectName,{exact:true}).waitFor({timeout:90000});
 const fixtureContext=await browser.newContext({viewport:{width:393,height:850},locale:'vi-VN'});
 await fixtureContext.route('**/*',r=>r.request().url().startsWith(web+'/')?r.continue():r.abort());const refPage=await fixtureContext.newPage();
 for(const width of [320,360,393]){
   const ref=await groupMetrics(refPage,width);
   await page.setViewportSize({width,height:850});await name.click();await input.fill('QA Draft not saved');await page.mouse.move(0,0);
   const actual={input:await dimensions(input),save:await dimensions(save),cancel:await dimensions(cancel)};
   compare(actual.input,ref.input);
   for(const action of ['save','cancel']){
     assert.equal(actual[action].width,ref[action].width);assert.equal(actual[action].height,ref[action].height);
     assert.equal(actual[action].padding,ref[action].padding);assert.equal(actual[action].border,ref[action].border);
     assert.equal(actual[action].bg,ref[action].bg);assert.equal(actual[action].color,ref[action].color);
     assert.deepEqual(actual[action].icon,ref[action].icon);assert(actual[action].fits);
   }
   assert(actual.input.fits);await page.screenshot({path:dir+'/actual-header-'+width+'.png'});
   await input.evaluate(el=>el.blur());assert.equal(await input.inputValue(),'QA Draft not saved');assert.equal(await cloudName(),projectName);
   await cancel.click();await name.getByText(projectName,{exact:true}).waitFor();assert.equal(await cloudName(),projectName);
   await name.click();await input.fill('   ');assert(await save.isDisabled());await cancel.click();
   pass('Actual Khu / Khối geometry and styles '+width,{reference:ref,actual,blurNoSave:true,cancelNoSave:true,emptySaveDisabled:true});
 }
 await name.click();await input.fill('QA Save Confirmed');await save.click();await name.getByText('QA Save Confirmed',{exact:true}).waitFor();
 for(let i=0;i<80&&await cloudName()!=='QA Save Confirmed';i++)await wait(125);assert.equal(await cloudName(),'QA Save Confirmed');
 await name.click();await input.fill(projectName);await save.click();await name.getByText(projectName,{exact:true}).waitFor();
 for(let i=0;i<80&&await cloudName()!==projectName;i++)await wait(125);assert.equal(await cloudName(),projectName);
 pass('Explicit mobile save persists and restores synthetic project',{saved:true});
 await page.setViewportSize({width:1440,height:900});
 await page.locator('[data-hnl-nav-surface="desktop"] [data-hnl-nav-tab="crew"]').click({timeout:60000});
 await name.getByText(projectName,{exact:true}).waitFor({timeout:60000});
 const refPc=await groupMetrics(refPage,1440);
 await name.click();await input.fill('QA PC Draft');const pc=await dimensions(input);compare(pc,refPc.input);
 assert(!(await save.isVisible())&&!(await cancel.isVisible()));await page.screenshot({path:dir+'/actual-header-pc.png'});
 await input.press('Escape');await name.getByText(projectName,{exact:true}).waitFor();assert.equal(await cloudName(),projectName);
 await name.click();await input.fill('QA PC Enter');await input.press('Enter');await name.getByText('QA PC Enter',{exact:true}).waitFor();
 await name.click();await input.fill(projectName);await input.press('Enter');await name.getByText(projectName,{exact:true}).waitFor();
 pass('PC input compact, existing Enter/Escape and layout preserved',{actual:pc,reference:refPc.input});
 await fixtureContext.close();await context.close();report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e.stack||e);try{const p=browser?.contexts()?.[0]?.pages()?.[0];if(p){report.body=(await p.locator('body').innerText()).slice(0,3500);await p.screenshot({path:dir+'/failure.png'});}}catch{};throw e;}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill();}
