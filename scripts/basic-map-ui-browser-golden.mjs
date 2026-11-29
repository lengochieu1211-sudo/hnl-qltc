import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port;
const url=origin+'/scripts/fixtures/basic-map-ui/index.html';
const folder='runtime-evidence/basic-map-ui';
fs.mkdirSync(folder,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser,logs='';
const checks=[],errors=[];
for(const stream of [server.stdout,server.stderr])stream.on('data',d=>logs+=String(d));
async function visible(el){await el.waitFor({state:'visible',timeout:20000});}
async function inside(el,label){const b=await el.boundingBox();const w=await el.page().evaluate(()=>document.documentElement.clientWidth);assert(b&&b.x>=-1&&b.x+b.width<=w+1,label+': horizontal clipping '+JSON.stringify(b));}
async function activate(el,touch){if(touch)await el.tap();else await el.click();}
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(ready,'Fixture failed: '+logs.slice(-1800));
 browser=await chromium.launch({headless:true});
 for(const [width,height,dark] of [[1280,800,false],[393,852,false],[360,640,true]]){
  for(const role of ['ADMIN','VIEWER','EDITOR']){
   const label=width+'-'+role+(dark?'-dark':'');
   const touch=width<500;
   const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
   // The fixture has synthetic data; disallow all HTTP requests beyond the test origin.
   await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(label+': '+e.message));
   await page.goto(url+'?role='+role+(dark?'&dark=1':''),{waitUntil:'domcontentloaded'});
   const tools=page.locator('[data-hnl-map-tools-collapsible="true"]');
   if(role==='ADMIN'){
    await visible(tools.locator('summary').first());await activate(tools.locator('summary').first(),touch);
    const draw=tools.getByRole('button',{name:'Vẽ chữ nhật'});
    await visible(draw);await activate(draw,touch);assert.equal(await draw.getAttribute('aria-pressed'),'true');
    await activate(draw,touch);assert.equal(await draw.getAttribute('aria-pressed'),'false');
   }else{assert.equal(await tools.count(),0,label+': unauthorized drawing controls');}
   const menu=page.locator('[data-hnl-map-measure-display-row="true"] > details > summary');
   await visible(menu);await activate(menu,touch);
   const panel=page.locator('[data-hnl-map-display-popover="true"]');await visible(panel);await inside(panel,label);
   assert.equal(await menu.locator('..').getAttribute('data-hnl-map-popover-ready'),'true');
   await page.screenshot({path:folder+'/'+label+'-map.png'});
   if(touch)await page.touchscreen.tap(2,2);else await page.mouse.click(2,2);
   await panel.waitFor({state:'hidden',timeout:5000});
   await activate(menu,touch);await visible(panel);
   await page.setViewportSize({width:width+15,height});
   await panel.waitFor({state:'hidden',timeout:5000});
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
   await page.goto(url+'?mode=room&role='+role+(dark?'&dark=1':''),{waitUntil:'domcontentloaded'});
   const modal=page.locator('[data-hnl-pc-v32-window="room-editor"]');await visible(modal);
   const card=modal.locator('[data-hnl-room-subitem-card="FIXTURE-S1"]');
   await visible(card);
   const quantity=card.locator(role==='ADMIN'?'[data-hnl-subitem-readonly-quantity] input':'[data-hnl-subitem-readonly-quantity] output');
   const unit=card.locator('[data-hnl-sub-unit-spacing="true"] output');
   await visible(quantity);await visible(unit);
   assert.equal((role==='ADMIN'?await quantity.inputValue():await quantity.innerText()).trim(),'20');assert.equal((await unit.innerText()).trim(),'m²');
   assert.equal(await card.locator('[data-hnl-sub-quantity-group] input, [data-hnl-sub-quantity-group] select').count(),role==='ADMIN'?1:0);
   const qb=await quantity.boundingBox(),ub=await unit.boundingBox();
   assert(qb&&ub&&Math.abs(qb.x-ub.x)<2&&(role==='ADMIN'||Math.abs(qb.width-ub.width)<2),label+': aligned quantity/unit');
   await inside(quantity,label);await inside(unit,label);
   const inline=modal.locator('[data-hnl-room-add-subitem-inline="true"]'), mobile=modal.locator('[data-hnl-room-add-subitem-mobile="true"]');
   if(role==='ADMIN'){assert.equal(await inline.isVisible(),!touch);assert.equal(await mobile.isVisible(),touch);}
   else{assert.equal(await inline.count(),0);assert.equal(await mobile.count(),0);}
   assert.equal(await card.locator('[data-hnl-room-pc-status-column="true"]').count(),1);
   assert.equal(await card.getByRole('button',{name:/Đạt NT/}).isDisabled(),true);
   const mainInput=modal.getByRole('textbox',{name:/Khối lượng hạng mục chính/});
   assert.equal(await mainInput.isDisabled(),role!=='ADMIN');
   if(role==='ADMIN'){
    await quantity.fill('KL*2');await quantity.blur();assert.equal(await quantity.inputValue(),'50');
    await quantity.fill('S');assert.equal(await quantity.getAttribute('aria-invalid'),'true');
    await quantity.fill('12*3');await quantity.blur();assert.equal(await quantity.inputValue(),'36');
    await quantity.fill('KL*2');await mainInput.fill('30');await mainInput.blur();
    assert.equal(await quantity.getAttribute('aria-invalid'),'true','stale parent must require confirmation');
    await quantity.fill('KL*2');await quantity.blur();assert.equal(await quantity.inputValue(),'60');
    assert.equal(await quantity.getAttribute('aria-invalid'),'false');
   }
   await page.screenshot({path:folder+'/'+label+'-room-layout.png'});
   const color=modal.getByRole('button',{name:/Tùy Chọn Màu Sắc/});
   if(role==='ADMIN'){
    await visible(color);assert.equal(await color.getAttribute('aria-expanded'),'false');
    await activate(color,touch);assert.equal(await color.getAttribute('aria-expanded'),'true');
    await visible(color.locator('[data-open="true"]'));await page.screenshot({path:folder+'/'+label+'-highlight.png'});
    await activate(color,touch);assert.equal(await color.getAttribute('aria-expanded'),'false');
   }else assert.equal(await color.count(),0,label+': unauthorized color controls');
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
   checks.push({label,displayPopover:'PASS',outsideResize:'PASS',roleUi:'PASS',highlightDisclosure:'PASS',roomLayout:'PASS',storedQuantity:'PASS',businessWrites:0});await ctx.close();
  }
 }
 assert.deepEqual(errors,[]);console.log('BASIC MAP UI BROWSER GOLDEN PASS',JSON.stringify(checks));
}finally{fs.writeFileSync(folder+'/result.json',JSON.stringify({checks,errors},null,2));await browser?.close();server.kill();}
