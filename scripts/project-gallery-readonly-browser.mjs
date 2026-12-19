import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const project='demo-hnl-qltc-dev',origin='http://127.0.0.1:4217';
assert.equal(process.env.DEV_AUTO_TEST_ENV,'isolated-emulator');
assert.equal(process.env.VITE_FIREBASE_EMULATOR_PROJECT_ID,project);
const api='http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents/';
const body='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const p='projects/gallery-ro-A', other='projects/gallery-ro-B';
const useMockR2=process.env.HNL_TEST_MOCK_R2==='1';
const gateway='https://gallery-r2.invalid';
const photoKey='projects/gallery-ro-A/crew_records/C/gallery-ready.png';
const floorKey='projects/gallery-ro-A/floor_plans/F/gallery-floor.png';
const permittedKeys=new Set([photoKey,floorKey]);
const original=Buffer.from(body,'base64');

const field=v=>typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:typeof v==='object'?v:{stringValue:v};
const auth={Authorization:'Bearer owner'};
async function put(path,data){
 const fields=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,field(v)]));
 const r=await fetch(api+path,{method:'PATCH',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({fields})});assert(r.ok,await r.text());
}
async function snapshot(){const r=await fetch(api+p+'/photos',{headers:auth});assert(r.ok);return (await r.json()).documents.sort((a,b)=>a.name.localeCompare(b.name));}
for (const prefix of [p,other]) await put(prefix,{id:prefix.split('/')[1],name:'Gallery fixture',ownerUid:'fixture-owner',ownerEmail:'owner@hnl.test',createdAt:1,updatedAt:1});
for(const [email,role] of [['admin@hnl.test','ADMIN'],['viewer@hnl.test','VIEWER']])await put(p+'/members/'+email,{email,role,active:true,assignedAt:1});
await put(p+'/crew_records/C',{id:'C',teamName:'Đội mẫu'});
const floor={id:'F',floorName:'Tầng mẫu',uploadedAt:'2026-12-16',imageRevision:1,imageCloudRevision:1,storageProvider:'firestore-fallback',cloudFileId:'firestore:F',imageMimeType:'image/png',imageFileSize:Buffer.from(body,'base64').length};
if(useMockR2) Object.assign(floor,{storageProvider:'r2',storagePath:floorKey,cloudFileId:'r2:'+floorKey});
await put(p+'/floor_plans/F',floor); await put(p+'/floor_plan_images/F',{mimeType:'image/png',chunkCount:1});await put(p+'/floor_plan_images/F/chunks/0',{index:0,data:{bytesValue:body}});
for(const [id,extra] of [['ready',{}],['pending',{binaryUploadState:'pending'}],['deleted',{deleted:true,deletedAt:2}],['missing',{entityId:'gone'}]]){
 await put(p+'/photos/'+id,{id,projectId:'gallery-ro-A',entityType:'crewRecord',entityId:'C',category:'crew_progress',fileName:id+'.png',mimeType:'image/png',caption:'Ghi chú mẫu',createdAt:1,updatedAt:1,chunkCount:1,binaryUploadState:'ready',storageProvider:'firestore-fallback',...(useMockR2&&id==='ready'?{storageProvider:'r2',storagePath:photoKey,cloudFileId:'r2:'+photoKey,fileSize:original.length}:{}),...extra});
 await put(p+'/photos/'+id+'/chunks/0',{index:0,data:{bytesValue:body}});
}
await put(other+'/photos/private',{id:'private',projectId:'gallery-ro-B',entityType:'crewRecord',entityId:'C',category:'crew_progress',fileName:'other.png',chunkCount:1,binaryUploadState:'ready'});
const before=await snapshot();
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4217','--strictPort'],{stdio:'inherit',env:{...process.env,VITE_APP_ENV:'DEV',VITE_USE_FIREBASE_EMULATORS:'true',VITE_FIREBASE_EMULATOR_PROJECT_ID:project,VITE_FIREBASE_EMULATOR_HOST:'127.0.0.1',VITE_BINARY_STORAGE_PROVIDER:useMockR2?'r2':'firebase-storage',VITE_R2_GATEWAY_URL:useMockR2?gateway:''}});
let browser;
try {
 const url=origin+'/scripts/fixtures/gallery-readonly/';
 for(let i=0;i<120;i++){try{if((await fetch(url)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--no-proxy-server']}:{});
 for(const [role,width,height] of [['ADMIN',1280,800],['VIEWER',393,852]]){
   const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,locale:'vi-VN',acceptDownloads:true,serviceWorkers:'block'});

   const objects=[], prohibited=[];
   await ctx.route('**/*',async r=>{
     const u=new URL(r.request().url());
     if(u.origin===gateway){
       const method=r.request().method(), key=u.searchParams.get('key');
       const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization','access-control-allow-methods':'GET, OPTIONS'};
       if(method==='OPTIONS')return r.fulfill({status:204,headers});
       if(!useMockR2||method!=='GET'||u.pathname!=='/v1/object'||!permittedKeys.has(key)||!r.request().headers().authorization?.startsWith('Bearer ')){prohibited.push({method,path:u.pathname});return r.fulfill({status:403,headers});}
       objects.push(key);
       return r.fulfill({status:200,headers,contentType:'image/png',body:original});
     }
     return ['localhost','127.0.0.1'].includes(u.hostname)?r.continue():r.abort();
   });
   const page=await ctx.newPage();page.setDefaultTimeout(35000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url+'?role='+role+(useMockR2?'&mockR2=1':''),{waitUntil:'domcontentloaded'});
   await page.locator('[data-hnl-settings-sheet-trigger="project-photo-library"]').click();
   const panel=page.locator('[data-hnl-project-photo-library]');
   const crew=panel.locator('[data-hnl-library-row="photo:ready"]'),floor=panel.locator('[data-hnl-library-row="floor:F"]');
   await crew.waitFor();await floor.waitFor();
   assert.equal(await panel.locator('[data-hnl-library-row]').count(),2,'only active ready rows with parents');
   assert.equal(await panel.getByRole('button',{name:/Xóa|Khôi phục/i}).count(),0,'no mutation even for ADMIN');
   assert.equal(await panel.locator('img').count(),0,'list does not auto-download');
   await panel.locator('[data-hnl-library-filter="source"] button[aria-expanded]').click();
   await panel.getByRole('checkbox',{name:'Quân số',exact:true}).check();
   assert.equal(await panel.locator('[data-hnl-library-row]').count(),1);
   await panel.getByRole('checkbox',{name:'Tất cả nguồn',exact:true}).check();
   await panel.locator('[data-hnl-library-filter="source"] button[aria-expanded]').click();
   await panel.getByRole('combobox',{name:'Kiểu hiển thị ảnh'}).selectOption('details');
   await page.waitForFunction(()=>document.querySelectorAll('[data-hnl-library-row]').length===2);
   assert.deepEqual(objects,[],'no R2 binary reads from List, filter or Details');
   const one=page.waitForEvent('download');await crew.getByRole('button',{name:'Tải ảnh',exact:true}).click();
   assert.deepEqual(await readFile(await (await one).path()),Buffer.from(body,'base64'));
   await panel.getByRole('button',{name:'Chọn trang này',exact:true}).click();
   const batch=page.waitForEvent('download');await panel.getByRole('button',{name:'Tải ảnh đã chọn',exact:true}).click();
   const zip=await readFile(await (await batch).path());
   assert.equal(zip.readUInt32LE(),0x04034b50);
   assert(zip.includes(Buffer.from('Danh-sach-va-ghi-chu.csv')));
   assert.equal(zip.readUInt16LE(zip.length-12),3,'two originals plus CSV');
   if(useMockR2){assert.equal(objects[0],photoKey);assert(objects.includes(floorKey),'ZIP must include original R2-backed floor bytes');assert.equal(objects.length,3,'one explicit download and two originals in batch');}
   assert.deepEqual(prohibited,[],'no mutating or out-of-scope R2 requests');
   assert.deepEqual(errors,[]);
   console.log(role,width,'verified filters, original bytes, ZIP, no lifecycle');
   await ctx.close();
 }
 assert.deepEqual(await snapshot(),before);
 console.log('PASS exact read-only browser candidate; synthetic photo collection unchanged');
} finally {await browser?.close();server.kill();}
