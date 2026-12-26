import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const base='http://127.0.0.1:4815/.catalog-ui-test/';
const errors=[];
async function pageAt(width,path=''){
 const p=await browser.newPage({viewport:{width,height:width===1280?900:760},hasTouch:width<500,isMobile:width<500});
 await p.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
 p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',d=>{console.log('DIALOG',d.message());d.accept()});
 await p.goto(base+path,{waitUntil:'domcontentloaded'});return p;
}
try{
 for(const width of [1280,393,320]){
  const p=await pageAt(width);
  const entry=p.locator('[data-hnl-child-catalog-entry="PARENT"]');
  await entry.first().waitFor({timeout:45000});await entry.first().click();
  const table=p.getByRole('table',{name:'Hạng mục con hiện hành'});
  await table.waitFor({timeout:30000});
  await table.getByText('Giá cũ mẫu',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Thêm hạng mục con'}).click();
  const fields=p.locator('[data-hnl-child-catalog-fields]');
  await fields.getByLabel('Tên',{exact:true}).fill('QA '+width);
  await fields.getByLabel('ĐVT',{exact:true}).fill('m²');
  await fields.locator('input[placeholder="VD: 12000*2"]').fill('12000*2');
  await p.locator('[data-hnl-child-catalog-form-actions]').getByRole('button',{name:'Lưu',exact:true}).click();
  await table.getByText('QA '+width,{exact:true}).waitFor({timeout:30000});
  const spread=await table.evaluate(el=>({w:el.clientWidth,scroll:el.scrollWidth}));
  assert.ok(spread.scroll<=spread.w+2,JSON.stringify(spread));
  await p.screenshot({path:'.catalog-ui-output/CATALOG-'+width+'.png'});
  await p.close();
  console.log('PASS actual catalog '+width+' create/rate/legacy display, no horizontal overflow');
 }
 // Room-first seed: intentionally failed save cannot create catalog metadata.
 const failed=await pageAt(393,'?room-seed=1&fail=1');
 await failed.locator('[data-hnl-room-catalog-choice]').first().waitFor({timeout:30000});await failed.waitForFunction(()=>!document.querySelector('[data-hnl-room-catalog-choice]').disabled);
 await failed.locator('input[placeholder^="VD: Căn A101"]').fill('Căn lỗi mẫu');
 await failed.locator('button[type=submit]').click();
 await failed.waitForTimeout(1500);
 await failed.locator('[data-test-read]').evaluate(el=>el.click());
 await failed.waitForFunction(()=>document.body.dataset.catalog!==undefined);
 assert.equal(JSON.parse(await failed.locator('body').getAttribute('data-catalog')).length,0);
 await failed.close();
 for(const width of [1280,393,320]){
  const p=await pageAt(width,'?room-seed=1');
  const selectors=p.locator('[data-hnl-room-catalog-choice]');
  await selectors.first().waitFor({timeout:30000});
  assert.equal(await selectors.count(),2);await p.waitForFunction(()=>Array.from(document.querySelectorAll('[data-hnl-room-catalog-choice]')).every(x=>!x.disabled));
  if(width!==1280)await p.waitForFunction(()=>Array.from(document.querySelectorAll('[data-hnl-room-catalog-choice]')).every(x=>x.value.startsWith('id:')));
  await p.locator('input[placeholder^="VD: Căn A101"]').fill('Căn QA '+width);
  if(width<500){
    const rects=await p.locator('[data-hnl-room-catalog-quantity="true"]').first().evaluate(el=>{
      const q=el.querySelector('[data-hnl-quantity-calculator]');
      const rect=n=>{const r=n?.getBoundingClientRect();return r?{y:r.y+r.height/2,w:r.width,h:r.height}:null};
      return {input:rect(q?.querySelector('input')),unit:rect(q?.querySelector('span:not([role])')),help:rect(q?.querySelector('.hnl-quantity-touch-help'))};
    });
    assert.ok(rects.input&&rects.unit&&rects.help&&rects.help.h>0,JSON.stringify(rects));
    assert.ok(Math.abs(rects.input.y-rects.unit.y)<=3&&Math.abs(rects.input.y-rects.help.y)<=3,JSON.stringify(rects));
  }
  await p.screenshot({path:'.catalog-ui-output/ROOM-'+width+'.png'});
  await p.locator('button[type=submit]').click();
  await p.waitForFunction(()=>document.body.dataset.saved!==undefined,{},{timeout:30000});
  await p.locator('[data-hnl-room-catalog-choice]').first().waitFor({state:'detached',timeout:30000});
  await p.locator('[data-test-read]').evaluate(el=>el.click());
  await p.waitForFunction(()=>JSON.parse(document.body.dataset.catalog||'[]').length===2,{},{timeout:30000});
  const saved=JSON.parse(await p.locator('body').getAttribute('data-saved'));
  assert.equal(saved.subItems.length,2);
  const catalog=JSON.parse(await p.locator('body').getAttribute('data-catalog'));
  if(width!==1280)assert.ok(saved.subItems.every(s=>catalog.some(c=>c.id===s.childCatalogId)));
  await p.close();
  console.log('PASS actual room '+width+' room-first persistence, stable catalog reuse (subsequent rooms)');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
