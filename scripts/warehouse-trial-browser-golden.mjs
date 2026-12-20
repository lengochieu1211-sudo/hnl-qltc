import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const names=new Set(['index.html','trial.css','trial.mjs','model.mjs']);
const server=createServer(async(req,res)=>{
 const name = new URL(req.url,'http://localhost').pathname.split('/').pop();
 if(!names.has(name)){res.writeHead(404).end();return;}
 const type=name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript';
 try{res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(await readFile(`dist/warehouse-trial/${name}`));}
 catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true});
try{
 const origin=`http://127.0.0.1:${server.address().port}`;
 for(const width of [393,1280]){
  const page=await browser.newPage({viewport:{width,height:852}});
  const remote=[],errors=[];
  page.on('request',r=>{if(new URL(r.url()).origin!==origin||!names.has(new URL(r.url()).pathname.split('/').pop()))remote.push(r.url());});
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/warehouse-trial/index.html');
  await page.getByRole('heading',{name:'Thử kho không cần Google'}).waitFor();
  await page.getByRole('button',{name:'Lưu phiếu mẫu'}).click();
  assert.match(await page.locator('#available-stock').innerText(),/1[. ]200/);
  await page.getByRole('button',{name:'Sửa phiếu mẫu 1'}).click();
  await page.getByLabel('Số lượng (Thanh)').fill('500');
  await page.getByRole('button',{name:'Lưu phiếu mẫu'}).click();
  assert.match(await page.locator('#available-stock').innerText(),/1[. ]700/);
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Xóa phiếu mẫu 1'}).click();
  assert.match(await page.locator('#available-stock').innerText(),/2[. ]200/);
  await page.getByLabel('Tình huống kiểm thử').selectOption('balance-zero');
  await page.getByRole('button',{name:'Lưu phiếu mẫu'}).click();
  assert.match(await page.locator('#feedback').innerText(),/Tồn khả dụng 0 Thanh/);
  assert.equal(await page.locator('#history li').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(remote,[]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(`PASS warehouse trial browser ${width}px: issue/edit/delete, mismatch refusal, no external calls`);
 }
}finally{await browser.close();server.close();}
