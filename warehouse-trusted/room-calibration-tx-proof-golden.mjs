import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {initializeApp as adminApp,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getFirestore as adminDb} from 'firebase-admin/firestore';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,updateDoc,terminate} from 'firebase/firestore';
import {createFloorMetricCalibration} from '../src/utils/highlightMetricGeometry.ts';
import {previewCalibrationProof,commitCalibrationProof} from './room-calibration-tx-proof.mjs';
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
 // Known remaining blocker: current Rules permit higher client-supplied
 // revisions from an authorized legacy ADMIN. Demonstrate, do not call safe.
 const stored=await read(rref(linked.id));
 await updateDoc(doc(owner.clientDb,'projects',pid,'rooms',linked.id),{workVolume:8,categoryVolumes:{'Trần':8},revision:stored.revision+1,updatedAt:Math.max(Date.now(),stored.updatedAt+1),updatedByUid:owner.uid});
 assert.equal((await read(rref(linked.id))).workVolume,8);
 blocker='Current Rules allow legacy ADMIN with higher revision to overwrite linked quantity after transaction; compatibility gate required.';
 console.log('KNOWN PROD BLOCKER '+blocker);
 console.log('CALIBRATION ATOMIC PROOF '+results.length+' PASS; NOT RELEASE READY');
}catch(e){console.error(e);process.exitCode=1;}
finally{await fs.mkdir('runtime-evidence/calibration-tx',{recursive:true});await fs.writeFile('runtime-evidence/calibration-tx/result.json',JSON.stringify({results,blocker,success:!process.exitCode,scope:'already-calibrated server transaction emulator only'},null,2));await Promise.allSettled(clients.map(async c=>{await terminate(c.clientDb);await deleteApp(c.app)}));await deleteAdmin(admin);}
