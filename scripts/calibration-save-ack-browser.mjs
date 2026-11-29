import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import fs from 'node:fs/promises';
const server=await createServer({server:{host:'127.0.0.1',port:4179,strictPort:true}});
await server.listen();
const browser=await chromium.launch({headless:true});
const results=[];
try{
 for(const viewport of [{width:1280,height:800},{width:393,height:780}]){
  const page=await browser.newPage({viewport,hasTouch:viewport.width<500});
  page.on('dialog',d=>d.accept());
  await page.goto('http://127.0.0.1:4179/scripts/fixtures/calibration-save-ack/');
  await page.locator('#launch').click();
  const canvas=page.locator('[data-hnl-floor-metric-calibration-canvas]');
  await canvas.waitFor();
  await page.getByRole('button',{name:'Đóng bảng Đo tỷ lệ'}).click();
  await canvas.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.fixture.calls()),0);
  await page.locator('#launch').click();
  await canvas.waitFor();
  const bounds=await canvas.boundingBox();
  // Right/bottom coordinates avoid the floating calibration panel.
  for(const [x,y] of [[0.75,0.75],[0.9,0.8]])await page.mouse.click(bounds.x+bounds.width*x,bounds.y+bounds.height*y);
  const save=page.getByRole('button',{name:'Xác nhận lưu tỷ lệ'});
  await save.click();
  await page.locator('[data-hnl-calibration-save-state="saving"]').waitFor();
  assert.equal(await save.isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Đóng bảng Đo tỷ lệ'}).isDisabled(),true);
  await page.keyboard.press('Escape');
  assert.equal(await canvas.isVisible(),true);
  assert.equal(await page.evaluate(()=>window.fixture.calls()),1);
  await page.evaluate(()=>window.fixture.reject());
  await page.getByText('Máy chủ chưa xác nhận',{exact:true}).waitFor();
  assert.equal(await canvas.locator('circle').count(),2);assert.equal(await save.isEnabled(),true);
  await save.click();await page.locator('[data-hnl-calibration-save-state="saving"]').waitFor();
  await page.evaluate(()=>window.fixture.unconfirmed());
  await page.locator('[data-hnl-calibration-save-state="unconfirmed"]').waitFor();
  assert.equal(await canvas.isVisible(),true);assert.equal(await save.isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.fixture.calls()),2);
  await fs.mkdir('runtime-evidence/calibration-save-ack',{recursive:true});
  await page.screenshot({path:'runtime-evidence/calibration-save-ack/unconfirmed-'+viewport.width+'.png'});
  await page.getByRole('textbox',{name:'Chiều dài hiệu chuẩn mét'}).fill('6');
  await save.click();await page.locator('[data-hnl-calibration-save-state="saving"]').waitFor();
  await page.evaluate(()=>window.fixture.ack());
  await canvas.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.fixture.calls()),3);
  results.push({viewport:viewport.width,pending:'PASS',reject:'PASS',unconfirmed:'PASS',ack:'PASS'});
  await page.close();
 }
 console.log('CALIBRATION SAVE UI '+JSON.stringify(results)+' PASS');
}finally{await fs.mkdir('runtime-evidence/calibration-save-ack',{recursive:true});await fs.writeFile('runtime-evidence/calibration-save-ack/result.json',JSON.stringify(results,null,2));await browser.close();await server.close();}
