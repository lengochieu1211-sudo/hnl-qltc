import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const origin='http://127.0.0.1:4199';
const url=origin+'/scripts/fixtures/image-viewer-fit/index.html';
const out='runtime-evidence/image-viewer-fit';
mkdirSync(out,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4199','--strictPort'],{stdio:'inherit'});
let browser;
try {
  let ready=false;
  for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}
  assert(ready,'fixture server');
  browser=await chromium.launch();
  const report=[];
  for(const [width,height] of [[320,568],[360,640],[393,852],[844,390],[768,1024],[1366,768],[1920,1080]]){
    const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
    await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=await ctx.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const stage=page.locator('[data-hnl-image-viewer-stage]');
    const photo=page.getByAltText('Full Photo');
    async function full(expectedRatio){
      await photo.waitFor({state:'visible'});
      await page.waitForFunction((ratio)=>{
        const i=document.querySelector('[alt="Full Photo"]'),s=document.querySelector('[data-hnl-image-viewer-stage]');
        if(!i||!s||!i.naturalWidth||getComputedStyle(i).visibility!=='visible')return false;
        const a=i.getBoundingClientRect(),b=s.getBoundingClientRect();
        return a.width>0&&a.height>0&&Math.abs(a.width/a.height-ratio)<.01&&a.top>=b.top-1&&a.bottom<=b.bottom+1&&a.left>=b.left-1&&a.right<=b.right+1;
      },expectedRatio);
      const b=await stage.boundingBox();assert(b.height>0);
      const a=await photo.boundingBox();assert(a.height>0);
      return {width:a.width,height:a.height,stageHeight:b.height};
    }
    try {
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Mở ảnh',exact:true}).click();
      const root=page.locator('[data-hnl-image-viewer]');
      assert(await root.evaluate(e=>e.parentElement===document.body),'viewer must escape transformed/cropped ancestors');
      const vr=await root.boundingBox();assert(vr&&Math.abs(vr.width-width)<=1&&Math.abs(vr.height-height)<=1,'viewer must cover the entire viewport');
      const sr=await stage.boundingBox();assert(sr&&sr.height>height/3&&sr.width>=width-2,'stage must remain full-width with usable image height');
      const portrait=await full(600/1600);
      await page.screenshot({path:out+'/'+width+'x'+height+'-portrait.png'});
      await page.getByRole('button',{name:'Xoay ảnh sang phải 90 độ'}).click();
      await full(1600/600);
      await page.getByRole('button',{name:'Xoay ảnh sang trái 90 độ'}).click();
      await full(600/1600);
      await page.getByRole('button',{name:'Phóng to ảnh',exact:true}).click();
      await page.getByRole('button',{name:'Thu nhỏ ảnh',exact:true}).click();
      await full(600/1600);
      await page.getByRole('button',{name:'›',exact:true}).click();
      await full(1600/600);
      await page.getByRole('button',{name:'›',exact:true}).click();
      await full(1);
      await page.keyboard.press('Escape');
      await stage.waitFor({state:'hidden'});
      assert.deepEqual(errors,[]);
      report.push({width,height,portrait,rotation:true,zoomReset:true,navigation:true,closed:true});
    } catch(e) {await page.screenshot({path:out+'/'+width+'x'+height+'-FAIL.png'}).catch(()=>{});throw e;}
    finally {await ctx.close();}
  }
  writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
  console.log('PASS image viewer full fit: 7 viewport profiles, rotation, zoom, navigation, escape');
} finally {await browser?.close();server.kill('SIGTERM');}
