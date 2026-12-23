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
 await btn.click();const row=panel.locator('[data-hnl-current-child]').filter({hasText:'Giá cũ mẫu'});
 const sum=row.locator('[data-hnl-child-progress-summary]');
 assert.match(await sum.innerText(),/KL giao: 15/);assert.match(await sum.innerText(),/Hoàn thành: 15/);assert.match(await sum.innerText(),/Đạt NT: 15/);
 const detail=row.locator('[data-hnl-child-progress-detail]');const body=await detail.innerText();assert.match(body,/Khu A \/ Tầng 1 \/ Căn lịch sử/);assert.match(body,/Đội mẫu/);assert.match(body,/Đã hoàn thành/);
 assert.equal((await detail.getByText('Giá trị hoàn thành theo đơn giá hiện hành:',{exact:false}).count()),role==='ADMIN'?1:0);
 assert((await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)));
 await page.screenshot({path:'.catalog-ui-output/progress-'+role+'-'+width+'.png'});
 await row.getByRole('button',{name:'Xem chi tiết hoàn thành Giá cũ mẫu'}).click();assert.equal(await detail.count(),0);
 if(role==='ADMIN'){await btn.click();await page.locator('[data-hnl-progress-role-switch]').evaluate(el=>el.click());await panel.getByText('Chỉ xem.',{exact:false}).waitFor();assert.equal(await panel.getByText('Đơn giá hiện hành',{exact:false}).count(),0);assert.equal(await panel.getByText('Giá trị hoàn thành theo đơn giá hiện hành:',{exact:false}).count(),0);}
 assert.deepEqual(errors,[]);
 console.log('PASS actual catalog progress drilldown '+role+' '+width);await ctx.close();
}}finally{await browser.close();}
