import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const floor=fs.readFileSync('src/components/FloorPlanDefectTab.tsx','utf8');
assert.match(floor,/if \(\(mainVolumeDirty \|\| categoryDirty\) && mainVolumeValue !== '' && mainVolumeValue !== undefined\)/);
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port;
const url=origin+'/scripts/fixtures/room-unit-layout-dev/index.html';
const folder='runtime-evidence/room-unit-layout-dev';fs.mkdirSync(folder,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser,logs='';for(const stream of [server.stdout,server.stderr])stream.on('data',d=>logs+=String(d));
const results=[];
const same=(a,b,label)=>{assert(a&&b,label+': missing bounds');assert(Math.abs(a.x-b.x)<2&&Math.abs(a.width-b.width)<2&&Math.abs(a.height-b.height)<2,label+JSON.stringify({a,b}));};
try {
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(ready,'Fixture failed: '+logs.slice(-1500));
 browser=await chromium.launch({headless:true});
 for(const [width,height] of [[1280,800],[1024,768],[430,900],[393,852],[360,640],[320,640]]){
  const touch=width<1024;
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+(width===360?'?dark=1':''),{waitUntil:'domcontentloaded'});
  const card=page.locator('[data-hnl-room-subitem-card="FIXTURE-S1"]');await card.waitFor({state:'visible',timeout:20000});
  const input=card.locator('[data-hnl-subitem-editable-quantity] input');
  const select=card.locator('[data-hnl-sub-unit-spacing] select');
  const edit=card.locator('[data-hnl-sub-unit-edit-button="true"]');
  await edit.scrollIntoViewIfNeeded();await input.waitFor();await select.waitFor();
  const before=await input.boundingBox();same(before,await select.boundingBox(),width+': quantity/unit align');
  const eb=await edit.boundingBox(),sb=await select.boundingBox();assert(eb&&sb&&eb.x>=0&&eb.x+eb.width<=width+1);
  if(!touch&&eb.y<sb.y+sb.height)assert(Math.abs(eb.y+eb.height/2-sb.y-sb.height/2)<3,width+': edit button centered');
  await page.screenshot({path:folder+'/'+width+'-closed.png'});
  await edit.click();const editor=card.locator('[data-hnl-sub-unit-custom-editor="true"]');await editor.waitFor();
  same(await input.boundingBox(),await select.boundingBox(),width+': editor open align');
  for(const el of [editor.locator('input'),editor.getByRole('button',{name:'Áp dụng'}),editor.getByRole('button',{name:'Hủy',exact:true})]){
   const b=await el.boundingBox();assert(b&&b.x>=-1&&b.x+b.width<=width+1,width+': custom editor clipped '+JSON.stringify(b));
  }
  await page.screenshot({path:folder+'/'+width+'-open.png'});
  await editor.getByRole('button',{name:'Hủy',exact:true}).click();await editor.waitFor({state:'hidden'});
  same(await input.boundingBox(),await select.boundingBox(),width+': cancel align');
  assert.equal(await page.locator('[data-hnl-room-subitem-card="FIXTURE-S2"] [data-hnl-sub-unit-spacing] select').isDisabled(),true);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  results.push({width,touch,aligned:true,customEditor:true,locked:true,businessWrites:0});await ctx.close();
 }
 fs.writeFileSync(folder+'/report.json',JSON.stringify(results,null,2));console.log('DEV ROOM UNIT LAYOUT PASS '+JSON.stringify(results));
} finally {await browser?.close();server.kill();}
