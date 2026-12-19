import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const portable=process.env.CHROMIUM_MODULE ? (await import(process.env.CHROMIUM_MODULE)).default : null;
const origin='http://127.0.0.1:4216';
const url=origin+'/scripts/fixtures/floor-child-quantities/index.html';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4216','--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let browser;
try {
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,200))}
 assert(ready,'Synthetic browser fixture did not start');
 for(const viewport of [{width:1280,height:800},{width:393,height:852}]){
   browser=await chromium.launch(portable?{executablePath:await portable.executablePath(),args:[...portable.args,'--no-proxy-server']}:{executablePath:process.env.CHROMIUM_PATH});
   const ctx=await browser.newContext({ viewport,locale:'vi-VN',serviceWorkers:'block',isMobile:viewport.width<500,hasTouch:viewport.width<500 });
   await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
   const card=p.locator('[data-hnl-active-floor-category-card="Trần chính"]');await card.waitFor({timeout:60000});
   const summary=card.locator('[data-hnl-child-quantity-summary]');
   assert.equal(await summary.getAttribute('open'),null,'Details default collapsed');
   await summary.locator('summary').click();const items=await summary.locator('li').allTextContents();
   assert(items.some(x=>x.includes('Lắp khung')&&x.includes('5 m²')));
   assert(items.some(x=>x.includes('Lắp khung')&&x.includes('4 Bộ')));
   assert(items.some(x=>x.includes('Lắp khung')&&x.includes('2 Hộp mẫu')));
   assert(!items.some(x=>x.includes('999')||x.includes('11 m')));
   const wall=p.locator('[data-hnl-active-floor-category-card="Vách chính"]');await wall.locator('summary').click();
   assert.match(await wall.innerText(),/11 m/);
   const room=p.locator('[data-hnl-active-floor-room-card="A"]');await room.getByRole('button',{name:/^Sửa Căn \/ Phòng/}).click();
   const row=p.locator('[data-hnl-room-subitem-card="S"]');const input=row.getByLabel('Tên hạng mục con',{exact:true});await input.waitFor();
   const namePicker=row.getByRole('combobox',{name:'Gợi ý tên hạng mục con',exact:true});
   assert(await namePicker.isVisible(),'Mobile/PC must expose an explicit dropdown');
   assert.equal(await namePicker.locator('option[value="Bắn tấm"]').count(),1);
   assert.equal(await input.inputValue(),'Lắp khung');
   const unit=row.locator('select[data-hnl-sub-count-unit]');
   const mainQuantity=p.getByLabel('Khối lượng hạng mục chính Trần chính',{exact:true});
   const childQuantity=row.locator('[data-hnl-quantity-input-wrap] input');
   const originalMainQuantity=await mainQuantity.inputValue();
   const originalChildQuantity=await childQuantity.inputValue();
   assert(originalChildQuantity.trim(),'Fixture must show a stored child quantity');
   await namePicker.click();
   await namePicker.selectOption('Bắn tấm');
   assert.equal(await input.inputValue(),'Bắn tấm');
   assert.equal(await unit.inputValue(),'m²','Selecting a suggested name must not select another unit');
   assert.equal(await childQuantity.inputValue(),originalChildQuantity);
   await input.fill('Lắp khung');
   assert.equal(await unit.locator('option[value="Hộp mẫu"]').count(),1);
   p.once('dialog',dialog=>dialog.dismiss());await unit.selectOption('Hộp mẫu');assert.equal(await unit.inputValue(),'m²','Cancel preserves original unit');
   p.once('dialog',dialog=>dialog.accept());await unit.selectOption('Hộp mẫu');assert.equal(await unit.inputValue(),'__custom__','Suggested custom unit applies only after confirmation');
   assert.equal(await unit.locator('option:checked').textContent(),'Hộp mẫu (đã lưu)');
   assert.equal(await mainQuantity.inputValue(),originalMainQuantity);
   assert.match(await unit.locator('option[value="__main__"]').textContent(),/m²/,'Main unit must remain unchanged');
   assert.equal(await childQuantity.inputValue(),originalChildQuantity,'Suggested unit must not convert quantity');
   await input.fill('Tên mới nhập tay');assert.equal(await input.inputValue(),'Tên mới nhập tay');
   assert.equal(await p.locator('body').getAttribute('data-fixture-unexpected-write'),null);
   assert.deepEqual(errors,[]);
   console.log('PASS floor child quantities UI at '+viewport.width+'px');
   await browser.close();browser=undefined;
 }
} finally {await browser?.close();server.kill();}
