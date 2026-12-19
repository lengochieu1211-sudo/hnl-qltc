import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const original='http://127.0.0.1:4192';
const root=original+'/scripts/fixtures/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4192','--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
const captures=[
 ['floor-list','operational-floor-categories/',async p=>{await p.addStyleTag({content:'[data-testid=deleted],[data-testid=empty],[data-testid=restore]{display:none!important}'});await p.locator('[data-hnl-active-floor-room-count="F1"]').waitFor();}],
 ['room-create','room-unit-layout-dev/',async p=>{await p.getByText('Phòng kiểm thử',{exact:true}).first().waitFor();}],
 ['volume-list','room-unit-layout-dev/?mode=volume-view',async p=>{await p.locator('[data-hnl-volume-catalog-row]').first().waitFor();}],
 ['stock-request','order-layout-dev/',async p=>{await p.getByText('Đặt hàng vật tư / thiết bị',{exact:true}).first().waitFor();}],
 ['crew-daily','team-subitem-detail/',async p=>{await p.getByRole('button',{name:'Ghi nhận quân số',exact:true}).click();await p.locator('[data-hnl-pc-v3-form="crew-log"]').waitFor();}]
];
fs.mkdirSync('guide-capture',{recursive:true});
const manifest=[];
let browser;
try{
  let ready=false;
  for(let i=0;i<120;i++){try{if((await fetch(root+'crew-report/')).ok){ready=true;break;}}catch{} await new Promise(r=>setTimeout(r,250));}
  assert(ready);
  browser=await chromium.launch();
  for(const [topic,path,setup] of captures)for(const [width,height] of [[1280,800],[393,852]]){
    const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',serviceWorkers:'block',hasTouch:width<500,isMobile:width<500,timezoneId:'Asia/Ho_Chi_Minh',reducedMotion:'reduce'});
    await ctx.route('**/*',route=>route.request().url().startsWith(original+'/')&&['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
    try {
      const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(13000);
      await p.goto(root+path,{waitUntil:'domcontentloaded'});
      await setup(p);
      assert.equal(await p.locator('body').getAttribute('data-fixture-unexpected-write'),null);
      await p.evaluate(()=>document.fonts.ready);
      assert.deepEqual(errors,[]);
      const file=topic+'-guide2-'+width+'x'+height+'.png';
      await p.screenshot({path:'guide-capture/'+file,animations:'disabled'});
      manifest.push({topic,path,width,height,file});
      console.log('SCREEN_CAPTURED',topic,width);
    } catch(e){ console.log('SCREEN_NOT_CAPTURED',topic,width,String(e.message).slice(0,400)); }
    finally { await ctx.close(); }
  }
  fs.writeFileSync('guide-capture/manifest.json',JSON.stringify({commit:process.env.GITHUB_SHA,base:process.env.CAPTURE_BASE,synthetic:true,captures:manifest},null,2));
  assert(manifest.length>=4,'Too few verified captures');
}finally{await browser?.close();server.kill();}
