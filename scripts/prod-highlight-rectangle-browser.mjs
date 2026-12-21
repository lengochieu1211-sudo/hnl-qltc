import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port, url=origin+'/scripts/fixtures/prod-highlight-rectangle/index.html';
const dir='runtime-evidence/prod-highlight-rectangle';fs.mkdirSync(dir,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser;
try {
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch();
 const results=[];
 for(const [width,height,android] of [[1366,768,false],[393,852,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['data:','blob:'].includes(u.protocol)?r.continue():r.abort();});
  await ctx.addInitScript((android)=>{window.print=()=>{};if(android)window.AndroidExport={saveHtmlPdf:(name,base64)=>{window.__fixturePdfHtml=new TextDecoder().decode(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));}};},android);
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
  const button=page.locator('[data-hnl-report-format="pdf"]');await button.waitFor();await button.scrollIntoViewIfNeeded();
  let report;
  if(android){await button.click();await page.waitForFunction(()=>Boolean(window.__fixturePdfHtml));const html=await page.evaluate(()=>window.__fixturePdfHtml);report=await ctx.newPage();await report.setContent(html);}
  else{const [popup]=await Promise.all([page.waitForEvent('popup'),button.click()]);report=popup;await report.waitForURL(/^blob:/);}
  const rect=report.locator('[data-hnl-report-room-rect="true"]');
  await rect.waitFor();
  assert.equal(await rect.count(),1);
  assert.equal(await rect.getAttribute('rx'),'0');
  assert.equal(await rect.getAttribute('ry'),'0');
  assert.equal(await rect.getAttribute('stroke-linejoin'),'miter');
  const layer=rect.locator('xpath=..');
  const polygons=layer.locator('polygon[data-hnl-report-room-polygon]');
  assert.equal(await polygons.count(),2,'rectangle point path and freeform closed polygon both rendered by DEV-style branch');
  for(const polygon of await polygons.all()){
    assert.equal(await polygon.getAttribute('stroke-linejoin'),'miter');
    assert.equal(await polygon.getAttribute('stroke-miterlimit'),'2');
  }
  assert.equal(await layer.locator('polygon[points="40,60 70,60 72,90 40,95"]').count(),1,'irregular polygon geometry retained');
  assert.equal(await layer.locator('polyline').getAttribute('stroke-linecap'),'round','open line unchanged');
  assert.equal(await layer.locator(':scope > g > rect[rx]:not([rx="0"])').count()>0,true,'rounded marker badges retained');
  assert.equal(await rect.evaluate(el=>getComputedStyle(el.closest('svg').parentElement).borderRadius),'0px','drawing container does not clip room at corner');
  await layer.locator('xpath=..').screenshot({path:dir+'/'+width+'-highlight.png'});
  await report.pdf({path:dir+'/'+width+'-report.pdf',preferCSSPageSize:true,printBackground:true});
  assert(fs.statSync(dir+'/'+width+'-report.pdf').size>1000);
  assert.deepEqual(errors,[]);results.push({width,androidBridge:android,sharpRect:true,rectangularPath:true,irregularPolygonMiter:true,openLinesAndBadgesUnchanged:true,pdfBytes:fs.statSync(dir+'/'+width+'-report.pdf').size});
  await ctx.close();
 }
 fs.writeFileSync(dir+'/report.json',JSON.stringify({status:'PASS',results},null,2));console.log('ROOM REPORT BROWSER PASS',results);
}finally{await browser?.close();server.kill('SIGTERM');}
