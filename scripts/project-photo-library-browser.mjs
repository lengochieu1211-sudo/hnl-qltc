import {assertDarkTheme,assertHeaderTone,assertDarkReadable} from './ui-dark-surface-assert.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
const project='demo-hnl-qltc-dev',origin='http://127.0.0.1:4197',out='runtime-evidence/project-photo-library';
assert.equal(process.env.DEV_AUTO_TEST_ENV,'isolated-emulator');assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,project);
mkdirSync(out,{recursive:true});
const base='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents/';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const field=v=>typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:typeof v==='object'?v:{stringValue:v};
async function seed(path,data){const fields=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,field(v)]));const r=await fetch(base+path,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields})});assert(r.ok,await r.text());}
const a='projects/library-golden-A',b='projects/library-golden-B';
for(const p of [a,b])await seed(p,{id:p.split('/')[1],name:'Library fixture',ownerUid:'fixture-owner',ownerEmail:'owner@hnl.test',createdAt:1,updatedAt:1});
await seed(a+'/members/viewer@hnl.test',{email:'viewer@hnl.test',role:'VIEWER',active:true,assignedAt:1});
for(const p of [a,b]){
 await seed(p+'/floor_plans/F',{id:'F',floorName:'Tầng 1',imageRevision:1,imageCloudRevision:1,storageProvider:'firestore-fallback',cloudFileId:'firestore:F',imageMimeType:'image/png',uploadedAt:'2026-12-16'});
 await seed(p+'/floor_plan_images/F',{mimeType:'image/png'});await seed(p+'/floor_plan_images/F/chunks/0',{index:0,data:{bytesValue:png}});
 for(const [path,record] of [['crew_records/C',{id:'C',teamName:'Đội 1'}],['defects/D',{id:'D',description:'Sửa lỗi'}],['inventory/I',{id:'I',type:'out',materialName:'Tấm'}]])await seed(p+'/'+path,record);
 for(const [id,entityType,entityId,category,extra] of [['a','crewRecord','C','crew_progress',{}],['b','inventory','I','warehouse_receipt',{}],['c','defect','D','defect_after',{}],['chat','chat','C','chat_attachment',{}],['deleted','crewRecord','C','crew_progress',{deletedAt:2}],['pending','crewRecord','C','crew_progress',{binaryUploadState:'pending'}],['orphan','crewRecord','missing','crew_progress',{}]]){
  const path=p+'/photos/'+id;
  await seed(path,{id,projectId:p.split('/')[1],entityType,entityId,category,fileName:id+'.png',mimeType:'image/png',caption:'Ghi chú '+id,createdAt:1,updatedAt:1,chunkCount:1,binaryUploadState:'ready',...extra});
  await seed(path+'/chunks/0',{index:0,data:{bytesValue:png}});
 }
}
async function snapshot(){const result={};for(const p of [a,b,c]){const r=await fetch(base+p+'/photos',{headers:{Authorization:'Bearer owner'}});assert(r.ok);result[p]=(await r.json()).documents?.map(d=>({name:d.name,fields:d.fields,updateTime:d.updateTime})).sort((x,y)=>x.name.localeCompare(y.name));}return result;}
const c='projects/library-golden-C';
await seed(c,{id:'library-golden-C',name:'Pagination fixture',ownerUid:'fixture-owner',ownerEmail:'owner@hnl.test',createdAt:1,updatedAt:1});
await seed(c+'/members/viewer@hnl.test',{email:'viewer@hnl.test',role:'VIEWER',active:true,assignedAt:1});
await seed(c+'/crew_records/C',{id:'C',teamName:'Đội 1'});
for(let i=0;i<107;i++){const id='p'+String(i).padStart(3,'0');await seed(c+'/photos/'+id,{id,projectId:'library-golden-C',entityType:'crewRecord',entityId:'C',category:'crew_progress',fileName:id+'.png',mimeType:'image/png',caption:'Ảnh '+i,createdAt:i+1,updatedAt:1,chunkCount:1,binaryUploadState:'ready'});}
// Observe actual synthetic Firestore chunk reads; the strict gallery reader
// deliberately never writes downloaded originals into the persistent photo cache.
function traceBinaryReads(ctx){
 const paths=new Set();
 ctx.on('request',r=>{
  const url=new URL(r.url());
  if(url.hostname!=='127.0.0.1'||url.port!=='8080'||!url.pathname.endsWith('/Listen/channel'))return;
  for(const value of new URLSearchParams(r.postData()||'').values()){
   if(!value.startsWith('{'))continue;
   const target=JSON.parse(value).addTarget;
   if(target?.query?.structuredQuery?.from?.some(entry=>entry.collectionId==='chunks'))paths.add(target.query.parent.split('/documents/')[1]);
   for(const name of target?.documents?.documents||[]){
    const path=name.split('/documents/')[1];
    if(path?.includes('/chunks/'))paths.add(path.split('/chunks/')[0]);
   }
  }
 });
 return paths;
}
const before=await snapshot();
const env={...process.env,VITE_APP_ENV:'DEV',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1',VITE_BINARY_STORAGE_PROVIDER:'firebase-storage',VITE_RUNTIME_BACKEND:'firebase-only'};
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4197','--strictPort'],{env,stdio:'inherit'});
let browser;const report=[];
try{
 let ready=false;for(let i=0;i<120;i++){try{if((await fetch(origin+'/scripts/fixtures/project-photo-library/index.html')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready);
 browser=await chromium.launch();
 for(const [width,height,dark] of [[1366,768,false],[393,852,false],[1366,768,true],[393,852,true]]){
  const ctx=await browser.newContext({viewport:{width,height},acceptDownloads:true});
  await ctx.route('**/*',r=>{const host=new URL(r.request().url()).hostname;return ['localhost','127.0.0.1'].includes(host)?r.continue():r.abort()});
  const binaryReads=traceBinaryReads(ctx);
  // The old implicit icon preference must not trigger automatic image loads on upgrade.
  await ctx.addInitScript(()=>{localStorage.setItem('hnl:photo-library:view-mode:v1','large');});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const profile=width+(dark?'-dark':'-light');
  await page.goto(origin+'/scripts/fixtures/project-photo-library/index.html?dark='+(dark?'1':'0'));
  await page.getByText('1–4 / 4 ảnh · Đã chọn 0/30',{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.getByLabel('Kiểu hiển thị ảnh').inputValue(),'list','New default is List');
  if(width<1024)assert(await page.getByLabel('Kiểu hiển thị ảnh').evaluate(el=>{
    const bar=el.closest('[data-hnl-quick-view-bar]');return Math.abs(bar.getBoundingClientRect().width-bar.parentElement.clientWidth)<=2&&el.getBoundingClientRect().width>bar.clientWidth*0.6;
  }),'Mobile photo view must occupy the whole available row');
  assert.equal(await page.locator('article').count(),4);await assertDarkTheme(page,dark);
  if(dark)await assertDarkReadable(page.locator('[data-hnl-library-filter] button, [data-hnl-library-pagination] select, [data-hnl-library-pagination] button:not(:disabled)'),profile+' library controls');
  const cached=()=>page.evaluate(async()=>{const {getPhotoBlob}=await import('/src/utils/photoStorage.ts');return Promise.all(['a','b','c'].map(async id=>Boolean(await getPhotoBlob(id))));});
  await page.waitForTimeout(700);
  assert.deepEqual([...binaryReads],[],'Opening Library must not request original bytes');
  assert.deepEqual(await cached(),[false,false,false]);
  assert.equal(await page.locator('[data-hnl-project-photo-library] img').count(),0);
  const styling=await page.evaluate(()=>{const root=document.querySelector('[data-hnl-project-photo-library]');const ref=document.createElement('div');ref.className='border border-slate-200';document.body.append(ref);const expected=getComputedStyle(ref).borderTopColor;ref.remove();const controls=[root.querySelector('[data-hnl-library-pagination]'),root.querySelector('[data-hnl-library-filter] button'),root.querySelector('input[aria-label="Tìm ảnh"]')];return {expected,colors:controls.map(el=>getComputedStyle(el).borderTopColor),fits:root.scrollWidth<=root.clientWidth+1};});
  assert(styling.colors.every(v=>v===styling.expected),'Use standard slate border in both themes: '+JSON.stringify(styling));assert(styling.fits,'Library overflows screen');
  for(const mode of ['details','list']){
    await page.getByLabel('Kiểu hiển thị ảnh').selectOption(mode);
    assert.equal(await page.locator('[data-hnl-library-row]').count(),4);
    assert.equal(await page.locator('[data-hnl-project-photo-library] img').count(),0);
    await page.locator('[data-hnl-library-row]').last().scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    assert.deepEqual([...binaryReads],[],'No automatic binary requests in '+mode);
  }
  assert.equal(await page.getByText(width<640?'Ảnh/tr':'Ảnh/trang',{exact:true}).filter({visible:true}).count(),1);
  assert.equal(await page.getByText(width<640?'Ảnh/trang':'Ảnh/tr',{exact:true}).filter({visible:true}).count(),0);
  assert.equal(await page.getByLabel('Số ảnh mỗi trang').count(),1);
  assert.equal(await page.locator('[data-hnl-library-pagination]').count(),1,'No duplicate bottom pagination on a single page');
  assert.equal(await page.locator('[data-hnl-library-pagination="top"] [data-hnl-library-selection-actions]').count(),1,'Pagination and selection share one toolbar');
  assert.equal(await page.getByText('1–4 / 4 ảnh · Đã chọn 0/30',{exact:true}).count(),1);
  const filterLayout=await page.locator('[data-hnl-library-filters]').evaluate(el=>{
    const row=el.querySelector('[data-hnl-library-filter-row]');
    const boxes=Array.from(row.children).map(c=>c.getBoundingClientRect());
    const search=el.querySelector('input[aria-label="Tìm ảnh"]').getBoundingClientRect();
    const bounds=row.getBoundingClientRect();
    return {tops:boxes.map(b=>Math.round(b.top)),lefts:boxes.map(b=>b.left),rights:boxes.map(b=>b.right),heights:boxes.map(b=>b.height),filterBottom:bounds.bottom,searchTop:search.top,searchWidth:search.width,rowWidth:bounds.width,fits:el.scrollWidth<=el.clientWidth+1,labels:Array.from(row.children).map(c=>c.getAttribute('aria-label')||c.textContent.trim())};
  });
  assert.deepEqual(filterLayout.labels,['Nguồn ảnh','Lọc tầng','Lọc đội','Tải lại']);
  assert(filterLayout.fits&&filterLayout.searchTop>=filterLayout.filterBottom&&Math.abs(filterLayout.searchWidth-filterLayout.rowWidth)<=1,'Search full width below filters');
  assert(filterLayout.tops.every((top,i)=>i===0||top>filterLayout.tops[i-1]||filterLayout.lefts[i]>=filterLayout.rights[i-1]),'Filters in order without overlap');
  assert(filterLayout.heights.every(h=>h>=40),'Filter touch targets');
  assert.equal(new Set(filterLayout.tops).size,width>=1024?1:4,'Desktop row, mobile stacked filters');
  // Opening the suggestions must not change the position of any following control.
  // Use coordinates relative to the library root so scrolling is not a layout shift.
  const filterGeometry=()=>page.locator('[data-hnl-project-photo-library]').evaluate(root=>{
    const origin=root.getBoundingClientRect();
    return [...root.querySelectorAll('[data-hnl-library-filter-row] > *, input[aria-label="Tìm ảnh"], [data-hnl-quick-view-sort-toolbar], [data-hnl-library-pagination="top"]')].map(el=>{
      const r=el.getBoundingClientRect();return [r.x-origin.x,r.y-origin.y,r.width,r.height];
    });
  });
  for(const kind of ['source','floor','team']){
    const wrapper=page.locator('[data-hnl-library-filter="'+kind+'"]');
    const trigger=wrapper.locator('button[aria-expanded]');
    await trigger.scrollIntoViewIfNeeded();
    const before=await filterGeometry();
    await trigger.click();
    const menu=wrapper.locator('[data-hnl-library-filter-menu]');
    await menu.waitFor();
    const after=await filterGeometry();
    assert.equal(after.length,before.length);
    assert(after.every((rect,i)=>rect.every((v,j)=>Math.abs(v-before[i][j])<=1)),profile+' '+kind+' menu must not shift neighboring controls');
    const geometry=await menu.evaluate(el=>{
      const r=el.getBoundingClientRect(),b=el.parentElement.querySelector('button').getBoundingClientRect();
      return {position:getComputedStyle(el).position,zIndex:Number(getComputedStyle(el).zIndex),top:r.top,bottom:b.bottom,left:r.left,triggerLeft:b.left,right:r.right,triggerRight:b.right,scroll:getComputedStyle(el).overflowY,height:r.height};
    });
    assert.equal(geometry.position,'absolute');
    assert(geometry.zIndex>=40&&geometry.top>=geometry.bottom&&geometry.top-geometry.bottom<=8&&Math.abs(geometry.left-geometry.triggerLeft)<=1&&Math.abs(geometry.right-geometry.triggerRight)<=1&&geometry.height<=208&&geometry.scroll==='auto',profile+' '+kind+' anchored overlay '+JSON.stringify(geometry));
    const checkbox=menu.getByRole('checkbox').first();
    await checkbox.scrollIntoViewIfNeeded();
    assert(await checkbox.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;}),profile+' '+kind+' overlay must receive pointer input');
    if(dark)await assertDarkReadable(menu.locator('label'),profile+' '+kind+' overlay');
    await page.screenshot({path:out+'/'+profile+'-filter-'+kind+'-overlay.png',fullPage:true});
    await page.keyboard.press('Escape');
    assert.equal(await menu.count(),0);assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  }
  const choose=async(kind,values)=>{
    const wrapper=page.locator('[data-hnl-library-filter="'+kind+'"]');
    await wrapper.locator('button[aria-expanded]').click();
    await wrapper.getByRole('checkbox',{name:kind==='source'?'Tất cả nguồn':kind==='floor'?'Tất cả tầng':'Tất cả đội',exact:true}).check();
    for(const value of values)await wrapper.getByRole('checkbox',{name:value,exact:true}).check();
    assert.equal(await wrapper.getByRole('button',{name:'Xong',exact:true}).count(),0);
    assert.equal(await wrapper.locator('button[aria-expanded]').getAttribute('aria-expanded'),'true');
    await wrapper.locator('button[aria-expanded]').click();
    assert.equal(await wrapper.locator('button[aria-expanded]').getAttribute('aria-expanded'),'false');
  };
  const sourcePicker=page.locator('[data-hnl-library-filter="source"]'),floorPicker=page.locator('[data-hnl-library-filter="floor"]');
  await sourcePicker.locator('button[aria-expanded]').click();
  if(dark)await assertDarkReadable(sourcePicker.locator('[role=group] label'),profile+' source options');
  await sourcePicker.getByRole('checkbox',{name:'Quân số',exact:true}).check();
  assert.equal(await page.locator('[data-hnl-library-row]').count(),1,'Apply selection immediately while dropdown stays open');
  await sourcePicker.getByRole('checkbox',{name:'Mặt bằng',exact:true}).check();
  assert.equal(await page.locator('[data-hnl-library-row]').count(),2);
  // On stacked mobile controls the floating source menu deliberately covers lower triggers.
  // Keyboard switching still closes the previous menu; desktop supports direct click.
  if(width<640){await floorPicker.locator('button[aria-expanded]').focus();await page.keyboard.press('Enter');}
  else await floorPicker.locator('button[aria-expanded]').click();
  assert.equal(await sourcePicker.locator('button[aria-expanded]').getAttribute('aria-expanded'),'false');
  await page.keyboard.press('Escape');
  assert.equal(await floorPicker.locator('button[aria-expanded]').getAttribute('aria-expanded'),'false');
  await sourcePicker.locator('button[aria-expanded]').click();
  await page.getByLabel('Tìm ảnh').focus();assert.equal(await sourcePicker.locator('button[aria-expanded]').getAttribute('aria-expanded'),'false','Keyboard focus outside dismisses the menu');
  await sourcePicker.locator('button[aria-expanded]').click();
  // Click outside the overlay rather than on a potentially covered mobile search field.
  await page.locator('[data-hnl-project-photo-library] > p').first().click();
  assert.equal(await sourcePicker.locator('button[aria-expanded]').getAttribute('aria-expanded'),'false');
  await page.getByRole('button',{name:'Đặt lại bộ lọc',exact:true}).click();
  await choose('floor',['Tầng 1']);assert.equal(await page.locator('[data-hnl-library-row]').count(),2);
  await choose('floor',['Tầng 1','Tầng 2']);assert.equal(await page.locator('[data-hnl-library-row]').count(),3);
  await choose('team',['Đội 1','Đội 2']);assert.equal(await page.locator('[data-hnl-library-row]').count(),2);
  await choose('source',['Quân số','Mặt bằng']);assert.equal(await page.locator('[data-hnl-library-row]').count(),1);
  await page.getByRole('button',{name:'Đặt lại bộ lọc',exact:true}).click();assert.equal(await page.locator('[data-hnl-library-row]').count(),4);
  // A filter must remove hidden selections immediately; switching view retains matching selection.
  const rowA=page.locator('[data-hnl-library-row="photo:a"]'),rowB=page.locator('[data-hnl-library-row="photo:b"]');
  await rowA.getByRole('checkbox').check();await rowB.getByRole('checkbox').check();
  await choose('source',['Quân số']);
  assert.equal(await rowA.getByRole('checkbox').isChecked(),true);
  assert.match(await page.locator('[data-hnl-library-pagination="top"]').textContent(),/Đã chọn 1\/30/);
  await page.getByLabel('Kiểu hiển thị ảnh').selectOption('details');
  assert.equal(await rowA.getByRole('checkbox').isChecked(),true);
  assert.equal(await rowA.locator('[data-hnl-library-filename]').textContent(),'a.png');
  await page.getByLabel('Kiểu hiển thị ảnh').selectOption('list');
  await page.getByRole('button',{name:'Đặt lại bộ lọc',exact:true}).click();
  assert.equal(await rowB.getByRole('checkbox').isChecked(),false);
  assert.equal(await rowA.getByRole('checkbox').isChecked(),true);
  await page.getByRole('button',{name:'Bỏ chọn',exact:true}).click();
  await page.screenshot({path:out+'/'+profile+'-filter-search-layout.png',fullPage:true});
  const layout=await page.locator('[data-hnl-quick-view-sort-toolbar]').evaluate(el=>{
    const view=el.querySelector('select[aria-label="Kiểu hiển thị ảnh"]').getBoundingClientRect();
    const sort=el.querySelector('[data-hnl-quick-view-sort-controls]').getBoundingClientRect();
    return {direction:getComputedStyle(el).flexDirection,fits:el.scrollWidth<=el.clientWidth+1,viewTop:view.top,viewBottom:view.bottom,viewRight:view.right,sortTop:sort.top,sortBottom:sort.bottom,sortLeft:sort.left};
  });
  assert(layout.fits,'View/sort toolbar must not overflow');
  if(width>=1024){assert.equal(layout.direction,'row');assert(layout.viewRight<=layout.sortLeft&&layout.viewTop<layout.sortBottom&&layout.viewBottom>layout.sortTop,'Desktop view and QuickSort share a row');}
  else{assert.equal(layout.direction,'column');assert(layout.viewBottom<=layout.sortTop,'Mobile stacked toolbar');}
  await page.getByLabel('Kiểu hiển thị ảnh').selectOption('details');
  const columns=await page.locator('[data-hnl-library-details] th').allTextContents();
  assert.equal(columns.length,10);assert(columns.includes('Ghi chú')&&columns.includes('STT'));assert(!columns.includes('ID bản ghi')&&!columns.includes('Ghi chú ảnh')&&!columns.includes('Ghi chú bản ghi'));
  const notes=await page.locator('[data-hnl-library-row="photo:a"] [data-hnl-library-note]').textContent();
  assert(notes.includes('Ảnh: Ghi chú a')&&notes.includes('Bản ghi: Ghi chú đội'));
  await page.screenshot({path:out+'/'+profile+'-compact-toolbar-details.png',fullPage:true});
  await page.getByLabel('Kiểu hiển thị ảnh').selectOption('list');
  if(width>600){await page.getByRole('button',{name:'Tên ảnh',exact:true}).click();await page.getByRole('button',{name:'Mặc định',exact:true}).click();}
  else{await page.getByLabel('Chọn tiêu chí sắp xếp').selectOption('name');await page.getByLabel('Chọn tiêu chí sắp xếp').selectOption('');}
  await choose('source',['Kho vật tư']);assert.equal(await page.locator('article').count(),1);
  await choose('source',[]);
  await page.getByLabel('Tìm ảnh').fill('Ghi chú đội');assert.equal(await page.locator('article').count(),1);
  await page.getByLabel('Tìm ảnh').fill('');
  await page.waitForTimeout(500);assert.deepEqual([...binaryReads],[],'Filtering must not request original bytes');
  await page.screenshot({path:out+'/'+profile+'-before.png',fullPage:true});
  await page.getByRole('button',{name:'Xem Khung xương',exact:true}).click();
  await page.locator('[data-hnl-library-full-preview]').waitFor({timeout:30000});
  assert.deepEqual([...binaryReads],[a+'/photos/a'],'Only the clicked image may be fetched');
  const previewBytes=await page.getByAltText('Ảnh đầy đủ').evaluate(async el=>{const b=await (await fetch(el.src)).arrayBuffer();return btoa(String.fromCharCode(...new Uint8Array(b)));});
  assert.equal(previewBytes,png,'Preview contains the clicked original bytes');
  assert.deepEqual(await cached(),[false,false,false],'Gallery preview does not write persistent image cache');
  await page.screenshot({path:out+'/'+profile+'-preview.png',fullPage:true});
  await page.getByRole('button',{name:'Đóng ảnh',exact:true}).click();
  await choose('source',['Mặt bằng']);assert.equal(await page.locator('article').count(),1);
  await page.getByRole('button',{name:'Xem Tầng 1',exact:true}).click();await page.locator('[data-hnl-library-full-preview]').waitFor({timeout:30000});
  const floorBytes=await page.getByAltText('Ảnh đầy đủ').evaluate(async el=>{const b=await (await fetch(el.src)).arrayBuffer();return btoa(String.fromCharCode(...new Uint8Array(b)));});assert.equal(floorBytes,png);
  await page.getByRole('button',{name:'Đóng ảnh',exact:true}).click();
  const floorDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Tải ảnh',exact:true}).click();const floorFile=await floorDownload;await floorFile.saveAs(out+'/'+profile+'-floor.png');assert.equal(readFileSync(out+'/'+profile+'-floor.png').toString('base64'),png);
  await choose('source',[]);
  const single=page.waitForEvent('download');await page.getByRole('button',{name:'Tải ảnh',exact:true}).first().click();const f=await single;await f.saveAs(out+'/'+profile+'-single.png');assert.equal(readFileSync(out+'/'+profile+'-single.png').toString('base64'),png);
  await page.getByRole('button',{name:'Chọn trang này',exact:true}).click();const zip=page.waitForEvent('download');await page.getByRole('button',{name:'Tải ảnh đã chọn',exact:true}).click();const z=await zip;await z.saveAs(out+'/'+profile+'-batch.zip');
  execFileSync('python3',['-c','import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None and len(z.namelist())==5; assert "Danh-sach-va-ghi-chu.csv" in z.namelist()',out+'/'+profile+'-batch.zip']);
  for(const mode of ['extra-large','large','medium','small']){
    await page.getByLabel('Kiểu hiển thị ảnh').selectOption(mode);
    const card=page.locator('[data-hnl-library-manual-view="photo:a"]');await card.scrollIntoViewIfNeeded();
    const thumb=card.locator('[data-hnl-library-thumbnail-image]');
    await thumb.waitFor({timeout:30000});
    await page.waitForFunction(()=>[...document.querySelectorAll('[data-hnl-library-thumbnail-image]')].some(e=>e.complete&&e.naturalWidth>0));
    assert(await thumb.evaluate(el=>el.naturalWidth<=384&&el.naturalHeight<=384));
    assert.equal(await card.locator('img').count(),1);
    await page.screenshot({path:out+'/'+profile+'-'+mode+'.png'});
  }
  await page.getByLabel('Kiểu hiển thị ảnh').selectOption('list');assert.equal(await page.locator('[data-hnl-library-thumbnail]').count(),0);
  await page.screenshot({path:out+'/'+profile+'.png',fullPage:true});
  // Interrupt actual async preview/download handlers synchronously before their first
  // awaited server read completes. The event intentionally does not change navigator
  // connectivity, so stale callbacks must still be rejected after reconnect.
  let interruptedDownloads=0;const countInterrupted=()=>{interruptedDownloads++;};
  page.on('download',countInterrupted);
  for(const action of ['Xem ','Tải ảnh']){
    await page.evaluate(action=>{
      const button=[...document.querySelectorAll('[data-hnl-library-row] button')].find(b=>b.getAttribute('aria-label')?.startsWith(action));
      if(!button)throw Error('Missing interruption target '+action);
      button.click();window.dispatchEvent(new Event('offline'));
    },action);
    await page.getByText('Thư viện ảnh cần kết nối và quyền dự án đã xác minh.',{exact:true}).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    const refresh=page.getByRole('button',{name:'Tải lại',exact:true});
    await refresh.waitFor();assert.equal(await refresh.isEnabled(),true,'Reconnect must not leave the library busy');
    await refresh.click();await page.getByText('1–4 / 4 ảnh · Đã chọn 0/30',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-hnl-library-full-preview]').count(),0);
    assert.equal(await page.getByText('Đang tải ảnh đầy đủ...',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Tải ảnh',exact:true}).first().isEnabled(),true);
  }
  await ctx.setOffline(true);await page.waitForFunction(()=>!document.querySelector('article'));await ctx.setOffline(false);
  const refresh=page.getByRole('button',{name:'Tải lại',exact:true});await refresh.waitFor();assert.equal(await refresh.isEnabled(),true);
  await refresh.click();await page.getByText('1–4 / 4 ảnh · Đã chọn 0/30',{exact:true}).waitFor();
  assert.equal(interruptedDownloads,0,'Cancelled operations must never export stale data');
  page.off('download',countInterrupted);
  const resumed=page.waitForEvent('download');await page.getByRole('button',{name:'Tải ảnh',exact:true}).first().click();
  const resumedFile=await resumed;await resumedFile.saveAs(out+'/'+profile+'-after-reconnect.png');
  assert.equal(readFileSync(out+'/'+profile+'-after-reconnect.png').toString('base64'),png);
  assert.deepEqual(errors,[]);report.push({width,height,dark,defaultList:true,listDetailsMetadataOnly:true,fourIconModesLazyThumbnail:true,multiFilter:true,quickSort:true,compactToolbar:true,mergedNotes:true,standardBorders:true,floorPlan:true,viewer:true,scope:true,filter:true,fullPreview:true,singleExactBytes:true,zip:true,offlineHide:true});
  await ctx.close();
 }
 // Fresh viewer: no manual preview/download has run. Auto-load only after selecting icon mode.
 const thumbCtx=await browser.newContext({viewport:{width:393,height:852}});
 await thumbCtx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const thumbReads=traceBinaryReads(thumbCtx);
 const tp=await thumbCtx.newPage();
 await tp.goto(origin+'/scripts/fixtures/project-photo-library/index.html');
 await tp.getByText('1–4 / 4 ảnh · Đã chọn 0/30',{exact:true}).waitFor({timeout:30000});
 const freshCached=()=>tp.evaluate(async()=>{const {getPhotoBlob}=await import('/src/utils/photoStorage.ts');return Boolean(await getPhotoBlob('a'));});
 assert.equal(await freshCached(),false);assert.deepEqual([...thumbReads],[]);
 await tp.getByLabel('Kiểu hiển thị ảnh').selectOption('large');
 const freshCard=tp.locator('[data-hnl-library-manual-view="photo:a"]');
 await freshCard.scrollIntoViewIfNeeded();
 await freshCard.locator('[data-hnl-library-thumbnail-image]').waitFor({timeout:30000});
 assert(thumbReads.has(a+'/photos/a'),'Visible thumbnail requests authorized data without a click');
 assert.equal(await freshCached(),false,'Thumbnail does not write persistent image cache');
 await tp.getByLabel('Kiểu hiển thị ảnh').selectOption('details');
 assert.equal(await tp.locator('[data-hnl-library-thumbnail]').count(),0);
 await tp.reload();await tp.getByLabel('Kiểu hiển thị ảnh').waitFor();
 assert.equal(await tp.getByLabel('Kiểu hiển thị ảnh').inputValue(),'details','Explicit preference persists');
 await thumbCtx.close();report.push({freshAutoThumbnail:true,metadataModeCleanup:true,explicitPreference:true});
 const viewCtx=await browser.newContext({viewport:{width:1366,height:768}});
 await viewCtx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const vp=await viewCtx.newPage(),harness=origin+'/scripts/fixtures/project-photo-library/index.html?viewHarness=1';
 await vp.goto(harness);await vp.getByRole('button',{name:'Đổi số lượng'}).waitFor();
 assert.equal(await vp.locator('[data-hnl-quick-view-sort-toolbar]').count(),0);
 await vp.getByRole('button',{name:'Đổi số lượng'}).click();await vp.getByLabel('Kiểu hiển thị').selectOption('list');
 assert.equal(await vp.getByRole('button',{name:'Tên',exact:true}).count(),1);
 await vp.getByRole('button',{name:'Đổi số lượng'}).click();assert.equal(await vp.locator('[data-hnl-quick-view-sort-toolbar]').count(),0);
 assert.equal(await vp.locator('[data-hnl-fixture-view-mode]').textContent(),'list');
 await vp.reload();await vp.getByRole('button',{name:'Đổi số lượng'}).click();assert.equal(await vp.getByLabel('Kiểu hiển thị').inputValue(),'list');
 await vp.goto(harness+'&scope=B');await vp.getByRole('button',{name:'Đổi số lượng'}).click();assert.equal(await vp.getByLabel('Kiểu hiển thị').inputValue(),'card');
 await vp.evaluate(()=>localStorage.setItem('hnl:fixture:view:B','invalid'));await vp.reload();await vp.getByRole('button',{name:'Đổi số lượng'}).click();assert.equal(await vp.getByLabel('Kiểu hiển thị').inputValue(),'card');
 await viewCtx.close();report.push({sharedViewThreshold:true,perModulePreference:true,invalidPreferenceFallback:true});
 const ctx=await browser.newContext();await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());const page=await ctx.newPage();
 await page.goto(origin+'/scripts/fixtures/project-photo-library/index.html?project=B');await page.getByText('Không đọc được danh sách ảnh đã xác minh. Hãy thử tải lại.',{exact:true}).waitFor({timeout:30000});assert.equal(await page.locator('article').count(),0);await ctx.close();report.push({nonMemberDenied:true});
 const paginationCtx=await browser.newContext({viewport:{width:393,height:852}});
 await paginationCtx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 // No preference injected: exercise the production default.
 const p=await paginationCtx.newPage();await p.goto(origin+'/scripts/fixtures/project-photo-library/index.html?project=C');
 await p.getByText('1–30 / 107 ảnh · Đã chọn 0/30',{exact:true}).waitFor({timeout:30000});
 const count=()=>p.locator('[data-hnl-library-row]').count(),nav=p.locator('[data-hnl-library-pagination="top"]');
 assert.equal(await count(),30);assert.equal(await nav.locator('[data-hnl-library-page]').textContent(),'1/4');
 assert.equal(await p.locator('[data-hnl-library-pagination="bottom"]').count(),1,'Long paginated lists retain bottom controls');
 await nav.getByRole('button',{name:'Cuối',exact:true}).click();assert.equal(await count(),17);
 await nav.getByRole('button',{name:'Đầu',exact:true}).click();assert.equal(await count(),30);
 for(const [size,expected,pages] of [['50',50,'1/3'],['100',100,'1/2'],['all',107,'1/1']]){
   await p.getByLabel('Số ảnh mỗi trang').selectOption(size);assert.equal(await count(),expected);assert.equal(await nav.locator('[data-hnl-library-page]').textContent(),pages);
   assert.equal(await nav.getByRole('button',{name:'Chọn tối đa 30 ảnh',exact:true}).count(),1,'Batch limit must be clear even for 50/100 images');
 }
 await p.getByLabel('Kiểu hiển thị ảnh').selectOption('details');assert.equal(await count(),107);
 await p.getByRole('button',{name:'Chọn tối đa 30 ảnh',exact:true}).click();assert.equal(await p.locator('input[type=checkbox]:checked').count(),30);
 await p.getByLabel('Kiểu hiển thị ảnh').selectOption('list');assert.equal(await p.locator('input[type=checkbox]:checked').count(),30);
 assert.equal(await p.locator('[data-hnl-project-photo-library] img').count(),0);
 await p.getByLabel('Tìm ảnh').fill('Ảnh 106');assert.equal(await count(),1);
 await p.getByLabel('Tìm ảnh').fill('');await p.getByLabel('Kiểu hiển thị ảnh').selectOption('details');
 await p.reload();await p.getByText('1–30 / 107 ảnh · Đã chọn 0/30',{exact:true}).waitFor({timeout:30000});
 assert.equal(await p.getByLabel('Kiểu hiển thị ảnh').inputValue(),'details');assert.equal(await count(),30);
 await p.screenshot({path:out+'/pagination-mobile.png',fullPage:true});await paginationCtx.close();
 report.push({pagination:true,all107:true,selectionLimit:true,viewPreference:true,sixModes:true});
 assert.deepEqual(await snapshot(),before,'Library must not mutate photo documents');
 // Only the isolated emulator fixture is altered, to simulate a document changed after listing.
 const mismatchCtx=await browser.newContext({acceptDownloads:true});
 await mismatchCtx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const mp=await mismatchCtx.newPage();
 await mp.goto(origin+'/scripts/fixtures/project-photo-library/index.html');
 await mp.getByText('1–4 / 4 ảnh · Đã chọn 0/30',{exact:true}).waitFor({timeout:30000});
 const changed=await fetch(base+a+'/photos/a?updateMask.fieldPaths=id',{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{id:{stringValue:'conflicting-id'}}})});
 assert(changed.ok,await changed.text());
 const afterFixtureChange=await snapshot();
 await mp.getByRole('button',{name:'Xem Khung xương',exact:true}).click();
 await mp.getByText('Không tải được bản ảnh đầy đủ.',{exact:true}).waitFor({timeout:30000});
 assert.equal(await mp.locator('[data-hnl-library-full-preview]').count(),0);
 let unexpectedDownloads=0;mp.on('download',()=>unexpectedDownloads++);
 await mp.locator('[data-hnl-library-row="photo:a"]').getByRole('button',{name:'Tải ảnh',exact:true}).click();
 await mp.getByText('ID ảnh không khớp với bản ghi đã xác minh.',{exact:true}).waitFor({timeout:30000});
 assert.equal(unexpectedDownloads,0);
 assert.equal(await mp.evaluate(async()=>{const {getPhotoBlob}=await import('/src/utils/photoStorage.ts');return Boolean(await getPhotoBlob('a'));}),false,'Conflicting ID must not load binary');
 assert.deepEqual(await snapshot(),afterFixtureChange,'Denied read must not modify fixture data');
 await mp.getByRole('button',{name:'Tải lại',exact:true}).click();
 await mp.getByText('1–3 / 3 ảnh · Đã chọn 0/30',{exact:true}).waitFor({timeout:30000});
 assert.equal(await mp.locator('[data-hnl-library-row="photo:a"]').count(),0);
 await mismatchCtx.close();report.push({conflictingEmbeddedIdDenied:true,deniedBinaryRead:true});


 // Mutations use the same real Firestore Rules in the isolated emulator.
 for(const role of ['ADMIN','EDITOR'])await seed(a+'/members/'+role.toLowerCase()+'@hnl.test',{email:role.toLowerCase()+'@hnl.test',role,active:true,assignedAt:1});
 async function read(path){const r=await fetch(base+path,{headers:{Authorization:'Bearer owner'}});if(!r.ok)throw Error(await r.text());return (await r.json()).fields;}
 const fixedParent=await read(a+'/inventory/I'),fixedChunk=await read(a+'/photos/b/chunks/0'),fixedFloor=await read(a+'/floor_plans/F');
 const beforeMutation=await read(a+'/photos/b');
 async function rolePage(role,width=393){
   const ctx=await browser.newContext({viewport:{width,height:852}});
   await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
   const page=await ctx.newPage();await page.goto(origin+'/scripts/fixtures/project-photo-library/index.html?role='+role);
   await page.locator('[data-hnl-library-row="photo:b"]').waitFor({timeout:30000});return {ctx,page};
 }
 const viewer=await rolePage('VIEWER');
 assert.equal(await viewer.page.getByRole('button',{name:/Xóa ảnh đã chọn|Ảnh đã xóa/}).count(),0);
 assert.equal(await viewer.page.getByRole('button',{name:'Xóa Xuất kho: Tấm'}).count(),0);
 // Bypass the UI to prove the server, not the button, refuses VIEWER writes.
 assert(await viewer.page.evaluate(async()=>{
   const {mutateLibraryPhoto}=await import('/src/lib/projectPhotoLibraryLifecycle.ts');
   const {getCurrentRealFirebaseUser}=await import('/src/lib/firebase.ts');
   try{await mutateLibraryPhoto('library-golden-A',getCurrentRealFirebaseUser().uid,{key:'photo:b',source:'inventory',photo:{id:'b',projectId:'library-golden-A',entityId:'I',entityType:'inventory',category:'warehouse_receipt',updatedAt:1}},'delete',()=>true);return false;}catch{return true;}
 }));
 assert.deepEqual(await read(a+'/photos/b'),beforeMutation);await viewer.ctx.close();
 const editor=await rolePage('EDITOR');
 const ep=editor.page;
 // The earlier mismatched embedded ID fixture deliberately excluded photo:a.
 await ep.getByText('1–3 / 3 ảnh · Đã chọn 0/30',{exact:true}).waitFor();
 const expectedRoleRows=['floor:F','photo:b','photo:c'];
 // Exercise action layout at narrow phone and tablet/desktop widths without changing any data.
 for(const width of [320,393,1366]){
   await ep.setViewportSize({width,height:852});
   const navigation=ep.locator('[data-hnl-library-pagination="top"] [data-hnl-library-page-buttons]');
   const navLayout=await navigation.evaluate(el=>{
     const children=[...el.children].map(child=>child.getBoundingClientRect());
     return {oneRow:children.every(r=>Math.abs((r.y+r.height/2)-(children[0].y+children[0].height/2))<=1),fits:el.scrollWidth<=el.clientWidth+1};
   });
   assert(navLayout.oneRow&&navLayout.fits,'Pagination buttons stay together at '+width+'px');
   for(const mode of ['list','extra-large','large','medium','small']){
     await ep.getByLabel('Kiểu hiển thị ảnh').selectOption(mode);
     const layout=await ep.locator('[data-hnl-project-photo-library]').evaluate(root=>{
       const rows=[...root.querySelectorAll('[data-hnl-library-row]')];
       const fits=rows.every(row=>row.scrollWidth<=row.clientWidth+1&&[...row.querySelectorAll('button')].every(btn=>{const r=row.getBoundingClientRect(),b=btn.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1;}));
       return {fits,ids:rows.map(row=>row.getAttribute('data-hnl-library-row')).sort(),rootFits:root.scrollWidth<=root.clientWidth+1};
     });
     assert(layout.fits&&layout.rootFits,'Photo card actions stay inside panel '+width+' '+mode+' '+JSON.stringify(layout));
     assert.deepEqual(layout.ids,expectedRoleRows,'Mode keeps the exact verified IDs');
   }
   await ep.screenshot({path:out+'/editor-display-'+width+'.png',fullPage:true});
 }
 await ep.setViewportSize({width:393,height:852});
 await ep.getByLabel('Kiểu hiển thị ảnh').selectOption('list');
 await ep.getByRole('button',{name:'Chọn trang này'}).click();
 assert(await ep.getByRole('button',{name:'Xóa ảnh đã chọn'}).isDisabled(),'Mixed floor selection may not be deleted');
 await ep.getByRole('button',{name:'Bỏ chọn'}).click();
 assert.equal(await ep.locator('[data-hnl-library-row="floor:F"]').getByRole('button',{name:/Xóa/}).count(),0);
 await ep.getByRole('button',{name:'Xóa Xuất kho: Tấm'}).click();
 await ep.getByRole('button',{name:'Hủy',exact:true}).click();
 assert.deepEqual(await read(a+'/photos/b'),beforeMutation);
 await ep.locator('[data-hnl-library-row="photo:b"] input').check();
 await ep.locator('[data-hnl-library-row="photo:c"] input').check();
 await ep.getByRole('button',{name:'Xóa ảnh đã chọn'}).click();
 await ep.getByRole('button',{name:'Xóa 2 ảnh',exact:true}).click();
 await ep.getByText('Xóa thành công 2/2 ảnh.',{exact:true}).waitFor({timeout:30000});
 assert.equal(await ep.locator('[data-hnl-library-row="photo:b"]').count(),0);
 assert.equal((await read(a+'/photos/b')).deleted.booleanValue,true);
 assert.equal((await read(a+'/photos/c')).deleted.booleanValue,true);
 assert.deepEqual(await read(a+'/inventory/I'),fixedParent);
 assert.deepEqual(await read(a+'/photos/b/chunks/0'),fixedChunk);
 assert.deepEqual(await read(a+'/floor_plans/F'),fixedFloor);
 await ep.screenshot({path:out+'/editor-delete-mobile.png',fullPage:true});await ep.goto(origin+'/scripts/fixtures/project-photo-library/index.html?role=EDITOR&settings=1');
 await ep.locator('[data-hnl-settings-sheet-trigger="trash-recovery-card"]').click();
 await ep.locator('[data-hnl-settings-sheet="trash-recovery-card"]').waitFor();
 assert.equal(await ep.locator('[data-hnl-trash-photo-section]').count(),0);
 await editor.ctx.close();
 const adminCtx=await browser.newContext({viewport:{width:1366,height:768}});
 await adminCtx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const ap=await adminCtx.newPage();await ap.goto(origin+'/scripts/fixtures/project-photo-library/index.html?role=ADMIN&settings=1');
 const photoCard=ap.locator('[data-hnl-settings-sheet-trigger="project-photo-library"]');
 const trashCard=ap.locator('[data-hnl-settings-sheet-trigger="trash-recovery-card"]');
 await photoCard.click();await ap.locator('[data-hnl-photo-scope="active"] [data-hnl-library-row="floor:F"]').waitFor({timeout:30000});
 assert.equal(await ap.locator('[data-hnl-photo-scope="active"] [data-hnl-library-row="photo:b"]').count(),0);
 assert.equal(await ap.getByRole('button',{name:'Ảnh đã xóa',exact:true}).count(),0);
 await ap.getByRole('button',{name:'Đóng Thư viện ảnh dự án'}).click();
 await trashCard.click();
 const trashSection=ap.locator('[data-hnl-trash-photo-section]');
 await trashSection.getByText('Ảnh đã xóa (3)',{exact:true}).waitFor({timeout:30000});
 assert.equal(await trashSection.locator('[data-hnl-photo-scope="trash"]').count(),1);
 assert.equal(await trashSection.getByRole('button',{name:/Tải ảnh|Xóa ảnh|Xem /}).count(),0);
 assert.equal(await trashSection.locator('[data-hnl-library-row]').count(),3);
 assert.equal(await trashSection.locator('[data-hnl-library-filters],[data-hnl-library-pagination]').count(),0);
 assert.equal(await trashSection.getByRole('button',{name:/Xóa vĩnh viễn/}).count(),3);
 assert.equal(await ap.locator('[data-hnl-settings-sheet="trash-recovery-card"] [data-hnl-photo-scope="active"]').count(),0);
 await ap.locator('[data-hnl-library-row="photo:b"]').waitFor({timeout:30000});
 await ap.locator('[data-hnl-library-row="photo:b"]').getByRole('button',{name:'Khôi phục Xuất kho: Tấm'}).click();
 await ap.getByRole('button',{name:'Khôi phục 1 ảnh',exact:true}).click();
 await ap.getByText('Khôi phục thành công 1/1 ảnh.',{exact:true}).waitFor({timeout:30000});
 await trashSection.getByText('Ảnh đã xóa (2)',{exact:true}).waitFor();
 const restored=await read(a+'/photos/b');assert.equal(restored.deleted.booleanValue,false);assert.equal(restored.binaryUploadState.stringValue,'ready');
 assert.equal(restored.revision.integerValue,'2');assert.deepEqual(await read(a+'/photos/b/chunks/0'),fixedChunk);
 // Make the retained legacy binary incomplete; restoration must leave the tombstone intact.
 const absent=await fetch(base+a+'/photos/c/chunks/0',{method:'DELETE',headers:{Authorization:'Bearer owner'}});assert(absent.ok);
 await ap.locator('[data-hnl-library-row="photo:c"]').getByRole('button',{name:/Khôi phục/}).click();
 await ap.getByRole('button',{name:'Khôi phục 1 ảnh',exact:true}).click();
 await ap.getByText(/Khôi phục thành công 0\/1 ảnh/).waitFor({timeout:30000});
 assert.equal((await read(a+'/photos/c')).deleted.booleanValue,true);
 await ap.screenshot({path:out+'/admin-restore-desktop.png',fullPage:true});
 await ap.setViewportSize({width:393,height:852});
 assert(await trashSection.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Photo trash must not overflow mobile');
 await ap.screenshot({path:out+'/admin-trash-mobile.png',fullPage:true});
 await ap.locator('[data-hnl-library-row="photo:c"]').getByRole('button',{name:/Xóa vĩnh viễn/}).click();
 await ap.getByRole('button',{name:'Xóa vĩnh viễn 1 ảnh',exact:true}).click();
 await ap.getByText('Xóa vĩnh viễn thành công 1/1 ảnh.',{exact:true}).waitFor({timeout:30000});
 await trashSection.getByText('Ảnh đã xóa (1)',{exact:true}).waitFor();
 const discarded=await read(a+'/photos/c');
 assert(discarded.trashDiscardedAt.integerValue);assert.equal(discarded.chunkCount.integerValue,'0');
 await trashSection.getByRole('button',{name:'Dọn ảnh đã xóa',exact:true}).click();
 await ap.getByRole('button',{name:'Xóa vĩnh viễn',exact:true}).click();
 await trashSection.getByText('Ảnh đã xóa (0)',{exact:true}).waitFor({timeout:30000});
 assert.equal(await trashSection.locator('[data-hnl-library-row]').count(),0);
 await ap.getByRole('button',{name:'Đóng Thùng rác'}).click();
 await photoCard.click();await ap.locator('[data-hnl-library-row="photo:b"]').waitFor();
 await ap.getByRole('button',{name:'Xóa Xuất kho: Tấm'}).click();
 // Change the server row after selecting: stale confirmation must fail without mutation.
 await seed(a+'/photos/b',{id:'b',projectId:'library-golden-A',entityType:'inventory',entityId:'I',category:'warehouse_receipt',fileName:'b.png',mimeType:'image/png',caption:'Changed by another device',createdAt:1,updatedAt:Date.now()+10,revision:3,chunkCount:1,binaryUploadState:'ready'});
 await ap.getByRole('button',{name:'Xóa 1 ảnh',exact:true}).click();
 await ap.getByText(/Xóa thành công 0\/1 ảnh/).waitFor({timeout:30000});
 assert.notEqual((await read(a+'/photos/b')).deleted?.booleanValue,true);
 await adminCtx.close();
 report.push({viewerWriteDenied:true,editorSoftDelete:true,batch:true,cancel:true,adminRestore:true,unifiedSettingsTrash:true,activeLibraryNoTrashToggle:true,trashCountUpdates:true,mobileViewFullWidth:true,missingBinaryDenied:true,staleDenied:true,originalParentUnchanged:true,chunksPreserved:true,floorProtected:true});
 writeFileSync(out+'/report.json',JSON.stringify({status:'PASS',checks:report},null,2));console.log('PASS actual library component, emulator VIEWER, PC/mobile, filters, byte-exact exports, ZIP CRC, offline and cross-project denial');
}finally{await browser?.close();server.kill('SIGTERM');}
