import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {initializeApp as adminApp,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getFirestore as adminDb} from 'firebase-admin/firestore';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,updateDoc,getDocFromServer,setDoc,deleteDoc,terminate} from 'firebase/firestore';
import {createFloorMetricCalibration} from '../src/utils/highlightMetricGeometry.ts';
import {previewCalibrationProof,commitCalibrationProof,previewVerifiedCalibrationProof,commitVerifiedCalibrationProof,getVerifiedCalibrationReceiptProof} from './room-calibration-tx-proof.mjs';
import {verifyFloorOriginal} from './room-calibration-source-proof.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const project='demo-hnl-qltc-calibration-tx';
if(process.env.GCLOUD_PROJECT!==project||process.env.FIREBASE_PROJECT_ID!==project||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('EMULATOR_ONLY');
const admin=adminApp({projectId:project}),db=adminDb(admin),authAdmin=adminAuth(admin);
const pid='calibration-proof-'+Date.now(),root='projects/'+pid,stamp=Date.now();
const results=[],clients=[];
const input={first:{x:0,y:0},second:{x:10,y:0},actualMetres:2};
const dims={width:1000,height:500};
async function actor(role){
 const email=role+'@example.test',password='DisposableProof-123456!';
 await authAdmin.createUser({email,password,emailVerified:true});
 const app=initializeApp({projectId:project,apiKey:'demo-key',authDomain:project+'.firebaseapp.com'},role),auth=getAuth(app),clientDb=getFirestore(app);
 clients.push({app,clientDb});connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(clientDb,'127.0.0.1',8080);
 await signInWithEmailAndPassword(auth,email,password);const d=await authAdmin.verifyIdToken(await auth.currentUser.getIdToken());
 return {uid:d.uid,email:d.email,emailVerified:d.email_verified===true,clientDb};
}
const fref=id=>db.doc(root+'/floor_plans/'+id),rref=id=>db.doc(root+'/rooms/'+id),cref=id=>db.doc(root+'/work_volumes/'+id);
const makeFloor=id=>{const f={id,floorName:id,imageUrl:'https://example.invalid/test.png',imageRevision:1,uploadedAt:'2026-11-25',revision:1,updatedAt:stamp,deleted:false,deletedAt:null};return {...f,highlightMetricCalibration:createFloorMetricCalibration(f,dims,input.first,input.second,1,stamp)}};
const makeRoom=(id,floorId,extra={})=>({id,floorId,roomName:id,x:10,y:10,width:40,height:40,revision:1,updatedAt:stamp,deleted:false,deletedAt:null,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workCategory:'Trần',workCategoryId:'CAT',workVolume:8,volumeUnit:'m²',categoryVolumes:{'Trần':8},categoryVolumeUnits:{'Trần':'m²'},subItems:[{id:'S1',name:'Tấm',category:'Trần',status:'Chưa làm',workVolume:16,volumeUnit:'m²',legacyUnknown:{keep:true}},{id:'S2',name:'Khung',category:'Trần',status:'Đã hoàn thành',workVolume:8,volumeUnit:'m²'},{id:'S3',name:'Nhập tay',category:'Trần',status:'Chưa làm',workVolume:7,volumeUnit:'m²'}],quantityFormulaSettings:{'main:id:CAT':{expression:'S',auto:true,categoryKey:'id:CAT',unit:'m²',value:8},'sub:S1':{expression:'KL*2',auto:true,categoryKey:'id:CAT',unit:'m²',value:16},'sub:S2':{expression:'KL',auto:true,categoryKey:'id:CAT',unit:'m²',value:8},'sub:S3':{expression:'S',auto:false,categoryKey:'id:CAT',unit:'m²',value:7}},...extra});
const check=async(label,fn)=>{await fn();results.push({label,pass:true});console.log('PASS '+label)};
const read=async ref=>(await ref.get()).data();
const args=(actor,floorId,extra={})=>({db,actor:{uid:actor.uid,email:actor.email,emailVerified:actor.emailVerified},projectId:pid,floorId,input,...extra});
const preview=(actor,id,extra={})=>previewCalibrationProof(args(actor,id,extra));
const commit=(actor,id,token,extra={})=>commitCalibrationProof(args(actor,id,{expectedToken:token,...extra}));
async function seed(id,extras=[]){
 await fref(id).set(makeFloor(id));
 const r=makeRoom(id+'-R',id);await rref(r.id).set(r);
 for(const [suffix,fields] of extras)await rref(id+'-'+suffix).set(makeRoom(id+'-'+suffix,id,fields));
 return r;
}
let blocker=null;
try{
 const owner=await actor('owner'),editor=await actor('editor'),viewer=await actor('viewer');
 await db.doc(root).set({id:pid,ownerUid:owner.uid,ownerEmail:owner.email,name:'Disposable calibration'});
 for(const [a,role] of [[editor,'EDITOR'],[viewer,'VIEWER']])await db.doc(root+'/members/'+a.email).set({role,active:true});
 await cref('work1').set({id:'work1',workCategoryId:'CAT',title:'Trần',unit:'m²'});
 const linked=await seed('success',[['lock',{positionLocked:true}],['final',{inspectionStatus:'Đạt nghiệm thu'}],['manual',{workVolume:99,categoryVolumes:{'Trần':99},quantityFormulaSettings:{}}]]);
 await check('server preview read-only; formula main 8 to 32 and child 16 to 64',async()=>{
  const p=await preview(owner,'success');assert.equal(p.changedRooms,1);assert.equal(p.scannedRooms,4);assert.deepEqual(p.changes.map(c=>[c.settingId,c.before,c.after]),[['main:id:CAT',8,32],['sub:S1',16,64]]);assert.deepEqual(await read(rref(linked.id)),linked);assert.deepEqual(await read(fref('success')),makeFloor('success'));
 });
 await check('one transaction updates floor and linked room, preserves locked/final/manual',async()=>{
  const p=await preview(owner,'success'),preserved=await Promise.all(['lock','final','manual'].map(s=>read(rref('success-'+s))));
  const ack=await commit(owner,'success',p.token),after=await read(rref(linked.id)),floor=await read(fref('success'));
  assert.equal(ack.changedRooms,1);assert.equal(floor.revision,2);assert.equal(after.revision,2);assert.equal(after.workVolume,32);assert.equal(after.subItems[0].workVolume,64);assert.deepEqual(after.subItems[0].legacyUnknown,{keep:true});assert.deepEqual(after.subItems.slice(1),linked.subItems.slice(1));assert.deepEqual(await Promise.all(['lock','final','manual'].map(s=>read(rref('success-'+s)))),preserved);
 });
 await check('viewer and editor cannot preview or commit calibration',async()=>{for(const a of [viewer,editor]){await assert.rejects(()=>preview(a,'success'),/WAREHOUSE_ROLE_DENIED/);await assert.rejects(()=>commit(a,'success','a'.repeat(64)),/WAREHOUSE_ROLE_DENIED/)}});
 for(const kind of ['new','moved','deleted','room-edit','catalog-edit','image-replace']){
  await check('preview invalidated by '+kind+' with no partial commit',async()=>{
   const f='stale-'+kind,r=await seed(f),p=await preview(owner,f);
   if(kind==='new')await rref(f+'-new').set(makeRoom(f+'-new',f));
   if(kind==='moved')await rref(r.id).update({floorId:'other'});
   if(kind==='deleted')await rref(r.id).update({deleted:true,deletedAt:stamp+1});
   if(kind==='room-edit')await rref(r.id).update({notes:'new note',revision:2,updatedAt:stamp+1});
   if(kind==='catalog-edit')await cref('work1').update({title:'Trần changed'});
   if(kind==='image-replace')await fref(f).update({imageRevision:2});
   const before=await read(fref(f)),roomBefore=await read(rref(r.id));
   await assert.rejects(()=>commit(owner,f,p.token),/CALIBRATION_PREVIEW_STALE|CALIBRATION_SOURCE_CHANGED/);assert.deepEqual(await read(fref(f)),before);assert.deepEqual(await read(rref(r.id)),roomBefore);
   if(kind==='catalog-edit')await cref('work1').update({title:'Trần'});
  });
 }
 await check('same-token concurrent attempts exactly one acknowledged',async()=>{
  const r=await seed('race'),p=await preview(owner,'race'),out=await Promise.allSettled([commit(owner,'race',p.token),commit(owner,'race',p.token)]);
  assert.equal(out.filter(x=>x.status==='fulfilled').length,1);assert.equal(out.filter(x=>x.status==='rejected').length,1);assert.equal((await read(fref('race'))).revision,2);assert.equal((await read(rref(r.id))).revision,2);
 });
 await check('first calibration and malformed/source dimension request fail closed',async()=>{
  await fref('first').set({...makeFloor('first'),highlightMetricCalibration:null});
  await assert.rejects(()=>preview(owner,'first'),/CALIBRATION_FIRST_SOURCE_REVIEW_REQUIRED/);
  await assert.rejects(()=>preview(owner,'race',{input:{...input,sourceWidthPx:999}}),/CALIBRATION_INVALID_INPUT/);
 });
 await check('400 changed rooms blocked before any write',async()=>{
  await fref('mass').set(makeFloor('mass'));const b=db.batch();for(let i=0;i<400;i++)b.set(rref('mass-'+i),makeRoom('mass-'+i,'mass'));await b.commit();
  await assert.rejects(()=>preview(owner,'mass'),/CALIBRATION_WRITE_LIMIT/);assert.equal((await read(fref('mass'))).revision,1);assert.equal((await read(rref('mass-399'))).workVolume,8);
 });
 await check('stale same revision direct client update rejected by current Rules',async()=>{
  await assert.rejects(()=>updateDoc(doc(owner.clientDb,'projects',pid,'rooms',linked.id),{workVolume:8,revision:2,updatedAt:Date.now(),updatedByUid:owner.uid}),/permission/i);
  assert.equal((await read(rref(linked.id))).workVolume,32);
 });
 // Real PNG/JPEG encoded pixels, no mock dimension values. The in-process
 // object map substitutes only the authenticated R2 transport, not the decoder.
 const objects=new Map();
 // Test-only decoder, bounded synthetic fixtures; no production dependency.
 const python=(code,input,args=[])=>execFileSync('python3',['-c',code,...args],{input,timeout:15000,maxBuffer:2*1024*1024,stdio:['pipe','pipe','pipe']});
 const decodeOriginal=async bytes=>JSON.parse(python('from PIL import Image; import io,sys,json; b=sys.stdin.buffer.read(); Image.open(io.BytesIO(b)).verify(); im=Image.open(io.BytesIO(b)); im.load(); print(json.dumps(dict(width=im.width,height=im.height)))',bytes).toString());
 const source={readOriginal:async key=>objects.get(key),decodeOriginal};
 const encode=format=>python('from PIL import Image; import sys; Image.new("RGB",(1000,500),(30,60,90)).save(sys.stdout.buffer,format=sys.argv[1])',undefined,[format]);
 const bytesByMime={'image/png':encode('PNG'),'image/jpeg':encode('JPEG')};
 const makeVerifiedFloor=(id,mime='image/png',owner=id)=>{
  const bytes=bytesByMime[mime],sha=createHash('sha256').update(bytes).digest('hex');
  const path='projects/'+pid+'/floor-plans/'+owner+'/original.'+sha+'.'+(mime==='image/png'?'png':'jpg');
  objects.set(path,{bytes,mimeType:mime});
  return {...makeFloor(id),highlightMetricCalibration:null,storageProvider:'r2',storagePath:path,imageAssetOwnerFloorId:owner,imageAssetId:'floor-plan-asset:r2:'+path,storageMd5Hash:sha,imageFileSize:bytes.length,imageMimeType:mime,imageRevision:2,imageCloudRevision:2};
 };
 for(const mime of ['image/png','image/jpeg']){
  await check('first calibration from real verified '+mime+' bytes',async()=>{
   const id=mime==='image/png'?'verified-png':'verified-jpg';
   const floor=makeVerifiedFloor(id,mime),room=makeRoom(id+'-R',id);
   await fref(id).set(floor);await rref(room.id).set(room);
   const p=await previewVerifiedCalibrationProof(args(owner,id),source);
   assert.equal(p.calibration.sourceWidthPx,1000);assert.equal(p.calibration.sourceHeightPx,500);
   assert.equal(p.changedRooms,1);assert.deepEqual(await read(fref(id)),floor);assert.deepEqual(await read(rref(room.id)),room);
   const ack=await commitVerifiedCalibrationProof(args(owner,id,{expectedToken:p.token}),source);
   assert.equal(ack.revision,2);assert.equal((await read(rref(room.id))).workVolume,32);assert.equal((await read(fref(id))).highlightMetricCalibration.sourceWidthPx,1000);
  });
 }
 await check('shared original owner pointer verified without moving or copying image',async()=>{
  const floor=makeVerifiedFloor('shared','image/png','owner-floor');
  const verified=await verifyFloorOriginal({projectId:pid,floor,...source});
  assert.equal(verified.width,1000);assert.equal(verified.storagePath,floor.storagePath);
 });
 await check('cross-project, thumbnail, forged hash, stale revision and missing bytes denied',async()=>{
  const floor=makeVerifiedFloor('invalid');
  for(const [change,reason] of [
   [{storagePath:floor.storagePath.replace(pid,'other-project')},/ASSET_POINTER_MISMATCH/],
   [{storagePath:floor.storagePath.replace('original.','thumb.')},/ASSET_POINTER_MISMATCH/],
   [{storageMd5Hash:'a'.repeat(64)},/ASSET_POINTER_MISMATCH/],
   [{imageCloudRevision:1},/ASSET_STALE_SOURCE/],
   [{imageFileSize:floor.imageFileSize+1},/ASSET_BYTES_MISMATCH/]
  ])await assert.rejects(()=>verifyFloorOriginal({projectId:pid,floor:{...floor,...change},...source}),reason);
  objects.delete(floor.storagePath);
  await assert.rejects(()=>verifyFloorOriginal({projectId:pid,floor,...source}),/ASSET_BYTES_MISMATCH/);
 });
 await check('changed bytes between preview and commit denied without any writes',async()=>{
  const id='tamper',floor=makeVerifiedFloor(id),room=makeRoom(id+'-R',id);
  await fref(id).set(floor);await rref(room.id).set(room);
  const p=await previewVerifiedCalibrationProof(args(owner,id),source);
  const original=objects.get(floor.storagePath),bad=Buffer.from(original.bytes);bad[20]^=1;objects.set(floor.storagePath,{...original,bytes:bad});
  await assert.rejects(()=>commitVerifiedCalibrationProof(args(owner,id,{expectedToken:p.token}),source),/ASSET_HASH_MISMATCH/);
  assert.deepEqual(await read(fref(id)),floor);assert.deepEqual(await read(rref(room.id)),room);
 });
 await check('first calibration rejects client dimensions and non-admin roles',async()=>{
  const id='denied',floor=makeVerifiedFloor(id);await fref(id).set(floor);
  await assert.rejects(()=>previewVerifiedCalibrationProof(args(owner,id,{input:{...input,width:999}}),source),/CALIBRATION_INVALID_INPUT/);
  for(const actor of [editor,viewer])await assert.rejects(()=>previewVerifiedCalibrationProof(args(actor,id),source),/WAREHOUSE_ROLE_DENIED/);
  assert.deepEqual(await read(fref(id)),floor);
 });
 await check('forged stored calibration dimensions rejected against verified image',async()=>{
  const floor=makeVerifiedFloor('forged');
  floor.highlightMetricCalibration=createFloorMetricCalibration(floor,{width:2000,height:1000},input.first,input.second,1,stamp);
  await fref(floor.id).set(floor);
  await assert.rejects(()=>previewVerifiedCalibrationProof(args(owner,floor.id),source),/CALIBRATION_SOURCE_CHANGED/);
  assert.deepEqual(await read(fref(floor.id)),floor);
 });
 await check('decoder mismatch, unsupported and ambiguous image formats denied',async()=>{
  const floor=makeVerifiedFloor('decode-guard');
  await assert.rejects(()=>verifyFloorOriginal({projectId:pid,floor,...source,decodeOriginal:async()=>({width:1001,height:500})}),/ASSET_DECODE_DIMENSION_MISMATCH/);
  await assert.rejects(()=>verifyFloorOriginal({projectId:pid,floor:{...floor,imageMimeType:'image/webp'},...source}),/ASSET_UNSUPPORTED_FORMAT/);
  const jpeg=makeVerifiedFloor('oriented','image/jpeg'),raw=objects.get(jpeg.storagePath).bytes;
  const withExif=Buffer.concat([raw.subarray(0,2),Buffer.from([0xff,0xe1,0x00,0x08,69,120,105,102,0,0]),raw.subarray(2)]);
  const sha=createHash('sha256').update(withExif).digest('hex'),path=jpeg.storagePath.replace(jpeg.storageMd5Hash,sha);
  objects.set(path,{bytes:withExif,mimeType:'image/jpeg'});
  await assert.rejects(()=>verifyFloorOriginal({projectId:pid,floor:{...jpeg,storagePath:path,imageAssetId:'floor-plan-asset:r2:'+path,storageMd5Hash:sha,imageFileSize:withExif.length},...source}),/ASSET_ORIENTATION_OR_ANIMATION/);
 });
 // Receipt recovery is deliberately server-only and emulator-only.
 await check('lost response: status returns historical acknowledgement; retry never changes revision',async()=>{
  const id='receipt',floor=makeVerifiedFloor(id),room=makeRoom(id+'-R',id);
  await fref(id).set(floor);await rref(room.id).set(room);
  const p=await previewVerifiedCalibrationProof(args(owner,id),source),request=args(owner,id,{expectedToken:p.token});
  assert.deepEqual(await getVerifiedCalibrationReceiptProof(request),{status:'unknown'});
  assert.deepEqual(await read(fref(id)),floor);
  const ack=await commitVerifiedCalibrationProof(request,source);
  assert.equal(ack.replayed,false);
  const after=await read(fref(id)),roomAfter=await read(rref(room.id));
  const receipt=await getVerifiedCalibrationReceiptProof(request);assert.equal(receipt.status,'acknowledged');assert.equal(receipt.ack.revision,ack.revision);
  const replay=await commitVerifiedCalibrationProof(request,{readOriginal:async()=>{throw Error('REPLAY_MUST_NOT_READ_ASSET')},decodeOriginal:source.decodeOriginal});
  assert.deepEqual(replay,{...ack,replayed:true});
  assert.deepEqual(await read(fref(id)),after);assert.deepEqual(await read(rref(room.id)),roomAfter);
  await assert.rejects(()=>getVerifiedCalibrationReceiptProof({...request,input:{...input,actualMetres:3}}),/CALIBRATION_RECEIPT_CONFLICT/);
  await assert.rejects(()=>commitVerifiedCalibrationProof({...request,input:{...input,actualMetres:3}},source),/CALIBRATION_RECEIPT_CONFLICT/);
  for(const actor of [editor,viewer])await assert.rejects(()=>getVerifiedCalibrationReceiptProof(args(actor,id,{expectedToken:p.token})),/WAREHOUSE_ROLE_DENIED/);
  assert.deepEqual(await getVerifiedCalibrationReceiptProof({...request,floorId:'other'}),{status:'unknown'});
  // Test current Rules without editing them. Even the project owner must not
  // directly read, forge, overwrite or delete the server receipt.
  const receipts=await db.collection('calibrationProofReceipts').where('projectId','==',pid).get();
  const match=receipts.docs.find(d=>d.data().floorId===id);
  assert.ok(match);
  const direct=doc(owner.clientDb,'calibrationProofReceipts',match.id);
  const deny=async fn=>assert.rejects(fn,e=>e?.code==='permission-denied');
  await deny(()=>getDocFromServer(direct));
  await deny(()=>setDoc(direct,{fake:true}));
  await deny(()=>deleteDoc(direct));
  assert.equal((await match.ref.get()).data().ack.revision,ack.revision);
 });
 await check('concurrent verified same-token commits yield one write and one receipt replay',async()=>{
  const id='receipt-race',floor=makeVerifiedFloor(id),room=makeRoom(id+'-R',id);
  await fref(id).set(floor);await rref(room.id).set(room);
  const p=await previewVerifiedCalibrationProof(args(owner,id),source),request=args(owner,id,{expectedToken:p.token});
  const a=await Promise.all([commitVerifiedCalibrationProof(request,source),commitVerifiedCalibrationProof(request,source)]);
  assert.equal(a.filter(x=>x.replayed).length,1);assert.equal(a.filter(x=>!x.replayed).length,1);
  assert.equal(a[0].revision,a[1].revision);assert.equal((await read(fref(id))).revision,2);assert.equal((await read(rref(room.id))).revision,2);
 });
 await check('receipt remains historical after a later legitimate edit',async()=>{
  const id='receipt-history',floor=makeVerifiedFloor(id),room=makeRoom(id+'-R',id);
  await fref(id).set(floor);await rref(room.id).set(room);
  const p=await previewVerifiedCalibrationProof(args(owner,id),source),request=args(owner,id,{expectedToken:p.token});
  const ack=await commitVerifiedCalibrationProof(request,source);
  await fref(id).update({floorName:'Renamed after commit',revision:3,updatedAt:ack.updatedAt+1});
  const changed=await read(fref(id));const status=await getVerifiedCalibrationReceiptProof(request);
  assert.equal(status.ack.revision,2);assert.equal(changed.revision,3);
  assert.equal((await commitVerifiedCalibrationProof(request,source)).revision,2);
  assert.deepEqual(await read(fref(id)),changed);
 });
 // Known remaining blocker: current Rules permit higher client-supplied
 // revisions from an authorized legacy ADMIN. Demonstrate, do not call safe.
 const stored=await read(rref(linked.id));
 await updateDoc(doc(owner.clientDb,'projects',pid,'rooms',linked.id),{workVolume:8,categoryVolumes:{'Trần':8},revision:stored.revision+1,updatedAt:Math.max(Date.now(),stored.updatedAt+1),updatedByUid:owner.uid});
 assert.equal((await read(rref(linked.id))).workVolume,8);
 blocker='Current Rules allow legacy ADMIN with higher revision to overwrite linked quantity after transaction; compatibility gate required.';
 console.log('KNOWN PROD BLOCKER '+blocker);
 console.log('CALIBRATION ATOMIC PROOF '+results.length+' PASS; NOT RELEASE READY');
}catch(e){console.error(e);process.exitCode=1;}
finally{await fs.mkdir('runtime-evidence/calibration-tx',{recursive:true});await fs.writeFile('runtime-evidence/calibration-tx/result.json',JSON.stringify({results,blocker,success:!process.exitCode,scope:'server transaction emulator with verified PNG/JPEG original fixture bytes; no live R2 or endpoint'},null,2));await Promise.allSettled(clients.map(async c=>{await terminate(c.clientDb);await deleteApp(c.app)}));await deleteAdmin(admin);}
