import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4487',url=origin+'/scripts/fixtures/calibration-window/index.html';
const output='calibration-window-evidence';fs.mkdirSync(output,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4487','--strictPort'],{stdio:'inherit'});
let browser;
try {
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
 for(const [width,height,full] of [[1365,752,false],[1024,600,false],[393,852,false],[1280,800,true]]){
   const context=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
   await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const screenshot=output+'/calibration-'+width+'-'+height+'-'+(full?'full':'normal')+'.png';
   try{
     await page.goto(url+(full?'?fullscreen=1':''));await page.getByRole('button',{name:'Mở đo tỷ lệ'}).click();
     const map=page.locator('[data-hnl-pc-plan-viewport]'),canvas=page.locator('[data-hnl-floor-metric-calibration-canvas]');
     await canvas.waitFor();const b=await canvas.boundingBox();assert(b);
     for(const ratio of [.65,.85])await page.mouse.click(b.x+b.width*ratio,b.y+b.height*.75);
     await page.getByRole('textbox',{name:'Chiều dài hiệu chuẩn mét'}).fill('8');
     const panel=page.locator('[data-hnl-floor-metric-calibration]'),footer=page.locator('[data-hnl-metric-calibration-footer]'),body=page.locator('[data-hnl-metric-calibration-scroll]'),save=page.getByRole('button',{name:'Xác nhận lưu tỷ lệ'});
     await footer.waitFor();
     assert.match(await panel.innerText(),/KL dự kiến: 21 mục \/ 7 phòng/);
     const m=await map.boundingBox(),a=await panel.boundingBox(),f=await footer.boundingBox(),v=await save.boundingBox();
     assert(m&&a&&f&&v);
     assert(a.y>=m.y-1 && a.y+a.height<=m.y+m.height-2,'panel fits map viewport');
     assert(v.y+v.height<=a.y+a.height+1,'save visible, not clipped');
     assert(await body.evaluate(e=>e.scrollHeight>e.clientHeight),'long list scrolls independently');
     await body.evaluate(e=>e.scrollTop=e.scrollHeight);
     assert(await body.evaluate(e=>e.scrollTop>0));
     assert(Math.abs((await footer.boundingBox()).y-f.y)<1,'footer does not move');
     await page.screenshot({path:screenshot});
     assert(!await page.locator('body').getAttribute('data-commit'),'no write before confirmation');
     page.once('dialog',d=>d.dismiss());await save.click();assert(!await page.locator('body').getAttribute('data-commit'),'cancel does not write');
     page.once('dialog',d=>d.accept());await save.click();await page.waitForFunction(()=>!!document.body.dataset.commit);
     assert.deepEqual(errors,[]);console.log('PASS calibration confined, scroll, fixed footer, cancel/save '+width+'x'+height+' full='+full);
   }catch(error){await page.screenshot({path:screenshot.replace('.png','-failure.png'),fullPage:true}).catch(()=>{});console.error(await page.locator('body').innerText().catch(()=>''));throw error}finally{await context.close();}
 }
}finally{await browser?.close();server.kill('SIGTERM')}
