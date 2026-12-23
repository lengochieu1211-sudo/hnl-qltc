import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const url='http://127.0.0.1:4196/scripts/fixtures/prod-room-main-delete/index.html';
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,'demo-hnl-qltc-dev');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4196','--strictPort'],{stdio:'inherit'});
const out='prod-room-main-delete-evidence';fs.mkdirSync(out,{recursive:true});
let browser;
try{
 const seed=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-hnl-qltc-dev',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@hnl.test',password:'HNL-Emulator-123!',returnSecureToken:true})});assert.equal(seed.status,200);
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch();
 for(const [width,height,formula,primary] of [[1280,800,true,false],[393,852,false,false],[393,852,false,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(30000);const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{errors.push(d.message());void d.dismiss()});
  const go=async()=>{await p.goto(url+'?id='+width+(formula?'&formula=1':'')+(primary?'&primary=1':''));await p.locator('[data-hnl-active-floor-room-card="R1"]').waitFor({state:'visible'});};
  const read=async()=>(await p.evaluate(()=>window.deleteFixture.server()))[0];
  const open=()=>p.locator('[data-hnl-active-floor-room-card="R1"]').getByRole('button',{name:/^Sửa Căn \/ Phòng/}).click();
  const trash=cat=>p.getByRole('button',{name:'Xóa hạng mục chính '+cat,exact:true});
  const group=cat=>p.locator('[data-hnl-room-category-group="'+cat+'"]');
  const old='Nhóm cũ',removed=primary?old:'Nhóm cần xóa',remaining=primary?'Nhóm cần xóa':old;
  const verifyRemoved=row=>{
   assert.equal(row.workCategory,remaining);assert.equal(row.workCategoryId,primary?'C2':'C1');
   assert.deepEqual(row.categoryVolumes,primary?{[remaining]:5,'ROW-C2':5,'C2':5}:{[old]:24});
   if(!primary){assert.deepEqual(row.categoryVolumeUnits,{[old]:'m²'});assert.equal(row.subItems.length,1);assert.equal(row.subItems[0].id,'S1');assert.equal(row.subItems[0].workVolume,24);}
   else {assert.equal(row.workVolume,5);assert.equal(row.volumeUnit,'m');assert.equal(row.subItems.length,0);}
   if(formula)assert.deepEqual(Object.keys(row.quantityFormulaSettings),['main:id:C1']);
   else assert.equal(row.quantityFormulaSettings,undefined);
   assert.deepEqual(row.categoryOrder,[primary?'id:C2':'id:C1']);
  };
  try {
   await go();const original=await read();await open();await trash(removed).waitFor();
   const titles=await p.locator('[data-hnl-room-category-group]').evaluateAll(els=>els.map(x=>x.dataset.hnlRoomCategoryGroup));assert.deepEqual(titles,[old,'Nhóm cần xóa']);
   assert.match(await trash(removed).getAttribute('class'),/text-rose-500/);
   assert.match(await p.getByTitle('Xóa hạng mục này',{exact:true}).first().getAttribute('class'),/text-rose-500/);
   if(!primary)assert.ok(await trash(old).isDisabled());
   await trash(removed).click();const box=p.getByRole('heading',{name:'Xóa hạng mục chính',exact:true}).locator('..');
   await box.waitFor();assert.match(await box.innerText(),/Danh mục chung dự án không bị xóa/);
   await p.screenshot({path:out+'/'+width+(primary?'-primary':'')+'-confirm.png'});
   await box.getByRole('button',{name:'Hủy',exact:true}).click();await trash(removed).waitFor();assert.equal(await p.evaluate(()=>window.deleteFixture.local().writes),0);
   await trash(removed).click();await box.getByRole('button',{name:'Xóa',exact:true}).click();await group(removed).waitFor({state:'detached'});
   assert.equal(await p.evaluate(()=>window.deleteFixture.local().writes),0);assert.ok(await trash(remaining).isDisabled());
   await p.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();
   await p.waitForFunction(()=>window.deleteFixture.local().writes===1);
   verifyRemoved(await read());
   assert.deepEqual(await p.evaluate(()=>window.deleteFixture.catalog()),['C1','ROW-C2']);
   await p.evaluate(()=>window.deleteFixture.replay('undo'));const restored=await read();
   assert.deepEqual(restored.categoryVolumes,original.categoryVolumes);assert.deepEqual(restored.categoryVolumeUnits,original.categoryVolumeUnits);assert.deepEqual(restored.subItems,original.subItems);
   assert.equal(restored.workCategory,original.workCategory);assert.equal(restored.categoryOrder,null);
   if(formula)assert.deepEqual(restored.quantityFormulaSettings,original.quantityFormulaSettings);
   await p.evaluate(()=>window.deleteFixture.replay('redo'));verifyRemoved(await read());
   await go();verifyRemoved(await read());await open();await group(remaining).waitFor();
   assert.equal(await group(removed).count(),0);assert.equal(await p.locator('[data-hnl-room-category-group]').count(),1);
   if(primary)assert.equal(await p.getByTitle('Xóa hạng mục này',{exact:true}).count(),0,'Do not regenerate ghost children');
   assert.deepEqual(errors,[]);
   console.log('PASS actual PROD candidate: confirm/cancel/draft, red trash, real writer ID/title alias clean, '+(formula?'formula':'no formula')+', undo/redo and reopen '+width+' primary='+primary);
  }catch(e){await p.screenshot({path:out+'/'+width+(primary?'-primary':'')+'-failure.png'}).catch(()=>{});console.log('FAIL',await p.evaluate(()=>document.body.dataset.fixtureError).catch(()=>null));throw e}
  finally{await ctx.close();}
 }
}finally{await browser?.close();server.kill('SIGTERM');}
