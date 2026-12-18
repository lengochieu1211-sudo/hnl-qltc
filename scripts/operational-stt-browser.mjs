import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port,url=origin+'/scripts/fixtures/room-unit-layout-dev/index.html',out='runtime-evidence/structure-quick-view';
mkdirSync(out,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser;const report=[];
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch();
 for(const [width,height,dark] of [[1366,768,false],[393,852,false],[1366,768,true],[393,852,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const profile=width+(dark?'-dark':'-light');
  const check=async(table,count,columns)=>{
   await table.waitFor({state:'visible'});
   const result=await table.evaluate(el=>({title:el.tHead.rows[0].cells[0].textContent,columns:el.tHead.rows[0].cells.length,nums:[...el.tBodies[0].rows].map(r=>Number(r.cells[0].textContent)),aligned:[...el.tBodies[0].rows,...(el.tFoot?[...el.tFoot.rows]:[])].every(r=>[...r.cells].reduce((n,c)=>n+c.colSpan,0)===el.tHead.rows[0].cells.length),sticky:getComputedStyle(el.tHead.rows[0].cells[0]).position}));
   assert.equal(result.title,'STT');assert.equal(result.columns,columns);assert.deepEqual(result.nums,Array.from({length:count},(_,i)=>i+1));assert(result.aligned);assert.equal(result.sticky,'sticky');
  };
  for(const grouped of [0,1]){
   await page.goto(url+'?mode=volume-stt&grouped='+grouped+'&dark='+(dark?1:0));
   await page.getByRole('button',{name:'Xem chi tiết',exact:true}).first().click();
   const table=page.locator('[data-hnl-volume-detail-table]');
   await assertDarkTheme(page,dark);await check(table,2,grouped?8:7);await assertHeaderTone(table,profile);if(dark)await assertDarkReadable(table.locator('thead th'),profile+' volume');
   assert.match(await table.locator('tfoot').innerText(),/65/);
   const names=()=>table.locator('tbody tr').evaluateAll((rows,grouped)=>rows.map(r=>r.cells[2+grouped].textContent.trim()),grouped);
   assert.deepEqual(await names(),['Phòng A','Phòng B']);
   if(width>=640)await page.getByTitle('Sắp xếp theo căn / phòng',{exact:true}).click();else await page.getByLabel('Chọn tiêu chí sắp xếp').filter({visible:true}).selectOption('room');
   await page.getByTitle('Đổi chiều sắp xếp',{exact:true}).filter({visible:true}).click();
   await check(table,2,grouped?8:7);assert.deepEqual(await names(),['Phòng B','Phòng A']);
   await page.getByPlaceholder('Tìm Căn / Phòng, tầng hoặc đội...').fill('Phòng B');await check(table,1,grouped?8:7);assert.match(await table.locator('tfoot').innerText(),/40/);
   await page.screenshot({path:out+'/stt-volume-'+profile+'-'+grouped+'.png'});
   await page.getByPlaceholder('Tìm Căn / Phòng, tầng hoặc đội...').fill('zz-no-match');assert.equal(await table.count(),0);
   assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  }
  // Main catalog view selector, separate from the existing room detail dialog.
  const catalogUrl=url+'?mode=volume-view&dark='+(dark?1:0);
  await page.goto(catalogUrl);
  const selector=page.getByLabel('Kiểu hiển thị khối lượng');
  await selector.waitFor();
  // Regression: unlayered PC filter CSS previously overrode the compact 11px select.
  const typography=await selector.evaluate(el=>({size:getComputedStyle(el).fontSize,weight:getComputedStyle(el).fontWeight,options:[...el.options].map(o=>getComputedStyle(o).fontSize)}));
  assert.equal(typography.size,'11px',profile+' volume view dropdown font size');
  assert.equal(typography.weight,'600',profile+' volume view dropdown font weight');
  assert(typography.options.every(size=>size==='11px'),profile+' volume view option typography');
  if(width<1024)assert(await selector.evaluate(el=>{
    const bar=el.closest('[data-hnl-quick-view-bar]');return Math.abs(bar.getBoundingClientRect().width-bar.parentElement.clientWidth)<=2&&el.getBoundingClientRect().width>bar.clientWidth*.6;
  }),'Mobile volume view selector must fill its row');
  const catalogRows=page.locator('[data-hnl-volume-catalog-row]');
  const ids=()=>catalogRows.evaluateAll(rows=>rows.map(r=>r.getAttribute('data-hnl-volume-catalog-row')));
  await selector.waitFor();assert.equal(await selector.inputValue(),'card');
  await page.waitForFunction(()=>Boolean(document.body.dataset.fixtureVolumeData));
  const saved=await page.locator('body').getAttribute('data-fixture-volume-data');
  const expected=['V0','V1','V2','V3','V4','V5'];
  assert.deepEqual(await ids(),expected);
  assert.match(await catalogRows.first().innerText(),/40\s*\/\s*100/);
  for(const mode of ['list','details']){
   await selector.selectOption(mode);
   assert.deepEqual(await ids(),expected);
   const row=catalogRows.first();assert.equal(await row.locator('[data-hnl-volume-planned]').textContent(),'100');
   assert.equal(await row.locator('[data-hnl-volume-actual]').textContent(),'40');
   assert.match(await row.locator('[data-hnl-volume-remaining]').textContent(),/60/);
   assert.equal(await row.locator('[data-hnl-volume-progress]').textContent(),'40%');
   assert.match(await catalogRows.nth(1).locator('[data-hnl-volume-remaining]').textContent(),/Vượt KH: \+20/);
   assert.equal(await catalogRows.nth(1).locator('[data-hnl-volume-progress]').textContent(),'100%');
   assert.equal(await catalogRows.nth(2).locator('[data-hnl-volume-progress]').textContent(),'0%');
   assert.equal(await page.locator('[data-hnl-volume-catalog-row] input[type=checkbox]').count(),0,'Viewer cannot select structural delete');
   assert.equal(await page.getByRole('button',{name:/Sửa hạng mục khối lượng/}).count(),0);
   assert.equal(await page.getByRole('button',{name:/Xóa hạng mục khối lượng/}).count(),0);
   assert(!/Đơn giá|Thành tiền/.test(await row.innerText()),'Viewer cannot see financial data');
   if(mode==='details'){
    const table=page.locator('[data-hnl-volume-catalog-table]');
    await check(table,6,10);await assertHeaderTone(table,profile);
    assert.equal(await table.locator('thead th').filter({hasText:/Đơn giá|Thành tiền/}).count(),0);
    if(dark)await assertDarkReadable(table.locator('thead th'),profile+' catalog');
    const layout=await page.locator('[data-hnl-volume-catalog-scroll]').evaluate(el=>({overflow:getComputedStyle(el).overflowX,wrapper:el.clientWidth,parent:el.parentElement.clientWidth,table:el.scrollWidth}));
    assert.equal(layout.overflow,'auto');assert(layout.wrapper<=layout.parent+1);if(width<640)assert(layout.table>layout.wrapper);
    const scroll=page.getByRole('region',{name:'Cuộn bảng chi tiết khối lượng'});await scroll.focus();assert.equal(await scroll.evaluate(el=>document.activeElement===el),true);
   }
   await page.screenshot({path:out+'/volume-catalog-'+profile+'-'+mode+'.png',fullPage:true});
   await row.getByRole('button',{name:'Xem chi tiết',exact:true}).click();
   await page.getByRole('button',{name:'Đóng chi tiết khối lượng'}).click();
   assert.equal(await selector.inputValue(),mode);
  }
  // Sorting and short category results preserve the selected view, same IDs/STT.
  if(width>=640)await page.getByTitle('Sắp xếp theo tên hạng mục',{exact:true}).click();else await page.getByLabel('Chọn tiêu chí sắp xếp').selectOption('title');
  await page.getByTitle('Đổi chiều sắp xếp',{exact:true}).filter({visible:true}).click();
  assert.deepEqual(await ids(),[...expected].reverse());
  await check(page.locator('[data-hnl-volume-catalog-table]'),6,10);
  await page.locator('[data-hnl-volume-category-filters]').getByRole('button',{name:'Trần',exact:true}).click();
  assert.deepEqual(await ids(),['V4','V3','V2','V1','V0']);
  assert.equal(await page.locator('[data-hnl-volume-sort-controls] [data-hnl-quick-view-sort-controls]').count(),0);
  await selector.selectOption('list');assert.equal(await catalogRows.count(),5);
  await page.locator('[data-hnl-volume-category-filters]').getByRole('button',{name:'Vách',exact:true}).click();
  assert.deepEqual(await ids(),['V5']);await selector.selectOption('details');
  await check(page.locator('[data-hnl-volume-catalog-table]'),1,10);
  assert.equal(await page.locator('body').getAttribute('data-fixture-volume-data'),saved);
  await page.reload();assert.equal(await selector.inputValue(),'details');
  assert.deepEqual(await ids(),expected);assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  // ADMIN has the same actions, selection and financial visibility in every view.
  await page.goto(catalogUrl+'&role=ADMIN');assert.equal(await selector.inputValue(),'details');
  const adminTable=page.locator('[data-hnl-volume-catalog-table]');
  await check(adminTable,6,13);assert.equal(await adminTable.locator('thead th').filter({hasText:/Đơn giá|Thành tiền/}).count(),2);
  await catalogRows.first().getByRole('checkbox',{name:'Chọn hạng mục Hạng mục 1'}).check();
  for(const mode of ['list','card','details']){
   await selector.selectOption(mode);
   assert.equal(await catalogRows.first().getByRole('checkbox',{name:'Chọn hạng mục Hạng mục 1'}).isChecked(),true);
   assert.equal(await catalogRows.first().getByRole('button',{name:'Sửa hạng mục khối lượng Hạng mục 1'}).count(),1);
   assert.equal(await catalogRows.first().getByRole('button',{name:'Xóa hạng mục khối lượng Hạng mục 1'}).count(),1);
  }
  await catalogRows.first().getByRole('button',{name:'Sửa hạng mục khối lượng Hạng mục 1'}).click();
  await page.getByRole('heading',{name:'Sửa hạng mục khối lượng'}).waitFor();
  await page.getByRole('button',{name:'✕',exact:true}).click();
  await catalogRows.first().getByRole('button',{name:'Xóa hạng mục khối lượng Hạng mục 1'}).click();
  await page.getByRole('button',{name:'Hủy',exact:true}).click();
  // Original manual move callback receives only this filtered subset, preserving other categories.
  await page.locator('[data-hnl-volume-category-filters]').getByRole('button',{name:'Trần',exact:true}).click();
  await catalogRows.first().getByRole('button',{name:'Di chuyển xuống'}).click();
  assert.deepEqual(JSON.parse(await page.locator('body').getAttribute('data-fixture-volume-reorder')),['V1','V0','V2','V3','V4']);
  assert.deepEqual(await ids(),['V1','V0','V2','V3','V4']);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  await page.goto(catalogUrl+'&role=EDITOR');await selector.selectOption('details');
  await check(page.locator('[data-hnl-volume-catalog-table]'),6,10);
  assert.equal(await page.getByRole('button',{name:/Sửa hạng mục khối lượng/}).count(),0);
  assert.equal(await page.getByRole('button',{name:/Xóa hạng mục khối lượng/}).count(),0);
  assert.equal(await page.locator('[data-hnl-volume-catalog-table] thead th').filter({hasText:/Đơn giá|Thành tiền/}).count(),0);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  await selector.selectOption('card');
  await page.goto(url+'?mode=structure-view&grouped=0&role=VIEWER&dark='+(dark?1:0));
  await page.getByRole('button',{name:/Kế hoạch tiến độ tầng/}).click();
  const floorTable=page.locator('[data-hnl-floor-progress-table]');
  if(width>=768){await check(floorTable,6,4);await assertHeaderTone(floorTable,profile);assert(await floorTable.evaluate(el=>[...el.tBodies[0].rows].every(row=>getComputedStyle(row.cells[0]).backgroundColor===getComputedStyle(row).backgroundColor)),'STT row selection tone');if(dark)await assertDarkReadable(floorTable.locator('thead th'),profile+' floor');assert(await floorTable.locator('input[type=date]').evaluateAll(els=>els.every(el=>el.disabled)));}
  else{assert.equal(await floorTable.isVisible(),false);assert.equal(await page.locator('input[type=date]:visible').count()>=2,true);}
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  await page.screenshot({path:out+'/stt-floor-'+profile+'.png'});
  report.push({width,height,dark,volume:true,grouped:true,sort:true,filter:true,totals:true,floorProgress:true,viewer:true,volumeCatalogModes:true,volumeShortList:true,volumeAdminActions:true,volumeReadonlyModeSwitch:true,volumeReorder:true,writes:0});await ctx.close();
 }
 writeFileSync(out+'/operational-stt-report.json',JSON.stringify({status:'PASS',checks:report},null,2));console.log('PASS actual volume detail and floor progress STT, PC/mobile light/dark, sort/filter/totals, zero writes');
}finally{await browser?.close();server.kill('SIGTERM');}
