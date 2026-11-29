// Disposable QA proof, NOT deployable Rules or a production writer.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const project='demo-hnl-qltc-stage-tx';
if(process.env.GCLOUD_PROJECT!==project||process.env.FIREBASE_PROJECT_ID!==project||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('EMULATOR_ONLY');
if(process.argv.includes('--generate')){
 const src=await fs.readFile('firestore.rules','utf8');
 const anchor='      match /{collectionName}/{recordId} {';
 assert.equal(src.split(anchor).length,2,'RULES_MATCH_ANCHOR');
 const [pre,tail]=src.split(anchor);
 const create='        allow create: if ';
 const update='        allow update: if ';
 // A managed record is server-only; unknown/nested fields cannot bypass a field allowlist.
 // This deliberately blocks ALL client writes to managed records until a trusted
 // operational writer is integrated. Never deploy this compatibility proof.
 const unmanaged=d=>"(collectionName != 'rooms' || !('quantityFormulaSettings' in "+d+")) && (collectionName != 'floor_plans' || !('highlightMetricCalibration' in "+d+"))";
 assert(tail.includes(create)&&tail.includes(update),'RULES_WRITE_ANCHOR');
 const out=pre+anchor+tail.replace(create,create+unmanaged('request.resource.data')+' && ').replace(update,update+unmanaged('resource.data')+' && '+unmanaged('request.resource.data')+' && ');
 // Assert the exact expected create clause was transformed, including balanced parens.
 assert(out.includes("&& (collectionName != 'inventory'")&&out.includes("!= 'project-transfer-in')"),'CREATE_SHAPE_CHANGED');
 const cfg=JSON.parse(await fs.readFile('firebase.rules-ci.json','utf8'));
 cfg.firestore.rules='firestore.legacy-fence-proof.rules';
 cfg.functions={source:'warehouse-trusted'};
 cfg.emulators.functions={host:'127.0.0.1',port:5001};
 await fs.writeFile(cfg.firestore.rules,out);
 await fs.writeFile('firebase.legacy-fence-proof.json',JSON.stringify(cfg,null,2));
 console.log('Generated disposable fixture only');
}else{
 const {initializeApp:adminApp,deleteApp:deleteAdmin}=await import('firebase-admin/app');
 const {getFirestore:adminDb}=await import('firebase-admin/firestore');
 const {getAuth:adminAuth}=await import('firebase-admin/auth');
 const {initializeApp,deleteApp}=await import('firebase/app');
 const {getAuth,connectAuthEmulator,signInWithEmailAndPassword,signOut}=await import('firebase/auth');
 const {getFunctions,connectFunctionsEmulator,httpsCallable}=await import('firebase/functions');
 if(process.env.P21_FUNCTIONS_EMULATOR_HOST!=='127.0.0.1:5001')throw Error('FUNCTIONS_EMULATOR_ONLY');
 const {getFirestore,connectFirestoreEmulator,doc,updateDoc,setDoc,deleteDoc,deleteField,disableNetwork,enableNetwork,terminate}=await import('firebase/firestore');
 const a=adminApp({projectId:project}),db=adminDb(a),auth=adminAuth(a);
 const pid='legacy-fence-'+Date.now(),root='projects/'+pid,stamp=Date.now();
 const clients=[],results=[];
 const actor=async role=>{
  const email=role+'@example.test',password='DisposableFence-123456!';
  await auth.createUser({email,password,emailVerified:true});
  const app=initializeApp({projectId:project,apiKey:'demo-key',authDomain:project+'.firebaseapp.com'},role);
  const ca=getAuth(app),cd=getFirestore(app);clients.push({app,cd});
  connectAuthEmulator(ca,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(cd,'127.0.0.1',8080);
  await signInWithEmailAndPassword(ca,email,password);const functions=getFunctions(app,'asia-southeast1');connectFunctionsEmulator(functions,'127.0.0.1',5001);return {email,uid:ca.currentUser.uid,cd,ca,call: httpsCallable(functions,'hnlRoomStageProgressProofV1',{timeout:25000})};
 };
 const ref=(kind,id)=>db.doc(root+'/'+kind+'/'+id);
 const client=(who,kind,id)=>doc(who.cd,'projects',pid,kind,id);
 const read=async(kind,id)=>(await ref(kind,id).get()).data();
 const check=async(label,fn)=>{await fn();results.push({label,pass:true});console.log('PASS '+label)};
 const deny=fn=>assert.rejects(fn,e=>e?.code==='permission-denied');
 const metadata=(who,revision=99)=>({revision,updatedAt:stamp+10000,updatedByUid:who.uid});
 try{
  const owner=await actor('owner'),editor=await actor('editor'),viewer=await actor('viewer');
  await db.doc(root).set({id:pid,ownerUid:owner.uid,ownerEmail:owner.email,name:'Disposable fence'});
  for(const [who,role] of [[editor,'EDITOR'],[viewer,'VIEWER']])await db.doc(root+'/members/'+who.email).set({role,active:true});
  const room={id:'R',floorId:'F',roomName:'R',revision:2,updatedAt:stamp,deleted:false,deletedAt:null,workVolume:32,categoryVolumes:{CAT:32},frameStatus:'Chưa làm',subItems:[{id:'S',name:'Tấm',workVolume:64,status:'Chưa làm',unknown:{keep:true}}],quantityFormulaSettings:{'main:id:CAT':{expression:'S',auto:true,value:32}}};
  const floor={id:'F',floorName:'F',revision:2,updatedAt:stamp,deleted:false,deletedAt:null,imageRevision:1,highlightMetricCalibration:{sourceWidthPx:1000,sourceHeightPx:500}};
  await ref('rooms','R').set(room);await ref('floor_plans','F').set(floor);
  const intact=async()=>{assert.deepEqual(await read('rooms','R'),room);assert.deepEqual(await read('floor_plans','F'),floor)};
  await check('legacy ADMIN high revision cannot overwrite room quantity',async()=>{await deny(()=>updateDoc(client(owner,'rooms','R'),{workVolume:8,categoryVolumes:{CAT:8},...metadata(owner)}));await intact()});
  await check('legacy ADMIN full replacement cannot remove formula metadata',async()=>{const {quantityFormulaSettings,...old}=room;await deny(()=>setDoc(client(owner,'rooms','R'),{...old,workVolume:8,...metadata(owner)}));await intact()});
  await check('legacy EDITOR cannot replace child array or update managed progress directly',async()=>{await deny(()=>updateDoc(client(editor,'rooms','R'),{subItems:[{id:'S',workVolume:8,status:'Đang làm'}],...metadata(editor)}));await deny(()=>updateDoc(client(editor,'rooms','R'),{frameStatus:'Đang làm',...metadata(editor)}));await intact()});
  await check('legacy ADMIN cannot remove or overwrite scale or image identity',async()=>{for(const change of [{highlightMetricCalibration:deleteField()},{highlightMetricCalibration:{sourceWidthPx:1}},{imageRevision:2}])await deny(()=>updateDoc(client(owner,'floor_plans','F'),{...change,...metadata(owner)}));await intact()});
  await check('managed records cannot be deleted directly',async()=>{await deny(()=>deleteDoc(client(owner,'rooms','R')));await deny(()=>deleteDoc(client(owner,'floor_plans','F')));await intact()});
  await check('offline legacy write rejected after reconnect',async()=>{await disableNetwork(owner.cd);const pending=updateDoc(client(owner,'rooms','R'),{workVolume:1,...metadata(owner)}).then(()=>({accepted:true}),error=>({accepted:false,code:error.code}));await enableNetwork(owner.cd);const result=await pending;assert.deepEqual(result,{accepted:false,code:'permission-denied'});await intact()});
  await check('unmanaged room keeps allowed ADMIN and EDITOR paths; VIEWER denied',async()=>{
   const {quantityFormulaSettings,...unmanaged}=room;await ref('rooms','U').set({...unmanaged,id:'U'});
   await updateDoc(client(owner,'rooms','U'),{workVolume:12,...metadata(owner,3)});
   await updateDoc(client(editor,'rooms','U'),{frameStatus:'Đang làm',...metadata(editor,4)});
   await deny(()=>updateDoc(client(viewer,'rooms','U'),{frameStatus:'Đã hoàn thành',...metadata(viewer,5)}));
   assert.equal((await read('rooms','U')).workVolume,12);assert.equal((await read('rooms','U')).frameStatus,'Đang làm');
   await deny(()=>updateDoc(client(owner,'rooms','U'),{quantityFormulaSettings:{},...metadata(owner,5)}));
   await deny(()=>setDoc(client(owner,'rooms','NEW'),{...room,id:'NEW',revision:1}));
   await deny(()=>setDoc(client(owner,'floor_plans','NEW'),{...floor,id:'NEW',revision:1}));
  });
  await check('trusted stage writer updates progress, preserves protected fields and rejects stale revision',async()=>{
   const {commitStageProgressProof}=await import('./room-stage-tx-proof.mjs');
   const invoke=(who,patches,expectedRevision=2,expectedUpdatedAt=stamp)=>commitStageProgressProof({db,actor:{uid:who.uid,email:who.email,emailVerified:true},projectId:pid,roomId:'R',expectedRevision,expectedUpdatedAt,patches});
   const patch=[{id:'S',changes:{status:'Đang làm'}}];
   await assert.rejects(()=>invoke(viewer,patch),/WAREHOUSE_ROLE_DENIED/);
   await assert.rejects(()=>invoke(editor,[{id:'S',changes:{workVolume:8}}]),/STAGE_PROTECTED_FIELD/);
   await intact();
   const ack=await invoke(editor,patch);
   assert.equal(ack.revision,3);
   const after=await read('rooms','R');
   assert.equal(after.workVolume,32);assert.deepEqual(after.categoryVolumes,room.categoryVolumes);assert.equal(after.revision,3);
   assert.deepEqual(after.subItems,[{...room.subItems[0],status:'Đang làm'}]);
   assert.deepEqual(after.quantityFormulaSettings,room.quantityFormulaSettings);
   await assert.rejects(()=>invoke(owner,[{id:'S',changes:{status:'Đã hoàn thành'}}]),/STAGE_REVISION_CONFLICT/);
   assert.deepEqual(await read('rooms','R'),after);
   await deny(()=>updateDoc(client(owner,'rooms','R'),{workVolume:1,...metadata(owner)}));
   assert.deepEqual(await read('rooms','R'),after);
   const next=await invoke(owner,[{id:'S',changes:{status:'Đã hoàn thành'}}],ack.revision,ack.updatedAt);
   assert.equal(next.revision,4);
   const final=await read('rooms','R');
   assert.deepEqual(final.subItems,[{...room.subItems[0],status:'Đã hoàn thành'}]);
   assert.deepEqual(final.quantityFormulaSettings,room.quantityFormulaSettings);
   assert.equal(final.workVolume,32);
  });
  await check('authenticated Functions callable enforces role, allowlist, revision and revocation with managed Rules',async()=>{
   const seed={...room,id:'RC'};await ref('rooms','RC').set(seed);
   const request={projectId:pid,roomId:'RC',expectedRevision:2,expectedUpdatedAt:stamp,patches:[{id:'S',changes:{status:'Đang làm'}}]};
   const same=async()=>assert.deepEqual(await read('rooms','RC'),seed);
   const reject=async(fn,code)=>assert.rejects(fn,e=>e?.code==='functions/'+code);
   await reject(()=>viewer.call(request),'permission-denied');
   await reject(()=>editor.call({...request,actor:{uid:owner.uid}}),'invalid-argument');
   await reject(()=>editor.call({...request,patches:[{id:'S',changes:{workVolume:1}}]}),'failed-precondition');
   await same();
   await signOut(viewer.ca);await reject(()=>viewer.call(request),'unauthenticated');await same();
   const ack=(await editor.call(request)).data;assert.equal(ack.revision,3);assert.equal(ack.roomId,'RC');
   const after=await read('rooms','RC');
   assert.equal(after.workVolume,32);assert.deepEqual(after.categoryVolumes,seed.categoryVolumes);
   assert.deepEqual(after.subItems,[{...seed.subItems[0],status:'Đang làm'}]);assert.deepEqual(after.quantityFormulaSettings,seed.quantityFormulaSettings);
   assert.equal(after.updatedByUid,editor.uid);assert.equal(after.updatedAt,ack.updatedAt);
   await reject(()=>owner.call(request),'failed-precondition');assert.deepEqual(await read('rooms','RC'),after);
   await db.doc(root+'/members/'+editor.email).update({active:false});
   const next={...request,expectedRevision:ack.revision,expectedUpdatedAt:ack.updatedAt,patches:[{id:'S',changes:{status:'Đã hoàn thành'}}]};
   await reject(()=>editor.call(next),'permission-denied');assert.deepEqual(await read('rooms','RC'),after);
   const done=(await owner.call(next)).data;assert.equal(done.revision,4);
   const final=await read('rooms','RC');assert.equal(final.workVolume,32);
   assert.deepEqual(final.subItems,[{...seed.subItems[0],status:'Đã hoàn thành'}]);
   assert.deepEqual(final.quantityFormulaSettings,seed.quantityFormulaSettings);
  });
 }catch(e){console.error(e);process.exitCode=1;}
 finally{await fs.mkdir('runtime-evidence/legacy-fence',{recursive:true});await fs.writeFile('runtime-evidence/legacy-fence/result.json',JSON.stringify({results,success:!process.exitCode,scope:'disposable Rules fixture, managed direct writes deliberately disabled; actual stage transaction and authenticated callable proof exercised; operational UI migration still required; NO DEPLOY'},null,2));await Promise.allSettled(clients.map(async c=>{await terminate(c.cd);await deleteApp(c.app)}));await deleteAdmin(a);}
}
