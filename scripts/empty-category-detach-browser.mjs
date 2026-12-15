import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:4195',url=origin+'/scripts/fixtures/empty-category-detach/index.html';
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,'demo-hnl-qltc-dev');
assert.equal(process.env.VITE_USE_FIREBASE_EMULATORS,'true');
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4195','--strictPort'],{stdio:'inherit'});
let browser;const out='empty-category-detach-evidence';fs.mkdirSync(out,{recursive:true});const report=[];
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch();
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  await ctx.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[],authBootstrap=[],networkChecks=[];p.on('pageerror',e=>errors.push(e.message));
  // The isolated emulator's first login may intentionally return user-not-found
  // before the app creates its deterministic test account. Verify that response
  // explicitly; every other HTTP error and JS error remains a failure.
  const isInitialAuthLogin=value=>{try{const u=new URL(value);return u.hostname==='127.0.0.1'&&u.port==='9099'&&u.pathname.endsWith('/accounts:signInWithPassword')}catch{return false}};
  p.on('response',res=>{if(res.status()<400)return;networkChecks.push((async()=>{if(res.status()===400&&isInitialAuthLogin(res.url())){const body=await res.json();const code=body?.error?.message;if(['EMAIL_NOT_FOUND','INVALID_LOGIN_CREDENTIALS','INVALID_LOGIN_CREDENTIAL'].includes(code)){authBootstrap.push(code);return}}errors.push('HTTP '+res.status()+' '+new URL(res.url()).pathname)})().catch(e=>errors.push(String(e))))});
  p.on('console',m=>{if(m.type()==='error'&&!(isInitialAuthLogin(m.location().url)&&m.text().includes('status of 400')))errors.push(m.text()+' @ '+m.location().url)});p.on('dialog',d=>{errors.push(d.message());void d.accept()});
  try{
  const go=async()=>{await p.goto(url+'?id='+width,{waitUntil:'domcontentloaded'});await p.locator('[data-hnl-active-floor-room-card="R1"]').waitFor({state:'visible'});};
  await go();
  const before=await p.evaluate(()=>window.redrawFixture.server());
  assert.equal(await p.locator('[data-hnl-active-floor-category-card]').count(),1);
  assert.equal(await p.locator('[data-hnl-active-floor-category-card="Trần nổi kiểm thử"]').count(),0);
  await p.locator('[data-hnl-empty-category-links] summary').click();
  await p.locator('[data-hnl-empty-category-detach="C2"]').click();
  await p.getByRole('button',{name:'Đồng ý',exact:true}).click();
  await p.locator('[data-hnl-empty-category-links]').waitFor({state:'hidden'});
  const after=await p.evaluate(()=>window.redrawFixture.server());
  assert.deepEqual(after.categoryVolumes,{'Trần kiểm thử':25});
  assert.deepEqual(after.categoryVolumeUnits,{'Trần kiểm thử':'m²'});
  for(const k of ['id','floorId','workVolume','workCategoryId','subItems','points','inspectionStatus'])assert.deepEqual(after[k],before[k]);
  assert.equal(after.revision,before.revision+1);
  assert.equal(await p.evaluate(()=>window.redrawFixture.stale()),true);
  await p.evaluate(()=>window.redrawFixture.offline());
  await p.evaluate(()=>window.redrawFixture.online());
  assert.deepEqual((await p.evaluate(()=>window.redrawFixture.server())).categoryVolumes,after.categoryVolumes);
  await go();assert.equal(await p.locator('[data-hnl-empty-category-links]').count(),0);
  assert.equal(await p.locator('[data-hnl-active-floor-category-card]').count(),1);
  assert.deepEqual((await p.evaluate(()=>window.redrawFixture.server())).categoryVolumes,after.categoryVolumes);
  await p.screenshot({path:out+'/'+width+'.png',fullPage:true});report.push({width,detached:true,readback:true,reload:true,staleRejected:true,reconnect:true,preserved:true,authBootstrap});await Promise.all(networkChecks);assert.ok(authBootstrap.length<=1);assert.deepEqual(errors,[]);
  }catch(e){await p.screenshot({path:out+'/'+width+'-failure.png',fullPage:true}).catch(()=>{});const diagnostics=await p.evaluate(()=>({fixtureError:document.body.dataset.fixtureError,body:document.body.innerText})).catch(()=>({}));fs.writeFileSync(out+'/'+width+'-failure.json',JSON.stringify({error:String(e?.stack||e),errors,diagnostics},null,2));console.error('Detach browser failure',JSON.stringify({errors,diagnostics}));throw e;}finally{await ctx.close()}
 }
 fs.writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
 console.log('PASS empty category actual component + Firestore transaction PC/mobile');
}finally{await browser?.close();server.kill('SIGTERM')}
