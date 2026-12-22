import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const project='demo-hnl-qltc-dev', pid='qa-header-compact-only', web='http://127.0.0.1:4179';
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
 await input.waitFor();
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
 const projectName='QA Header Compact Synthetic';
 const fields={id:{stringValue:pid},name:{stringValue:projectName},ownerUid:{stringValue:who.uid},ownerEmail:{stringValue:who.email},schemaVersion:{integerValue:'3'},dataSchemaVersion:{integerValue:'6'},createdAt:{integerValue:String(Date.now())},updatedAt:{integerValue:String(Date.now())}};
 const seeded=await fetch(root+'/projects/'+pid,{method:'PATCH',headers,body:JSON.stringify({fields})});assert(seeded.ok,'seed '+await seeded.text());
 const cloudName=async()=>{const res=await fetch(root+'/projects/'+pid,{headers});assert(res.ok);return (await res.json()).fields.name.stringValue;};
 await page.evaluate(id=>{sessionStorage.setItem('active_project_id',id);localStorage.setItem('active_project_id',id)},pid);await page.reload();
 const header=page.locator('[data-hnl-global-header]'),name=header.locator('[data-hnl-project-name-display]'),editor=header.locator('[data-hnl-project-name-editor]');
 const input=editor.getByRole('textbox',{name:'Tên dự án'}),save=editor.getByRole('button',{name:'Lưu tên dự án'}),cancel=editor.getByRole('button',{name:'Hủy đổi tên dự án'});
 await name.getByText(projectName,{exact:true}).waitFor({timeout:60000});
 const fixtureContext=await browser.newContext({viewport:{width:393,height:850},locale:'vi-VN'});
 await fixtureContext.route('**/*',r=>r.request().url().startsWith(web+'/')?r.continue():r.abort());const refPage=await fixtureContext.newPage();
 for(const width of [320,360,393]){
   const ref=await groupMetrics(refPage,width);
   await page.setViewportSize({width,height:850});await name.click();await input.fill('QA Draft not saved');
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
 const refPc=await groupMetrics(refPage,1440);
 await name.click();await input.fill('QA PC Draft');const pc=await dimensions(input);compare(pc,refPc.input);
 assert(!(await save.isVisible())&&!(await cancel.isVisible()));await page.screenshot({path:dir+'/actual-header-pc.png'});
 await input.press('Escape');await name.getByText(projectName,{exact:true}).waitFor();assert.equal(await cloudName(),projectName);
 await name.click();await input.fill('QA PC Enter');await input.press('Enter');await name.getByText('QA PC Enter',{exact:true}).waitFor();
 await name.click();await input.fill(projectName);await input.press('Enter');await name.getByText(projectName,{exact:true}).waitFor();
 pass('PC input compact, existing Enter/Escape and layout preserved',{actual:pc,reference:refPc.input});
 await fixtureContext.close();await context.close();report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e.stack||e);throw e;}
finally{fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));if(browser)await browser.close();if(server)server.kill();}
