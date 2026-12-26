import assert from 'node:assert/strict';import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
async function open(width,path){const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500});page.on('pageerror',e=>console.log('PAGE ERROR',e.message));await page.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?'+path,{waitUntil:'domcontentloaded'});return page;}
try{
for(const width of [320,393,1280]){
 const p=await open(width,'crew-hotfix=1');
 await p.getByRole('button',{name:/Thông tin đội|Danh mục đội|Đội thi công/i}).first().click({timeout:30000});
 await p.locator('h4[title="Bấm để xem chi tiết thống kê căn & defect"]').first().click({timeout:30000});
 const tab=p.locator('[data-hnl-crew-payment-tab]');await tab.click({timeout:30000});
 await p.getByText('Phiếu tạm ứng',{exact:false}).first().waitFor({timeout:30000});
 await p.screenshot({path:'.catalog-ui-output/HOTFIX-PAYMENT-'+width+'.png'});await p.close();
 const r=await open(width,'room-unit-hotfix=1');
 const row=r.locator('[data-hnl-room-catalog-quantity="true"]').first();await row.waitFor({timeout:30000});assert.equal(await r.locator('[data-hnl-sub-count-unit]').count(),0);assert.match(await row.textContent(),/m²/);
 await r.screenshot({path:'.catalog-ui-output/HOTFIX-ROOM-UNIT-'+width+'.png'});await r.close();
 const m=await open(width,'material-tree=1');const parent=m.locator('[data-hnl-material-child-parent="MAT-PARENT"]');await parent.getByRole('button',{name:/Mở hạng mục con/}).click({timeout:30000});const legacy=parent.locator('[data-hnl-material-child-review]').filter({hasText:'Công đoạn cũ chưa đăng ký'});await legacy.waitFor();assert.equal(await legacy.locator('input').isDisabled(),true);assert.equal(await legacy.locator('input').isChecked(),false);await m.screenshot({path:'.catalog-ui-output/HOTFIX-MATERIAL-'+width+'.png'});await m.close();
 const c=await open(width,'crew-hotfix=1&crew-material=1');
 await c.getByRole('button',{name:/Thông tin đội|Danh mục đội|Đội thi công/i}).first().click({timeout:30000});
 await c.locator('h4[title="Bấm để xem chi tiết thống kê căn & defect"]').first().click({timeout:30000});
 await c.getByRole('button',{name:/Vật tư đối chiếu/}).click({timeout:30000});
 const mat=c.locator('tr').filter({hasText:'Tấm kiểm toán'});
 await mat.waitFor({timeout:30000});
 await c.waitForFunction(()=>[...document.querySelectorAll('tr')].some(row=>row.textContent?.includes('Tấm kiểm toán')&&!row.textContent.includes('Chưa xác định')&&[...row.querySelectorAll('td')].filter(td=>td.textContent?.trim()==='35').length>=2),undefined,{timeout:30000});
 await c.screenshot({path:'.catalog-ui-output/HOTFIX-PRESET-MATERIAL-'+width+'.png'});await c.close();
 console.log('PASS actual crew reconciliation approved preset alias + absent valid catalog child, allocated 35 and completed 35 '+width);
 console.log('PASS urgent mounted CrewTab wrapper / locked legacy room ĐVT / material legacy disclosure '+width);
}
}finally{await browser.close();}
