import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4193',url=origin+'/scripts/fixtures/room-quantity-adjustment/index.html';
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,'demo-hnl-qltc-dev');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4193','--strictPort'],{stdio:'inherit'});
let browser;const evidence='quantity-adjustment-evidence';fs.mkdirSync(evidence,{recursive:true});
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>{const host=new URL(route.request().url()).hostname;return ['127.0.0.1','localhost'].includes(host)?route.continue():route.abort()});
  const page=await ctx.newPage();page.setDefaultTimeout(35000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const current=()=>page.evaluate(()=>window.adjustFixture.local());
  const serverRead=()=>page.evaluate(()=>window.adjustFixture.server());
  const dialog=page.getByRole('dialog',{name:'Xác nhận điều chỉnh Highlight'});
  const go=async()=>{await page.goto(url+'?id='+width,{waitUntil:'domcontentloaded'});await page.locator('[data-hnl-active-floor-room-card="R1"]').waitFor({state:'visible'});};
  const arm=async()=>{const room=page.locator('[data-hnl-active-floor-room-card="R1"]');await room.getByRole('button',{name:/^Sửa Căn \/ Phòng/}).click();const tools=page.locator('[data-hnl-pc-v39-room-redraw-tools="true"]');if(!await tools.isVisible())await page.getByRole('button',{name:/Tùy chỉnh kích thước & tọa độ/}).click();await tools.locator('button').filter({has:page.getByText('Vẽ Chữ Nhật',{exact:true})}).click();await page.getByText(/Đang vẽ lại vùng cho căn/).first().waitFor({state:'visible'});};
  const tap=async(x,y)=>{const map=page.locator('[data-hnl-redraw-canvas="true"]');await map.scrollIntoViewIfNeeded();const b=await map.boundingBox();assert(b&&b.width>50&&b.height>30);const p={x:b.x+b.width*x,y:b.y+b.height*y};if(width<500)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);};
  const redraw=async()=>{await arm();await tap(.10,.15);await tap(.40,.45);await dialog.waitFor();};
  const roomFrom=data=>data.rooms.find(r=>r.id==='R1');
  try{
   await go();const before=await serverRead();
   assert.equal(roomFrom(before).workVolume,8);
   await redraw();assert.match(await dialog.innerText(),/KL cũ[\s\S]*?KL mới[\s\S]*?Chênh lệch/);
   await page.screenshot({path:evidence+'/'+width+'-accepted-confirm.png'});
   assert.equal((await serverRead()).logs.length,before.logs.length);
   await dialog.getByRole('button',{name:'Hủy',exact:true}).click();await dialog.waitFor({state:'hidden'});
   assert.deepEqual(roomFrom(await serverRead()),roomFrom(before));
   await redraw();await dialog.getByRole('button',{name:'Xác nhận điều chỉnh'}).click();await dialog.waitFor({state:'hidden'});
   const after=await serverRead();const exact=Math.round(roomFrom(after).width*roomFrom(after).height*.005*100)/100;assert.equal(roomFrom(after).workVolume,exact);assert.notEqual(exact,8);assert.equal(roomFrom(after).subItems[0].workVolume,Math.round(exact*2*100)/100);assert.equal(roomFrom(after).subItems[1].workVolume,7);
   assert.equal(roomFrom(after).inspectionStatus,'Đạt nghiệm thu');assert.equal(roomFrom(after).subItems[0].childCatalogId,'existing-catalog-id');assert.equal(roomFrom(after).subItems[0].volumeUnit,'Theo hạng mục chính');
   assert.equal(after.logs.length,before.logs.length+1);assert.equal(after.logs[0].beforeData.quantities[0].value,8);assert.equal(after.logs[0].afterData.quantities[0].value,exact);
   assert.equal(await page.evaluate(()=>window.adjustFixture.replay()),true,'old token rejected');
   assert.equal(await page.evaluate(()=>window.adjustFixture.assertEditorDenied()),true,'non admin rejected');
   await go();assert.equal(roomFrom(await current()).workVolume,exact);
   // Direct pointer drag is the actual user path, not only redraw.
   const region=page.locator('[data-hnl-highlight-layer-room="R1"]');
   const edge=page.getByTitle('Kéo chỉnh viền Cạnh Phải', {exact:true});
   await region.scrollIntoViewIfNeeded();
   const rb=await region.boundingBox();assert(rb);
   await page.mouse.click(rb.x+rb.width*.18,rb.y+rb.height*.2);
   await edge.waitFor();const eb=await edge.boundingBox();assert(eb);
   const map=await page.locator('[data-hnl-redraw-canvas="true"]').boundingBox();assert(map);
   const start={x:eb.x+eb.width/2,y:eb.y+eb.height/2},end={x:start.x+map.width*.10,y:start.y};
   if(width<500){
    const cdp=await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
    for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+(end.x-start.x)*i/5,y:start.y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
   }else{await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:5});await page.mouse.up();}
   await dialog.waitFor();assert.equal(roomFrom(await serverRead()).workVolume,exact);await page.screenshot({path:evidence+'/'+width+'-drag-confirm.png'});
   await dialog.getByRole('button',{name:'Xác nhận điều chỉnh'}).click();await dialog.waitFor({state:'hidden'});
   const dragged=await serverRead();const exactDrag=Math.round(roomFrom(dragged).width*roomFrom(dragged).height*.005*100)/100;
   assert.equal(roomFrom(dragged).workVolume,exactDrag);assert.ok(exactDrag>exact);assert.equal(dragged.logs.length,after.logs.length+1);
   // Actual calibration toolbar, points and explicit accepted-room selection.
   const tools=page.locator('[data-hnl-map-tools-collapsible="true"]');
   if(!await tools.evaluate(el=>el.open))await tools.locator(':scope > summary').click();
   await page.locator('[data-hnl-cach2-calibrate-toolbar="true"]').click();
   await page.locator('[data-hnl-map-calibration-start="true"]').click();
   const canvas=page.locator('[data-hnl-floor-metric-calibration-canvas="true"]');
   await canvas.waitFor();await canvas.scrollIntoViewIfNeeded();
   const cb=await canvas.boundingBox();assert(cb);
   for(const x of [.65,.75]){
     const p={x:cb.x+cb.width*x,y:cb.y+cb.height*.02};
     if(width<500)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);
   }
   await page.getByRole('textbox',{name:'Chiều dài hiệu chuẩn mét'}).fill('2');
   const panel=page.locator('[data-hnl-floor-metric-calibration]'),footer=page.locator('[data-hnl-metric-calibration-footer]');
   const mapViewport=page.locator('[data-hnl-pc-plan-viewport]');
   await footer.waitFor();const pb=await panel.boundingBox(),vb=await mapViewport.boundingBox(),fb=await footer.boundingBox();
   assert(pb&&vb&&fb);assert(pb.y+pb.height<=vb.y+vb.height-2,'non-fullscreen calibration panel fits map');
   assert(fb.y+fb.height<=pb.y+pb.height+1,'calibration actions not clipped');
   const check=page.locator('[data-hnl-calibration-quantity-preview] input[type=checkbox]');
   await check.waitFor();assert.equal(await check.isChecked(),false);
   assert.deepEqual(roomFrom(await serverRead()),roomFrom(dragged));
   await check.check();await page.screenshot({path:evidence+'/'+width+'-calibration-confirm.png'});
   page.once('dialog',d=>d.accept());
   await page.getByRole('button',{name:'Xác nhận lưu tỷ lệ'}).click();
   await canvas.waitFor({state:'hidden'});
   const cal=await serverRead(),ratio=cal.floor.highlightMetricCalibration.metresPerPixel;
   const expected=r=>Math.round(r.width*r.height*50*ratio*ratio*100)/100;
   assert.equal(roomFrom(cal).workVolume,expected(roomFrom(dragged)));
   assert.equal(cal.rooms.find(r=>r.id==='R2').workVolume,expected(cal.rooms.find(r=>r.id==='R2')));
   assert.equal(roomFrom(cal).inspectionStatus,'Đạt nghiệm thu');assert.equal(cal.logs.length,dragged.logs.length+2);
   assert.deepEqual(errors,[]);
   console.log('PASS actual accepted geometry cancel / atomic server confirm / stale / role / reload / selective calibration '+width);
  }catch(error){await page.screenshot({path:evidence+'/'+width+'-failure.png',fullPage:true}).catch(()=>{});console.log('UI',await page.locator('body').innerText().catch(()=>''));console.log('fixture error',await page.locator('body').getAttribute('data-fixture-error'));throw error;}finally{await ctx.close();}
 }
}finally{await browser?.close();server.kill('SIGTERM')}
