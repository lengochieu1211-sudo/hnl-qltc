import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port, url=origin+'/scripts/fixtures/room-report/index.html';
const dir='runtime-evidence/room-report';fs.mkdirSync(dir,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser;
try {
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch(process.env.HNL_CHROMIUM_EXECUTABLE?{executablePath:process.env.HNL_CHROMIUM_EXECUTABLE}:{});
 const results=[];
 for(const [width,height,android,viewer] of [[1366,768,false,false],[393,852,true,false],[393,852,true,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['data:','blob:'].includes(u.protocol)?r.continue():r.abort();});
  await ctx.addInitScript((android)=>{window.print=()=>{};if(android)window.AndroidExport={saveHtmlPdf:(name,base64)=>{window.__fixturePdfHtml=new TextDecoder().decode(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));}};},android);
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url+'?catalog=1'+(viewer?'&viewer=1':''));
  const button=page.locator('[data-hnl-report-format="pdf"]');await button.waitFor();await button.scrollIntoViewIfNeeded();
  let report;
  if(android){await button.click();await page.waitForFunction(()=>Boolean(window.__fixturePdfHtml));const html=await page.evaluate(()=>window.__fixturePdfHtml);report=await ctx.newPage();await report.setContent(html);}
  else{const [popup]=await Promise.all([page.waitForEvent('popup'),button.click()]);report=popup;await report.waitForURL(/^blob:/);}
  await report.locator('[data-hnl-report-room-legend]').waitFor();
  const rect=report.locator('[data-hnl-report-room-rect]'),poly=report.locator('[data-hnl-report-room-polygon]');
  assert.equal(await rect.count(),1);assert.equal(await rect.getAttribute('rx'),'0');assert.equal(await rect.getAttribute('ry'),'0');assert.equal(await rect.getAttribute('stroke-linejoin'),'miter');
  assert.equal(await poly.count(),1);assert.equal(await poly.getAttribute('stroke-linejoin'),'miter');
  assert.equal(await report.locator('svg rect[rx]:not([rx="0"])').count()>0,true,'rounded marker badges retained');
  assert.equal(await report.locator('[data-hnl-report-room-legend] th').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(226, 232, 240)','Map legend header contrast');
  assert.equal(await rect.evaluate(el=>getComputedStyle(el.closest('svg').parentElement).borderRadius),'0px','Drawing container does not clip outer corners');
  for(const sel of ['[data-hnl-report-room-legend]','[data-hnl-report-room-progress]']){
   const table=report.locator(sel),children=table.locator('[data-hnl-report-room-child]');
   assert.equal(await children.count(),5);
   for(const [name,value] of [['Ty trần','20 bộ'],['Tấm 0','0 cái'],['Len viền','12 m'],['Tên <kiểm tra>','5 m²']]){
     const row=children.filter({hasText:name});assert.equal(await row.count(),1);assert.match(await row.innerText(),new RegExp(value));}
   assert.equal(await children.filter({hasText:'Hạng mục đã xóa'}).count(),0);
   assert.match(await children.filter({hasText:'Ty trần'}).innerText(),/Tỷ trọng danh mục: 33[.,]33%/);
   assert.match(await children.filter({hasText:'Chưa nhập KL'}).innerText(),/Tỷ trọng danh mục: 60%/);
   if(viewer)assert.doesNotMatch(await children.first().innerText(),/Đơn giá danh mục/);
   else {
     assert.match(await children.filter({hasText:'Ty trần'}).innerText(),/Đơn giá danh mục: 13[.,]?000(?:[.,]00)? VNĐ\/bộ/);
     assert.match(await children.filter({hasText:'Tấm 0'}).innerText(),/Đơn giá danh mục: 0(?:[.,]00)? VNĐ\/cái/);
   }
   assert.match(await table.innerText(),/Trần đổi tên: 42 m²/);assert.doesNotMatch(await table.innerText(),/999/);
  }
  const workChildren=report.locator('[data-hnl-report-work-volume-children]');
  assert.equal(await workChildren.count(),2);
  const mainChildren=workChildren.filter({hasText:'Ty trần'});assert.match(await mainChildren.innerText(),/20 bộ/);assert.match(await mainChildren.innerText(),/0 cái/);assert.doesNotMatch(await mainChildren.innerText(),/Len viền/);
  assert.match(await workChildren.filter({hasText:'Len viền'}).innerText(),/12 m/);
  const suffix=width+(viewer?'-viewer':'');
  await report.locator('[data-hnl-report-work-volume-details]').first().screenshot({path:dir+'/'+suffix+'-work-volume-detail.png'});
  await report.locator('[data-hnl-report-room-legend]').screenshot({path:dir+'/'+suffix+'-legend.png'});
  await report.locator('[data-hnl-report-room-progress]').screenshot({path:dir+'/'+suffix+'-progress.png'});
  await report.pdf({path:dir+'/'+suffix+'-report.pdf',preferCSSPageSize:true,printBackground:true});
  assert(fs.statSync(dir+'/'+suffix+'-report.pdf').size>1000);
  assert.deepEqual(errors,[]);results.push({width,androidBridge:android,viewer,sharpRect:true,sharpPolygon:true,subRows:5,pdfBytes:fs.statSync(dir+'/'+suffix+'-report.pdf').size});
  await ctx.close();
 }
 // A18.2/A18.3 end-to-end: selected team excludes another team's stage
 // and room markers. When fresh Admin response diverges from observed rev1,
 // HTML summary and both child tables must use raw progress/no weight claim.
 for(const [width,height,android,stale] of [[1366,768,false,false],[393,852,true,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['data:','blob:'].includes(u.protocol)?r.continue():r.abort();});
  await ctx.addInitScript((android)=>{window.print=()=>{};if(android)window.AndroidExport={saveHtmlPdf:(name,base64)=>{window.__fixturePdfHtml=new TextDecoder().decode(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));}};},android);
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'?catalog=1&scope=1'+(stale?'&stale=1':''));
  await page.getByRole('button',{name:'Tất cả đội',exact:true}).click();
  await page.getByRole('checkbox',{name:'Đội B',exact:true}).uncheck();
  await page.getByRole('button',{name:'Đội A',exact:true}).click();
  const button=page.locator('[data-hnl-report-format="pdf"]');await button.scrollIntoViewIfNeeded();
  let report;
  if(android){await button.click();await page.waitForFunction(()=>Boolean(window.__fixturePdfHtml));report=await ctx.newPage();await report.setContent(await page.evaluate(()=>window.__fixturePdfHtml));}
  else{const [popup]=await Promise.all([page.waitForEvent('popup'),button.click()]);report=popup;await report.waitForURL(/^blob:/);}
  await report.locator('[data-hnl-report-room-legend]').waitFor();
  assert.equal(await report.locator('[data-hnl-report-room-rect]').count(),1);
  assert.equal(await report.locator('[data-hnl-report-room-polygon]').count(),0);
  for(const sel of ['[data-hnl-report-room-legend]','[data-hnl-report-room-progress]']){
   const table=report.locator(sel),children=table.locator('[data-hnl-report-room-child]');
   assert.equal(await children.count(),1);
   assert.match(await children.first().innerText(),/Ty trần/);
   assert.doesNotMatch(await table.innerText(),/Tấm 0|Len viền|Căn A02|Đội B/);
   assert.match(await table.innerText(),/KL toàn căn/);
   if(stale)assert.match(await children.first().innerText(),/Chưa xác nhận tỷ trọng/);
   else assert.match(await children.first().innerText(),/Tỷ trọng danh mục: 33[.,]33%/);
  }
  const summary=await report.locator('body').innerText();
  if(stale){assert.match(summary,/Chưa xác nhận tỷ trọng từ máy chủ/);assert.doesNotMatch(summary,/Tỷ trọng danh mục: /);}
  else assert.doesNotMatch(summary,/Chưa xác nhận tỷ trọng từ máy chủ/);
  await report.pdf({path:dir+'/'+width+'-a18-'+(stale?'stale':'scoped')+'.pdf',preferCSSPageSize:true,printBackground:true});
  assert.deepEqual(errors,[]);
  results.push({width,androidBridge:android,scope:'A only',stale,subRows:1});
  await ctx.close();
 }
 fs.writeFileSync(dir+'/report.json',JSON.stringify({status:'PASS',results},null,2));console.log('ROOM REPORT BROWSER PASS',results);
}finally{await browser?.close();server.kill('SIGTERM');}
