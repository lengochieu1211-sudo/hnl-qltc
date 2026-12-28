// Test-only P05 extended receipt witnesses; synthetic local emulator.
import assert from 'node:assert/strict';
import {planAtomicPushReceipts,runReceiptFallback} from '../src/lib/pushReceiptPlan.ts';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDocFromServer,setDoc,writeBatch,serverTimestamp,terminate} from 'firebase/firestore';
const projectId='demo-hnl-qltc-push-p05';
if(process.env.GCLOUD_PROJECT!==projectId||!['127.0.0.1:8080','localhost:8080'].includes(process.env.FIRESTORE_EMULATOR_HOST))throw Error('P05_ISOLATED_EMULATOR_ONLY');
const app=initializeApp({projectId,apiKey:'demo-key',authDomain:projectId+'.firebaseapp.com'});
const auth=getAuth(app),db=getFirestore(app);
connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8080);
const email='owner-'+Date.now()+'@example.test',pid='p05-'+Date.now();let n=0;
const allowed=async(label,fn)=>{await fn();n++;console.log('PASS allow '+label)};
const denied=async(label,fn)=>{await assert.rejects(fn,e=>String(e?.code||e).includes('permission-denied'));n++;console.log('PASS deny '+label)};
const ref=(c,id)=>doc(db,'projects',pid,c,id);
const typedId=(c,id,g,r)=>['crew_records','inventory'].includes(c)?c+'__'+id:c+'__'+id+'__'+g+'__'+r;
const evref=(c,id,g,r)=>ref('push_events',typedId(c,id,g,r));
const uid=(await createUserWithEmailAndPassword(auth,email,'RulesTest-123456!')).user.uid;
const meta={createdByUid:uid,updatedByUid:uid,revision:1,createdAt:Date.now(),updatedAt:Date.now(),deleted:false,deletedAt:null};
const rec=(c,id,g,r,extra={})=>({collectionName:c,recordId:id,revision:r,actorUid:uid,group:g,createdAt:serverTimestamp(),...extra});
const make=(c,id,fields,groups=[])=>{const b=writeBatch(db);b.set(ref(c,id),{id,...meta,...fields});for(const e of groups)b.set(evref(c,id,e.group,1),rec(c,id,e.group,1,e.extra));return b.commit()};
const patch=(c,id,r,fields,groups=[])=>{const b=writeBatch(db);b.update(ref(c,id),{...fields,revision:r,updatedAt:Date.now()+1000*r,updatedByUid:uid});for(const e of groups)b.set(evref(c,id,e.group,r),rec(c,id,e.group,r,e.extra));return b.commit()};
const group=(group,extra)=>({group,extra});
const stages=[{id:'child-A',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',highlightShapes:[]},{id:'child-B',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu'}];
const room={floorId:'floor-1',roomName:'fixture',x:10,y:20,width:10,height:15,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:stages};
const adminExists=async(c,id)=>{const url='http://'+process.env.FIRESTORE_EMULATOR_HOST+'/v1/projects/'+projectId+'/databases/(default)/documents/projects/'+pid+'/'+c+'/'+encodeURIComponent(id);const r=await fetch(url,{headers:{authorization:'Bearer owner'}});if(r.status===404)return false;if(!r.ok)throw Error('EMULATOR ADMIN READ '+r.status);return true;};
try{
await setDoc(doc(db,'projects',pid),{id:pid,name:'synthetic P05',ownerUid:uid,ownerEmail:email,createdAt:Date.now(),updatedAt:Date.now()});
await allowed('legacy P04 new crew',()=>make('crew_records','c1',{teamName:'fixture',workerCount:3,date:'2026-12-27'},[group('crew')]));
await allowed('legacy P04 new inventory IN',()=>make('inventory','i1',{type:'in',quantity:1,materialName:'fixture'},[group('warehouse_in')]));
await allowed('new floor plan',()=>make('floor_plans','floor-1',{floorName:'fixture',imageUrl:'',uploadedAt:'2026-12-27'},[group('floorplan')]));
await allowed('new ordinary room floorplan event',()=>make('rooms','r1',room,[group('floorplan')]));
await denied('room creation without work cannot claim acceptance',()=>make('rooms','r2',room,[group('acceptance')]));
assert.equal(await adminExists('rooms','r2'),false);
await allowed('new room with completed child stage',()=>make('rooms','r2',{...room,subItems:[{...stages[0],status:'Đã hoàn thành'}]},[group('floorplan'),group('acceptance',{newStageIndex:0})]));
await denied('room drag cannot claim acceptance',()=>patch('rooms','r1',2,{x:11},[group('acceptance')]));
assert.equal((await getDocFromServer(ref('rooms','r1'))).data().revision,1);
await allowed('room drag map receipt',()=>patch('rooms','r1',2,{x:11},[group('floorplan')]));
await denied('room status cannot claim map',()=>patch('rooms','r1',3,{frameStatus:'Đã hoàn thành'},[group('floorplan')]));
await allowed('room status acceptance receipt',()=>patch('rooms','r1',3,{frameStatus:'Đã hoàn thành'},[group('acceptance')]));
await allowed('simultaneous geometry/status distinct same revision receipts',()=>patch('rooms','r1',4,{x:12,boardStatus:'Đang làm'},[group('floorplan'),group('acceptance')]));
assert.equal(await adminExists('push_events',typedId('rooms','r1','floorplan',4)),true);
assert.equal(await adminExists('push_events',typedId('rooms','r1','acceptance',4)),true);
await denied('reordered stages alone are not progress',()=>patch('rooms','r1',5,{subItems:[stages[1],stages[0]]},[group('acceptance',{oldStageIndex:0,newStageIndex:1})]));
await denied('wrong child ID witness',()=>patch('rooms','r1',5,{subItems:[stages[1],{...stages[0],status:'Đã hoàn thành'}]},[group('acceptance',{oldStageIndex:1,newStageIndex:1})]));
await denied('out-of-range witness',()=>patch('rooms','r1',5,{subItems:[{...stages[0],status:'Đã hoàn thành'},stages[1]]},[group('acceptance',{oldStageIndex:8,newStageIndex:0})]));
await allowed('child status across reorder with same ID witness',()=>patch('rooms','r1',5,{subItems:[stages[1],{...stages[0],status:'Đã hoàn thành'}]},[group('acceptance',{oldStageIndex:0,newStageIndex:1})]));
const nowStages=[stages[1],{...stages[0],status:'Đã hoàn thành',highlightShapes:[{x:1,y:2,width:3,height:4}]}];
await denied('child geometry cannot claim acceptance',()=>patch('rooms','r1',6,{subItems:nowStages},[group('acceptance',{oldStageIndex:1,newStageIndex:1})]));
await allowed('child geometry valid map witness',()=>patch('rooms','r1',6,{subItems:nowStages},[group('floorplan',{oldStageIndex:1,newStageIndex:1})]));
await denied('weight-only metadata no map',()=>patch('rooms','r1',7,{subItems:[{...nowStages[0],progressWeight:30},nowStages[1]]},[group('floorplan',{oldStageIndex:0,newStageIndex:0})]));
await denied('quantity-only no acceptance',()=>patch('rooms','r1',7,{workVolume:30},[group('acceptance')]));
await allowed('quantity-only legacy write without receipt',()=>patch('rooms','r1',7,{workVolume:30}));
await denied('old-revision receipt after successful no-event write',()=>setDoc(evref('rooms','r1','acceptance',7),rec('rooms','r1','acceptance',7)));
await allowed('floor calibration change',()=>patch('floor_plans','floor-1',2,{highlightMetricCalibration:{metresPerPixel:0.1}},[group('floorplan')]));
await denied('floor sync timestamp only silent',()=>patch('floor_plans','floor-1',3,{imageCloudSyncedAt:Date.now()},[group('floorplan')]));
await allowed('defect create',()=>make('defects','d-1',{status:'Mới phát hiện',description:'fixture',severity:'Thấp'},[group('defect')]));
await allowed('defect resolve',()=>patch('defects','d-1',2,{status:'Đã khắc phục'},[group('defect')]));
await allowed('checklist create',()=>make('checklist','k-1',{status:'pending',title:'fixture'},[group('checklist')]));
await allowed('checklist complete',()=>patch('checklist','k-1',2,{status:'passed'},[group('checklist')]));
await denied('inventory correction must not produce another new-stock alert',()=>patch('inventory','i1',2,{quantity:2},[group('warehouse_in')]));
const plannerBefore={id:'r-planner',...meta,...room};
await allowed('actual client planner creates room and exact opaque receipt atomically',async()=>{
  const planned=planAtomicPushReceipts({firebaseProject:'hnl-qltc-dev',collectionName:'rooms',actorUid:uid,intent:'USER_CREATE',before:null,after:plannerBefore});
  assert.equal(planned.length,1);
  const batch=writeBatch(db);batch.set(ref('rooms','r-planner'),plannerBefore);
  for(const {eventId,...payload} of planned)batch.set(ref('push_events',eventId),{...payload,createdAt:serverTimestamp()});
  await batch.commit();
});
await allowed('actual client planner writes both group receipts for mixed room edit',async()=>{
  const before=(await getDocFromServer(ref('rooms','r-planner'))).data();
  const updates={x:before.x+1,frameStatus:'Đang làm',revision:2,updatedAt:Date.now()+5000,updatedByUid:uid};
  const planned=planAtomicPushReceipts({firebaseProject:'hnl-qltc-dev',collectionName:'rooms',actorUid:uid,intent:'USER_UPDATE',before,after:{...before,...updates}});
  assert.deepEqual(planned.map(r=>r.group),['floorplan','acceptance']);
  const batch=writeBatch(db);batch.update(ref('rooms','r-planner'),updates);
  for(const {eventId,...payload} of planned)batch.set(ref('push_events',eventId),{...payload,createdAt:serverTimestamp()});
  await batch.commit();
});
// Exercise the optional fallback against real Rules, not just a synthetic throw.
await allowed('push OFF preserves original inventory creation without any receipt',async()=>{
  await runReceiptFallback(false,'USER_CREATE',()=>true,intent=>make('inventory','i-off',{type:'in',quantity:1,materialName:'fixture'},intent?[group('warehouse_in')]:[]));
  assert.equal(await adminExists('inventory','i-off'),true);
  assert.equal(await adminExists('push_events',typedId('inventory','i-off','warehouse_in',1)),false);
});
await allowed('push ON atomically creates inventory plus receipt',async()=>{
  await runReceiptFallback(true,'USER_CREATE',()=>true,intent=>make('inventory','i-on',{type:'in',quantity:1,materialName:'fixture'},intent?[group('warehouse_in')]:[]));
  assert.equal(await adminExists('inventory','i-on'),true);
  assert.equal(await adminExists('push_events',typedId('inventory','i-on','warehouse_in',1)),true);
});
await allowed('denied stock receipt rolls back original write before single recovery',async()=>{
  const calls=[];
  await runReceiptFallback(true,'USER_CREATE',()=>true,async intent=>{
    calls.push(intent);
    if(!intent)assert.equal(await adminExists('inventory','i-recover'),false,'failed atomic attempt left no inventory');
    return make('inventory','i-recover',{type:'in',quantity:1,materialName:'fixture'},intent?[group('warehouse_out')]:[]);
  });
  assert.deepEqual(calls,['USER_CREATE',undefined]);
  assert.equal(await adminExists('inventory','i-recover'),true);
  assert.equal(await adminExists('push_events',typedId('inventory','i-recover','warehouse_in',1)),false);
});
await allowed('highlight OFF saves original geometry and no receipt',async()=>{
  await make('rooms','r-off',room);
  await runReceiptFallback(false,'USER_UPDATE',()=>true,intent=>patch('rooms','r-off',2,{x:11},intent?[group('floorplan')]:[]));
  assert.equal((await getDocFromServer(ref('rooms','r-off'))).data().x,11);
  assert.equal(await adminExists('push_events',typedId('rooms','r-off','floorplan',2)),false);
});
await allowed('highlight ON saves exact geometry and floorplan receipt',async()=>{
  await runReceiptFallback(true,'USER_UPDATE',()=>true,intent=>patch('rooms','r-off',3,{x:12},intent?[group('floorplan')]:[]));
  assert.equal((await getDocFromServer(ref('rooms','r-off'))).data().x,12);
  assert.equal(await adminExists('push_events',typedId('rooms','r-off','floorplan',3)),true);
});
await allowed('denied highlight receipt leaves old geometry until fallback ack',async()=>{
  const calls=[];
  await runReceiptFallback(true,'USER_UPDATE',()=>true,async intent=>{
    calls.push(intent);
    if(!intent){const before=(await getDocFromServer(ref('rooms','r-off'))).data();assert.equal(before.revision,3);assert.equal(before.x,12);}
    return patch('rooms','r-off',4,{x:13},intent?[group('acceptance')]:[]);
  });
  assert.deepEqual(calls,['USER_UPDATE',undefined]);
  const after=(await getDocFromServer(ref('rooms','r-off'))).data();assert.equal(after.revision,4);assert.equal(after.x,13);
  assert.equal(await adminExists('push_events',typedId('rooms','r-off','acceptance',4)),false);
  assert.equal(await adminExists('push_events',typedId('rooms','r-off','floorplan',4)),false);
});
console.log(n+' P05/P12 real emulator proof tests PASS (no live service)');
}finally{await terminate(db).catch(()=>{});await deleteApp(app);}
