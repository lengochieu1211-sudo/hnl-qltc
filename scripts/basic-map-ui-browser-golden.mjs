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
// Focus first so React has switched the displayed result to the raw formula before selecting it.
async function fillFormula(el,raw){await el.focus();await el.fill(raw);}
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
   const menu=page.locator('[data-hnl-map-display-inline="anchored-popover"] > summary');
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
   const unit=card.locator(role==='ADMIN'?'[data-hnl-sub-unit-spacing="true"] select':'[data-hnl-sub-unit-spacing="true"] output');
   await visible(quantity);await visible(unit);
   assert.equal((role==='ADMIN'?await quantity.inputValue():await quantity.innerText()).trim(),'20');assert.equal((role==='ADMIN'?await unit.inputValue():await unit.innerText()).trim(),'m²');
   assert.equal(await card.locator('[data-hnl-sub-quantity-group] input, [data-hnl-sub-quantity-group] select').count(),role==='ADMIN'?2:0);
   const qb=await quantity.boundingBox(),ub=await unit.boundingBox();
   assert(qb&&ub,label+': quantity and unit have measurable layout');if(role==='ADMIN'){assert(Math.abs(qb.x-ub.x)<2&&Math.abs(qb.width-ub.width)<3,label+': DEV aligned quantity and unit '+JSON.stringify({qb,ub}));}
   await inside(quantity,label);await inside(unit,label);
   const inline=modal.locator('[data-hnl-room-add-subitem-inline="true"]'), mobile=modal.locator('[data-hnl-room-add-subitem-mobile="true"]');
   if(role==='ADMIN'){assert.equal(await inline.isVisible(),!touch);assert.equal(await mobile.isVisible(),touch);}
   else{assert.equal(await inline.count(),0);assert.equal(await mobile.count(),0);}
   assert.equal(await card.locator('[data-hnl-room-pc-status-column="true"]').count(),1);
   assert.equal(await card.getByRole('button',{name:/Đạt NT/}).isDisabled(),true);
   const mainInput=modal.getByRole('textbox',{name:/Khối lượng hạng mục chính/});
   assert.equal(await mainInput.isDisabled(),role!=='ADMIN');
   const mainRow=modal.locator('[data-hnl-main-quantity-row="true"]').first();
   const mainCalc=mainRow.locator('[data-hnl-quantity-calculator]');
   const mainHelp=mainCalc.getByRole('button',{name:/Hướng dẫn công thức/});
   const mainUnit=mainCalc.locator('span:not([role])').first();
   const mainLabel=mainRow.locator('span').first();
   assert.equal(await mainLabel.innerText(),'Khối lượng chính:');
   assert.equal(await card.locator('[data-hnl-subitem-readonly-quantity] > span').first().innerText(),'Khối lượng con:');
   assert.match(await card.locator('[data-hnl-sub-unit-spacing]').innerText(),/Đơn vị con:/);
   if(role==='ADMIN'){
    assert.match(await unit.locator('option[value="__main__"]').innerText(),/^Theo chính /);
    assert.equal(await unit.locator('option[value="__custom__"]').innerText(),'Nhập đơn vị khác…');
   }
   if(touch){
    await mainHelp.scrollIntoViewIfNeeded();
    const fields=[mainLabel,mainInput,mainUnit,mainHelp];
    const before=await Promise.all(fields.map(e=>e.boundingBox()));
    await activate(mainHelp,touch);
    assert.equal(await mainHelp.getAttribute('aria-expanded'),'true');
    await visible(mainCalc.getByRole('note'));
    const after=await Promise.all(fields.map(e=>e.boundingBox()));
    assert(before.every(Boolean)&&after.every(Boolean));
    for(let i=0;i<fields.length;i++){assert(Math.abs(before[i].x-after[i].x)<2&&Math.abs((before[i].y-before[0].y)-(after[i].y-after[0].y))<2&&Math.abs(before[i].width-after[i].width)<2,label+': stable main quantity '+i+JSON.stringify({before,after}));await inside(fields[i],label);}
    await page.screenshot({path:folder+'/'+label+'-main-help.png'});
    await activate(mainHelp,touch);assert.equal(await mainHelp.getAttribute('aria-expanded'),'false');
   }else assert.equal(await mainHelp.isVisible(),false);
   if(role==='ADMIN'){
    await fillFormula(quantity,'KL*2');await quantity.blur();assert.equal(await quantity.inputValue(),'50');
    await fillFormula(quantity,'S');assert.equal(await quantity.getAttribute('aria-invalid'),'true');
    await fillFormula(quantity,'12*3');await quantity.blur();assert.equal(await quantity.inputValue(),'36');
    await fillFormula(quantity,'KL*2');await fillFormula(mainInput,'30');await mainInput.blur();
    await quantity.blur();await quantity.waitFor({state:'visible'});assert.equal(await quantity.inputValue(),'60',JSON.stringify({main:await mainInput.inputValue(),child:await quantity.inputValue(),invalid:await quantity.getAttribute('aria-invalid'),alerts:await card.getByRole('alert').allTextContents()}));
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
 // Exercise the actual integrated calibration toolbar, SVG, validation and async save.
 // No cloud writes: fixture callback only. Test a rejection and retry before allowing success.
 for (const [width,height] of [[1280,800],[393,852],[360,640]]) {
  const touch=width<500;
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push('calibration-'+width+': '+e.message));
  page.on('dialog',d=>d.accept());
  await page.goto(url+'?role=ADMIN&calibration=1&rejectFirst=1',{waitUntil:'domcontentloaded'});
  const tools=page.locator('[data-hnl-map-tools-collapsible="true"]');
  await visible(tools.locator('summary').first()); await activate(tools.locator('summary').first(),touch);
  const button=tools.getByRole('button',{name:'Mở đo tỷ lệ mặt bằng'});
  await visible(button); assert.equal(await button.isEnabled(),true);
  await page.locator('[data-hnl-pc-plan-viewport="true"] img').first().waitFor({state:'visible'});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-hnl-pc-plan-viewport="true"] img')).some(img=>img.complete&&img.naturalWidth===1000));
  const pop=page.locator('[data-hnl-map-calibration-popover="true"]');
  await activate(button,touch);await visible(pop);await inside(pop,'calibration-menu-'+width);
  await activate(pop.locator('[data-hnl-map-calibration-start="true"]'),touch);
  const canvas=page.locator('[data-hnl-floor-metric-calibration-canvas="true"]');
  const panel=page.locator('[data-hnl-metric-calibration-panel="true"]');
  await visible(canvas);await visible(panel);
  await canvas.scrollIntoViewIfNeeded(); await inside(panel,'calibration-'+width);
  await page.screenshot({path:folder+'/calibration-'+width+'-before-points.png'});

  const save=panel.getByRole('button',{name:'Xác nhận lưu tỷ lệ'});
  assert.equal(await save.count(),0);
  // Select two exposed points on the actual SVG, not through the settings panel.
  const points=await canvas.evaluate(el=>{
   const b=el.getBoundingClientRect(), rows=[];
   for(let y=Math.max(b.top+12,12);y<Math.min(b.bottom-12,innerHeight-12);y+=12){
    const row=[];
    for(let x=Math.max(b.left+12,12);x<Math.min(b.right-12,innerWidth-12);x+=12){
     if(el.contains(document.elementFromPoint(x,y)))row.push({x,y});
    }
    if(row.length>3)rows.push([row[0],row[row.length-1]]);
   }
   return rows.sort((a,b)=>(b[1].x-b[0].x)-(a[1].x-a[0].x))[0]||null;
  });
  assert(points,'No exposed calibration canvas '+width+' '+JSON.stringify(await canvas.evaluate(el=>({rect:el.getBoundingClientRect().toJSON(),view:{width:innerWidth,height:innerHeight},hit:document.elementFromPoint(innerWidth/2,innerHeight/2)?.outerHTML.slice(0,250)}))));
  for(const p of points){if(touch)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);}
  await panel.getByText('Đã chọn 2/2 điểm.').waitFor();
  const distance=panel.getByRole('textbox',{name:'Chiều dài hiệu chuẩn mét'});
  await distance.fill('0'); assert.equal(await save.isDisabled(),true);
  await distance.fill('5'); assert.equal(await save.isEnabled(),true);
  await activate(save,touch); await panel.getByText('Fixture: giao dịch bị từ chối').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-fixture-calibration'),null);
  await activate(save,touch); await canvas.waitFor({state:'hidden'});
  const c=JSON.parse(await page.locator('body').getAttribute('data-fixture-calibration'));
  assert.equal(c.actualMetres,5);assert.equal(c.floorId,'FIXTURE-F1');
  const px=Math.hypot((c.second.x-c.first.x)*1000/100,(c.second.y-c.first.y)*600/100);
  assert(px>=2&&Math.abs(c.metresPerPixel-5/px)<1e-10);
  assert.equal(await page.locator('body').getAttribute('data-fixture-calibration-attempts'),'2');
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  await activate(button,touch);await visible(pop);await activate(pop.locator('[data-hnl-map-calibration-start="true"]'),touch);await visible(panel);await panel.getByText(/Đã hiệu chuẩn/).waitFor();
  await page.screenshot({path:folder+'/calibration-'+width+'.png'});
  await panel.getByRole('button',{name:'Đóng bảng Đo tỷ lệ'}).click();await canvas.waitFor({state:'hidden'});
  for(const role of ['EDITOR','VIEWER']){
   await page.goto(url+'?role='+role+'&calibration=1',{waitUntil:'domcontentloaded'});
   assert.equal(await page.getByRole('button',{name:'Mở đo tỷ lệ mặt bằng'}).count(),0);
  }
  checks.push({label:'calibration-'+width,points:'PASS',invalid:'PASS',rejectRetry:'PASS',saved:'PASS',roleUi:'PASS',businessWrites:0});
  await ctx.close();
 }
 // Explicit measured formula inputs, calibrated synthetic room; never save actual business data.
 for(const [width,height] of [[1280,800],[393,852],[360,640]]){
  const touch=width<500;
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push('metric-formula-'+width+': '+e.message));
  await page.goto(url+'?mode=room&role=ADMIN&metricRoom=1',{waitUntil:'domcontentloaded'});
  const modal=page.locator('[data-hnl-pc-v32-window="room-editor"]');await visible(modal);
  const main=modal.getByRole('textbox',{name:/Khối lượng hạng mục chính/});
  const sub=modal.locator('[data-hnl-room-subitem-card="FIXTURE-S1"]').getByRole('textbox',{name:/Khối lượng hạng mục con/});
  await visible(main);await visible(sub);
  const val=async el=>Number((await el.inputValue()).replace(',','.'));
  await fillFormula(main,'S');await main.blur();assert.equal(await val(main),2.4);assert.equal(await main.getAttribute('aria-invalid'),'false');
  await fillFormula(sub,'L*2.8');await sub.blur();assert.equal(await val(sub),17.92);
  await sub.focus();await fillFormula(sub,'KL*2');await sub.blur();
   assert.equal(await val(sub),4.8,JSON.stringify({main:await main.inputValue(),child:await sub.inputValue(),invalid:await sub.getAttribute('aria-invalid'),alert:await sub.locator('..').getByRole('alert').allTextContents()}));
  await fillFormula(sub,'P');assert.equal(await sub.getAttribute('aria-invalid'),'true');
  await fillFormula(sub,'S');await sub.blur();assert.equal(await val(sub),2.4);assert.equal(await sub.getAttribute('aria-invalid'),'false');
  const help=modal.getByRole('button',{name:/Hướng dẫn công thức hạng mục con/});if(touch){await activate(help,touch);assert.equal(await help.getAttribute('aria-expanded'),'true');}else{assert.equal(await help.isVisible(),false);assert.match(await sub.getAttribute('title'),/Công thức/);}
  await inside(sub,'metric-formula-'+width);await page.screenshot({path:folder+'/metric-formula-'+width+'.png'});
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  checks.push({label:'metric-formula-'+width,area:'PASS',linear:'PASS',parent:'PASS',unitGuard:'PASS',businessWrites:0});await ctx.close();
 }
 // Validate unit changes, custom unit, safe append and reopening the saved synthetic record.
 for(const [width,height] of [[1280,800],[393,852],[360,640]]){
  const touch=width<500;const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push('edit-parity-'+width+': '+e.message));
  let accept=false;page.on('dialog',d=>accept?d.accept():d.dismiss());
  await page.goto(url+'?mode=room&role=ADMIN&editRoom=1',{waitUntil:'domcontentloaded'});
  const modal=page.locator('[data-hnl-pc-v32-window="room-editor"]');await visible(modal);
  const card=modal.locator('[data-hnl-room-subitem-card="FIXTURE-S1"]');
  const quantity=card.getByRole('textbox',{name:/Khối lượng hạng mục con/});
  const unit=card.getByRole('combobox',{name:/Đơn vị hạng mục con/});
  await visible(unit);assert.equal(await unit.inputValue(),'m²');
  assert.equal(await modal.locator('[data-hnl-room-subitem-card="FIXTURE-LOCK"] [data-hnl-sub-unit-spacing] select').count(),0);
  assert.equal(await modal.getByRole('button',{name:'Nạp thay thế'}).count(),0);
  await unit.selectOption('Cái');assert.equal(await unit.inputValue(),'m²');
  accept=true;await unit.selectOption('Cái');assert.equal(await unit.inputValue(),'Cái');assert.equal(await quantity.inputValue(),'20');
  assert.equal(await modal.getByText(/Hãy tick chọn các hạng mục bên dưới/).count(),0);
  await unit.selectOption('__custom__');const custom=card.getByRole('textbox',{name:/Nhập đơn vị tùy chỉnh/});
  const editor=card.locator('[data-hnl-sub-unit-custom-editor="true"]');
  const apply=editor.getByRole('button',{name:'Áp dụng'}),cancel=editor.getByRole('button',{name:'Hủy',exact:true});
  await visible(custom);await visible(apply);await visible(cancel);
  await custom.fill('điểm');
  const bounds=await Promise.all([unit,custom,apply,cancel,editor,card.locator('[data-hnl-sub-unit-spacing="true"]')].map(el=>el.boundingBox()));
  const [ub,ib,ab,cb,eb,rb]=bounds;assert(bounds.every(Boolean),'custom editor bounds');
  const mid=b=>b.y+b.height/2;
  assert(Math.abs(mid(ib)-mid(ab))<=3&&Math.abs(mid(ib)-mid(cb))<=3,'custom controls on one row '+JSON.stringify(bounds));
  assert(ib.x+ib.width<=ab.x+1&&ab.x+ab.width<=cb.x+1,'custom controls order');
  assert(eb.x>=rb.x-1&&eb.x+eb.width<=rb.x+rb.width+1,'custom editor inside row');
  if(!touch&&rb.width>=266+6+eb.width)assert(Math.abs(mid(ub)-mid(ib))<=3,'PC custom editor next to unit '+JSON.stringify(bounds));
  for(const el of [custom,apply,cancel])await inside(el,'custom-open-'+width);
  await page.screenshot({path:folder+'/custom-unit-open-'+width+'.png'});
  await activate(cancel,touch);await editor.waitFor({state:'hidden'});assert.equal(await unit.inputValue(),'Cái');
  await unit.selectOption('__custom__');await custom.fill('bộ');await activate(apply,touch);
  assert.equal(await unit.inputValue(),'__custom__');assert.equal(await quantity.inputValue(),'20');
  await modal.locator('#hnl-room-work-category-preset').selectOption('Ty trần kiểm thử');
  const append=modal.getByRole('button',{name:'Thêm vào phòng'});await activate(append,touch);
  assert.equal(await modal.locator('[data-hnl-room-subitem-card]').count(),4);
  await activate(append,touch);assert.equal(await modal.locator('[data-hnl-room-subitem-card]').count(),4,'duplicate append');
  await page.screenshot({path:folder+'/edit-parity-'+width+'.png'});
  await activate(modal.getByRole('button',{name:'Lưu thay đổi nghiệm thu'}),touch);
  await modal.waitFor({state:'hidden'});
  const saved=JSON.parse(await page.locator('body').getAttribute('data-fixture-saved-room'));
  assert.equal(saved.workVolume,25);assert.equal(saved.volumeUnit,'m²');assert.equal(saved.categoryVolumes['Trần kiểm thử'],25);assert.equal(saved.categoryVolumeUnits['Trần kiểm thử'],'m²');
  assert.equal(saved.categoryVolumes['Ty trần kiểm thử'],0);assert.equal(saved.categoryVolumeUnits['Ty trần kiểm thử'],'Cái');
  assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S1').volumeUnit.toLowerCase(),'bộ');assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-S1').workVolume,20);
  assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-LOCK').workVolume,8);assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-LOCK').inspectionStatus,'Đạt nghiệm thu');
  assert.equal(new Set(saved.subItems.map(s=>s.id)).size,4);
  await activate(page.getByRole('button',{name:'Mở lại phòng kiểm thử'}),touch);await visible(modal);
  assert.equal(await unit.inputValue(),'__custom__');assert.equal(await quantity.inputValue(),'20');assert.equal(await modal.locator('[data-hnl-room-subitem-card]').count(),4);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  checks.push({label:'edit-parity-'+width,unit:'PASS',customOpenLayout:'PASS',cancel:'PASS',noRedundantHint:'PASS',append:'PASS',reopen:'PASS',locked:'PASS',businessWrites:0});
  await ctx.close();
 }
 // Full-screen: use the real toolbar, open measurement, select two points, save.
 for(const [width,height] of [[1280,800],[393,852],[360,640]]){
  const touch=width<500;const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push('fullscreen-calibration-'+width+': '+e.message));page.on('dialog',d=>d.accept());
  await page.goto(url+'?role=ADMIN&calibration=1',{waitUntil:'domcontentloaded'});
  const full=page.getByTitle('Toàn màn hình',{exact:true});await visible(full);await activate(full,touch);
  const button=page.locator('[data-hnl-metric-calibrate-fullscreen="true"]');await visible(button);
  assert.equal(await button.isEnabled(),true);
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-hnl-pc-plan-viewport="true"] img')).some(img=>img.complete&&img.naturalWidth===1000));
  await activate(button,touch);
  const canvas=page.locator('[data-hnl-floor-metric-calibration-canvas="true"]'), panel=page.locator('[data-hnl-metric-calibration-panel="true"]');
  await visible(canvas);await visible(panel);await inside(panel,'full-calibration-'+width);assert.equal(await button.getAttribute('aria-pressed'),'true');
  const points=await canvas.evaluate(el=>{const b=el.getBoundingClientRect();let best=null;for(let y=Math.max(12,b.top+12);y<Math.min(innerHeight-12,b.bottom-12);y+=12){const r=[];for(let x=Math.max(12,b.left+12);x<Math.min(innerWidth-12,b.right-12);x+=12)if(el.contains(document.elementFromPoint(x,y)))r.push({x,y});if(r.length>3&&(!best||r[r.length-1].x-r[0].x>best[1].x-best[0].x))best=[r[0],r[r.length-1]];}return best;});
  assert(points,'fullscreen canvas exposed '+width);for(const p of points){if(touch)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);}
  await panel.getByText('Đã chọn 2/2 điểm.').waitFor();await panel.getByRole('textbox',{name:'Chiều dài hiệu chuẩn mét'}).fill('5');
  await page.screenshot({path:folder+'/fullscreen-calibration-'+width+'.png'});
  await activate(panel.getByRole('button',{name:'Xác nhận lưu tỷ lệ'}),touch);await canvas.waitFor({state:'hidden'});
  assert.equal(JSON.parse(await page.locator('body').getAttribute('data-fixture-calibration')).actualMetres,5);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  checks.push({label:'fullscreen-calibration-'+width,points:'PASS',saved:'PASS',businessWrites:0});await ctx.close();
 }
 // Real reported state: construction done, no child quantity, waiting for acceptance.
 for(const [width,height] of [[1280,800],[393,852],[360,640]]){
  const touch=width<500;const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push('inspection-lock-'+width+': '+e.message));page.on('dialog',d=>d.accept());
  await page.goto(url+'?mode=room&role=ADMIN&lockTest=1&metricRoom=1',{waitUntil:'domcontentloaded'});
  const modal=page.locator('[data-hnl-pc-v32-window="room-editor"]');await visible(modal);
  const done=modal.locator('[data-hnl-room-subitem-card="FIXTURE-DONE"]'),failed=modal.locator('[data-hnl-room-subitem-card="FIXTURE-FAIL"]'),accepted=modal.locator('[data-hnl-room-subitem-card="FIXTURE-ACCEPT"]');
  const input=done.getByRole('textbox',{name:/Khối lượng hạng mục con/}),unit=done.getByRole('combobox',{name:/Đơn vị hạng mục con/});
  await visible(input);assert.equal(await input.inputValue(),'');assert.equal(await unit.inputValue(),'__main__');
  await fillFormula(input,'12*3');await input.blur();assert.equal(await input.inputValue(),'36');
  await unit.selectOption('Cái');assert.equal(await input.inputValue(),'36');
  const failInput=failed.getByRole('textbox',{name:/Khối lượng hạng mục con/});await fillFormula(failInput,'KL*2');await failInput.blur();assert.equal(await failInput.inputValue(),'50');
  assert.equal(await accepted.locator('[data-hnl-sub-quantity-group] input,[data-hnl-sub-quantity-group] select').count(),0);
  await page.screenshot({path:folder+'/inspection-lock-'+width+'.png'});
  await activate(modal.getByRole('button',{name:'Lưu thay đổi nghiệm thu'}),touch);await modal.waitFor({state:'hidden'});
  const saved=JSON.parse(await page.locator('body').getAttribute('data-fixture-saved-room'));
  assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-DONE').workVolume,36);assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-DONE').volumeUnit,'Cái');assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-DONE').status,'Đã hoàn thành');
  assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-FAIL').workVolume,50);assert.equal(saved.subItems.find(s=>s.id==='FIXTURE-ACCEPT').workVolume,8);
  await activate(page.getByRole('button',{name:'Mở lại phòng kiểm thử'}),touch);await visible(modal);assert.equal(await input.inputValue(),'36');assert.equal(await unit.inputValue(),'Cái');
  await fillFormula(failInput,'KL*3');await failInput.blur();assert.equal(await failInput.inputValue(),'75');
  await activate(failed.getByRole('button',{name:/Đạt NT/}),touch);
  assert.equal(await failed.locator('[data-hnl-sub-quantity-group] input').count(),0);
  await activate(modal.getByRole('button',{name:'Lưu thay đổi nghiệm thu'}),touch);await modal.waitFor({state:'hidden'});
  const saved2=JSON.parse(await page.locator('body').getAttribute('data-fixture-saved-room'));assert.equal(saved2.subItems.find(s=>s.id==='FIXTURE-FAIL').workVolume,75);assert.equal(saved2.subItems.find(s=>s.id==='FIXTURE-FAIL').inspectionStatus,'Đạt nghiệm thu');
  for(const query of ['role=EDITOR','role=VIEWER','role=ADMIN&positionLocked=1']){
    await page.goto(url+'?mode=room&lockTest=1&'+query,{waitUntil:'domcontentloaded'});await visible(modal);assert.equal(await done.locator('[data-hnl-sub-quantity-group] input,[data-hnl-sub-quantity-group] select').count(),0);
  }
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  checks.push({label:'inspection-lock-'+width,doneWaiting:'PASS',failed:'PASS',accepted:'PASS',acceptAndSave:'PASS',roleAndPositionLock:'PASS',businessWrites:0});await ctx.close();
 }
 for(const [width,height] of [[1280,800],[393,852],[360,640]]){
  const touch=width<500;const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN',isMobile:touch,hasTouch:touch});await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push('formula-reopen-'+width+': '+e.message));page.on('dialog',d=>d.accept());
  await page.goto(url+'?mode=room&role=ADMIN&editRoom=1&metricRoom=1',{waitUntil:'domcontentloaded'});
  const modal=page.locator('[data-hnl-pc-v32-window="room-editor"]');await visible(modal);
  const main=modal.getByRole('textbox',{name:/Khối lượng hạng mục chính/}),child=modal.locator('[data-hnl-room-subitem-card="FIXTURE-S1"]').getByRole('textbox',{name:/Khối lượng hạng mục con/});
  await fillFormula(main,'S');await main.blur();await fillFormula(child,'KL*2.8');await child.blur();
  await activate(modal.getByRole('button',{name:'Lưu thay đổi nghiệm thu'}),touch);await modal.waitFor({state:'hidden'});
  let saved=JSON.parse(await page.locator('body').getAttribute('data-fixture-saved-room'));
  assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'].expression,'S');assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].expression,'KL*2.8');assert.equal(saved.subItems[0].workVolume,6.72);
  await activate(page.getByRole('button',{name:'Mở lại phòng kiểm thử'}),touch);await visible(modal);
  await main.focus();assert.equal(await main.inputValue(),'S');await child.focus();assert.equal(await child.inputValue(),'KL*2.8');
  await fillFormula(main,'10');await main.blur();await child.blur();assert.equal(await child.inputValue(),'28',JSON.stringify({main:await main.inputValue(),child:await child.inputValue(),invalid:await child.getAttribute('aria-invalid')}));
  await page.screenshot({path:folder+'/formula-reopen-'+width+'.png'});
  await activate(modal.getByRole('button',{name:'Lưu thay đổi nghiệm thu'}),touch);await modal.waitFor({state:'hidden'});
  saved=JSON.parse(await page.locator('body').getAttribute('data-fixture-saved-room'));assert.equal(saved.quantityFormulaSettings['main:id:FIXTURE-C1'].auto,false);assert.equal(saved.quantityFormulaSettings['sub:FIXTURE-S1'].value,28);assert.equal(saved.subItems[0].workVolume,28);
  checks.push({label:'formula-reopen-'+width,persist:'PASS',reopen:'PASS',parentAuto:'PASS',manualOverride:'PASS',businessWrites:0});await ctx.close();
 }
 assert.deepEqual(errors,[]);console.log('BASIC MAP UI BROWSER GOLDEN PASS',JSON.stringify(checks));
}finally{fs.writeFileSync(folder+'/result.json',JSON.stringify({checks,errors},null,2));await browser?.close();server.kill();}
