// A18.4, deterministic two-ADMIN audit. Run only in synthetic loopback emulators.
// This reproduces the current race; it is not a green regression contract.
// Use --expect-fixed only after a separately reviewed membership-version fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createHash,webcrypto} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} from 'firebase/auth';
import * as firestore from 'firebase/firestore';
import * as weightUtils from '../src/utils/projectChildProgressWeights.ts';
import * as catalogUtils from '../src/utils/projectChildCatalog.ts';
import * as unitUtils from '../src/utils/unitUtils.ts';
import * as rateUtils from '../src/utils/childRateExpression.ts';
import * as quickWeight from '../src/utils/quickChildProgressWeights.ts';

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
async function addChild(actor,row){
  const key=createHash('sha256').update(JSON.stringify([row.parentId,row.name.toLocaleLowerCase('vi-VN'),'m²'])).digest('hex');
  const b=firestore.writeBatch(actor.db);
  const {id,...fields}=row;
  b.set(ref(actor,'work_child_catalog',id),{...fields,claim:key,originClaim:key,updatedAt:firestore.serverTimestamp(),updatedByUid:actor.user.uid});
  b.set(ref(actor,'work_child_catalog_registry',key),{childId:id,parentId:row.parentId});
  await b.commit();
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
async function scenario(owner,other,parentId,quick=false){
  const a=item(parentId,parentId+'-a','Khung'),b=item(parentId,parentId+'-b','Tấm'),c=item(parentId,parentId+'-c','Ty');
  await addChild(owner,a);await addChild(owner,b);
  const before=await list(owner,parentId);
  const next=weightUtils.buildWeightConfig(parentId,{[a.id]:'40',[b.id]:'60'},before,0);
  assert(next);
  let interleaved=false;
  const addAtReadBoundary=async()=>{if(!interleaved){interleaved=true;await addChild(other,c);}};
  const base={'firebase/firestore':firestore,'./firebase':{db:owner.db,getCurrentRealFirebaseUser:()=>owner.user,onAuthUserChanged:()=>()=>{}},
    '../utils/projectChildProgressWeights':weightUtils};
  let setter;
  if(!quick){
    const api=loadStore('../src/lib/projectChildProgressWeightStore.ts',{...base,'./projectChildCatalogStore':{
      readProjectChildCatalog:async(_pid,_uid,p)=>{const captured=await list(owner,p);await addAtReadBoundary();return captured;}
    }});
    setter=()=>api.saveProjectChildProgressWeights(pid,owner.user.uid,next,0,before);
  }else{
    const wrapped={...firestore,getDocsFromServer:async(q)=>{const captured=await firestore.getDocsFromServer(q);await addAtReadBoundary();return captured;}};
    const api=loadStore('../src/lib/projectChildCatalogStore.ts',{...base,'firebase/firestore':wrapped,
      '../utils/childRateExpression':rateUtils,'../utils/projectChildCatalog':catalogUtils,'../utils/unitUtils':unitUtils,
      '../utils/quickChildProgressWeights':quickWeight,'../utils/offlineAccess':{},'../utils/asyncStorage':{},
      '../utils/projectChildDisplaySnapshot':{},'./projectTeamRateStore':{prepareTeamRateEdits:async()=>[],checkPreparedTeamRateEdits:async()=>{},writePreparedTeamRateEdits:()=>{}}
    });
    setter=()=>api.writeProjectChildCatalogQuickBatch(pid,owner.user.uid,[],{next,expectedRevision:0,expectedCatalog:before});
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
  const evidence={path:quick?'QuickGrid':'ordinary save',catalogBefore:before.length,catalogAfter:after.length,rejected,error,saved:saved.exists(),ids:value?.childIds||[],valid};
  console.log(JSON.stringify(evidence));
  if(process.argv.includes('--expect-fixed'))assert(!saved.exists()||valid,'must not persist inconsistent membership config');
  else{assert.equal(rejected,false,'baseline race must reach commit');assert(saved.exists());assert.equal(valid,false,'new third sibling invalidates committed 2-sibling config');}
}
try{
  const owner=await account('owner'),other=await account('admin');
  await firestore.setDoc(ref(owner),{id:pid,name:'A18 synthetic',ownerUid:owner.user.uid,ownerEmail:owner.email,createdAt:Date.now(),updatedAt:Date.now()});
  await firestore.setDoc(ref(owner,'members',other.email),{email:other.email,role:'ADMIN',active:true,assignedAt:Date.now()});
  await scenario(owner,other,'P-ordinary');await scenario(owner,other,'P-quick',true);
  console.log(process.argv.includes('--expect-fixed')?'A18_CONCURRENCY_GUARD_PASS':'A18_CONCURRENCY_REPRODUCED: two real emulator ADMINs, baseline race exists; no live writes.');
}finally{
  await Promise.allSettled(apps.map(app=>deleteApp(app)));
}
