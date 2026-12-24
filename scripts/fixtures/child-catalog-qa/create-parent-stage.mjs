import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try {
 const ctx=await browser.newContext({viewport:{width:1280,height:850}});
 await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?role=ADMIN&create-flow=1');
 await page.getByRole('button',{name:'Thêm hạng mục · chọn cách thêm',exact:true}).first().click();
 await page.getByText('Tạo hạng mục mới',{exact:true}).first().click();
 await page.getByPlaceholder('Ví dụ: Trần thạch cao khung chìm').fill('Căn fixture mới');
 const create=page.locator('[data-hnl-child-catalog-context=parent-create]').getByRole('button',{name:'Hạng mục con',exact:true});
 const nameRow=page.locator('[data-hnl-volume-name-row]');
 for(const width of [1280,393,320]){
  await page.setViewportSize({width,height:850});
  const row=await nameRow.boundingBox(), b=await create.boundingBox(), label=await nameRow.locator('label').boundingBox();
  assert.ok(row&&b&&label&&Math.abs(b.x+b.width-row.x-row.width)<3&&b.x>=label.x+label.width-1,'Create action stays right aligned on name row without overlap');
  const style=await create.evaluate(el=>{const c=getComputedStyle(el);return {bg:c.backgroundColor,border:c.borderTopWidth,size:parseFloat(c.fontSize)};});
  assert.notEqual(style.bg,'rgba(0, 0, 0, 0)');assert.equal(style.border,'1px');assert.ok(style.size>=11&&style.size<=12);
  await page.screenshot({path:'.catalog-ui-output/PARENT-CREATE-NAME-ACTION-'+width+'.png'});
 }
 await page.setViewportSize({width:1280,height:850});
 page.once('dialog',d=>d.dismiss());await create.click();
 assert.equal(await page.locator('body').getAttribute('data-parent-local'),null,'Cancel writes no parent and no child');
 assert.equal(await page.getByPlaceholder('Ví dụ: Trần thạch cao khung chìm').inputValue(),'Căn fixture mới');
 page.once('dialog',d=>d.accept());await create.click();
 await page.waitForFunction(()=>!!document.body.dataset.parentLocal);
 assert.equal(await page.getByRole('dialog',{name:'Danh mục hạng mục con'}).count(),0,'Do not open child catalog on optimistic parent before cloud confirmation');
 await page.waitForFunction(()=>!!document.body.dataset.parentSynced||!!document.body.dataset.parentSyncError);
 assert.equal(await page.locator('body').getAttribute('data-parent-sync-error'),null);
 const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con'});await panel.waitFor();
 await panel.getByText('Căn fixture mới',{exact:true}).waitFor();
 await panel.getByText('Chưa có hạng mục con',{exact:false}).waitFor();
 assert.deepEqual(errors,[]);console.log('PASS create-parent staged action: cancel keeps draft, no orphan, only opens after real emulator parent confirmation');
 await ctx.close();
}finally{await browser.close();}
