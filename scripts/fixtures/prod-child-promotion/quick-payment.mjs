import assert from 'node:assert/strict';import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const base='http://127.0.0.1:4815/.catalog-ui-test/';
async function pageAt(width,path=''){const p=await browser.newPage({viewport:{width,height:width===1280?900:760},hasTouch:width<500,isMobile:width<500});p.on('pageerror',e=>console.log('PAGE ERROR',e.message));p.on('dialog',d=>{console.log('DIALOG',d.message());d.accept()});await p.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());await p.goto(base+path,{waitUntil:'domcontentloaded'});return p;}
try {
 for(const width of [1280,393,320]){
   const p=await pageAt(width);
   await p.locator('[data-hnl-child-catalog-entry]').first().click({timeout:30000});
   await p.getByRole('button',{name:'Thêm hạng mục con'}).click();
   await p.locator('[data-hnl-child-catalog-fields]').getByLabel('Tên',{exact:true}).fill('Quick '+width);
   await p.locator('[data-hnl-child-catalog-fields]').getByLabel('ĐVT',{exact:true}).fill('m²');
   await p.locator('[data-hnl-child-catalog-fields] input[placeholder="VD: 12000*2"]').fill('2*6000');
   await p.locator('[data-hnl-child-catalog-form-actions]').getByRole('button',{name:'Lưu',exact:true}).click();
   await p.getByRole('table',{name:'Hạng mục con hiện hành'}).getByText('Quick '+width,{exact:true}).waitFor();
   console.log('Seed catalog '+width);await p.reload({waitUntil:'domcontentloaded'});
   await p.getByRole('button',{name:'Quản lý dữ liệu',exact:true}).first().click();
   await p.getByText('Bảng chỉnh nhanh',{exact:true}).first().click();
   const grid=p.locator('[data-hnl-pc-v32-window="quick-grid"]');
   await grid.getByRole('button',{name:'Hạng mục con',exact:true}).click();console.log('Opened quick grid '+width);
   const quick=p.locator('[data-hnl-child-rate-quick-grid]');
   await quick.waitFor({state:'attached',timeout:30000});
   const row=grid.locator('tr').filter({has:p.locator('[data-column-key=name] input').and(p.locator('input[value='+JSON.stringify('Quick '+width)+']'))});await row.waitFor();console.log('Found row '+width);
   const cell=row.locator('[data-column-key=price]');
   await cell.dblclick();await cell.locator('input').fill('3000*5');await cell.locator('input').press('Enter');
   await grid.getByRole('button',{name:/Lưu thay đổi/}).click();
   await p.waitForFunction(()=>[...document.querySelectorAll('[data-column-key=price] input')].some(e=>/15[., ]?000/.test(e.value)),{},{timeout:30000});
   await p.screenshot({path:'.catalog-ui-output/QUICK-'+width+'.png'});
   await p.close();console.log('PASS mounted Quick Edit '+width+' actual catalog formula update');
   const pay=await pageAt(width,'?payment=1');
   const item=pay.locator('[data-hnl-payment-preview-kind=item]').filter({hasText:'Lắp khung'}).first();
   await item.waitFor({timeout:30000});
   await pay.waitForFunction(()=>[...document.querySelectorAll('[data-hnl-payment-preview-kind=item] [data-hnl-payment-preview-col=F]')].some(e=>/8[., ]?000/.test(e.textContent)));
   await pay.locator('[data-test-correct]').click();
   await item.getByText('ĐVT hiện hành: m · ĐVT thanh toán giữ nguyên').waitFor({timeout:30000});
   assert.match(await item.locator('[data-hnl-payment-preview-col=C]').textContent(),/m²/);
   assert.match(await item.locator('[data-hnl-payment-preview-col=F]').textContent(),/8[., ]?000/);
   await pay.screenshot({path:'.catalog-ui-output/PAYMENT-'+width+'.png'});
   await pay.close();console.log('PASS payment '+width+' current alias/ĐVT changed, historical unit/draft override 8000 remains');
 }
}finally{await browser.close()}
