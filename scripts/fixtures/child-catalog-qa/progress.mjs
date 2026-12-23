import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{for(const [width,role] of [[1280,'ADMIN'],[393,'VIEWER'],[393,'ADMIN']]){
 const ctx=await browser.newContext({viewport:{width,height:850}});
 await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?child-progress&role='+role);
 if(role==='VIEWER')await page.locator('[data-hnl-volume-catalog-row=PARENT]').first().getByRole('button',{name:'Xem chi tiết'}).click();
 await page.getByRole('button',{name:'Hạng mục con',exact:true}).click({timeout:15000});
 const panel=page.getByRole('dialog',{name:'Danh mục hạng mục con',exact:true});
 const btn=panel.getByRole('button',{name:'Xem khối lượng Giá cũ mẫu'});
 const row=panel.locator('[data-hnl-current-child]').filter({hasText:'Giá cũ mẫu'});
 const sum=row.locator('[data-hnl-child-progress-summary]');await sum.getByText('KL giao:',{exact:false}).waitFor();
 assert.match(await sum.innerText(),/KL giao: 15/);assert.match(await sum.innerText(),/Hoàn thành: 15/);assert.match(await sum.innerText(),/Đạt NT: 15/);
 await row.getByRole('button',{name:'Xem chi tiết',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Chi tiết khối lượng · Giá cũ mẫu'});const detail=sheet.locator('[data-hnl-child-progress-detail]');const body=await detail.innerText();assert.match(body,/Khu A/);assert.match(body,/Tầng 1/);assert.match(body,/Căn lịch sử/);assert.match(body,/Đội mẫu/);assert.match(body,/Đã hoàn thành/);
 assert.equal((await detail.getByText('Giá trị hoàn thành theo đơn giá hiện hành:',{exact:false}).count()),role==='ADMIN'?1:0);
 assert((await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1)));
 const search=detail.getByPlaceholder('Tìm Căn / Phòng, tầng hoặc đội...');await search.fill('khong co phong nay');await detail.getByText('Không có Căn / Phòng phù hợp phạm vi lọc.').waitFor();await detail.getByRole('button',{name:'Đặt lại bộ lọc'}).click();await detail.getByText('Căn lịch sử',{exact:true}).waitFor();
 await page.screenshot({path:'.catalog-ui-output/progress-'+role+'-'+width+'.png'});
 // The room link uses the same callback and session-return contract as main quantity detail.
 await search.fill('Căn lịch sử');
 const roomLink=detail.getByRole('button',{name:'Căn lịch sử',exact:true});await roomLink.click();
 const target=page.locator('[data-hnl-child-nav-target=legacy-room]');await target.waitFor();assert.equal(await target.getAttribute('data-floor-id'),'F1');
 assert.equal(await sheet.count(),0);
 const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('qlct_volume_detail_return_v1')||'null'));
 assert.equal(saved.projectId,'p-catalog');assert.equal(saved.volumeId,'PARENT');assert.equal(saved.childDetail.parentId,'PARENT');assert.equal(saved.childDetail.view.search,'Căn lịch sử');
 await target.getByRole('button',{name:'Quay lại Chi tiết khối lượng'}).click();
 await sheet.waitFor();assert.equal(await search.inputValue(),'Căn lịch sử');await roomLink.waitFor();
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('qlct_volume_detail_return_v1')),null);
 assert.equal((await detail.getByText('Giá trị hoàn thành theo đơn giá hiện hành:',{exact:false}).count()),role==='ADMIN'?1:0);
 console.log('PASS room navigation and return state '+role+' '+width);
 await sheet.getByRole('button',{name:'Quay lại Danh mục hạng mục con'}).click();await panel.waitFor();assert.equal(await detail.count(),0);
 if(role==='ADMIN'){await btn.click();await page.locator('[data-hnl-progress-role-switch]').evaluate(el=>el.click());await panel.getByText('Chỉ xem.',{exact:false}).waitFor();assert.equal(await panel.getByText('Đơn giá hiện hành',{exact:false}).count(),0);assert.equal(await panel.getByText('Giá trị hoàn thành theo đơn giá hiện hành:',{exact:false}).count(),0);}
 assert.deepEqual(errors,[]);
 console.log('PASS actual catalog progress drilldown '+role+' '+width);await ctx.close();
}}finally{await browser.close();}
