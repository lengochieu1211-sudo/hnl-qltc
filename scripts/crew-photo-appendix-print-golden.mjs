import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { renderCrewPhotoAppendix } from '../src/utils/crewPhotoPrintAppendix.ts';

const folder='runtime-evidence/crew-photo-pdf';
mkdirSync(folder,{recursive:true});
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
 const photo=await page.evaluate(()=>{
   const canvas=document.createElement('canvas');
   canvas.width=720;canvas.height=540;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#2d4865';ctx.fillRect(0,0,720,540);
   ctx.fillStyle='#ffe095';ctx.fillRect(100,100,500,300);
   return canvas.toDataURL('image/jpeg',0.78);
 });
 const entries=Array.from({length:9},(_,i)=>({
   date:'21/12/2026',team:'NhatKy-'+(i+1),floor:'Tang 01',workers:3,task:'THU-TAI-ANH',
   photos:Array(9).fill(photo)
 }));
 assert.equal(renderCrewPhotoAppendix([]),'');
 const html=renderCrewPhotoAppendix(entries);
 assert(!/data-hnl-crew-photo-appendix[^>]*break-inside:avoid/.test(html));
 await page.setContent('<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:13mm}body{font-family:Arial,sans-serif}</style><h1>BAO-CAO-CHINH</h1>'+html+'<p>CUOI-TAI-LIEU</p>',{waitUntil:'load'});
 assert.equal(await page.locator('[data-hnl-crew-photo-strip]').count(),27);
 assert.equal(await page.locator('[data-hnl-crew-photo-appendix] img').count(),81);
 assert.equal(await page.locator('[data-hnl-crew-photo-appendix] img').evaluateAll(images=>images.filter(i=>i.complete&&i.naturalWidth===720).length),81);
 for (const format of ['A4','A3']){
   const path=folder+'/crew-photo-'+format+'.pdf';
   await page.pdf({path,format,preferCSSPageSize:false,printBackground:true});
   const info=execFileSync('pdfinfo',[path],{encoding:'utf8'});
   const pages=Number(info.match(/^Pages:\s+(\d+)/m)?.[1]); assert(pages>1,'report must span pages');
   const txt=execFileSync('pdftotext',[path,'-'],{encoding:'utf8'});
   assert.match(txt,/BAO-CAO-CHINH/); assert.match(txt,/CUOI-TAI-LIEU/);
   assert.equal((txt.match(/NhatKy-\d/g)||[]).length,27,'every strip title and continuation prints');
   assert(txt.split('\f').filter(p=>p.trim()).every(p=>p.includes('NhatKy-')||p.includes('BAO-CAO-CHINH')||p.includes('CUOI-TAI-LIEU')),'no blank or detached page');
   console.log('PASS',format,pages,'pages; all 81 pictures decode; first/last content present');
 }
} finally { await browser.close(); }
