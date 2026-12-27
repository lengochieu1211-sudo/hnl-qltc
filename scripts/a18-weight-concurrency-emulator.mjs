// A18.4, deterministic two-ADMIN audit. Run only in synthetic loopback emulators.
// This reproduces the current race; it is not a green regression contract.
// Use --expect-fixed only after a separately reviewed membership-version fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} from 'firebase/auth';
import * as firestore from 'firebase/firestore';
import * as weightUtils from '../src/utils/projectChildProgressWeights.ts';
import * as catalogUtils from '../src/utils/projectChildCatalog.ts';
import * as unitUtils from '../src/utils/unitUtils.ts';
import * as rateUtils from '../src/utils/childRateExpression.ts';
import * as quickWeight from '../src/utils/quickChildProgressWeights.ts';
import * as copyUtils from '../src/utils/crossProjectCatalogCopy.ts';
import * as linkage from '../src/utils/linkageIntegrity.ts';

const projectId=process.env.GCLOUD_PROJECT||process.env.FIREBASE_PROJECT_ID;
if(!/^demo-hnl-qltc-[a-z0-9-]+$/.test(projectId||'')||
    !/^(127\.0\.0\.1|localhost):8080$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||
    !/^(127\.0\.0\.1|localhost):9099$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||'')){
  throw Error('A18_REQUIRE_SYNTHETIC_LOOPBACK_EMULATORS_ONLY');
}
const nonce=Date.now().toString(36);
const pid='a18-weight-'+nonce;
const apps=[];
async function account(label){
  const email=label+'-'+nonce+'@example.test';
  const app=initializeApp({apiKey:'demo-key',authDomain:projectId+'.firebaseapp.com',projectId},'a18-'+label+'-'+nonce);
  apps.push(app);
  const auth=getAuth(app),db=firestore.getFirestore(app);
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  firestore.connectFirestoreEmulator(db,'127.0.0.1',8080);
  const user=(await createUserWithEmailAndPassword(auth,email,'A18-test-only-123!')).user;
  return {db,user,email};
}
const ref=(actor,...parts)=>firestore.doc(actor.db,'projects',pid,...parts);
const catalog=actor=>firestore.collection(actor.db,'projects',pid,'work_child_catalog');
const item=(parentId,id,name)=>({id,parentId,name,originName:name,unit:'m²',archived:false,revision:1});
function catalogStore(actor,fsApi=firestore){
  return loadStore('../src/lib/projectChildCatalogStore.ts',{
    'firebase/firestore':fsApi,'./firebase':{db:actor.db,getCurrentRealFirebaseUser:()=>actor.user,onAuthUserChanged:()=>()=>{}},
    '../utils/projectChildProgressWeights':weightUtils,
    '../utils/childRateExpression':rateUtils,'../utils/projectChildCatalog':catalogUtils,'../utils/unitUtils':unitUtils,
    '../utils/quickChildProgressWeights':quickWeight,'../utils/offlineAccess':{},'../utils/asyncStorage':{},
    '../utils/projectChildDisplaySnapshot':{},'./projectTeamRateStore':{prepareTeamRateEdits:async()=>[],checkPreparedTeamRateEdits:async()=>{},writePreparedTeamRateEdits:()=>{}}
  });
}
async function addChild(actor,row){
  await catalogStore(actor).writeProjectChildCatalog(pid,actor.user.uid,row);
}
const list=async(actor,parentId)=>(
  (await firestore.getDocsFromServer(firestore.query(catalog(actor),firestore.where('parentId','==',parentId))))
  .docs.map(d=>({id:d.id,...d.data()}))
);
function loadStore(rel,modules){
  const exports={};
  const code=ts.transpileModule(fs.readFileSync(new URL(rel,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require','navigator','crypto','TextEncoder','console',code)(exports,name=>{if(!modules[name])throw Error('unexpected import '+name);return modules[name];},{onLine:true},webcrypto,TextEncoder,console);
  return exports;
}
async function scenario(owner,other,parentId,quick=false,beforeQuery=false){
  const a=item(parentId,parentId+'-a','Khung'),b=item(parentId,parentId+'-b','Tấm'),c=item(parentId,parentId+'-c','Ty');
  await addChild(owner,a);await addChild(owner,b);
  const before=await list(owner,parentId);
  const next=weightUtils.buildWeightConfig(parentId,{[a.id]:'40',[b.id]:'60'},before,0);
  assert(next);
  let interleaved=false;
  const addAtReadBoundary=async()=>{if(!interleaved){interleaved=true;await addChild(other,c);}};
  const base={'firebase/firestore':firestore,'./firebase':{db:owner.db,getCurrentRealFirebaseUser:()=>owner.user,onAuthUserChanged:()=>()=>{}},
    '../utils/projectChildProgressWeights':weightUtils};
  const wrapped={...firestore,getDocsFromServer:async(q)=>{if(beforeQuery)await addAtReadBoundary();const captured=await firestore.getDocsFromServer(q);if(!beforeQuery)await addAtReadBoundary();return captured;}};
  const store=catalogStore(owner,wrapped);
  let setter;
  if(!quick){
    const api=loadStore('../src/lib/projectChildProgressWeightStore.ts',{...base,'./projectChildCatalogStore':store});
    setter=()=>api.saveProjectChildProgressWeights(pid,owner.user.uid,next,0,before);
  }else{
    setter=()=>store.writeProjectChildCatalogQuickBatch(pid,owner.user.uid,[],{next,expectedRevision:0,expectedCatalog:before});
  }
  let rejected=false,error='';
  try{await setter();}catch(e){rejected=true;error=String(e.message||e);}
  assert(interleaved);
  const after=await list(owner,parentId);
  assert.equal(after.length,3);
  const saved=await firestore.getDocFromServer(ref(owner,'work_child_progress_weights',parentId));
  const value=saved.data();
  const decoded=value?{parentId,revision:value.revision,basisPoints:Object.fromEntries(value.childIds.map((id,i)=>[id,value.basisPoints[i]]))}:undefined;
  const valid=weightUtils.isValidWeightConfig(decoded,parentId,after);
  const evidence={path:(quick?'QuickGrid':'ordinary save')+(beforeQuery?' before query':' after query'),catalogBefore:before.length,catalogAfter:after.length,rejected,error,saved:saved.exists(),ids:value?.childIds||[],valid};
  console.log(JSON.stringify(evidence));
  if(process.argv.includes('--expect-fixed')){assert.equal(rejected,true,'must detect competing membership write');assert.match(error,/Danh mục|danh mục/);assert.equal(saved.exists(),false,'must not persist stale membership config');}
  else{assert.equal(rejected,false,'baseline race must reach commit');assert(saved.exists());assert.equal(valid,false,'new third sibling invalidates committed 2-sibling config');}
  if(process.argv.includes('--expect-fixed')){
    const weightRef=ref(owner,'work_child_progress_weights',parentId);
    const old={parentId,revision:1,childIds:[a.id,b.id],basisPoints:[4000,6000],updatedAt:firestore.serverTimestamp(),updatedByUid:owner.user.uid};
    await assert.rejects(firestore.setDoc(weightRef,old),e=>e.code==='permission-denied');
    await assert.rejects(firestore.setDoc(weightRef,{...old,membershipVersion:2}),e=>e.code==='permission-denied');
    const fresh=weightUtils.buildWeightConfig(parentId,{[a.id]:'40',[b.id]:'40',[c.id]:'20'},after,0);
    assert(fresh);
    const api=catalogStore(owner);
    if(quick)await api.writeProjectChildCatalogQuickBatch(pid,owner.user.uid,[],{next:fresh,expectedRevision:0,expectedCatalog:after});
    else await loadStore('../src/lib/projectChildProgressWeightStore.ts',{...base,'./projectChildCatalogStore':api}).saveProjectChildProgressWeights(pid,owner.user.uid,fresh,0,after);
    const confirmed=(await firestore.getDocFromServer(weightRef)).data();
    assert.equal(confirmed.membershipVersion,3);
    assert.deepEqual(confirmed.childIds,[a.id,b.id,c.id]);
  }

}
async function testProjectCopy(owner,other){
 const api=catalogStore(owner);
 const aliases=['target-without-'+nonce,'target-with-'+nonce,'target-conflict-'+nonce];
 const pref=(project,...parts)=>firestore.doc(owner.db,'projects',project,...parts);
 const plist=async(project,sub)=>(await firestore.getDocsFromServer(firestore.collection(owner.db,'projects',project,sub))).docs;
 for(const target of aliases)await firestore.setDoc(pref(target),{id:target,name:target,ownerUid:owner.user.uid,ownerEmail:owner.email,createdAt:Date.now(),updatedAt:Date.now()});
 const parent={id:'source-parent',workCategoryId:'source-parent',title:'Trần mới',unit:'m²',category:'Trần',floor:'Tầng nguồn',floorIds:['foreign-floor'],planned:123,actual:45,status:'Đã thi công',revision:1,createdAt:Date.now(),updatedAt:Date.now(),deleted:false,deletedAt:null};
 await firestore.setDoc(pref(pid,'work_volumes',parent.id),parent);
 await firestore.setDoc(pref(pid,'work_volume_financials',parent.id),{id:parent.id,unitPrice:88000,deleted:false,updatedAt:Date.now()});
 const children=Array.from({length:8},(_,n)=>item(parent.id,'source-stage-'+n,'Công đoạn '+n));
 for(const child of children)await api.writeProjectChildCatalog(pid,owner.user.uid,child);
 await api.writeProjectChildCatalogRate(pid,owner.user.uid,children[0],13000,0,{expression:'6500*2',expressionPreset:'dot_comma'});
 await api.writeProjectChildCatalogRate(pid,owner.user.uid,children[1],0,0);
 const weightApi=loadStore('../src/lib/projectChildProgressWeightStore.ts',{'firebase/firestore':firestore,'./firebase':{db:owner.db,getCurrentRealFirebaseUser:()=>owner.user,onAuthUserChanged:()=>()=>{}},'../utils/projectChildProgressWeights':weightUtils,'./projectChildCatalogStore':api});
 await weightApi.saveProjectChildProgressWeights(pid,owner.user.uid,{parentId:parent.id,revision:1,basisPoints:Object.fromEntries(children.map(child=>[child.id,1250]))},0,children);
 const copy=loadStore('../src/lib/projectWorkCatalogCopyStore.ts',{'firebase/firestore':firestore,'./firebase':{db:owner.db,getCurrentRealFirebaseUser:()=>owner.user,fetchProjectUserRoleFromCloud:async()=>({verification:'verified',allowed:true,role:'ADMIN'})},'./projectChildCatalogStore':api,'./projectChildProgressWeightStore':weightApi,'../utils/projectChildCatalog':catalogUtils,'../utils/projectChildProgressWeights':weightUtils,'../utils/crossProjectCatalogCopy':copyUtils,'../utils/linkageIntegrity':linkage,'../utils/unitUtils':unitUtils,'../utils/childRateExpression':rateUtils});
 for(const [index,target] of aliases.slice(0,2).entries()){
  assert.equal(await copy.copyProjectWorkCatalog(pid,target,parent,owner.user.uid,index===1),'copied');
  const parents=await plist(target,'work_volumes');assert.equal(parents.length,1);
  const p=parents[0].data();assert.equal(p.planned,0);assert.equal(p.actual,0);assert.equal(p.status,'Chưa thi công');assert.deepEqual(p.floorIds,[]);assert(!('unitPrice' in p));assert.notEqual(p.id,parent.id);
  const rows=(await plist(target,'work_child_catalog')).map(d=>({id:d.id,...d.data()}));assert.equal(rows.length,8);assert(rows.every(row=>row.parentId===p.id&&!children.some(old=>old.id===row.id)));
  const weight=(await firestore.getDocFromServer(pref(target,'work_child_progress_weights',p.id))).data();assert.equal(weight.membershipVersion,1);assert.equal(weight.basisPoints.reduce((a,b)=>a+b),10000);assert.deepEqual(new Set(weight.childIds),new Set(rows.map(row=>row.id)));
  const rates=await plist(target,'work_child_catalog_rates');assert.equal(rates.length,index===1?2:0);
  if(index===1){assert.equal(rates.find(d=>d.data().amount===13000).data().expression,'6500*2');assert(rates.some(d=>d.data().amount===0));}
  assert.equal((await plist(target,'work_volume_financials')).length,index);
  assert.equal(await copy.copyProjectWorkCatalog(pid,target,parent,owner.user.uid,true),'duplicate');
  assert.equal((await plist(target,'work_volumes')).length,1);assert.equal((await plist(target,'work_child_catalog_rates')).length,index===1?2:0);
  for(const area of ['rooms','inventory','team_payment_cells','team_payment_rates'])assert.equal((await plist(target,area)).length,0);
 }
 // Invalid source configuration must not leave a parent, child, or price in destination.
 await api.writeProjectChildCatalog(pid,owner.user.uid,{...children[7],archived:true,revision:2},children[7]);
 await assert.rejects(copy.copyProjectWorkCatalog(pid,aliases[2],parent,owner.user.uid,true),/Tỷ trọng/);
 for(const area of ['work_volumes','work_child_catalog','work_child_catalog_rates','work_volume_financials','work_child_progress_weights'])assert.equal((await plist(aliases[2],area)).length,0);
 console.log('PASS A20 copy 8 stages and remapped weights, 0/missing/formula price option, duplicate non-overwrite, invalid source atomic rejection');
}
try{
  const owner=await account('owner'),other=await account('admin');
  await firestore.setDoc(ref(owner),{id:pid,name:'A18 synthetic',ownerUid:owner.user.uid,ownerEmail:owner.email,createdAt:Date.now(),updatedAt:Date.now()});
  await firestore.setDoc(ref(owner,'members',other.email),{email:other.email,role:'ADMIN',active:true,assignedAt:Date.now()});
  await scenario(owner,other,'P-ordinary');await scenario(owner,other,'P-quick',true);
  if(process.argv.includes('--expect-fixed')){
    await scenario(owner,other,'P-ordinary-before',false,true);await scenario(owner,other,'P-quick-before',true,true);
    const api=catalogStore(owner);
    const rows=[item('P-multi-1','multi-1','Khung'),item('P-multi-2','multi-2','Tấm'),item('P-multi-3','multi-3','Ty')];
    await api.writeProjectChildCatalogQuickBatch(pid,owner.user.uid,rows.map(next=>({next})));
    for(const row of rows)assert.equal(await api.readChildCatalogMembershipVersion(pid,owner.user.uid,row.parentId),1);
    const row=rows[0];
    await api.writeProjectChildCatalogRate(pid,owner.user.uid,row,12000,0);
    const rename={...row,name:'Khung mới',displayUnit:'m',revision:2};
    await api.writeProjectChildCatalog(pid,owner.user.uid,rename,row);
    const rate=(await firestore.getDocFromServer(ref(owner,'work_child_catalog_rates',row.id))).data();
    assert.equal(rate.amount,12000);assert.equal(rate.unit,'m²');
    assert.equal(await api.readChildCatalogMembershipVersion(pid,owner.user.uid,row.parentId),2);
    await api.writeProjectChildCatalog(pid,owner.user.uid,{...rename,archived:true,revision:3},rename);
    assert.equal(await api.readChildCatalogMembershipVersion(pid,owner.user.uid,row.parentId),3);
    assert.equal(await api.readChildCatalogMembershipVersion(pid,owner.user.uid,rows[1].parentId),1);
    const replacement=item(row.parentId,'multi-replacement','Khung');
    await addChild(other,replacement);
    assert.equal(await api.readChildCatalogMembershipVersion(pid,owner.user.uid,row.parentId),4);
    assert.equal((await firestore.getDocFromServer(ref(owner,'work_child_catalog_rates',row.id))).data().amount,12000);
    console.log('PASS multi-parent quick create, rename/display unit, archive/new, rate unchanged, unrelated guard unchanged');
    await testProjectCopy(owner,other);
  }
  console.log(process.argv.includes('--expect-fixed')?'A18_CONCURRENCY_GUARD_PASS':'A18_CONCURRENCY_REPRODUCED: two real emulator ADMINs, baseline race exists; no live writes.');
}finally{
  await Promise.allSettled(apps.map(app=>deleteApp(app)));
}
