import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4198';
const url=origin+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=completed-category';
const out='runtime-evidence/completed-category';fs.mkdirSync(out,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4198','--strictPort'],{stdio:'inherit'});
let browser;
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch();const report=[];
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage(),errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
  try{
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const select=page.locator('[data-hnl-room-category-title-row="true"] select').first();
   await select.waitFor({state:'visible'});assert.equal(await select.inputValue(),'Trần kiểm thử');
   await select.selectOption('Trần mới kiểm thử');
   assert.equal(await select.inputValue(),'Trần mới kiểm thử');
   await page.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();
   await page.waitForFunction(()=>document.body.dataset.fixtureCompletedSaved==='true');
   const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('fixture-completed-category')));
   assert.equal(saved.workCategoryId,'FIXTURE-C3');assert.equal(saved.workVolume,7256.94);
   assert.deepEqual(saved.categoryVolumes,{'Trần mới kiểm thử':7256.94,'Vách kiểm thử':12});
   const stage=saved.subItems.find(s=>s.id==='FIXTURE-S1');
   assert.equal(stage.status,'Đã hoàn thành');assert.equal(stage.inspectionStatus,'Chưa nghiệm thu');assert.equal(stage.workVolume,5039.54);
   assert.equal(stage.volumeUnit,'Điểm');assert.equal(stage.assignedTeam,'Đội kiểm thử');assert.equal(stage.workCategoryId,'FIXTURE-C3');
   assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'],undefined);
   assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C3'].expression,'7200+56.94');
   assert.deepEqual(saved.quantityFormulaSettings['sub:FIXTURE-S1'],{expression:'5000+39.54',auto:false,categoryKey:'id:FIXTURE-C3',unit:'Điểm',value:5039.54});
   assert.deepEqual(saved.quantityFormulaSettings['main:id:FIXTURE-C2'],{expression:'6*2',auto:false,categoryKey:'id:FIXTURE-C2',unit:'md',value:12});
   assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S3').workCategoryId,'FIXTURE-C2');
   await page.reload({waitUntil:'domcontentloaded'});await select.waitFor();assert.equal(await select.inputValue(),'Trần mới kiểm thử');
   assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
   await page.screenshot({path:out+'/'+width+'.png',fullPage:true});report.push({width,completedUnaccepted:true,legacyAlias:true,independentGroup:true,saveReload:true});
  }catch(e){await page.screenshot({path:out+'/'+width+'-failure.png',fullPage:true}).catch(()=>{});fs.writeFileSync(out+'/'+width+'-failure.json',JSON.stringify({error:String(e),errors,dialogs},null,2));throw e;}finally{await ctx.close();}
 }
 fs.writeFileSync(out+'/report.json',JSON.stringify(report,null,2));console.log('PASS completed unaccepted legacy category transfer PC/mobile, independent group and reload');
}finally{await browser?.close();server.kill('SIGTERM');}
