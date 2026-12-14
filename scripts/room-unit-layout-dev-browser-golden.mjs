import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const floor=fs.readFileSync('src/components/FloorPlanDefectTab.tsx','utf8');
assert.match(floor,/if\(quantityEdits.length\)/);
assert.match(floor,/applyRoomGridQuantities\(next,/);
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
 for(const [width,height,role] of [[1280,800,'ADMIN'],[393,852,'ADMIN'],[1280,800,'VIEWER']]){
  const touch=width<1024;
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'?mode=grid&role='+role,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
  await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
  const grid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');await grid.waitFor();
  const cell=(id,key)=>grid.locator('[data-quick-grid-cell="true"][data-row-key$="|'+id+'"][data-column-key="'+key+'"]');
  const field=(id,key)=>cell(id,key).locator('input');
  await field('FIXTURE-S1','mainVolume').waitFor();
  assert.equal(await field('FIXTURE-S1','mainVolume').inputValue(),'25');
  assert.equal(await field('FIXTURE-S3','mainVolume').inputValue(),'12');
  assert.equal(await field('FIXTURE-S2','subVolume').getAttribute('readonly'),'');
  assert.equal(await field('FIXTURE-S2','subUnit').getAttribute('readonly'),'');
  if(role==='ADMIN'){
   const change=async(id,key,value)=>{
    const c=cell(id,key);await c.scrollIntoViewIfNeeded();await c.dblclick();const input=field(id,key);await input.fill(value);await input.blur();
   };
   await change('FIXTURE-S1','mainVolume','10*5');
   await change('FIXTURE-S1','subUnit','Theo chính');
   await change('FIXTURE-S1','subVolume','KL*2');
   assert.equal(await field('FIXTURE-S1','mainVolume').inputValue(),'50');
   assert.equal(await field('FIXTURE-S2','mainVolume').inputValue(),'50');
   assert.equal(await field('FIXTURE-S3','mainVolume').inputValue(),'12');
   assert.equal(await field('FIXTURE-S1','subVolume').inputValue(),'100');
   // The actual shared grid appends the number of distinct changed rows.
   // Main volume edits fan out to S1 and S2; S3 must remain untouched.
   const save=grid.getByRole('button',{name:'Lưu thay đổi (2)',exact:true});
   await page.screenshot({path:folder+'/quick-grid-'+width+'-'+role+'-before-save.png'});
   await save.waitFor({state:'visible',timeout:10000});
   assert.equal(await save.isEnabled(),true,'Valid edits must enable saving');
   await save.click();
   await page.waitForFunction(()=>!!document.body.dataset.fixtureSavedRooms);
   const saved=JSON.parse(await page.locator('body').getAttribute('data-fixture-saved-rooms'))[0];
   assert.equal(saved.workVolume,50);assert.equal(saved.categoryVolumes['Trần kiểm thử'],50);assert.equal(saved.categoryVolumes['FIXTURE-C2'],12);
   assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S1').workVolume,100);
   assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S1').volumeUnit,''); // Theo chính persists as inheritance
   assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S2').volumeUnit,'bộ');
   assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S2').workVolume,8);
   assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'].expression,'10*5');
   assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'KL*2');
  }else{
   assert.equal(await field('FIXTURE-S1','mainVolume').getAttribute('readonly'),'');
   assert.equal(await field('FIXTURE-S1','subVolume').getAttribute('readonly'),'');
   assert.equal(await grid.getByRole('button',{name:/^Lưu thay đổi/}).count(),0);
   assert.equal(await page.locator('body').getAttribute('data-fixture-saved-rooms'),null);
  }
  await page.screenshot({path:folder+'/quick-grid-'+width+'-'+role+'.png'});
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  results.push({width,role,quickGrid:'PASS',businessWrites:0});await ctx.close();
 }
 for(const [width,height,role] of [[1280,800,'ADMIN'],[393,852,'ADMIN'],[1280,800,'VIEWER']]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<1024,hasTouch:width<1024});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'?mode=category&role='+role,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
  await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
  const grid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');await grid.waitFor();
  const cell=grid.locator('[data-quick-grid-cell="true"][data-row-key$="|FIXTURE-S1"][data-column-key="mainCategory"]');
  await cell.waitFor();await cell.scrollIntoViewIfNeeded();
  if(role==='ADMIN'){
    await cell.dblclick();
    const select=cell.locator('select');await select.waitFor();
    assert.equal(await select.locator('option').filter({hasText:'Chỉ tầng khác'}).count(),0);
    await select.selectOption({label:'Trần mới kiểm thử'});await select.blur();
    const save=grid.getByRole('button',{name:'Lưu thay đổi (1)',exact:true});
    await save.click();await page.waitForFunction(()=>!!document.body.dataset.fixtureCategorySaved);
    const saved=JSON.parse(await page.locator('body').getAttribute('data-fixture-category-saved'));
    assert.equal(saved.id,'R1');assert.equal(saved.workCategoryId,'FIXTURE-C3');
    assert.deepEqual(saved.categoryVolumes,{'Trần mới kiểm thử':25});
    assert.equal(saved.subItems[0].id,'FIXTURE-S1');
    assert.equal(saved.subItems[0].workCategoryId,'FIXTURE-C3');
    assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C3'].expression,'5*5');
    assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].categoryKey,'id:FIXTURE-C3');
    assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'],undefined);
  }else{
    assert.equal(await grid.getByRole('button',{name:/^Lưu thay đổi/}).count(),0);
    assert.equal(await page.locator('body').getAttribute('data-fixture-category-saved'),null);
  }
  await page.screenshot({path:folder+'/main-category-'+width+'-'+role+'.png'});
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  results.push({width,role,mainCategoryChange:'PASS',synthetic:true});await ctx.close();
 }
 for(const [width,height,role] of [[1280,800,'ADMIN'],[393,852,'ADMIN'],[393,852,'VIEWER']]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<1024,hasTouch:width<1024});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'?mode=detach&role='+role,{waitUntil:'domcontentloaded'});
  const button=page.locator('[data-hnl-empty-category-detach="FIXTURE-C2"]');
  if(role==='ADMIN'){
   await button.waitFor({state:'visible',timeout:20000});await button.scrollIntoViewIfNeeded();
   await page.screenshot({path:folder+'/detach-'+width+'-before.png'});
   await button.click();await page.waitForFunction(()=>document.body.dataset.fixtureDetached==='true');
   await button.waitFor({state:'hidden'});
   await page.screenshot({path:folder+'/detach-'+width+'-after.png'});
  }else{await page.getByText('Vách kiểm thử',{exact:true}).first().waitFor();assert.equal(await button.count(),0);}
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  results.push({width,role,emptyCategoryDetach:'PASS'});await ctx.close();
 }
 for(const [width,height] of [[1280,800],[393,852]]){
  for(const conflict of [false,true]){
   const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<1024,hasTouch:width<1024});
   await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const page=await ctx.newPage();const errors=[],dialogs=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
   await page.goto(url+'?mode=formula'+(conflict?'&conflict=1':''),{waitUntil:'domcontentloaded'});
   const main=page.getByRole('textbox',{name:'Khối lượng hạng mục chính Trần kiểm thử',exact:true});
   const sub=page.getByRole('textbox',{name:'Khối lượng hạng mục con Khung',exact:true});
   await main.waitFor({state:'visible',timeout:20000});await sub.waitFor();
   const save=async()=>{await page.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();await page.waitForFunction(()=>document.body.dataset.fixtureFormulaSaved==='true');};
   const snapshot=()=>page.evaluate(c=>JSON.parse(localStorage.getItem('fixture-formula-retention-'+(c?'conflict':'normal'))),conflict);
   if(conflict){
     assert.equal(await main.inputValue(),'26');assert.equal(await sub.inputValue(),'49');
     await main.focus();assert.equal(await main.inputValue(),'5*5');await main.blur();
     await sub.focus();assert.equal(await sub.inputValue(),'KL*2');await sub.blur();
     assert.equal(await page.locator('[data-hnl-formula-retained="true"]').count(),2);
     assert.equal(await page.getByText(/Khối lượng khác kết quả công thức đã lưu/).count(),2);
     await save();const saved=await snapshot();assert.equal(saved.workVolume,26);assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S1').workVolume,49);
     assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'].expression,'5*5');assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'KL*2');
   }else{
     await main.fill('10*5');await main.blur();await sub.fill('KL*2');await sub.blur();
     assert.equal(await main.inputValue(),'50');assert.equal(await sub.inputValue(),'100');
     await save();const saved=await snapshot();assert.equal(saved.workVolume,50);assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S1').workVolume,100);
     assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'].expression,'10*5');assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'KL*2');
   }
   await page.reload({waitUntil:'domcontentloaded'});await main.waitFor({state:'visible',timeout:20000});
   await main.focus();assert.equal(await main.inputValue(),conflict?'5*5':'10*5');await main.blur();
   await sub.focus();assert.equal(await sub.inputValue(),'KL*2');await sub.blur();
   for(const input of [main,sub]){
     const mark=input.locator('..').locator('[data-hnl-formula-retained="true"]');
     const box=await input.boundingBox(),fx=await mark.boundingBox();
     assert(box&&fx&&fx.x>=box.x&&fx.x+fx.width<=box.x+box.width+1&&Math.abs(fx.y+fx.height/2-box.y-box.height/2)<2,'fx must remain inside quantity input: '+JSON.stringify({width,box,fx}));
   }
   await page.screenshot({path:folder+'/formula-retention-'+width+'-'+(conflict?'conflict':'reopened')+'.png'});
   if(!conflict){
     await sub.focus();assert.equal(await sub.inputValue(),'KL*2');
     await sub.fill('80');assert.equal(await sub.inputValue(),'80');
     await sub.blur();assert.equal(await sub.inputValue(),'80');await save();const saved=await snapshot();
     assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'80');assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].auto,false);
     assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'].expression,'10*5');
     await page.reload({waitUntil:'domcontentloaded'});await sub.waitFor();await sub.focus();assert.equal(await sub.inputValue(),'80');await sub.blur();
   }
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
   results.push({width,formulaRetention:conflict?'conflict preserved on save/reload':'main+sub save/reload, explicit numeric override',synthetic:true});await ctx.close();
  }
 }
 for(const [width,height] of [[1280,800],[393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<1024,hasTouch:width<1024});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage(),errors=[],dialogs=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
  await page.goto(url+'?mode=editor-category',{waitUntil:'domcontentloaded'});
  const main=title=>page.getByRole('textbox',{name:'Khối lượng hạng mục chính '+title,exact:true});
  const sub=page.getByRole('textbox',{name:'Khối lượng hạng mục con Khung',exact:true});
  const select=page.locator('[data-hnl-room-category-title-row="true"] select');
  const expression=async(input,raw)=>{await input.focus();assert.equal(await input.inputValue(),raw);await input.blur();};
  await main('Trần kiểm thử').waitFor({state:'visible',timeout:20000});
  await expression(main('Trần kiểm thử'),'5*5');await expression(sub,'KL*2');
  await select.selectOption('Vách kiểm thử');
  assert.equal(await select.inputValue(),'Trần kiểm thử');assert.equal(dialogs.length,1);assert.match(dialogs[0],/khác đơn vị/i);
  await select.selectOption('Trần mới kiểm thử');
  await expression(main('Trần mới kiểm thử'),'5*5');await expression(sub,'KL*2');
  await select.selectOption('Trần kiểm thử');await expression(main('Trần kiểm thử'),'5*5');
  const readCount=()=>page.evaluate(()=>Number(document.body.dataset.fixtureWarehouseReads||0));
  assert.equal(await readCount(),0,'collapsed preview must not traverse warehouse');
  const switches=[];
  for(let i=0;i<12;i++){
    const title=i%2===0?'Trần mới kiểm thử':'Trần kiểm thử';
    const start=Date.now();await select.selectOption(title);await main(title).waitFor();
    switches.push(Date.now()-start);await expression(sub,'KL*2');
    assert.equal(await readCount(),0,'category change must not scan hidden preview');
  }
  const preview=page.getByRole('button',{name:/Vật tư dự toán liên kết từ kho/i});
  await preview.click();assert.equal(await preview.getAttribute('aria-expanded'),'true');
  assert.ok(await readCount()>0,'opening preview must calculate from current warehouse');
  await preview.click();assert.equal(await preview.getAttribute('aria-expanded'),'false');
  const reads=await readCount();
  await select.selectOption('Trần mới kiểm thử');await main('Trần mới kiểm thử').waitFor();
  await select.selectOption('Trần kiểm thử');await main('Trần kiểm thử').waitFor();
  assert.equal(await readCount(),reads,'closing preview must stop warehouse traversal');
  console.log('ROOM SWITCH PERF synthetic rows=10000 norms=500 viewport='+width+' max interaction ms='+Math.max(...switches)+' hidden warehouse reads=0');
  // Unsaved drafts must move with the category, too.
  await main('Trần kiểm thử').focus();assert.equal(await main('Trần kiểm thử').inputValue(),'5*5');
  await main('Trần kiểm thử').fill('10*5');assert.equal(await main('Trần kiểm thử').inputValue(),'10*5');await main('Trần kiểm thử').blur();
  assert.equal(await main('Trần kiểm thử').inputValue(),'50');
  await sub.focus();assert.equal(await sub.inputValue(),'KL*2');
  await sub.fill('KL*3');assert.equal(await sub.inputValue(),'KL*3');await sub.blur();
  assert.equal(await sub.inputValue(),'150');
  await select.selectOption('Trần mới kiểm thử');
  await expression(main('Trần mới kiểm thử'),'10*5');await expression(sub,'KL*3');
  await page.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();
  await page.waitForFunction(()=>document.body.dataset.fixtureEditorCategorySaved==='true');
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('fixture-editor-category-formula')));
  assert.equal(saved.id,'R1');assert.equal(saved.workCategoryId,'FIXTURE-C3');assert.equal(saved.workVolume,50);
  assert.deepEqual(saved.categoryVolumes,{'Trần mới kiểm thử':50});
  assert.deepEqual(saved.categoryVolumeUnits,{'Trần mới kiểm thử':'m²'});
  assert.equal(saved.subItems[0].id,'FIXTURE-S1');assert.equal(saved.subItems[0].workCategoryId,'FIXTURE-C3');
  assert.equal(saved.subItems[0].workVolume,150);
  assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'],undefined);
  assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C3'].expression,'10*5');
  assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'KL*3');
  assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].categoryKey,'id:FIXTURE-C3');
  await page.reload({waitUntil:'domcontentloaded'});await main('Trần mới kiểm thử').waitFor({state:'visible',timeout:20000});
  assert.equal(await main('Trần mới kiểm thử').inputValue(),'50');assert.equal(await sub.inputValue(),'150');
  await expression(main('Trần mới kiểm thử'),'10*5');await expression(sub,'KL*3');
  await page.screenshot({path:folder+'/editor-category-formulas-'+width+'.png'});
  assert.deepEqual(errors,[]);assert.equal(dialogs.length,1);
  results.push({width,editorCategoryFormulaRetention:'PASS',synthetic:true});await ctx.close();
 }
 // Real mouse resize commits through FloorPlanDefectTab after editor reassignment.
 {
   const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
   await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const page=await ctx.newPage(),errors=[],dialogs=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
   await page.goto(url+'?mode=editor-resize',{waitUntil:'domcontentloaded'});
   const select=page.locator('[data-hnl-room-category-title-row="true"] select');
   await select.selectOption('Trần mới kiểm thử');
   await page.getByRole('button',{name:'Lưu thay đổi nghiệm thu',exact:true}).click();
   await page.waitForFunction(()=>!!document.body.dataset.fixtureResizeSaved);
   const snapshot=()=>page.evaluate(()=>JSON.parse(document.body.dataset.fixtureResizeSaved));
   const initial=await snapshot();assert.equal(initial.workCategoryId,'FIXTURE-C3');
   assert.equal(initial.subItems[0].workCategoryId,'FIXTURE-C3');
   assert.equal(initial.workVolume,8);assert.equal(initial.subItems[0].workVolume,16);
   assert.equal(initial.quantityFormulaSettings['main:id:FIXTURE-C3'].expression,'S');
   assert.equal(initial.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'KL*2');
   const layer=page.locator('[data-hnl-highlight-layer-room="R1"]');
   await layer.waitFor({state:'visible',timeout:20000});
   await page.getByTitle('Toàn màn hình',{exact:true}).click();
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-hnl-pc-plan-viewport="true"]')).position==='fixed');
   const center=await layer.evaluate(el=>{const p=new DOMPoint(30,40).matrixTransform(el.ownerSVGElement.getScreenCTM());return {x:p.x,y:p.y};});
   await page.mouse.click(center.x,center.y);
   const east=page.getByTitle('Kéo chỉnh viền Cạnh Phải',{exact:true});
   await east.waitFor({state:'visible'});
   const drag=async(delta)=>{
     const target=await east.boundingBox();
     const dx=await layer.evaluate((el,delta)=>{const m=el.ownerSVGElement.getScreenCTM();return new DOMPoint(delta,0).matrixTransform(m).x-new DOMPoint(0,0).matrixTransform(m).x;},delta);
     assert.ok(target);const x=target.x+target.width/2,y=target.y+target.height/2;
     await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y,{steps:8});await page.mouse.up();
   };
   await drag(20);await page.waitForFunction(()=>JSON.parse(document.body.dataset.fixtureResizeSaved).width>=59.9);
   const larger=await snapshot();assert.ok(Math.abs(larger.width-60)<=0.2);
   assert.ok(Math.abs(larger.workVolume-12)<=0.05);assert.ok(Math.abs(larger.subItems[0].workVolume-24)<=0.1);
   assert.equal(larger.quantityFormulaSettings['sub:FIXTURE-S1'].value,larger.subItems[0].workVolume);
   await page.screenshot({path:folder+'/editor-category-resize-pc.png'});
   await drag(-20);await page.waitForFunction(()=>JSON.parse(document.body.dataset.fixtureResizeSaved).width<=40.2);
   const smaller=await snapshot();assert.ok(Math.abs(smaller.workVolume-8)<=0.05);assert.ok(Math.abs(smaller.subItems[0].workVolume-16)<=0.1);
   assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
   results.push({width:1280,editorCategoryPointerResize:'PASS',synthetic:true});await ctx.close();
 }
 for(const [width,height,role] of [[1280,800,'ADMIN'],[393,852,'ADMIN'],[1280,800,'VIEWER']]){
   const touch=width<1024,ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
   await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url+'?mode=layers&role='+role,{waitUntil:'domcontentloaded'});
   const layer=page.locator('[data-hnl-highlight-layer-room="layer-C"]');
   await layer.waitFor({state:'visible',timeout:20000});
   const read=()=>page.locator('[data-hnl-highlight-layer-room]').evaluateAll(els=>els.map(e=>e.getAttribute('data-hnl-highlight-layer-room')));
   const open=async()=>{
     await layer.scrollIntoViewIfNeeded();
     // Derive coordinates from the SVG viewBox itself, not a transient bounding box.
     // This also gives a real MouseEvent rather than a generic synthetic Event.
     await layer.evaluate((el)=>{
       const p=new DOMPoint(18,18).matrixTransform(el.ownerSVGElement.getScreenCTM());
       el.dispatchEvent(new MouseEvent('contextmenu',{clientX:p.x,clientY:p.y,bubbles:true,cancelable:true,button:2}));
     });
     if(role==='ADMIN'){
       try{await page.locator('[data-hnl-highlight-layer-actions]').waitFor({timeout:5000});}
       catch(e){await page.screenshot({path:folder+'/layer-menu-failure-'+width+'.png'});throw new Error('Layer menu failed; page errors: '+JSON.stringify(errors)+' '+e);}
     }
   };
   assert.deepEqual(await read(),['layer-A','layer-B','layer-C']);
   await open();
   if(role==='ADMIN'){
     try{await page.locator('[data-hnl-highlight-layer-choice="layer-A"]').waitFor({timeout:5000});}catch(e){await page.screenshot({path:folder+'/layer-overlap-failure-'+width+'.png'});throw new Error('Missing overlap picker: '+JSON.stringify({errors,choices:await page.locator('[data-hnl-highlight-layer-choice]').count(),body:(await page.locator('body').innerText()).slice(-1200)})+' '+e);}
     assert.deepEqual(await page.locator('[data-hnl-highlight-layer-choice]').evaluateAll(els=>els.map(e=>e.getAttribute('data-hnl-highlight-layer-choice'))),['layer-C','layer-B','layer-A']);
     await page.locator('[data-hnl-highlight-layer-choice="layer-A"]').click();
     await page.locator('[data-hnl-highlight-layer-move="front"]').click();
     await page.waitForFunction(()=>localStorage.getItem('fixture-layers')==='["layer-B","layer-C","layer-A"]');
     assert.deepEqual(await read(),['layer-B','layer-C','layer-A']);
     await page.reload({waitUntil:'domcontentloaded'});await layer.waitFor();
     assert.deepEqual(await read(),['layer-B','layer-C','layer-A']);
     await open();await page.locator('[data-hnl-highlight-layer-choice="layer-A"]').click();
     await page.locator('[data-hnl-highlight-layer-move="back"]').click();
     await page.waitForFunction(()=>localStorage.getItem('fixture-layers')==='["layer-A","layer-B","layer-C"]');
     assert.deepEqual(await read(),['layer-A','layer-B','layer-C']);
   }else{
     assert.equal(await page.locator('[data-hnl-highlight-layer-move]').count(),0);
     assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-layers')),null);
   }
   await page.screenshot({path:folder+'/layers-'+width+'-'+role+'.png'});
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
   results.push({width,role,layerOrder:'PASS',synthetic:true});await ctx.close();
 }
 // Fullscreen regression: visibility alone cannot detect a menu painted behind the map.
 for(const [width,height] of [[393,852],[320,640],[852,393],[1280,800]]){
   const touch=width<1024,ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
   await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url+'?mode=layers&role=ADMIN',{waitUntil:'domcontentloaded'});
   const layer=page.locator('[data-hnl-highlight-layer-room="layer-C"]');
   await layer.waitFor({state:'visible',timeout:20000});
   await page.getByTitle('Toàn màn hình',{exact:true}).click();
   const viewport=page.locator('[data-hnl-pc-plan-viewport="true"]');
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-hnl-pc-plan-viewport="true"]')).position==='fixed');
   const selectPoint=await layer.evaluate(el=>{const p=new DOMPoint(18,18).matrixTransform(el.ownerSVGElement.getScreenCTM());return {x:p.x,y:p.y};});
   if(touch)await page.touchscreen.tap(selectPoint.x,selectPoint.y);else await page.mouse.click(selectPoint.x,selectPoint.y);
   const layerButton=page.locator('[data-hnl-highlight-layer-menu="true"]');
   await layerButton.waitFor({state:'visible',timeout:5000});
   if(touch)await layerButton.tap();else await layerButton.click();
   const panel=page.locator('[data-hnl-highlight-context-panel="true"]');
   const move=page.locator('[data-hnl-highlight-layer-move="back"]');
   await panel.waitFor({state:'visible'});
   assert.equal(await panel.getByRole('button',{name:/Sao chép căn|Dán thường|Dán đè|Xóa căn/}).count(),0,'Dedicated layer menu must omit business actions');
   assert.equal(await panel.locator('[data-hnl-highlight-layer-move]').count(),4);
   assert.equal(await panel.locator('[data-hnl-highlight-layer-actions]').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),2);
   assert.equal(await panel.getAttribute('aria-label'),'Thứ tự lớp Highlight');
   await page.waitForFunction(()=>{const e=document.querySelector('[data-hnl-highlight-layer-move="back"]');if(!e)return false;const b=e.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return !!hit&&e.contains(hit);},{},{timeout:5000});
   await panel.evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished.catch(()=>{}))));
   const bounds=await panel.boundingBox();assert(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=height+1,'Fullscreen menu clipped: '+JSON.stringify({width,height,bounds}));
   if(touch)assert(bounds.x<=10&&width-(bounds.x+bounds.width)<=10&&height-(bounds.y+bounds.height)<=10,'Mobile bottom sheet not anchored to safe viewport '+JSON.stringify(bounds));
   assert.equal(await panel.evaluate(e=>e.parentElement.parentElement===document.body),true,'Menu must escape map stacking context');
   // Labels can overlap the same physical point (especially landscape); explicitly
   // choose the intended C in the overlap picker rather than assume the tap selected C.
   const choice=page.locator('[data-hnl-highlight-layer-choice="layer-C"]');
   if(touch)await choice.tap();else await choice.click();
   await page.getByText('Căn: Layer C',{exact:true}).waitFor();
   await page.screenshot({path:folder+'/fullscreen-layer-'+width+'x'+height+'.png'});
   if(touch)await move.tap();else await move.click();
   await page.waitForFunction(()=>localStorage.getItem('fixture-layers')==='["layer-C","layer-A","layer-B"]');
   await panel.waitFor({state:'hidden'});
   assert.equal(await viewport.evaluate(e=>getComputedStyle(e).position),'fixed');
   assert.deepEqual(await page.locator('[data-hnl-highlight-layer-room]').evaluateAll(els=>els.map(e=>e.getAttribute('data-hnl-highlight-layer-room'))),['layer-C','layer-A','layer-B']);
   // Context menu must also be above the fullscreen canvas and dismissible.
   await layer.evaluate(el=>{const p=new DOMPoint(18,18).matrixTransform(el.ownerSVGElement.getScreenCTM());el.dispatchEvent(new MouseEvent('contextmenu',{clientX:p.x,clientY:p.y,bubbles:true,cancelable:true,button:2}));});
   const close=page.getByRole('button',{name:'Đóng menu Highlight',exact:true});
   await close.waitFor({state:'visible'});
   assert.equal(await page.locator('[data-hnl-highlight-context-mode="context"]').count(),1);
   assert.equal(await panel.getByRole('button',{name:'Sao chép căn',exact:true}).count(),1);
   assert.equal(await panel.getByRole('button',{name:'Xóa căn',exact:true}).count(),1);
   if(touch)await close.tap();else await close.click();
   await panel.waitFor({state:'hidden'});
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
   results.push({width,height,fullscreenLayer:'PASS',dedicatedLayerOnly:true,contextActionsPreserved:true,bottomSheet:touch,actualPointerActivation:true,synthetic:true});await ctx.close();
 }
 // Exercise the production grid with 100/500/1000 rooms, not a reduced table.
 for(const [count,width,height] of [[100,1280,800],[500,1280,800],[1000,393,852]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:width<1024,hasTouch:width<1024});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();page.setDefaultTimeout(60000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'?mode=large-grid&count='+count,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
  const before=await page.evaluate(()=>Number(document.body.dataset.largeWarehouseReads||0));
  const start=Date.now();
  await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
  const grid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
  const cells=grid.locator('[data-quick-grid-cell="true"][data-column-key="mainVolume"]');
  await cells.last().waitFor({state:'attached'});
  assert.equal(await cells.count(),count);
  const opened=Date.now()-start;
  const reads=await page.evaluate(()=>Number(document.body.dataset.largeWarehouseReads||0))-before;
  assert.ok(reads<=20000,'Warehouse should be indexed at most twice; reads='+reads);
  const n=Math.min(count,100),paste=Array.from({length:n},()=> '10*5').join('\n');
  const t=Date.now();
  await cells.first().evaluate((el,paste)=>{const dt=new DataTransfer();dt.setData('text/plain',paste);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));},paste);
  await grid.getByRole('button',{name:'Lưu thay đổi ('+n+')',exact:true}).waitFor();
  const pasteMs=Date.now()-t;
  assert.equal(await cells.nth(n-1).locator('input').inputValue(),'50');
  await grid.getByRole('button',{name:'Hoàn tác',exact:true}).click();
  assert.equal(await cells.nth(n-1).locator('input').inputValue(),'25');
  await grid.getByRole('button',{name:'Làm lại',exact:true}).click();
  assert.equal(await cells.nth(n-1).locator('input').inputValue(),'50');
  // Discard local changes before switching tabs; no business write.
  await grid.getByRole('button',{name:'Defect',exact:true}).click();
  await cells.first().waitFor({state:'detached'});
  await grid.getByRole('button',{name:'Căn & Hạng mục',exact:true}).click();
  await cells.last().waitFor({state:'attached'});
  assert.equal(await cells.nth(n-1).locator('input').inputValue(),'25');
  assert.deepEqual(errors,[]);assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  const result={largeQuickGrid:'PASS',count,width,warehouseReads:reads,openMs:opened,paste100Ms:pasteMs,undoRedo:true,tabSwitch:true,synthetic:true};
  console.log('LARGE QUICK GRID '+JSON.stringify(result));results.push(result);
  await page.screenshot({path:folder+'/large-grid-'+count+'.png'});await ctx.close();
 }
 {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'?mode=deleted-grid',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
  await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
  const grid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
  const names=grid.locator('[data-quick-grid-cell="true"][data-column-key="roomName"] input');
  await names.first().waitFor();
  assert.deepEqual(await names.evaluateAll(els=>els.map(e=>e.value)),['Phòng kiểm thử','Phòng kiểm thử']);
  const filter=grid.getByRole('combobox',{name:'Lọc tầng',exact:true});
  assert.deepEqual(await filter.locator('option').evaluateAll(els=>els.map(e=>e.value)),['','F1','F2']);
  const group=grid.getByRole('combobox',{name:'Lọc Khu/Khối',exact:true});
  await group.selectOption('group-B');
  assert.deepEqual(await filter.locator('option').evaluateAll(els=>els.map(e=>e.value)),['','F2']);
  await filter.selectOption('F2');await names.first().waitFor({state:'detached'});
  await group.selectOption('group-A');
  assert.deepEqual(await filter.locator('option').evaluateAll(els=>els.map(e=>e.value)),['','F1']);
  await filter.selectOption('F1');await names.first().waitFor();
  const c=grid.locator('[data-quick-grid-cell="true"][data-column-key="roomName"]').first();
  await c.dblclick();await c.locator('input').fill('Bản nháp');await c.locator('input').blur();
  await page.evaluate(()=>window.dispatchEvent(new Event('fixture-delete-room')));
  await names.first().waitFor({state:'detached'});
  await grid.getByRole('alert').filter({hasText:'Có dòng đã xóa'}).waitFor();
  assert.equal(await grid.getByRole('button',{name:/^Lưu thay đổi/}).isDisabled(),true);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  results.push({deletedQuickGrid:'PASS',synthetic:true,staleDraftBlocked:true});await ctx.close();
 }
 for(const role of ['ADMIN','VIEWER']){
  const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage(),errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
  await page.goto(url+'?mode=quick-structure&role='+role,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
  await page.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
  const grid=page.locator('[data-hnl-pc-v32-window="quick-grid"]');
  const c=(key)=>grid.locator('[data-quick-grid-cell="true"][data-row-key$="|FIXTURE-S1"][data-column-key="'+key+'"]').first();
  const menu=grid.locator('[data-hnl-quick-context-menu="true"]');
  const state=()=>page.evaluate(()=>JSON.parse(document.body.dataset.fixtureStructure));
  await page.evaluate(()=>document.documentElement.dataset.hnlPcWorkspace='modern');
  await c('structureGroup').click({button:'right'});await menu.waitFor();
  const bounds=await menu.boundingBox();
  assert.ok(bounds&&bounds.width<=222&&bounds.height<=302&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=1281&&bounds.y+bounds.height<=801,'modern PC context menu must stay compact and in viewport');
  if(role==='VIEWER'){
   assert.equal(await menu.getByRole('menuitem',{name:'Đổi tên Khu/Khối (lưu riêng)',exact:true}).count(),0);
   await page.keyboard.press('Escape');assert.equal((await state()).config.groups[0].name,'Khối A');
  }else{
   await menu.getByRole('menuitem',{name:'Đổi tên Khu/Khối (lưu riêng)',exact:true}).click();
   await menu.getByRole('textbox',{name:'Tên Khu/Khối mới'}).fill('Khối A mới');await menu.getByRole('button',{name:'Lưu tên',exact:true}).click();
   await page.waitForFunction(()=>JSON.parse(document.body.dataset.fixtureStructure).config.groups[0].name==='Khối A mới');
   assert.equal((await state()).config.groups[0].id,'A');
   await grid.getByPlaceholder('Tìm trong bảng...').fill('Tấm');
   await grid.locator('[data-quick-grid-cell="true"][data-row-key$="|FIXTURE-S2"][data-column-key="floorName"]').first().click({button:'right'});
   await menu.getByRole('menuitem',{name:'Đổi tên tầng',exact:true}).click();
   assert.equal(await grid.getByPlaceholder('Tìm trong bảng...').inputValue(),'');
   await c('floorName').locator('input').fill('Tầng 1');await c('floorName').locator('input').blur();
   assert.equal(await grid.locator('[data-quick-grid-cell="true"][data-row-key$="|FIXTURE-S2"][data-column-key="floorName"] input').first().inputValue(),'Tầng 1');
   await grid.getByRole('button',{name:'Hoàn tác',exact:true}).click();
   assert.equal(await c('floorName').locator('input').inputValue(),'Tầng kiểm thử');
   await grid.getByRole('button',{name:'Làm lại',exact:true}).click();
   await grid.getByRole('button',{name:/^Lưu thay đổi/}).click();
   await page.waitForFunction(()=>JSON.parse(document.body.dataset.fixtureStructure).plans[0].floorName==='Tầng 1');
   assert.equal((await state()).plans[1].floorName,'Tầng 1');
   await c('structureGroup').dblclick();await c('structureGroup').locator('select').selectOption('B');await c('structureGroup').locator('select').blur();
   await grid.getByRole('button',{name:/^Lưu thay đổi/}).click();
   assert.ok(dialogs.some(d=>d.includes('đã tồn tại trong Khu/Khối đích')));
   assert.equal((await state()).plans[0].structureGroupId,'A');
   await c('structureGroup').dblclick();await c('structureGroup').locator('select').selectOption('C');await c('structureGroup').locator('select').blur();
   await grid.getByRole('button',{name:/^Lưu thay đổi/}).click();await page.waitForFunction(()=>JSON.parse(document.body.dataset.fixtureStructure).plans[0].structureGroupId==='C');
   await c('roomName').click({button:'right'});assert.equal(await menu.getByRole('menuitem',{name:'Chuyển phòng sang tầng khác',exact:true}).isDisabled(),true);
   await menu.getByRole('menuitem',{name:'Đổi tên căn/phòng',exact:true}).click();await c('roomName').locator('input').fill('P.101 mới');await c('roomName').locator('input').blur();
   await grid.getByRole('button',{name:/^Lưu thay đổi/}).click();await page.waitForFunction(()=>JSON.parse(document.body.dataset.fixtureStructure).rooms[0].roomName==='P.101 mới');
   const final=await state();assert.equal(final.rooms[0].id,'R1');assert.equal(final.rooms[0].floorId,'F1');assert.equal(final.rooms[0].workVolume,25);assert.equal(final.rooms[0].subItems[0].id,'FIXTURE-S1');assert.equal(final.plans[0].imageUrl,final.plans[1].imageUrl);
   await c('roomName').click({button:'right'});await page.screenshot({path:folder+'/quick-structure-menu.png'});await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);results.push({quickStructureExcel:'PASS',role,synthetic:true});await ctx.close();
 }
 fs.writeFileSync(folder+'/report.json',JSON.stringify(results,null,2));console.log('DEV ROOM UNIT LAYOUT PASS '+JSON.stringify(results));
} finally {await browser?.close();server.kill();}
