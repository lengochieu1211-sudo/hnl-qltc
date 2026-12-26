import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
try{
 for(const width of [1280,393,320]){
  const page=await browser.newPage({viewport:{width,height:width===1280?900:760}});
  page.on('pageerror',e=>console.log('fixture page error',String(e)));await page.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?material-tree=1',{waitUntil:'domcontentloaded'});
  const editor=page.locator('[data-hnl-norm-editor]');
  await editor.waitFor({timeout:30000});
  const parent=editor.locator('[data-hnl-material-child-parent="MAT-PARENT"]');
  const expand=parent.getByRole('button',{name:/Mở hạng mục con/});
  await expand.waitFor({timeout:30000});await expand.click();
  const frame=parent.locator('[data-hnl-material-child-id="MAT-FRAME"]'),board=parent.locator('[data-hnl-material-child-id="MAT-BOARD"]');
  await frame.waitFor();assert.equal(await frame.isChecked(),true);assert.equal(await board.isChecked(),true);assert.equal(await frame.isEnabled(),true);
  // Fixture norm is 0.35 × 100 = 35. Verify the actual total is unchanged after toggling.
  const auto=editor.getByText(/^35(?:[.,]0+)? Tấm$/);assert.equal(await auto.count(),1);
  await parent.scrollIntoViewIfNeeded();
  await page.screenshot({path:'.catalog-ui-output/MATERIAL-CHILD-TREE-'+width+'-default.png'});
  await parent.getByRole('button',{name:/Thu gọn hạng mục con/}).click();
  await parent.getByRole('button',{name:/Mở hạng mục con/}).click();assert.equal(await frame.isChecked(),true);assert.equal(await board.isChecked(),true);
  await frame.uncheck();assert.equal(await frame.isChecked(),false);assert.equal(await board.isChecked(),true);assert.equal(await auto.count(),1);
  await page.screenshot({path:'.catalog-ui-output/MATERIAL-CHILD-TREE-'+width+'-subset.png'});
  await editor.getByRole('button',{name:'Lưu thay đổi'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-hnl-test-material-save-result]')?.getAttribute('data-hnl-test-material-save-result')==='{"MAT-PARENT":["MAT-BOARD"]}',undefined,{timeout:30000});
  await page.reload({waitUntil:'domcontentloaded'});await editor.waitFor({timeout:30000});await parent.getByRole('button',{name:/Mở hạng mục con/}).click();await frame.waitFor();
  assert.equal(await frame.isChecked(),false);assert.equal(await board.isChecked(),true);
  await frame.check();assert.equal(await frame.isChecked(),true);assert.equal(await board.isChecked(),true);
  const dims=await parent.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,childWidths:[...el.querySelectorAll('label')].map(n=>({w:n.clientWidth,s:n.scrollWidth}))}));
  assert.ok(dims.scroll<=dims.width+2,JSON.stringify(dims));assert.ok(dims.childWidths.every(d=>d.s<=d.w+2),JSON.stringify(dims));
  await editor.getByRole('button',{name:'Lưu thay đổi'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-hnl-test-material-save-result]')?.getAttribute('data-hnl-test-material-save-result')==='{}',undefined,{timeout:30000});
  await page.close();
  console.log('PASS material norm child tree '+width+' default all / collapse / subset save/reload / all clears / no overflow; parent quota unchanged');
 }
}finally{await browser.close();}
