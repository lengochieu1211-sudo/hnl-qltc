import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4191',url=origin+'/scripts/fixtures/operational-floor-categories/index.html';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4191','--strictPort'],{stdio:'inherit'});
const evidence=[];let browser;
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch();fs.mkdirSync('operational-floor-evidence',{recursive:true});
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')&&['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const visible=async(text)=>page.getByText(text,{exact:true}).first().waitFor({state:'visible',timeout:20000});
  const absent=async(text)=>page.getByText(text,{exact:true}).first().waitFor({state:'hidden',timeout:10000});
  const cards=page.locator('[data-hnl-active-floor-room-card]');
  const cats=page.locator('[data-hnl-active-floor-category-card]');
  const badge=page.locator('[data-hnl-active-floor-room-count="F1"]');
  await visible('Hạng mục đang dùng');await visible('Hạng mục sẽ xóa');await absent('Phòng xóa cũ');
  assert.equal(await cards.count(),2);assert.equal(await cats.count(),2);assert.equal((await badge.innerText()).trim(),'2 căn');
  await page.getByTestId('deleted').click();
  await absent('Hạng mục sẽ xóa');await absent('Phòng sẽ xóa');await visible('Hạng mục đang dùng');await visible('Phòng đang dùng');
  assert.equal(await cards.count(),1);assert.equal(await cats.count(),1);assert.equal((await badge.innerText()).trim(),'1 căn');
  assert.equal(await cats.first().getAttribute('data-hnl-active-floor-category-card'),'Hạng mục đang dùng');
  assert.equal(await cards.first().getAttribute('data-hnl-active-floor-room-card'),'R1');
  await cats.first().scrollIntoViewIfNeeded();
  await page.screenshot({path:'operational-floor-evidence/'+width+'-deleted.png',fullPage:true});
  await page.getByTestId('empty').click();await absent('Hạng mục đang dùng');
  await page.locator('[data-hnl-empty-active-floor-categories="true"]').waitFor({state:'visible'});
  await absent('Khung trần (dữ liệu cũ)');await visible('Phòng đang dùng');
  assert.equal(await cats.count(),0);assert.equal(await cards.count(),1);assert.equal((await badge.innerText()).trim(),'1 căn');
  await page.getByTestId('restore').click();await visible('Hạng mục sẽ xóa');await visible('Phòng sẽ xóa');
  assert.equal(await cats.count(),2);assert.equal(await cards.count(),2);assert.equal((await badge.innerText()).trim(),'2 căn');
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  evidence.push({width,height,deletedRoom:true,deletedCategory:true,emptyCatalog:true,restore:true,cloudWrites:0});
  await ctx.close();
 }
 for(const [width,height] of [[1280,800],[393,852]]) {
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')&&['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
  const page=await ctx.newPage();await page.goto(url+'?scope-font=1');
  const select=page.locator('[data-hnl-floor-structure-select="true"]');await select.waitFor({state:'visible'});
  const metrics=await select.evaluate(el=>[getComputedStyle(el).fontSize,getComputedStyle(el.previousElementSibling).fontSize]);
  assert.equal(metrics[0],metrics[1],'Khu / Khối dropdown font matches its existing adjacent label at '+width);
  await select.selectOption('B');assert.equal(await select.inputValue(),'B');
  await select.selectOption('A');assert.equal(await select.inputValue(),'A');
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  evidence.push({width,height,structureDropdownFont:metrics,filterOnly:true});
  await ctx.close();
 }
 fs.writeFileSync('operational-floor-evidence/report.json',JSON.stringify(evidence,null,2));
 console.log('PASS actual FloorPlanDefectTab PC/mobile delete/empty/restore');
}finally{await browser?.close();server.kill('SIGTERM')}
