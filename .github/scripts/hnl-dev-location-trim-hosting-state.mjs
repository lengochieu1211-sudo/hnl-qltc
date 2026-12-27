import {google} from 'googleapis';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
const [mode, dir]=process.argv.slice(2);
assert.ok(['before','recheck','rules','after'].includes(mode));
assert.ok(dir && path.isAbsolute(dir));
const DEV='hnl-qltc-dev';
const previous='99981ac9a16e563add372710e2731f98c26251b7'; // Require exact preceding release live before next scoped deploy.
const sha=process.env.APPROVED_SOURCE_SHA;
assert.match(sha,/^[a-f0-9]{40}$/);
const aliases=['https://hnl-qltc-dev.web.app','https://hnl-qltc-dev.firebaseapp.com'];
const prodOrigin='https://hnlqltc.web.app';
const hash=x=>createHash('sha256').update(x).digest('hex');
const normalize=x=>x.replace(/\r\n/g,'\n').trimEnd();
const joined=name=>path.join(dir,name);
const save=(name,value)=>fs.writeFile(joined(name),JSON.stringify(value,null,2)+'\n');
const load=async name=>JSON.parse(await fs.readFile(joined(name),'utf8'));
const baseRules=()=>fs.readFile(joined('prior-source.rules'),'utf8');
const auth=async(project,secret,scopes=['https://www.googleapis.com/auth/firebase.readonly'])=>{
 const account=JSON.parse(secret||'{}');
 assert.equal(account.type,'service_account');
 assert.equal(account.project_id,project);
 assert.ok(account.client_email&&account.private_key);
 const client=new google.auth.JWT({email:account.client_email,key:account.private_key,
  scopes});
 const raw=await client.getAccessToken();
 assert.ok(raw.token);
 return raw.token;
};
const headers=(token)=>token?{authorization:'Bearer '+token}:{};
async function get(url,token){
 for(let i=0;i<3;i++){
  const response=await fetch(url,{headers:headers(token),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(response.ok)return Buffer.from(await response.arrayBuffer());
  if(response.status>=500&&i<2){await new Promise(r=>setTimeout(r,1250));continue;}
  throw Error('GET failed on '+new URL(url).pathname+': '+response.status);
 }
}
const read=async(url,token)=>JSON.parse(await get(url,token));
async function ruleState(project,secret){
 const token=await auth(project,secret);
 const origin='https://firebaserules.googleapis.com/v1/';
 const releaseName='projects/'+project+'/releases/cloud.firestore';
 const release=await read(origin+releaseName,token);
 assert.equal(release.name,releaseName);
 const ruleName=release.rulesetName;
 assert.ok(typeof ruleName==='string'&&ruleName.startsWith('projects/'+project+'/rulesets/'));
 assert.match(ruleName.slice(('projects/'+project+'/rulesets/').length),/^[a-zA-Z0-9_-]+$/);
 const ruleset=await read(origin+ruleName,token);
 assert.equal(ruleset.name,ruleName);
 assert.equal(ruleset.source?.files?.length,1,'Unexpected number of source rule files');
 const file=ruleset.source.files[0];
 assert.equal(typeof file.content,'string');
 return {release,rulesetName:ruleName,source:file.content,contentSha256:hash(normalize(file.content))};
}
const publicRuleState=({release,rulesetName,contentSha256})=>({release,rulesetName,contentSha256});
const devRules=()=>ruleState(DEV,process.env.FIREBASE_DEV_SA);
function manifest(j,expected){
 assert.equal(j.environment,'DEV');assert.equal(j.firebaseProjectId,DEV);assert.equal(j.gitCommit,expected);
 return j;
}
const marker=(origin,expected)=>read(origin+'/hnl-dev-release.json?catalog='+sha).then(j=>manifest(j,expected));
function entry(html){
 const value=html.toString().match(/src="(\/assets\/[A-Za-z0-9_.-]+\.js)"/)?.[1];
 assert.ok(value,'No hashed JS entry');
 return value;
}
async function production(){
 const html=await get(prodOrigin+'/?catalog='+sha);
 const entryPath=entry(html);
 return {indexSha256:hash(html),entryPath,entrySha256:hash(await get(prodOrigin+entryPath+'?catalog='+sha))};
}

// No preview channel required: the original DEV live version remains in Hosting
// history and we also preserve independently obtained bytes from both aliases.
// Never create/delete/overwrite a Hosting channel in this step.
const hostingApi='https://firebasehosting.googleapis.com/v1beta1/';
const hostingToken=()=>auth(DEV,process.env.FIREBASE_DEV_SA,['https://www.googleapis.com/auth/cloud-platform']);
async function liveHosting(token){
 const channel=await read(hostingApi+'sites/'+DEV+'/channels/live',token);
 assert.equal(channel.name,'sites/'+DEV+'/channels/live');
 const release=channel.release;
 assert.ok(release?.name&&release.version?.name);
 assert.match(release.version.name,new RegExp('^sites/'+DEV+'/versions/[A-Za-z0-9_-]+$'));
 assert.match(release.name,new RegExp('^sites/'+DEV+'/(?:channels/live/)?releases/[A-Za-z0-9_-]+$'));
 return {releaseName:release.name,versionName:release.version.name,releaseTime:release.releaseTime,retainedReleaseCount:channel.retainedReleaseCount??null};
}
async function backupLiveHosting(liveManifest){
 const token=await hostingToken();
 const state=await liveHosting(token);
 const version=await read(hostingApi+state.versionName,token);
 assert.equal(version.name,state.versionName);
 assert.equal(version.status,'FINALIZED');
 const files=[];let pageToken='';
 do {
  const query=new URLSearchParams({pageSize:'1000',...(pageToken?{pageToken}:{})});
  const page=await read(hostingApi+state.versionName+'/files?'+query,token);
  assert.ok(Array.isArray(page.files)&&page.files.length>0);
  files.push(...page.files);pageToken=page.nextPageToken||'';
  assert.ok(files.length<=2000,'Too many Hosting files for bounded backup');
 }while(pageToken);
 if(version.fileCount!=null)assert.equal(Number(version.fileCount),files.length,'Hosting version file count mismatch');
 const byPath=new Map();
 for(const item of files){
  assert.ok(typeof item.path==='string'&&item.path.startsWith('/')&&!item.path.includes(String.fromCharCode(92))&&!/[\u0000-\u001f]/.test(item.path));
  assert.ok(item.path.slice(1).split('/').every(x=>x&&x!=='.'&&x!=='..'),'Unsafe Hosting path');
  assert.match(item.hash,/^[a-f0-9]{64}$/);
  assert.ok(!byPath.has(item.path),'Duplicate Hosting path');
  byPath.set(item.path,item.hash);
 }
 for(const p of ['/index.html','/hnl-dev-release.json',liveManifest.entryPath,liveManifest.catalogPath,liveManifest.refreshBridgePath])assert.ok(byPath.has(p),'Missing critical prior Hosting file '+p);
 let bytes=0;const outputs=[];const fileList=[...byPath.entries()];const dest=joined('prior-live-assets');
 await fs.mkdir(dest,{recursive:true});
 for(let i=0;i<fileList.length;i+=6){
  await Promise.all(fileList.slice(i,i+6).map(async([file,hostingHash])=>{
   const resource=file==='/index.html'?'/':file.split('/').map(encodeURIComponent).join('/');
   const [a,b]=await Promise.all(aliases.map(origin=>get(origin+resource+'?priorBackup='+sha)));
   const digest=hash(a);
   assert.equal(digest,hash(b),'Prior Hosting aliases differ for '+file);
   if(file!=='/index.html'&&digest===liveManifest.indexSha256)assert.equal(hostingHash,byPath.get('/index.html'),'SPA fallback instead of asset '+file);
   bytes+=a.length;assert.ok(bytes<=512*1024*1024,'Prior Hosting snapshot exceeds safety size');
   const local=path.join(dest,file.slice(1));await fs.mkdir(path.dirname(local),{recursive:true});await fs.writeFile(local,a);
   const hostingHashMatched=hash(gzipSync(a,{level:9}))===hostingHash||digest===hostingHash;
   outputs.push({path:file,bytes:a.length,sha256:digest,hostingHash,hostingHashMatched});
  }));
 }
 outputs.sort((a,b)=>a.path.localeCompare(b.path));
 const checks=new Map(outputs.map(f=>[f.path,f.sha256]));
 assert.equal(checks.get('/index.html'),liveManifest.indexSha256);
 assert.equal(checks.get(liveManifest.entryPath),liveManifest.entrySha256);
 assert.equal(checks.get(liveManifest.catalogPath),liveManifest.catalogSha256);
 assert.equal(checks.get(liveManifest.refreshBridgePath),liveManifest.refreshBridgeSha256);
 assert.deepEqual(manifest(JSON.parse(await fs.readFile(path.join(dest,'hnl-dev-release.json'),'utf8')),previous),liveManifest);
 assert.deepEqual(await liveHosting(token),state,'Live release changed while backing up');
 for(const alias of aliases)assert.deepEqual(await marker(alias,previous),liveManifest);
 await save('prior-hosting-version.json',{...state,version:{name:version.name,status:version.status,config:version.config,fileCount:version.fileCount},files:outputs,bytes});
 console.log('Prior DEV Hosting snapshot: '+outputs.length+' files, '+bytes+' bytes, both aliases and four release hashes verified; '+outputs.filter(x=>x.hostingHashMatched).length+' Hosting hash matches; no channel created/deleted');
}
async function recheckLiveHostingBackup(){
 const state=await load('prior-hosting-version.json');
 const token=await hostingToken();
 const active=await liveHosting(token);
 assert.deepEqual(active,{releaseName:state.releaseName,versionName:state.versionName,releaseTime:state.releaseTime,retainedReleaseCount:state.retainedReleaseCount},'DEV live version changed after snapshot');
 for(const file of state.files){
  const body=await fs.readFile(joined('prior-live-assets/'+file.path.slice(1)));
  assert.equal(hash(body),file.sha256,'Prior backup damaged: '+file.path);
 }
}

if(mode==='before'){
 const active=await devRules();
 assert.equal(active.rulesetName,'projects/hnl-qltc-dev/rulesets/f25e0042-1eac-412b-85db-684feade0419','DEV prior Rules ID differs from verified release');
 assert.ok(active.contentSha256===hash(normalize(await baseRules())),'Active DEV Firestore Rules mismatch with reviewed baseline source');
 const live=await Promise.all(aliases.map(a=>marker(a,previous)));
 assert.deepEqual(live[0],live[1]);
 await fs.writeFile(joined('prior-active.rules'),active.source);
 await save('prior-dev-rules.json',publicRuleState(active));
 await save('prior-dev-hosting.json',live[0]);
 const prod=await production();
 assert.deepEqual(prod,{indexSha256:'b91aa12a3c78d391bda9627955b59efb1e207e4433f485713d984130a96d5ba2',entryPath:'/assets/index-CSv6nBja.js',entrySha256:'8fe0f11b1ce8223cca7b50253031a5a58accb27a964889a223fb30d8d7e50075'},'PROD differs from verified prior release');
 await save('prior-prod-state.json',prod);
 await backupLiveHosting(live[0]);
}
if(mode==='recheck'){
 const active=await devRules();
 assert.deepEqual(publicRuleState(active),await load('prior-dev-rules.json'),'Concurrent DEV Rules release detected');
 assert.ok(active.contentSha256===hash(normalize(await baseRules())),'Active DEV baseline Rules source changed');
 for(const alias of aliases)assert.deepEqual(await marker(alias,previous),await load('prior-dev-hosting.json'),'Concurrent DEV Hosting release detected');
 assert.deepEqual(await production(),await load('prior-prod-state.json'),'Concurrent PROD change detected');
 await recheckLiveHostingBackup();
}
if(mode==='rules'){
 const active=await devRules();
 assert.deepEqual(publicRuleState(active),await load('prior-dev-rules.json'),'DEV Rules changed unexpectedly');
 assert.equal(active.contentSha256,hash(normalize(await fs.readFile('firestore.rules','utf8'))),'DEV active Rules do not match candidate');
 await fs.writeFile(joined('new-active.rules'),active.source);
 await save('new-dev-rules.json',publicRuleState(active));
 assert.deepEqual(await production(),await load('prior-prod-state.json'),'PROD changed during DEV Rules release');
}
if(mode==='after'){
 const expected=JSON.parse(await fs.readFile('dist/hnl-dev-release.json','utf8'));
 for(const alias of aliases){
  assert.deepEqual(await marker(alias,sha),expected,'DEV release marker differs from exact build');
  const h=await get(alias+'/?catalog='+sha);
  assert.equal(hash(h),expected.indexSha256);
  assert.equal(entry(h),expected.entryPath);
  assert.equal(hash(await get(alias+expected.entryPath+'?catalog='+sha)),expected.entrySha256);
  const settings=await get(alias+expected.settingsPath+'?catalog='+sha);
  assert.equal(hash(settings),expected.settingsSha256);
  assert.ok(settings.toString().includes('Ví dụ: Long Thành, Đồng Nai'));
  assert.ok(!settings.toString().includes('Tự chèn vào báo cáo/ảnh liên quan; để trống thì không hiển thị dòng địa điểm.'));
  const app=await get(alias+expected.catalogPath+'?catalog='+sha);
  assert.equal(hash(app),expected.catalogSha256);
  assert.ok(app.toString().includes('Danh mục hạng mục con'));
  assert.ok(app.toString().includes('Lưu vào danh mục để dùng cho các căn khác.'));
  assert.ok(!app.toString().includes('Đổi ĐVT có xác nhận, giữ nguyên số KL và khóa thanh toán đã lưu.'));
  const tooltip=await get(alias+expected.tooltipPath+'?catalog='+sha);
  assert.equal(hash(tooltip),expected.tooltipSha256);
  assert.ok(tooltip.toString().includes('data-hnl-progress-equivalent-trigger'));
  assert.ok(tooltip.toString().includes('data-hnl-progress-equivalent-tip'));
  assert.ok(tooltip.toString().includes('Tổng tiến độ theo giá trị'));
  const display=await get(alias+expected.displayPath+'?catalog='+sha);
  assert.equal(hash(display),expected.displaySha256);
  for(const mark of ['data-hnl-volume-summary-within','data-hnl-volume-detail-total-progress','Chưa KH','Thành tiền (KL gốc)','Đã có giá:'])assert.ok(display.toString().includes(mark),mark);
  assert.ok(!display.toString().includes('Giá trị đang tạm tính theo'));
  assert.ok(!display.toString().includes('KL quy đổi:'));

  assert.ok(app.toString().includes('Tỷ trọng (%)'));assert.ok(app.toString().includes('Tỷ trọng đang sửa:'));assert.ok(app.toString().includes('Bỏ bản nháp'));
  const progressDisplayHelper=await get(alias+expected.progressDisplayHelperPath+'?catalog='+sha);
  assert.equal(hash(progressDisplayHelper),expected.progressDisplayHelperSha256);
  assert.ok(progressDisplayHelper.toString().includes('KL gốc:'));
  for(const [field,markerText] of [['crew','nhóm cần đối chiếu tỷ trọng'],['pdf','KL Thực Hiện (tiến độ)'],['excel','Tiến độ phần giao (%)']]){
   const body=await get(alias+expected[field+'Path']+'?catalog='+sha);
   assert.equal(hash(body),expected[field+'Sha256']);
   assert.ok(body.toString().includes(markerText),markerText);
  }
  assert.equal(hash(await get(alias+expected.refreshBridgePath+'?catalog='+sha)),expected.refreshBridgeSha256);
  const progress=await get(alias+expected.progressPath+'?catalog='+sha);
  assert.equal(hash(progress),expected.progressSha256);assert.ok(progress.toString().includes('data-hnl-child-progress-detail'));assert.ok(progress.toString().includes('Cuộn bảng chi tiết khối lượng con'));assert.ok(progress.toString().includes('data-hnl-child-detail-room'));
  for(const [field,markerText] of [['jsonReview','data-hnl-child-rate-restore-review'],['paymentSync','Thanh toán chưa được máy chủ xác nhận'],['backupVersion','Tạo điểm phục hồi'],['restoreId','ID dự án đã tồn tại trên Cloud'],['paymentId','ID ô thanh toán không khớp.'],['weightReview','data-hnl-weight-restore-review'],['auxReview','data-hnl-aux-restore-review'],['catalogExcel','data-hnl-child-catalog-excel'],['childReport','data-hnl-child-catalog-report'],['manpowerModal','Tùy chọn xuất và chia sẻ bảng theo dõi nhân công'],['manpowerExcel','Bang-theo-doi-nhan-cong-'],['materialAuthority','Chưa xác nhận danh mục hạng mục con từ máy chủ'],['reportScope','KL toàn căn:']]){
   const body=await get(alias+expected[field+'Path']+'?catalog='+sha);
   assert.equal(hash(body),expected[field+'Sha256']);assert.ok(body.toString().includes(markerText),markerText);
  }
  for(const field of ['manpowerGuidePC','manpowerGuideMobile'])assert.equal(hash(await get(alias+expected[field+'Path']+'?catalog='+sha)),expected[field+'Sha256']);
  for(const [field,markerText] of [['membershipGuard','work_child_catalog_membership'],['copyScope','Một số định mức chưa lấy được; dữ liệu hiện tại được giữ nguyên'],['copyCatalogOption','Lấy đơn giá (chính và con)'],['copyCatalogTransaction','Tỷ trọng nguồn chưa đủ 100%'],['paymentFocus','data-hnl-payment-cell-key']]){
   const body=await get(alias+expected[field+'Path']+'?catalog='+sha);
   assert.equal(hash(body),expected[field+'Sha256']);assert.ok(body.toString().includes(markerText),markerText);
  }
  const layout=await get(alias+expected.layoutCssPath+'?catalog='+sha);
  assert.equal(hash(layout),expected.layoutCssSha256);assert.ok(layout.toString().includes('--hnl-room-stage-contact-width'));
 }
 assert.deepEqual(publicRuleState(await devRules()),await load('new-dev-rules.json'),'DEV Rules changed after Hosting');
 assert.deepEqual(await production(),await load('prior-prod-state.json'),'PROD changed during DEV release');
 await save('verified-dev-release.json',expected);
}
console.log('Scoped DEV work volume progress cross-module release check: '+mode+' PASS');
