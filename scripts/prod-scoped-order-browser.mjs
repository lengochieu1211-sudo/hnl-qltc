import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';import net from 'node:net';import {spawn} from 'node:child_process';import {chromium} from 'playwright';
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const url=`http://127.0.0.1:${port}/scripts/fixtures/prod-scoped-order/index.html`;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe'],env:{...process.env,VITE_APP_ENV:'DEV',VITE_RUNTIME_BACKEND:'firebase-only',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:'demo-hnl-qltc-dev'}});
let log='';for(const stream of [server.stdout,server.stderr])stream.on('data',d=>log+=String(d));
const checks=[],errors=[];fs.mkdirSync('runtime-evidence',{recursive:true});let browser;
try{
let running=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){running=true;break;}}catch{}if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,250));}assert(running,'Vite failed: '+log.slice(-2000));
browser=await chromium.launch({headless:true});
// Browse-only by default. Explicit save is the only operation that changes a draft.
for(const size of [{width:1280,height:800},{width:393,height:852}]){
 const ctx=await browser.newContext({viewport:size,locale:'vi-VN',hasTouch:size.width<500});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push('order-pencil-'+size.width+': '+e.message));
 await page.goto(url,{waitUntil:'domcontentloaded'});
 const order=page.locator('[data-hnl-settings-sheet="warehouse-order"]');
 const commits=page.locator('[data-hnl-fixture-order-commits]');
 const amount=order.getByRole('textbox',{name:'Số lượng đặt Tấm thạch cao',exact:true});
 const pencil=order.getByRole('button',{name:'Sửa Số lượng đặt Tấm thạch cao',exact:true});
 assert.equal(await amount.count(),0,'no editable order input before pencil');
 await order.locator('[data-hnl-order-number-value="quantity"]').first().click();
 assert.equal(await commits.innerText(),'0','clicking the readonly quantity must not write');
 const orderTable=order.locator('[data-hnl-warehouse-order-table]');
 const dimensions=async(field)=>orderTable.locator('tbody tr').first().evaluate((row,key)=>{
  const editor=row.querySelector('[data-hnl-order-number-field="'+key+'"]');
  const cell=editor.closest('td');
  return [row,cell,editor,row.closest('table')].flatMap(el=>[el.offsetWidth,el.offsetHeight]);
 },field);
 const checkGeometry=async(field,editButton)=>{
  const before=await dimensions(field);
  await editButton.click();
  assert.deepEqual(await dimensions(field),before,'opening '+field+' must not resize the row, cell, editor, or table');
  const controls=orderTable.locator('tbody tr').first().locator('[data-hnl-order-number-field="'+field+'"]');
  const expected=size.width>=768?32:40;
  const sizes=await controls.locator('button').evaluateAll(buttons=>buttons.map(b=>[b.offsetWidth,b.offsetHeight,b.querySelector('svg').getBoundingClientRect().width,b.querySelector('svg').getBoundingClientRect().height]));
  assert.deepEqual(sizes,[[expected,expected,14,14],[expected,expected,14,14]],'Save and Cancel must use compact icons with standard hit areas');
  assert.equal(await controls.locator('input').evaluate(e=>e.offsetHeight),expected,'amount and buttons share one height');
  const tile=await controls.locator('[data-hnl-inline-edit-action]').evaluateAll(els=>els.map(el=>{
   const s=getComputedStyle(el,'::before');
   return [s.width,s.backgroundColor,el.matches(':hover:not(:disabled)')];
  }));
  assert.deepEqual(tile.map(([width,color,hover],i)=>[width,color===(i===0
    ?(hover?'rgb(4, 120, 87)':'rgb(5, 150, 105)')
    :(hover?'rgb(203, 213, 225)':'rgb(226, 232, 240)'))]),[['26px',true],['26px',true]],
    'same visible save and cancel tiles as the rate editor, including hover');
 };
 await checkGeometry('quantity',pencil);
 await amount.fill('7');
 await order.getByPlaceholder('Tìm vật tư, thiết bị…').click();
 assert.equal(await commits.innerText(),'0','blur must not save');
 await order.getByRole('button',{name:'Hủy sửa Số lượng đặt Tấm thạch cao',exact:true}).click();
 assert.equal(await commits.innerText(),'0','Cancel must not save');
 const massPencil=orderTable.locator('tbody tr').first().locator('[data-hnl-order-number-field="kgPerUnit"] > div > button');
 await checkGeometry('kgPerUnit',massPencil);
 await orderTable.locator('tbody tr').first().locator('[data-hnl-order-number-field="kgPerUnit"] input').press('Escape');
 assert.equal(await commits.innerText(),'0','checking the per-unit field must not save');
 await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','comma_dot');window.dispatchEvent(new Event('app_settings_changed'));});
 await pencil.click();await amount.fill('1234*2');
 await order.getByRole('button',{name:'Lưu Số lượng đặt Tấm thạch cao',exact:true}).click();
 assert.equal(await commits.innerText(),'1','explicit Save writes once');
 const display=order.locator('[data-hnl-order-number-value="quantity"]').first();
 assert.equal((await display.innerText()).trim(),'2,468');
 await page.evaluate(()=>{localStorage.setItem('app_number_format_preset','dot_comma');window.dispatchEvent(new Event('app_settings_changed'));});
 await page.waitForFunction(()=>document.querySelector('[data-hnl-order-number-value="quantity"]')?.textContent?.trim()==='2.468');
 assert.equal(await commits.innerText(),'1','changing format must not write');
 await order.getByRole('button',{name:'Thiết bị',exact:true}).click();
 await order.getByRole('button',{name:'Sửa Số lượng đặt Máy bắn vít',exact:true}).click();
 const equipment=order.getByRole('textbox',{name:'Số lượng đặt Máy bắn vít',exact:true});
 await equipment.fill('abc');
 await order.getByRole('button',{name:'Lưu Số lượng đặt Máy bắn vít',exact:true}).click();
 await order.getByText('Số/công thức không hợp lệ',{exact:true}).waitFor();
 assert.equal(await commits.innerText(),'1','invalid input cannot write');
 await equipment.press('Escape');
 assert.equal(await equipment.count(),0,'Escape relocks the field without closing sheet');
 assert.equal(await order.isVisible(),true,'Escape should not close order sheet');
 assert.equal(await commits.innerText(),'1','Escape must not write');
 checks.push({viewport:size.width,flow:'order-pencil-readonly-cancel-explicit-save',result:'PASS'});
 await ctx.close();
}

assert.deepEqual(errors,[]);console.log('PROD scoped order pencil PC/mobile PASS',checks);
}finally{await browser?.close();server.kill();}
