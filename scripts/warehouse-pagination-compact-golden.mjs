import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';import net from 'node:net';import {spawn} from 'node:child_process';import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let log='';for(const s of [server.stdout,server.stderr])s.on('data',d=>log+=String(d));
let browser;const results=[];fs.mkdirSync('runtime-evidence/warehouse-pagination',{recursive:true});
const url=origin+'/scripts/fixtures/warehouse-catalog/pagination.html';
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}
 assert(ready,'Vite not ready '+log.slice(-1500));browser=await chromium.launch({headless:true});
 for(const width of [320,360,393,1280]) for(const dark of [false,true]){
  const context=await browser.newContext({viewport:{width,height:852},locale:'vi-VN',isMobile:width<500,hasTouch:width<500});
  const blocked=[],errors=[];await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===origin||u.protocol==='data:'||u.protocol==='blob:')return route.continue();blocked.push(u.origin);return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url,{waitUntil:'domcontentloaded'});if(dark)await page.evaluate(()=>document.documentElement.dataset.hnlTheme='dark');await assertDarkTheme(page,dark);
  const top=page.locator('[data-hnl-warehouse-pagination="top"]'),bottom=page.locator('[data-hnl-warehouse-pagination="bottom"]'),cards=page.locator('[data-hnl-warehouse-voucher-id]'),size=top.getByRole('combobox');
  await top.waitFor({state:'visible',timeout:60000});assert.equal(await cards.count(),30);assert.match(await top.innerText(),/1–30 \/ 59 phiếu/);
  assert.equal(await top.getByRole('button').count(),4,'original top navigation retained');
  assert.equal(await bottom.getByRole('button').count(),4,'original bottom navigation retained');
  if(dark){await assertDarkReadable(top.locator('button:not(:disabled),select'),'pagination top');await assertDarkReadable(bottom.locator('button:not(:disabled)'),'pagination bottom');}
  const measure=async nav=>nav.locator('[data-hnl-warehouse-pagination-controls]').evaluate(el=>{const box=el.getBoundingClientRect(),rects=[...el.children].map(c=>c.getBoundingClientRect());return {centers:rects.map(r=>r.y+r.height/2),inside:rects.every(r=>r.left>=box.left-1&&r.right<=box.right+1),gaps:rects.slice(1).map((r,i)=>r.left-rects[i].right),buttonWidths:[...el.querySelectorAll('button')].map(c=>c.getBoundingClientRect().width),buttonHeights:[...el.querySelectorAll('button')].map(c=>c.getBoundingClientRect().height),fontSizes:[...el.querySelectorAll('button')].map(c=>parseFloat(getComputedStyle(c).fontSize)),width:el.clientWidth,scrollWidth:el.scrollWidth};});
  const topGeometry=await measure(top),geometry=await measure(bottom);
  for(const g of [topGeometry,geometry]){assert(g.buttonHeights.every(h=>h>=36)&&g.fontSizes.every(f=>f>=12),'original controls too small');}
  assert.deepEqual(topGeometry.gaps,geometry.gaps,'top/bottom button spacing differs at '+width);
  assert.deepEqual(topGeometry.buttonWidths,geometry.buttonWidths,'top/bottom button width differs at '+width);
  assert(topGeometry.gaps.every(g=>g>=5.5),'navigation controls too close at '+width);
  assert(geometry.inside,'bottom controls clipped');
  if(width>=360)assert(topGeometry.inside,'top controls clipped at '+width+' '+JSON.stringify(topGeometry));
  else if(!topGeometry.inside){const reached=await top.locator('[data-hnl-warehouse-pagination-controls]').evaluate(el=>{el.scrollLeft=el.scrollWidth;return el.lastElementChild.getBoundingClientRect().right<=el.getBoundingClientRect().right+1});assert(reached,'last control unreachable');}
  for(const g of [topGeometry,geometry])assert(Math.max(...g.centers)-Math.min(...g.centers)<=2,'navigation buttons wrap at '+width);
  assert.match(await top.innerText(),width<640?/Phiếu\/Tr\b/:/Phiếu\/trang/);
  assert.deepEqual(await top.getByRole('button').allInnerTexts(),['Đầu','Trước','Sau','Cuối']);
  assert.deepEqual(await bottom.getByRole('button').allInnerTexts(),['Đầu','Trước','Sau','Cuối']);
  // The global focus outline is 2px outside by default. An overflow-x row clips it.
  await page.keyboard.press('Tab');await size.focus();
  const focus=await size.evaluate(el=>{const c=getComputedStyle(el),rect=el.getBoundingClientRect();const width=parseFloat(c.outlineWidth),offset=parseFloat(c.outlineOffset),extent=Math.max(0,width+offset);let unclipped=rect.left>=extent-1&&rect.right+extent<=document.documentElement.clientWidth+1;for(let p=el.parentElement;p;p=p.parentElement){const s=getComputedStyle(p),b=p.getBoundingClientRect();if(/hidden|clip|auto|scroll/.test(s.overflowX))unclipped=unclipped&&rect.left-extent>=b.left-1&&rect.right+extent<=b.right+1;}return {visible:el.matches(':focus-visible'),offset,width,style:c.outlineStyle,color:c.outlineColor,unclipped};});
  assert(focus.visible&&focus.width>=2&&focus.style==='solid','select focus indicator missing '+JSON.stringify(focus));
  if(width<640)assert(focus.unclipped,'mobile focus outline clipped '+JSON.stringify(focus));
  else assert(focus.offset>=0,'desktop focus style changed');
  await top.screenshot({path:'runtime-evidence/warehouse-pagination/focus-'+width+(dark?'-dark':'')+'.png'});
  await size.blur().catch(()=>{});
  await top.getByRole('button',{name:'Sau',exact:true}).click();assert.equal(await cards.count(),29);
  await bottom.getByRole('button',{name:'Trước',exact:true}).click();assert.equal(await cards.count(),30);
  assert.equal(await bottom.count(),1);assert.equal(await bottom.getByRole('combobox').count(),0);
  const all=page.locator('[data-hnl-warehouse-select-filtered]');assert.equal((await all.innerText()).trim(),'Chọn cả 59 phiếu');await top.screenshot({path:'runtime-evidence/warehouse-pagination/top-'+width+(dark?'-dark':'')+'.png'});await bottom.screenshot({path:'runtime-evidence/warehouse-pagination/bottom-'+width+(dark?'-dark':'')+'.png'});
  await page.getByText('Chọn tất cả trên trang (30)',{exact:true}).click();assert.equal(await page.getByRole('button',{name:'Xóa đã chọn (30)'}).count(),1);
  await bottom.getByRole('button',{name:'Sau',exact:true}).click();assert.equal(await cards.count(),29);assert.match(await top.innerText(),/31–59 \/ 59 phiếu/);
  await all.click();assert.equal(await page.getByRole('button',{name:'Xóa đã chọn (59)'}).count(),1);
  await page.getByRole('button',{name:'Bỏ chọn',exact:true}).click();assert.equal(await page.getByRole('button',{name:/Xóa đã chọn/}).count(),0);
  await size.selectOption('50');assert.equal(await cards.count(),50);await bottom.getByRole('button',{name:'Cuối',exact:true}).click();assert.equal(await cards.count(),9);
  await size.selectOption('100');assert.equal(await cards.count(),59);assert.equal(await bottom.count(),0);
  await size.selectOption('30');const search=page.locator('[data-hnl-warehouse-voucher-search] input');await search.fill('Tấm nhóm A');
  await page.waitForFunction(()=>document.querySelectorAll('[data-hnl-warehouse-voucher-id]').length===19);assert.match(await top.innerText(),/1–19 \/ 19 phiếu/);assert.equal(await bottom.count(),0);assert.equal(await all.count(),0);
  const accentedIds=await cards.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-hnl-warehouse-voucher-id')));
  for(const query of ['tam nhom A','TAM NHOM A','A nhom tam','  tam   nhom A  ']){
   await search.fill(query);
   assert.deepEqual(await cards.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-hnl-warehouse-voucher-id'))),accentedIds,'Accent/token search differs at '+width+' query='+query);
   assert.match(await top.innerText(),/1–19 \/ 19 phiếu/);
  }
  await search.fill('khong-co-vat-tu-zzzz');assert.equal(await cards.count(),0);
  await search.fill('PAGE-0059');await page.waitForFunction(()=>document.querySelectorAll('[data-hnl-warehouse-voucher-id]').length===1);
  assert.equal(await cards.first().getAttribute('data-hnl-warehouse-voucher-id'),'PAGE-0059');
  await search.fill('');
  const view=page.getByLabel('Kiểu hiển thị nhật ký kho',{exact:true});
  if(width<1024)assert(await view.evaluate(el=>{
    const bar=el.closest('[data-hnl-quick-view-bar]');return Math.abs(bar.getBoundingClientRect().width-bar.parentElement.clientWidth)<=2&&el.getBoundingClientRect().width>bar.clientWidth*.6;
  }),'Mobile journal view selector must fill its row');
  // Compare actual rendered typography with the visible QuickSort controls.
  const viewToolbar=page.locator('[data-hnl-quick-view-sort-toolbar]').filter({has:view});
  const typography=await viewToolbar.evaluate(root=>{
    const visible=el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
    const read=el=>{if(!el)throw Error('Missing typography target');const s=getComputedStyle(el);return {fontSize:s.fontSize,fontWeight:s.fontWeight};};
    const sort=root.querySelector('[data-hnl-quick-view-sort-controls]');
    const sortLabel=[...sort.querySelectorAll('span')].find(el=>visible(el)&&/^Sắp xếp(?: nhanh)?:$/.test(el.textContent.trim()));
    const sortControl=[...sort.querySelectorAll('select,button[title^="Sắp xếp theo"]')].find(visible);
    return {label:read(root.querySelector('[data-hnl-quick-view-label]')),select:read(root.querySelector('[data-hnl-quick-view-bar] select')),sortLabel:read(sortLabel),sortControl:read(sortControl)};
  });
  assert.equal(typography.label.fontSize,'11px');assert.equal(typography.select.fontSize,'11px');
  assert.deepEqual(typography.label,typography.sortLabel,'View label must match QuickSort typography');
  // PR664 intentionally standardized the shared view select to 11px/600
  // without changing QuickSort. Verify both controls against their contracts.
  assert.deepEqual(typography.select,{fontSize:'11px',fontWeight:'600'},'View selection must match shared QuickView typography');
  assert.deepEqual(typography.sortControl,{fontSize:'11px',fontWeight:'700'},'QuickSort control typography must stay unchanged');
  if(width>=1024){
    // Stress the real journal entry point with the same inheritance path as
    // broader desktop form-label rules; the parent grows, not the caption.
    const style=await page.addStyleTag({content:'html [data-hnl-workspace-module] [data-hnl-quick-view-bar] > label { font-size:16px !important; font-weight:900 !important; }'});
    const inherited=await viewToolbar.locator('[data-hnl-quick-view-label="true"]').evaluate(el=>{
      const caption=getComputedStyle(el),parent=getComputedStyle(el.parentElement);
      const control=getComputedStyle(el.parentElement.querySelector('select'));
      return [caption.fontSize,caption.fontWeight,parent.fontSize,parent.fontWeight,control.fontSize,control.fontWeight];
    });
    assert.deepEqual(inherited,['11px','700','16px','900','11px','600'],'PC Hiển thị caption must not inherit enlarged label styles');
    const scope=await viewToolbar.locator('[data-hnl-quick-view-bar="true"]').evaluate(el=>{
      const values=[];
      for(const module of ['volume','floorplan']){
        const wrap=document.createElement('div');
        wrap.dataset.hnlWorkspaceModule=module;
        wrap.append(el.cloneNode(true));
        document.body.append(wrap);
        const caption=getComputedStyle(wrap.querySelector('[data-hnl-quick-view-label]'));
        values.push([caption.fontSize,caption.fontWeight]);
        wrap.remove();
      }
      return values;
    });
    assert.deepEqual(scope,[['11px','700'],['16px','900']],'PC typography must cover volume markup only where intended');
    await style.evaluate(el=>el.remove());
  }
  const table=page.getByRole('table',{name:'Bảng chi tiết nhật ký nhập xuất kho',exact:true});
  const rows=page.locator('[data-hnl-warehouse-journal-detail-row]');
  assert.equal(await view.inputValue(),'list');assert.equal(await table.count(),0);
  await top.getByRole('button',{name:'Sau',exact:true}).click();
  const idsBefore=await cards.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-warehouse-voucher-id')));
  await page.getByText('Chọn tất cả trên trang (29)',{exact:true}).click();
  await view.selectOption('details');
  assert.equal(await table.count(),1);assert.equal(await rows.count(),29);assert.equal(await table.locator('thead th').count(),11);
  const scroll=page.getByRole('region',{name:'Cuộn bảng chi tiết nhật ký kho'});assert.equal(await scroll.evaluate(el=>el.tabIndex),0);assert(await scroll.evaluate(el=>el.clientWidth<=el.parentElement.clientWidth+1&&getComputedStyle(el).overflowX==='auto'));
  assert.deepEqual(await cards.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-warehouse-voucher-id'))),idsBefore);
  assert.equal((await rows.first().locator('td').nth(1).innerText()).trim(),'31');assert.equal((await rows.last().locator('td').nth(1).innerText()).trim(),'59');
  assert.equal(await page.getByRole('button',{name:'Xóa đã chọn (29)'}).count(),1);
  assert.equal(await rows.first().getByRole('checkbox').isChecked(),true);
  assert.match(await top.innerText(),/31–59 \/ 59 phiếu/);
  const longCode=cards.filter({hasText:'PAGE-0031-LONG-VOUCHER'});
  assert.equal(await longCode.count(),1);
  const codeCell=rows.filter({has:longCode}).locator('[data-hnl-warehouse-voucher-code-cell]');
  const codeWidth=await codeCell.evaluate(el=>el.getBoundingClientRect().width);
  assert(codeWidth<=110,'Compact ID column '+codeWidth);
  await longCode.click();
  assert.match(await longCode.innerText(),/1234567890ABCDEF0123456789/);
  assert(await codeCell.evaluate(el=>el.getBoundingClientRect().width)<=110,'Expanded long ID must not widen column');
  assert.equal(await codeCell.getByTitle('Sao chép đầy đủ mã phiếu').count(),1);
  await longCode.click();
  await cards.first().click();assert.equal(await cards.first().getAttribute('aria-expanded'),'true');
  await view.selectOption('list');assert.equal(await table.count(),0);assert.equal(await cards.first().getAttribute('aria-expanded'),'true');
  assert.deepEqual(await cards.evaluateAll(els=>els.map(el=>el.getAttribute('data-hnl-warehouse-voucher-id'))),idsBefore);
  await view.selectOption('details');assert.equal(await cards.first().getAttribute('aria-expanded'),'true');
  await page.getByRole('button',{name:'Bỏ chọn',exact:true}).click();
  const tableFit=await table.evaluate(el=>{const wrapper=el.parentElement;return {overflow:getComputedStyle(wrapper).overflowX,inside:wrapper.getBoundingClientRect().right<=document.documentElement.clientWidth+2,scrollWidth:wrapper.scrollWidth,clientWidth:wrapper.clientWidth};});
  assert.equal(tableFit.overflow,'auto');assert(tableFit.inside,'table scroll wrapper must fit viewport');
  if(width<500)assert(tableFit.scrollWidth>tableFit.clientWidth,'mobile detail table must scroll horizontally');
  await page.screenshot({path:'runtime-evidence/warehouse-pagination/detail-'+width+(dark?'-dark':'')+'.png',fullPage:true});
  await search.fill('PAGE-0059');assert.equal(await view.count(),1);assert.equal(await rows.count(),1);assert.equal(await cards.first().getAttribute('data-hnl-warehouse-voucher-id'),'PAGE-0059');
  assert.equal(await viewToolbar.locator('[data-hnl-quick-view-sort-controls]').count(),0,'Short result still hides quick sort');
  await view.selectOption('list');assert.equal(await table.count(),0);assert.equal(await cards.first().getAttribute('data-hnl-warehouse-voucher-id'),'PAGE-0059');
  await view.selectOption('details');assert.equal(await rows.count(),1);assert.equal((await rows.first().locator('td').nth(1).innerText()).trim(),'1');
  await search.fill('khong-co-vat-tu-zzzz');assert.equal(await view.count(),0);assert.equal(await rows.count(),0);
  await search.fill('');await view.waitFor();assert.equal(await view.inputValue(),'details');
  await page.reload({waitUntil:'domcontentloaded'});if(dark)await page.evaluate(()=>document.documentElement.dataset.hnlTheme='dark');await view.waitFor({timeout:60000});
  assert.equal(await view.inputValue(),'details');assert.equal(await rows.count(),30);
  await page.locator('[data-page-viewer]').click();assert.equal(await all.count(),0);assert.equal(await page.getByRole('button',{name:/^Xóa phiếu/}).count(),0);assert.equal(await rows.locator('input[type=checkbox]').count(),0);
  assert.equal(await page.locator('body').getAttribute('data-unexpected-write'),null);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  results.push({width,dark,focus,topGeometry,geometry,paging:'PASS',selection:'PASS',search:'PASS',typography,detailTable:'PASS',stableSelectionAndPage:'PASS',localPreference:'PASS',viewer:'PASS',businessWrites:0});await context.close();
 }
 console.log('WAREHOUSE COMPACT PAGINATION GOLDEN PASS '+JSON.stringify(results));
}finally{fs.writeFileSync('runtime-evidence/warehouse-pagination/results.json',JSON.stringify({head:process.env.GITHUB_SHA||'',results},null,2));await browser?.close();server.kill();}
