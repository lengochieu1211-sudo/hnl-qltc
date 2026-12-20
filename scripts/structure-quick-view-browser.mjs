import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port,url=origin+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=structure-view',out='runtime-evidence/structure-quick-view';
mkdirSync(out,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser;const report=[];
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch();
 const orderChecks=[];
 for(const width of [1366,393]){
  const ctx=await browser.newContext({viewport:{width,height:852},locale:'vi-VN'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await ctx.addInitScript(()=>localStorage.setItem('construction_selected_view_mode_fixture-room-defect-view-no-cloud','all'));
  const page=await ctx.newPage();
  const manualUrl=origin+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=room-defect-view&manual-order=1';
  await page.goto(manualUrl);
  const view=page.getByLabel('Kiểu hiển thị Căn / Phòng',{exact:true});
  const rows=page.locator('[data-hnl-active-floor-room-card]');
  const ids=()=>rows.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-active-floor-room-card')));
  await view.waitFor();const before=await ids();
  assert.equal(before.length,6);
  await rows.first().getByRole('button',{name:'Di chuyển xuống',exact:true}).click();
  const expected=[before[1],before[0],...before.slice(2)];
  assert.deepEqual(await ids(),expected,'Manual move uses persisted rank after document-ID snapshot');
  await page.reload();await view.waitFor();assert.deepEqual(await ids(),expected,'Manual order survives reload of snapshot');
  await view.selectOption('details');assert.deepEqual(await ids(),expected);
  await rows.first().getByRole('button',{name:'Di chuyển xuống',exact:true}).click();
  assert.deepEqual(await ids(),before,'Details move uses same canonical rank');
  await page.reload();await view.waitFor();assert.deepEqual(await ids(),before);
  await page.goto(manualUrl+'&role=VIEWER');await view.waitFor();
  assert.equal(await rows.first().getByRole('button',{name:'Di chuyển xuống',exact:true}).count(),0);
  const defectUrl=origin+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=room-defect-view&defect-manual-order=1';
  await page.goto(defectUrl);
  const defectView=page.getByLabel('Kiểu hiển thị Defect',{exact:true});
  const defectManual=page.getByRole('checkbox',{name:'Thứ tự thủ công',exact:true});
  const defectRows=page.locator('[data-hnl-defect-list-card]');
  const defectIds=()=>defectRows.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-defect-list-card')));
  const filter=page.getByTitle('Lọc Defect theo trạng thái',{exact:true});
  await defectView.waitFor();
  assert.equal(await defectManual.isChecked(),false);
  await defectManual.check();
  const full=await defectIds();
  assert.deepEqual(full,['VD0','VD2','VD4','VD1','VD3','VD5']);
  await filter.selectOption('Mới phát hiện');
  const visible=await defectIds();
  assert.deepEqual(visible,['VD0','VD4','VD1','VD3','VD5']);
  await defectRows.first().getByRole('button',{name:'Di chuyển xuống',exact:true}).click();
  assert.deepEqual(await defectIds(),['VD4','VD0','VD1','VD3','VD5']);
  assert.equal(await page.getByLabel('Đóng chi tiết Defect').count(),0);
  await filter.selectOption('all');
  const moved=['VD4','VD2','VD0','VD1','VD3','VD5'];
  assert.deepEqual(await defectIds(),moved,'hidden VD2 position preserved in all statuses');
  await page.reload();await defectView.waitFor();
  assert.equal(await defectManual.isChecked(),true);
  assert.deepEqual(await defectIds(),moved,'Defect rank survives reordered document snapshot and reload');
  await defectView.selectOption('details');
  await filter.selectOption('Mới phát hiện');
  await defectRows.nth(1).getByRole('button',{name:'Di chuyển lên',exact:true}).click();
  await filter.selectOption('all');
  assert.deepEqual(await defectIds(),full,'Details uses the same floor rank');
  await page.goto(defectUrl+'&role=VIEWER');await defectView.waitFor();
  assert.deepEqual(await defectIds(),full);
  assert.equal(await defectRows.getByRole('button',{name:'Di chuyển xuống',exact:true}).count(),0);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  await ctx.close();orderChecks.push({width,move:true,reload:true,details:true,viewer:true,syntheticCloudSnapshot:true,defectOrder:true,hiddenSlot:true});
 }
 writeFileSync(out+'/manual-order-report.json',JSON.stringify({status:'PASS',checks:orderChecks},null,2));
 console.log('PASS room manual order controls PC/mobile, synthetic Cloud document-ID snapshot and reload');
 if(process.env.HNL_MANUAL_ORDER_ONLY==='1') process.exitCode=0;
 else {
 for(const [width,height,dark] of [[1366,768,false],[393,852,false],[1366,768,true],[393,852,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const open=async()=>{await page.locator('[data-hnl-pc-v35-trigger="manage-structure"]').click();await page.locator('[data-hnl-structure-manager]').waitFor();};
  const profile=width+(dark?'-dark':'-light');
  await page.goto(url+'&dark='+(dark?'1':'0'));await open();await assertDarkTheme(page,dark);
  const modal=page.locator('[data-hnl-structure-manager]'),groups=modal.locator('[data-hnl-structure-group-card]'),floors=modal.locator('[data-hnl-managed-floor-card]');
  const groupView=modal.getByLabel('Kiểu hiển thị Khu/Khối'),floorView=modal.getByLabel('Kiểu hiển thị tầng');
  const baseline=await page.locator('body').getAttribute('data-fixture-structure');
  assert(baseline);assert.equal(await groups.count(),6);assert.equal(await floors.count(),7);
  assert.equal(await groupView.count(),0);assert.equal(await floorView.count(),0);
  assert.equal(await modal.locator('[data-hnl-structure-group-view]').getAttribute('data-hnl-structure-group-view'),'fixed');
  assert.equal(await modal.locator('[data-hnl-managed-floor-view]').getAttribute('data-hnl-managed-floor-view'),'fixed');
  await floors.first().getByRole('checkbox').check();
  const ids=async loc=>loc.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-structure-group-card')||el.getAttribute('data-hnl-managed-floor-card')));
  const beforeG=await ids(groups),beforeF=await ids(floors);
  assert.deepEqual(await ids(groups),beforeG);assert.deepEqual(await ids(floors),beforeF);
  assert.equal(await floors.first().getByRole('checkbox').isChecked(),true);
  assert.equal(await floors.first().locator('summary[title="Sửa tên / Nhân bản / Xóa"]').count(),1);
  const fit=await modal.evaluate(el=>Array.from(el.querySelectorAll('[data-hnl-managed-floor-card],[data-hnl-structure-group-card]')).every(row=>row.scrollWidth<=row.clientWidth+2));
  assert(fit,profile+': structure card overflow');
  await page.screenshot({path:out+'/'+profile+'-fixed.png'});
  await modal.getByRole('button',{name:'Thu gọn tất cả',exact:true}).click();assert.equal(await floors.count(),0);
  await modal.getByRole('button',{name:'Mở tất cả',exact:true}).click();assert.deepEqual(await ids(floors),beforeF);
  assert.equal(await floors.first().getByRole('checkbox').isChecked(),true);
  await modal.getByRole('button',{name:'Bỏ chọn',exact:true}).click();
  await groups.first().getByTitle('Sửa tên Khu/Khối').click();await groups.first().getByTitle('Hủy',{exact:true}).click();
  await floors.first().locator('summary').click();await floors.first().getByRole('button',{name:'Đổi tên',exact:true}).click();await floors.first().getByTitle('Hủy',{exact:true}).click();
  assert.equal(await page.locator('body').getAttribute('data-fixture-structure'),baseline);
  await page.evaluate(()=>{localStorage.setItem('hnl:structure-groups:view-mode:v1','medium');localStorage.setItem('hnl:managed-floors:view-mode:v1','list');});
  await page.reload();await open();assert.equal(await groupView.count(),0);assert.equal(await floorView.count(),0);
  await page.goto(url+'&count=5');await open();
  assert.equal(await groupView.count(),0);assert.equal(await floorView.count(),0);
  assert.equal(await modal.locator('[data-hnl-structure-group-view]').getAttribute('data-hnl-structure-group-view'),'fixed');
  assert.equal(await modal.locator('[data-hnl-managed-floor-view]').getAttribute('data-hnl-managed-floor-view'),'fixed');
  await page.goto(url+'&grouped=0');await open();assert.equal(await groupView.count(),0);assert.equal(await floorView.count(),0);assert.equal(await floors.count(),6);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);
  await page.goto(url+'&role=VIEWER');await page.waitForFunction(()=>!!document.body.dataset.fixtureStructure,{},{timeout:20000});
  await page.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().waitFor({state:'visible',timeout:20000});
  assert.equal(await page.locator('[data-hnl-pc-v35-trigger="manage-structure"]').count(),0);
  assert.deepEqual(errors,[]);report.push({width,height,dark,fixedStructureViews:true,stableIdsAndSelection:true,legacyPreferencesIgnored:true,collapse:true,renameCancel:true,ungrouped:true,viewerDenied:true,businessWrites:0});await ctx.close();
 }
 // Real operational room/defect lists, independent presentation preferences.
 for(const [width,height,dark] of [[1366,768,false],[393,852,false],[1366,768,true],[393,852,true]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'vi-VN'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  // Operational map defaults to Highlight; test both lists in existing combined mode.
  await ctx.addInitScript(()=>localStorage.setItem('construction_selected_view_mode_fixture-room-defect-view-no-cloud','all'));
  const viewUrl=origin+'/scripts/fixtures/room-unit-layout-dev/index.html?mode=room-defect-view&dark='+(dark?'1':'0');
  const profile=width+(dark?'-dark':'-light');
  await page.clock.setFixedTime(new Date('2026-12-16T16:59:00Z'));
  await page.goto(viewUrl);await assertDarkTheme(page,dark);
  const rooms=page.locator('[data-hnl-active-floor-room-card]'),defects=page.locator('[data-hnl-defect-list-card]');
  const roomView=page.getByLabel('Kiểu hiển thị Căn / Phòng',{exact:true}),defectView=page.getByLabel('Kiểu hiển thị Defect',{exact:true});
  await roomView.waitFor({timeout:20000});await defectView.waitFor({timeout:20000});
  for(const control of [roomView,defectView]){
    const typography=await control.evaluate(el=>({size:getComputedStyle(el).fontSize,weight:getComputedStyle(el).fontWeight,options:[...el.options].map(o=>getComputedStyle(o).fontSize)}));
    assert.equal(typography.size,'11px',profile+' compact view dropdown font size');
    assert.equal(typography.weight,'600',profile+' compact view dropdown font weight');
    assert(typography.options.every(size=>size==='11px'),profile+' compact view option typography');
  }
  const viewActions=page.locator('[data-hnl-room-view-actions]');
  const actions=page.locator('[data-hnl-room-expanded-actions]');
  assert.equal(await actions.count(),1);
  if(width>=1024){
    const row=await viewActions.evaluate(el=>{
      const a=el.querySelector('[data-hnl-quick-view-bar]').getBoundingClientRect();
      const b=el.querySelector('[data-hnl-room-expanded-actions]').getBoundingClientRect();
      return {delta:Math.abs((a.y+a.height/2)-(b.y+b.height/2)),width:el.clientWidth};
    });
    assert(row.delta<3,'PC view and expand actions not aligned: '+JSON.stringify(row));
  }
  if(width<1024)for(const control of [roomView,defectView])assert(await control.evaluate(el=>{
    const bar=el.closest('[data-hnl-quick-view-bar]');return Math.abs(bar.getBoundingClientRect().width-bar.parentElement.clientWidth)<=2&&el.getBoundingClientRect().width>bar.clientWidth*.6;
  }),'Mobile view selector must fill its row');
  await actions.getByRole('button',{name:'Mở rộng tất cả',exact:true}).click();
  const quantities=page.locator('[data-hnl-room-subitem-quantity]');
  assert.equal(await quantities.count(),12);
  assert.equal(await quantities.filter({hasText:'KL: 20 bộ'}).count(),6);
  assert.equal(await quantities.filter({hasText:'KL: 0 cái'}).count(),6);
  assert(await quantities.evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+2&&el.getBoundingClientRect().width>0)));
  await page.screenshot({path:out+'/room-expanded-'+profile+'.png',fullPage:true});
  await actions.getByRole('button',{name:'Thu gọn tất cả',exact:true}).click();
  assert.equal(await quantities.count(),0);

  assert.equal(await roomView.inputValue(),'list');assert.equal(await defectView.inputValue(),'list');
  assert.equal(await rooms.count(),6);assert.equal(await defects.count(),6);
  const baseline=await page.locator('body').getAttribute('data-fixture-room-defect');assert(baseline);
  const ids=async(loc,attr)=>loc.evaluateAll((els,attr)=>els.map(el=>el.getAttribute(attr)),attr);
  const roomIds=await ids(rooms,'data-hnl-active-floor-room-card'),defectIds=await ids(defects,'data-hnl-defect-list-card');
  await rooms.first().getByRole('checkbox').check();await defects.first().getByRole('checkbox').check();
  const roomExpand=rooms.first().locator('button[aria-expanded]').first();
  const expansion=await roomExpand.getAttribute('aria-expanded');
  const padding=loc=>loc.first().evaluate(async el=>{
    const target=el.tagName==='TR'?el.cells[0]:el;
    // Force style resolution, then wait for finite CSS transitions before sampling.
    getComputedStyle(target).paddingTop;
    await Promise.allSettled(target.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished));
    return parseFloat(getComputedStyle(target).paddingTop);
  });
  await roomView.selectOption('large');await defectView.selectOption('large');
  const roomLarge=await padding(rooms),defectLarge=await padding(defects);
  if(dark)await assertDarkReadable(page.locator('select[aria-label="Kiểu hiển thị Căn / Phòng"],select[aria-label="Kiểu hiển thị Defect"]'),profile+' operational views');
  for(const mode of ['details','list','large']){
    await roomView.selectOption(mode);
    assert.equal(await defectView.inputValue(),'large','room view independent');
    await defectView.selectOption(mode);
    assert.equal(await page.locator('[data-hnl-room-list-view]').getAttribute('data-hnl-room-list-view'),mode);
    assert.equal(await page.locator('[data-hnl-defect-list-view]').getAttribute('data-hnl-defect-list-view'),mode);
    assert.deepEqual(await ids(rooms,'data-hnl-active-floor-room-card'),roomIds);
    assert.deepEqual(await ids(defects,'data-hnl-defect-list-card'),defectIds);
    assert.equal(await rooms.first().getByRole('checkbox').isChecked(),true);
    assert.equal(await defects.first().getByRole('checkbox').isChecked(),true);
    assert.equal(await roomExpand.getAttribute('aria-expanded'),expansion);
    // Table rows are verified by real semantic cells and STT below; density comparison applies to cards.
    if(mode==='list'){
      assert(await padding(rooms)<roomLarge,profile+' compact room card padding');
      const compactDefectPadding=await padding(defects);
      assert(compactDefectPadding<defectLarge,profile+' compact Defect card padding '+compactDefectPadding+' < '+defectLarge);
    }
    assert.equal(await page.locator('[data-hnl-room-view-detail-table]').count(),mode==='details'?6:0);
    assert.equal(await page.locator('[data-hnl-defect-view-detail-table]').count(),mode==='details'?6:0);
    assert.equal(await page.locator('[data-hnl-defect-view-photo-strips]').count(),mode==='large'?6:0);
    assert.equal(await page.locator('[data-hnl-defect-list-created-at]').count(),mode==='details'?0:6);
    assert.equal(await page.locator('[data-hnl-defect-table-created-at]').count(),mode==='details'?6:0);
    for(const id of defectIds){
      const record=page.locator('[data-hnl-defect-list-card="'+id+'"]');
      const today=Number(id.slice(2))%2===0;
      const date=record.locator(mode==='details'?'[data-hnl-defect-table-created-at]':'[data-hnl-defect-list-created-at]');
      assert((await date.innerText()).includes(today?'16/12/2026':'15/08/2026'),'Original creation date retained');
      const label=record.locator('[data-hnl-defect-status-label]');
      assert.equal(await label.count(),1,'One status label per defect');
      assert.equal((await label.innerText()).trim(),today?'Mới phát hiện':'Chưa xử lý',profile+' '+mode+' '+id+': status matches Vietnam creation day');
    }
    const roomTable=page.getByRole('table',{name:'Bảng chi tiết Căn / Phòng',exact:true}),defectTable=page.getByRole('table',{name:'Bảng chi tiết Defect',exact:true});
    assert.equal(await roomTable.count(),mode==='details'?1:0);assert.equal(await defectTable.count(),mode==='details'?1:0);
    if(mode==='details'){
      assert.equal(await roomTable.locator('thead th').count(),7);assert.equal(await defectTable.locator('thead th').count(),9);
      for(const table of [roomTable,defectTable]){const wrapper=table.locator('..');assert.equal(await wrapper.getAttribute('tabindex'),'0');assert(await wrapper.evaluate(el=>el.clientWidth<=el.parentElement.clientWidth+1&&getComputedStyle(el).overflowX==='auto'));}
      assert.equal(await roomTable.locator('tbody tr[data-hnl-active-floor-room-card]').count(),6);
      assert.equal(await defectTable.locator('tbody tr[data-hnl-defect-list-card]').count(),6);
      assert.equal(await roomTable.locator('tbody tr[data-hnl-active-floor-room-card]').first().locator('td').nth(1).innerText(),'1');
      assert.equal(await defectTable.locator('tbody tr[data-hnl-defect-list-card]').last().locator('td').nth(1).innerText(),'6');
    }
    if(mode==='large'){
      for(const attr of ['data-hnl-room-list-view','data-hnl-defect-list-view'])assert.equal(await page.locator('['+attr+']').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width>=1024?2:1);
      assert.equal(await page.locator('[data-hnl-room-card-summary]').count(),6);
    }
    if(mode==='list'){
      for(const attr of ['data-hnl-room-list-view','data-hnl-defect-list-view'])assert.equal(await page.locator('['+attr+']').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
    }
    assert.equal(await page.locator('body').getAttribute('data-fixture-room-defect'),baseline);
    assert.equal(await defects.first().getByRole('button',{name:'Xem chi tiết Defect',exact:true}).count(),0);
    await defects.first().getByRole('checkbox').uncheck();
    assert.equal(await page.getByLabel('Đóng chi tiết Defect').count(),0,'Checkbox must not open details');
    await defects.first().getByRole('checkbox').check();
    await defects.first().getByText(/Lỗi thử/).first().click();
    const firstToday=Number(defectIds[0].slice(2))%2===0;
    assert.equal(await page.getByText('Trạng thái: '+(firstToday?'Mới phát hiện':'Chưa xử lý'),{exact:true}).count(),1);
    await page.getByLabel('Đóng chi tiết Defect').click();
    await defects.first().focus();await page.keyboard.press('Enter');
    await page.getByLabel('Đóng chi tiết Defect').click();
    await page.screenshot({path:out+'/room-defect-'+profile+'-'+mode+'.png',fullPage:true});
    await defectView.selectOption('large');
  }
  await roomView.selectOption('list');await defectView.selectOption('details');
  await page.reload();await roomView.waitFor();assert.equal(await roomView.inputValue(),'list');assert.equal(await defectView.inputValue(),'details');
  await page.goto(viewUrl+'&count=5');await rooms.first().waitFor();
  assert.equal(await rooms.count(),5);assert.equal(await defects.count(),5);assert.equal(await roomView.count(),1);assert.equal(await defectView.count(),1);
  assert.equal(await page.locator('[data-hnl-quick-view-sort-controls]').count(),0,'Short floor keeps view choice, not quick sort');
  await roomView.selectOption('details');await defectView.selectOption('list');
  assert.equal(await page.locator('[data-hnl-room-list-view]').getAttribute('data-hnl-room-list-view'),'details');
  assert.equal(await page.locator('[data-hnl-defect-list-view]').getAttribute('data-hnl-defect-list-view'),'list');
  await roomView.selectOption('list');
  assert.equal(await page.locator('[data-hnl-room-list-view]').getAttribute('data-hnl-room-list-view'),'list');
  // Two real floors: choices persist independently even when the second has one record.
  await page.goto(viewUrl+'&multi=1');await roomView.waitFor();
  await page.locator('[data-hnl-floor-view-switch="F1"]').click();
  await roomView.selectOption('large');await defectView.selectOption('details');
  await page.locator('[data-hnl-floor-view-switch="F2"]').click();
  await roomView.waitFor();await defectView.waitFor();
  assert.equal(await rooms.count(),1);assert.equal(await defects.count(),1);
  assert.equal(await roomView.inputValue(),'list');assert.equal(await defectView.inputValue(),'list');
  await roomView.selectOption('details');await defectView.selectOption('large');
  await page.locator('[data-hnl-floor-view-switch="F1"]').click();
  assert.equal(await roomView.inputValue(),'large');assert.equal(await defectView.inputValue(),'details');
  await page.locator('[data-hnl-floor-view-switch="F2"]').click();
  assert.equal(await roomView.inputValue(),'details');assert.equal(await defectView.inputValue(),'large');
  await page.reload();await roomView.waitFor();
  assert.equal(await roomView.inputValue(),'details');assert.equal(await defectView.inputValue(),'large');
  await page.goto(viewUrl+'&role=VIEWER');await roomView.waitFor();assert.equal(await rooms.first().getByRole('checkbox').count(),0);assert.equal(await defects.first().getByRole('checkbox').count(),0);
  assert.equal(await page.locator('body').getAttribute('data-fixture-unexpected-write'),null);assert.deepEqual(errors,[]);
  report.push({width,height,dark,roomDefectViews:true,independentPreferences:true,stableIdsSelectionExpansion:true,threshold:true,detailAccess:true,viewer:true,businessWrites:0});await ctx.close();
 }
 writeFileSync(out+'/report.json',JSON.stringify({status:'PASS',checks:report},null,2));console.log('PASS actual structure manager PC/mobile, threshold, local views, stable selection, permissions, zero business writes');
 }
}finally{await browser?.close();server.kill('SIGTERM');}
