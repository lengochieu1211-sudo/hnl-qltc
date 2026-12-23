import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 for(const [width,height,manual] of [[1280,850,true],[393,852,false]]){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500});
  await ctx.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(4814|4815)\//.test(r.request().url())?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{errors.push(d.message());d.dismiss();});
  await page.goto('http://127.0.0.1:4815/.catalog-ui-test/?append-room=1'+(manual?'&manual=1':''));
  const groups=page.locator('[data-hnl-room-category-group]');
  const titles=()=>groups.evaluateAll(els=>els.map(x=>x.dataset.hnlRoomCategoryGroup));
  const old='Mục chính cũ',aux='Mục chỉ có khối lượng',added='Mục mới kiểm thử';
  const before=manual?[aux,old]:[old,aux];
  const children=cat=>page.locator('[data-hnl-room-category-group="'+cat+'"] [data-hnl-room-subitem-card]');
  await groups.first().waitFor();
  assert.deepEqual(await titles(),before);
  assert.equal(await children(old).count(),1);
  assert.equal(await children(aux).count(),0);
  const preset=page.locator('#hnl-room-work-category-preset');
  await preset.selectOption(added);
  await page.getByRole('button',{name:'Thêm vào phòng',exact:true}).click();
  await page.locator('[data-hnl-room-category-group="'+added+'"]').waitFor();
  assert.deepEqual(await titles(),[...before,added]);
  assert.equal(await children(old).first().getAttribute('data-hnl-room-subitem-card'),'legacy-implicit-child');
  assert.equal(await children(old).count(),1);
  assert.equal(await children(added).count(),2);
  assert.equal(await children(aux).count(),0);
  // Repeat click may not duplicate children or move existing groups.
  await page.getByRole('button',{name:'Thêm vào phòng',exact:true}).click();
  assert.deepEqual(await titles(),[...before,added]);
  assert.equal(await children(added).count(),2);
  await page.screenshot({path:'.catalog-ui-output/ROOM-APPEND-'+width+'.png'});
  await page.locator('button[type=submit]').click();
  await page.waitForFunction(()=>!!document.body.dataset.saved,{},{timeout:30000});
  const saved=JSON.parse(await page.locator('body').getAttribute('data-saved'));
  assert.equal(saved.workCategory,old);assert.equal(saved.workCategoryId,'APPEND_OLD');
  assert.equal(saved.workVolume,10);assert.equal(saved.volumeUnit,'m²');
  assert.deepEqual(saved.categoryVolumes,{[old]:10,[aux]:4,[added]:0});
  assert.deepEqual(saved.categoryOrder,manual?['id:APPEND_AUX','id:APPEND_OLD','id:APPEND_NEW']:['id:APPEND_OLD','id:APPEND_AUX','id:APPEND_NEW']);
  assert.equal(saved.subItems.length,3);
  const savedOld=saved.subItems.find(x=>x.id==='legacy-implicit-child');
  assert.equal(savedOld.name,'Khung cũ');assert.equal(savedOld.workVolume,7);assert.equal(savedOld.workCategoryId,'APPEND_OLD');assert.equal(savedOld.status,'Đang làm');assert.equal(savedOld.targetDate,'2026-12-31');
  assert.ok(saved.subItems.filter(s=>s.category===added).every(s=>s.childCatalogId&&s.workCategoryId==='APPEND_NEW'&&s.volumeUnit==='Bộ'));
  await page.locator('[data-test-reopen-append]').click();
  await groups.first().waitFor();
  assert.deepEqual(await titles(),[...before,added]);
  assert.equal(await children(old).count(),1);assert.equal(await children(added).count(),2);
  assert.deepEqual(errors,[]);console.log('PASS add main category preserves old legacy child, rank, main quantity and parent through save/reopen '+width+' '+JSON.stringify({before,after:await titles(),volume:saved.categoryVolumes}));
  await ctx.close();
 }
}finally{await browser.close();}
