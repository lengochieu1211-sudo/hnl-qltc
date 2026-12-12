/** Actual Auth + Firestore Emulator, trusted engine is called in process,
 * not a deployed HTTP/callable endpoint. Client Rules fixture blocks old array writes.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {initializeApp as initAdmin,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getFirestore as adminDb} from 'firebase-admin/firestore';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,updateDoc,terminate} from 'firebase/firestore';
import {commitStageProgressProof} from './room-stage-tx-proof.mjs';
const project='demo-hnl-qltc-stage-tx';
if(process.env.GCLOUD_PROJECT!==project||process.env.FIREBASE_PROJECT_ID!==project||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('EMULATOR_ONLY');
const a=initAdmin({projectId:project}),db=adminDb(a),authAdmin=adminAuth(a);
const pid='stage-proof-'+Date.now(),root='projects/'+pid;
const clients=[],results=[];
async function actor(role,verified=true){
 const email=role+'-'+Date.now()+'@example.test',password='DisposableProof-123456!';
 const user=await authAdmin.createUser({email,password,emailVerified:verified});
 const app=initializeApp({projectId:project,apiKey:'demo-key',authDomain:project+'.firebaseapp.com'},role);
 const auth=getAuth(app),clientDb=getFirestore(app);clients.push({app,clientDb});
 connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(clientDb,'127.0.0.1',8080);
 await signInWithEmailAndPassword(auth,email,password);
 const decoded=await authAdmin.verifyIdToken(await auth.currentUser.getIdToken());
 return {clientDb,uid:decoded.uid,email:decoded.email,emailVerified:decoded.email_verified===true};
}
const roomRef=id=>db.doc(root+'/rooms/'+id);
const stamp=Date.now();
const stage=i=>({id:'S'+i,name:'Stage '+i,status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workVolume:i,volumeUnit:'m²',workCategoryId:'CAT',highlightShapes:[{kind:'polygon',drawMode:'polygon',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}]}],legacyUnknown:{tag:'keep',value:i}});
const room=(id,n)=>({id,floorId:'F',roomName:id,x:0,y:0,width:20,height:20,revision:1,createdAt:stamp,updatedAt:stamp,deleted:false,deletedAt:null,frameStatus:'Chưa làm',workVolume:10,quantityFormulaSettings:{'sub:S0':{expression:'KL*0',auto:true,categoryKey:'id:CAT',unit:'m²',value:0}},subItems:Array.from({length:n},(_,i)=>stage(i))});
const check=async(label,fn)=>{await fn();results.push({label,pass:true});console.log('PASS '+label)};
const invoke=(who,id,patches,rev=1,time=stamp)=>commitStageProgressProof({db,actor:{uid:who.uid,email:who.email,emailVerified:who.emailVerified},projectId:pid,roomId:id,expectedRevision:rev,expectedUpdatedAt:time,patches});
const patch=(id,changes)=>({id,changes});
const read=async id=>(await roomRef(id).get()).data();
const clientWrite=(who,id,changes)=>updateDoc(doc(who.clientDb,'projects',pid,'rooms',id),changes);
try{
 const owner=await actor('owner'),editor=await actor('editor'),viewer=await actor('viewer'),unverified=await actor('unverified',false);
 await db.doc(root).set({id:pid,ownerUid:owner.uid,ownerEmail:owner.email,name:'Disposable stage proof'});
 for(const [who,role] of [[editor,'EDITOR'],[viewer,'VIEWER'],[unverified,'EDITOR']])await db.doc(root+'/members/'+who.email).set({role,active:true});
 await db.doc(root+'/teams/T1').set({id:'T1',name:'Canonical team',deleted:false});
 await check('120 stage atomic update preserves every protected field and unknown legacy geometry',async()=>{
  const original=room('large',120);await roomRef('large').set(original);
  const ack=await invoke(editor,'large',original.subItems.map(s=>patch(s.id,{status:'Đang làm'})));
  const stored=await read('large');assert.equal(ack.revision,2);assert.equal(stored.revision,2);
  assert.deepEqual(stored.subItems,original.subItems.map(s=>({...s,status:'Đang làm'})));
  assert.deepEqual(stored.quantityFormulaSettings,original.quantityFormulaSettings);assert.equal(stored.workVolume,10);assert.equal(stored.updatedAt,ack.updatedAt);
 });
 const original=room('safe',3);await roomRef('safe').set(original);
 for(const [key,value] of [['workVolume',999],['id','other'],['highlightShapes',[]],['volumeUnit','m³'],['assignedTeam','Forged']]){
  await check('trusted request rejects '+key,async()=>{await assert.rejects(()=>invoke(editor,'safe',[patch('S0',{[key]:value})]),/STAGE_PROTECTED_FIELD/);assert.deepEqual(await read('safe'),original)});
 }
 await check('whole-array direct editor write denied by fixture Rules',async()=>{
  await assert.rejects(()=>clientWrite(editor,'safe',{subItems:[{...stage(0),workVolume:999},stage(1),stage(2)],revision:2,updatedAt:stamp+1,updatedByUid:editor.uid}),/permission/i);
  assert.deepEqual(await read('safe'),original);
 });
 await check('legitimate direct top-level progress unchanged by fixture Rules',async()=>{
  const x=room('top',1);await roomRef('top').set(x);await clientWrite(editor,'top',{frameStatus:'Đang làm',revision:2,updatedAt:stamp+1,updatedByUid:editor.uid});assert.equal((await read('top')).frameStatus,'Đang làm');
 });
 await check('viewer and unverified editor rejected without mutation',async()=>{for(const who of [viewer,unverified])await assert.rejects(()=>invoke(who,'safe',[patch('S0',{status:'Đang làm'})]),/WAREHOUSE_/);assert.deepEqual(await read('safe'),original)});
 await check('invalid second stage prevents first stage write',async()=>{await assert.rejects(()=>invoke(editor,'safe',[patch('S0',{status:'Đang làm'}),patch('missing',{status:'Đang làm'})]),/STAGE_INVALID_ID/);assert.deepEqual(await read('safe'),original)});
 await check('duplicate IDs and duplicate patch IDs rejected',async()=>{
  await assert.rejects(()=>invoke(editor,'safe',[patch('S0',{status:'Đang làm'}),patch('S0',{status:'Đã hoàn thành'})]),/STAGE_INVALID_ID/);
  const dup=room('dup',2);dup.subItems[1].id='S0';await roomRef('dup').set(dup);
  await assert.rejects(()=>invoke(editor,'dup',[patch('S0',{status:'Đang làm'})]),/STAGE_AMBIGUOUS_ID/);assert.deepEqual(await read('dup'),dup);
 });
 await check('invalid date and inspection transition fail closed',async()=>{
  await assert.rejects(()=>invoke(editor,'safe',[patch('S0',{targetDate:'2026-02-30'})]),/STAGE_INVALID_VALUE/);
  await assert.rejects(()=>invoke(editor,'safe',[patch('S0',{inspectionStatus:'Đạt nghiệm thu'})]),/STAGE_INSPECTION_CONFLICT/);assert.deepEqual(await read('safe'),original);
 });
 await check('canonical team assignment, accepted stage, and date persist',async()=>{
  const ack=await invoke(editor,'safe',[patch('S0',{teamId:'T1',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',targetDate:'2026-12-08'})]);
  const stored=await read('safe');assert.deepEqual(stored.subItems[0],{...original.subItems[0],teamId:'T1',assignedTeam:'Canonical team',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',targetDate:'2026-12-08'});assert.deepEqual(stored.subItems.slice(1),original.subItems.slice(1));assert.equal(ack.updatedAt,stored.updatedAt);
 });
 await check('stale client and unknown team rejected',async()=>{
  const stored=await read('safe');await assert.rejects(()=>invoke(editor,'safe',[patch('S1',{status:'Đang làm'})]),/STAGE_REVISION_CONFLICT/);
  await assert.rejects(()=>invoke(editor,'safe',[patch('S1',{teamId:'missing'})],stored.revision,stored.updatedAt),/STAGE_TEAM_NOT_FOUND/);assert.deepEqual(await read('safe'),stored);
 });
 await check('concurrent same-revision requests exactly one commits',async()=>{
  const x=room('race',2);await roomRef('race').set(x);
  const results=await Promise.allSettled([invoke(editor,'race',[patch('S0',{status:'Đang làm'})]),invoke(owner,'race',[patch('S1',{status:'Đã hoàn thành'})])]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);const stored=await read('race');assert.equal(stored.revision,2);assert.equal(stored.subItems.filter(s=>s.status!=='Chưa làm').length,1);
 });
 await check('revoked membership cannot replay',async()=>{
  await db.doc(root+'/members/'+editor.email).set({role:'EDITOR',active:false});const stored=await read('safe');await assert.rejects(()=>invoke(editor,'safe',[patch('S1',{status:'Đang làm'})],stored.revision,stored.updatedAt),/WAREHOUSE_ROLE_DENIED/);assert.deepEqual(await read('safe'),stored);
 });
 console.log('STAGE TRUSTED TRANSACTION PROOF '+results.length+' PASS');
}catch(e){console.error(e);process.exitCode=1;}
finally{await fs.mkdir('runtime-evidence/stage-tx',{recursive:true});await fs.writeFile('runtime-evidence/stage-tx/result.json',JSON.stringify({results,success:!process.exitCode,scope:'emulator proof only; no callable/client migration'},null,2));await Promise.allSettled(clients.map(async c=>{await terminate(c.clientDb);await deleteApp(c.app)}));await deleteAdmin(a);}
