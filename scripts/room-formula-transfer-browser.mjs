import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const url='http://127.0.0.1:4197/scripts/fixtures/room-formula-transfer/index.html';
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,'demo-hnl-qltc-dev');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4197','--strictPort'],{stdio:'inherit'});
const out='room-formula-transfer-evidence';fs.mkdirSync(out,{recursive:true});const report=[];let browser;
try{
 const seed=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-hnl-qltc-dev',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@hnl.test',password:'HNL-Emulator-123!',returnSecureToken:true})});assert.equal(seed.status,200);
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch();
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{errors.push(d.message());void d.accept()});
  const go=async page=>{await page.goto(url+'?id='+width,{waitUntil:'domcontentloaded'});await page.locator('[data-hnl-active-floor-room-card="R1"]').waitFor({state:'visible'});};
  const read=page=>page.evaluate(()=>window.formulaFixture.server());
  const verify=(row,cat,id)=>{assert.equal(row.workCategory,cat);assert.equal(row.workCategoryId,id);assert.deepEqual(row.categoryVolumes,{[cat]:24});assert.deepEqual(row.categoryVolumeUnits,{[cat]:'m²'});assert.equal(row.workVolume,24);assert.equal(row.subItems.length,1);const sid=row.subItems[0].id;assert.equal(row.subItems[0].workVolume,48);assert.equal(row.subItems[0].workCategoryId,id);assert.deepEqual(Object.keys(row.quantityFormulaSettings).sort(),['main:id:'+id,'sub:'+sid].sort());assert.deepEqual(row.quantityFormulaSettings['main:id:'+id],{expression:'5*4+4',auto:false,categoryKey:'id:'+id,unit:'m²',value:24});assert.deepEqual(row.quantityFormulaSettings['sub:'+sid],{expression:'KL*2',auto:true,categoryKey:'id:'+id,unit:'m²',value:48});};
  try{
   await go(p);verify((await read(p))[0],'Trần kiểm thử','C1');
   await p.locator('[data-hnl-active-floor-room-card="R1"]').getByRole('button',{name:/^Sửa Căn \/ Phòng/}).click();
   await p.locator('[data-hnl-room-category-title-row] select').selectOption('Vách kiểm thử');
   await p.getByRole('textbox',{name:'Khối lượng hạng mục chính Vách kiểm thử'}).waitFor({state:'visible'});
   assert.match(await p.getByRole('textbox',{name:'Khối lượng hạng mục chính Vách kiểm thử'}).getAttribute('title'),/5\*4\+4/);
   await p.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();
   await p.waitForFunction(()=>window.formulaFixture.local().writes===1);
   const after=(await read(p)).find(r=>r.id==='R1');verify(after,'Vách kiểm thử','C2');assert.equal(after.subItems[0].id,'S1');
   await go(p);verify((await read(p))[0],'Vách kiểm thử','C2');
   // The visible center label deliberately intercepts the SVG center; it invokes the same room selection handler.
   const label=p.locator('div.absolute.pointer-events-auto.cursor-pointer > span').filter({hasText:/^Phòng công thức$/});
   await label.waitFor({state:'visible'});
   if(width<500)await label.tap();else await label.click();
   await p.getByTitle('Sao chép căn này',{exact:true}).click();
   await p.evaluate(()=>window.formulaFixture.offline());
   await p.getByTitle('Dán căn đã copy',{exact:true}).click();
   await p.waitForFunction(()=>window.formulaFixture.local().rooms.length===2);
   const local=await p.evaluate(()=>window.formulaFixture.local().rooms);const cloned=local.find(r=>r.id!=='R1');verify(cloned,'Vách kiểm thử','C2');assert.notEqual(cloned.subItems[0].id,'S1');
   await p.evaluate(()=>window.formulaFixture.online());
   const rows=await read(p);assert.equal(rows.length,2);verify(rows.find(r=>r.id==='R1'),'Vách kiểm thử','C2');verify(rows.find(r=>r.id!== 'R1'),'Vách kiểm thử','C2');
   await go(p);assert.equal((await read(p)).length,2);
   // Separate browser context confirms server-side persisted data, not the first tab cache.
   const second=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
   try{await second.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());const q=await second.newPage();await go(q);const persisted=await read(q);assert.equal(persisted.length,2);persisted.forEach(r=>verify(r,'Vách kiểm thử','C2'));}finally{await second.close()}
   assert.deepEqual(errors,[]);await p.screenshot({path:out+'/'+width+'.png',fullPage:true});report.push({width,categorySwap:true,copy:true,onlineWrite:true,offlineCopy:true,reconnect:true,reload:true,secondContext:true});
  }catch(e){await p.screenshot({path:out+'/'+width+'-failure.png',fullPage:true}).catch(()=>{});fs.writeFileSync(out+'/'+width+'-failure.json',JSON.stringify({error:String(e?.stack||e),errors,diagnostics:await p.evaluate(()=>({fixtureError:document.body.dataset.fixtureError,body:document.body.innerText})).catch(()=>({}))},null,2));throw e;}finally{await ctx.close();}
 }
 // User-reported regression: completed but unaccepted, custom units, a legacy catalog row ID,
 // and a second independent group. Exercise real modal, Firestore write, reload, copy offline.
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{errors.push(d.message());void d.accept()});
  const go=async page=>{await page.goto(url+'?id='+width+'&scenario=completed',{waitUntil:'domcontentloaded'});await page.locator('[data-hnl-active-floor-room-card="R1"]').waitFor({state:'visible'});};
  const read=page=>page.evaluate(()=>window.formulaFixture.server());
  const verify=row=>{
   assert.equal(row.workCategory,'Vách kiểm thử');assert.equal(row.workCategoryId,'C2');assert.equal(row.workVolume,7256.94);
   assert.deepEqual(row.categoryVolumes,{'Vách kiểm thử':7256.94,'Hạng mục độc lập':12});
   assert.deepEqual(row.categoryVolumeUnits,{'Vách kiểm thử':'m²','Hạng mục độc lập':'m'});
   const stage=row.subItems.find(s=>s.name==='Thi công ty trần');
   assert.equal(stage.status,'Đã hoàn thành');assert.equal(stage.inspectionStatus,'Chưa nghiệm thu');assert.equal(stage.workVolume,5039.54);assert.equal(stage.volumeUnit,'Điểm');assert.equal(stage.assignedTeam,'Đội kiểm thử');assert.equal(stage.workCategoryId,'C2');
   assert.deepEqual(row.quantityFormulaSettings['main:id:C2'],{expression:'7200+56.94',auto:false,categoryKey:'id:C2',unit:'m²',value:7256.94});
   assert.deepEqual(row.quantityFormulaSettings['sub:'+stage.id],{expression:'5000+39.54',auto:false,categoryKey:'id:C2',unit:'Điểm',value:5039.54});
   assert.deepEqual(row.quantityFormulaSettings['main:id:C3'],{expression:'6*2',auto:false,categoryKey:'id:C3',unit:'m',value:12});
   assert.equal(row.quantityFormulaSettings['main:id:C1'],undefined);assert.equal(row.subItems.find(s=>s.name==='Công đoạn độc lập').workCategoryId,'C3');
   assert.equal(Object.keys(row.quantityFormulaSettings).length,3);
  };
  try{
   await go(p);const before=(await read(p))[0];assert.equal(before.subItems[0].workCategoryId,'ROW-C1');assert.equal(before.subItems[0].status,'Đã hoàn thành');
   await p.locator('[data-hnl-active-floor-room-card="R1"]').getByRole('button',{name:/^Sửa Căn \/ Phòng/}).click();
   const select=p.locator('[data-hnl-room-category-title-row] select').first();assert.equal(await select.inputValue(),'Trần kiểm thử');
   await select.selectOption('Vách kiểm thử');assert.equal(await select.inputValue(),'Vách kiểm thử');
   await p.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();await p.waitForFunction(()=>window.formulaFixture.local().writes===1);
   const after=(await read(p)).find(r=>r.id==='R1');verify(after);assert.equal(after.subItems[0].id,'S1');
   await go(p);verify((await read(p))[0]);
   const label=p.locator('div.absolute.pointer-events-auto.cursor-pointer > span').filter({hasText:/^Phòng công thức$/});await label.waitFor({state:'visible'});if(width<500)await label.tap();else await label.click();
   await p.getByTitle('Sao chép căn này',{exact:true}).click();await p.evaluate(()=>window.formulaFixture.offline());await p.getByTitle('Dán căn đã copy',{exact:true}).click();
   await p.waitForFunction(()=>window.formulaFixture.local().rooms.length===2);
   const cloned=(await p.evaluate(()=>window.formulaFixture.local().rooms)).find(r=>r.id!=='R1');verify(cloned);assert.notEqual(cloned.subItems[0].id,'S1');
   await p.evaluate(()=>window.formulaFixture.online());const rows=await read(p);assert.equal(rows.length,2);rows.forEach(verify);
   await go(p);assert.equal((await read(p)).length,2);
   const second=await browser.newContext({viewport:{width,height},locale:'vi-VN'});try{await second.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());const q=await second.newPage();await go(q);const persisted=await read(q);assert.equal(persisted.length,2);persisted.forEach(verify);}finally{await second.close();}
   assert.deepEqual(errors,[]);await p.screenshot({path:out+'/completed-'+width+'.png',fullPage:true});report.push({width,completedUnaccepted:true,legacyAlias:true,independentGroup:true,offlineCopy:true,reconnect:true,reload:true,secondContext:true});
  }catch(e){await p.screenshot({path:out+'/completed-'+width+'-failure.png',fullPage:true}).catch(()=>{});fs.writeFileSync(out+'/completed-'+width+'-failure.json',JSON.stringify({error:String(e?.stack||e),errors,diagnostics:await p.evaluate(()=>({fixtureError:document.body.dataset.fixtureError,body:document.body.innerText})).catch(()=>({}))},null,2));throw e;}finally{await ctx.close();}
 }
 console.log('PASS completed unaccepted legacy category transfer and copy PC/mobile, Firestore reconnect and second context');
 fs.writeFileSync(out+'/report.json',JSON.stringify(report,null,2));console.log('PASS actual room formula category change and copy, Firebase Emulator PC/mobile, reload/reconnect');
}finally{await browser?.close();server.kill('SIGTERM')}
