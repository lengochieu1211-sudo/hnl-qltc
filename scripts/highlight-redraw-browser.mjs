import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4193',url=origin+'/scripts/fixtures/highlight-redraw/index.html';
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,'demo-hnl-qltc-dev');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4193','--strictPort'],{stdio:'inherit'});
let browser;const evidence='highlight-redraw-evidence';fs.mkdirSync(evidence,{recursive:true});
const report=[];
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch();
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>{const host=new URL(route.request().url()).hostname;return ['127.0.0.1','localhost'].includes(host)?route.continue():route.abort()});
  const page=await ctx.newPage();page.setDefaultTimeout(20000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
  const current=()=>page.evaluate(()=>window.redrawFixture.local());
  const serverRead=()=>page.evaluate(()=>window.redrawFixture.server());
  const go=async()=>{await page.goto(url+'?id='+width,{waitUntil:'domcontentloaded'});await page.locator('[data-hnl-active-floor-room-card="R1"]').waitFor({state:'visible'});};
  const arm=async(mode)=>{const room=page.locator('[data-hnl-active-floor-room-card="R1"]');
    await room.getByRole('button',{name:/^Sửa Căn \/ Phòng/}).click();
    await page.getByRole('button',{name:/Tùy chỉnh kích thước & tọa độ/}).click();
    await page.locator('[data-hnl-pc-v39-room-redraw-tools="true"]').locator('button').filter({has:page.getByText(mode,{exact:true})}).click();
    await page.getByText(/Đang vẽ lại vùng cho căn/).first().waitFor({state:'visible'});
  };
  const point=async(x,y)=>{const map=page.locator('[data-hnl-redraw-canvas="true"]');await map.scrollIntoViewIfNeeded();const b=await map.boundingBox();assert(b&&b.width>50&&b.height>30);return{x:b.x+b.width*x,y:b.y+b.height*y}};
  const tap=async(x,y)=>{const p=await point(x,y);if(width<500)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y)};
  const waitWrite=async(n)=>page.waitForFunction(n=>window.redrawFixture.local().writes===n,n);
  const verify=(r,old,rect)=>{assert.equal(r.id,old.id);assert.equal(r.floorId,old.floorId);assert.equal(r.workVolume,25);assert.deepEqual(r.categoryVolumes,old.categoryVolumes);assert.deepEqual(r.subItems,old.subItems);assert.equal(r.inspectionStatus,old.inspectionStatus);assert.equal(r.isPolyline,false);if(rect)assert.deepEqual(r.points,[]);else assert(r.points.length>=3);assert(r.x!==old.x||r.y!==old.y||r.width!==old.width||r.height!==old.height);};
  await go();const old=(await current()).room;assert.equal(old.isPolyline,true);
  await arm('Vẽ Chữ Nhật');await tap(.45,.25);await tap(.70,.55);await waitWrite(1);
  const rectangle=await serverRead();verify(rectangle,old,true);
  await page.screenshot({path:evidence+'/'+width+'-rectangle.png',fullPage:true});
  await go();const reloaded=(await current()).room;assert.deepEqual(reloaded.points,[]);assert.equal(reloaded.isPolyline,false);assert.equal(reloaded.x,rectangle.x);
  await arm('Vẽ Đa Giác');await page.evaluate(()=>window.redrawFixture.offline());
  await tap(.15,.45);await tap(.35,.45);await tap(.35,.70);
  await page.getByRole('button',{name:/Đa giác$/}).last().click();await waitWrite(1);
  const local=(await current()).room;verify(local,reloaded,false);
  await page.evaluate(()=>window.redrawFixture.online());const polygon=await serverRead();assert.deepEqual(polygon.points,local.points);
  await go();assert.deepEqual((await current()).room.points,polygon.points);
  await arm('Vẽ Chữ Nhật');await page.evaluate(()=>window.redrawFixture.conflict());
  await tap(.45,.25);await tap(.70,.55);await page.getByText(/Không lưu hình mới/).first().waitFor({state:'visible'});
  assert.equal((await current()).writes,0);
  assert.deepEqual((await serverRead()).points,polygon.points);assert.deepEqual(errors,[]);
  report.push({width,rectangle:true,reload:true,offlinePolygon:true,reconnect:true,staleRejected:true,project:'demo-hnl-qltc-dev'});
  }catch(error){await page.screenshot({path:evidence+'/'+width+'-failure.png',fullPage:true}).catch(()=>{});fs.writeFileSync(evidence+'/'+width+'-failure.txt',String(error?.stack||error)+'\n'+(await page.locator('body').innerText().catch(()=>'')));throw error;}finally{await ctx.close();}
 }
 fs.writeFileSync(evidence+'/report.json',JSON.stringify(report,null,2));
 console.log('PASS actual inspection redraw component and Firebase offline queue, PC/mobile, reload/reconnect/stale');
}finally{await browser?.close();server.kill('SIGTERM')}
