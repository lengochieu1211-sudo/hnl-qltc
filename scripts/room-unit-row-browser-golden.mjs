import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port;
const url=origin+'/scripts/fixtures/room-unit-row/index.html';
const folder='runtime-evidence/room-unit-row';fs.mkdirSync(folder,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser,logs='';const checks=[];
for(const stream of [server.stdout,server.stderr])stream.on('data',d=>logs+=String(d));
const mid=b=>b.y+b.height/2;
const bounds=async els=>Promise.all(els.map(e=>e.boundingBox()));
const assertSameRow=(b,label)=>{assert(b.every(Boolean),label+' measurable');assert(b.every(x=>Math.abs(mid(x)-mid(b[0]))<4),label+' same center '+JSON.stringify(b));};
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(ready,'Vite failed: '+logs.slice(-1500));
 browser=await chromium.launch({headless:true});
 for(const [width,height] of [[320,640],[360,640],[393,852],[430,900],[1280,800]]){
  const touch=width<500;
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url,{waitUntil:'domcontentloaded'});
  const unit=page.getByRole('combobox',{name:'Đơn vị hạng mục con Khung thử'});await unit.waitFor({state:'visible'});
  const group=page.locator('[data-hnl-sub-quantity-group="true"]').filter({has:unit});
  const row=group.locator('[data-hnl-sub-unit-edit-layout="true"]'),label=row.locator('label > span'),edit=row.getByRole('button',{name:'Sửa đơn vị',exact:true});
  const input=group.getByRole('textbox',{name:'Khối lượng hạng mục con Khung thử'});
  await edit.scrollIntoViewIfNeeded();const b=await bounds([label,unit,edit,input,row]);assertSameRow(b.slice(0,3),String(width));assert(Math.abs(b[1].x-b[3].x)<2,width+': aligned fields '+JSON.stringify(b));assert(Math.abs(b[1].width-b[3].width)<3,width+': same field width '+JSON.stringify(b));
  assert(b[2].x+b[2].width<=b[4].x+b[4].width+1,width+': edit clipped');assert(b[1].x+b[1].width<=b[2].x+1,width+': overlapping');
  await page.screenshot({path:folder+'/'+width+'-saved.png'});
  if(touch)await edit.tap();else await edit.click();
  const editor=row.locator('[data-hnl-sub-unit-custom-editor="true"]');await editor.waitFor({state:'visible'});
  const custom=editor.getByRole('textbox'),apply=editor.getByRole('button',{name:'Áp dụng'}),cancel=editor.getByRole('button',{name:'Hủy',exact:true});
  const e=await bounds([custom,apply,cancel,unit,editor]);assertSameRow(e.slice(0,3),width+' editor');assert(e[0].y>=e[3].y+e[3].height-1,width+': editor not below unit');assert(Math.abs(e[3].width-b[1].width)<2,width+': field jumped');assert(e[2].x+e[2].width<=b[4].x+b[4].width+1,width+': editor clipped');
  await page.screenshot({path:folder+'/'+width+'-editor.png'});
  if(touch)await cancel.tap();else await cancel.click();
  assert.equal(await unit.inputValue(),'__custom__');
  assert.equal(await page.getByRole('combobox',{name:'Đơn vị hạng mục con Đã chốt'}).isDisabled(),true);
  assert.equal(await page.locator('body').getAttribute('data-unexpected-write'),null);assert.deepEqual(errors,[]);
  checks.push({width,customRow:'PASS',aligned:'PASS',editorBelow:'PASS',locked:'PASS',businessWrites:0});
  await ctx.close();
 }
 fs.writeFileSync(folder+'/result.json',JSON.stringify(checks,null,2));console.log('ROOM UNIT ROW BROWSER PASS '+checks.length+'/'+checks.length);
}finally{if(browser)await browser.close();server.kill();}
