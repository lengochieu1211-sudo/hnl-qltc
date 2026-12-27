import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { collection, doc, getDocFromServer, getDocsFromServer, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
const projectId='demo-hnl-child-rules';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:4814');
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:4814,
 rules:await readFile('firestore.rules','utf8')}});
const project='p-catalog';
const auth=(uid)=>env.authenticatedContext(uid,{email:uid+'@hnl.test',email_verified:true,firebase:{sign_in_provider:'google'}}).firestore();
const ref=(db,table,id,pid=project)=>doc(db,'projects',pid,table,id);
const meta=(db)=>ref(db,'work_child_catalog','child');
const claim=(db,k='a'.repeat(64))=>ref(db,'work_child_catalog_registry',k);
const rate=(db)=>ref(db,'work_child_catalog_rates','child');
const guard=(db)=>ref(db,'work_child_catalog_membership','PARENT');
const membership=version=>({parentId:'PARENT',version,updatedAt:serverTimestamp(),updatedByUid:'owner'});
const cat={parentId:'PARENT',name:'Khung',originName:'Khung',unit:'m²',archived:false,revision:1,claim:'a'.repeat(64),originClaim:'a'.repeat(64),updatedAt:serverTimestamp(),updatedByUid:'owner'};
const price={parentId:'PARENT',unit:'m²',amount:12000,revision:1,updatedAt:serverTimestamp(),updatedByUid:'owner'};
try {
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();
  await Promise.all([setDoc(doc(db,'projects',project),{ownerUid:'owner',deleted:false}),
    setDoc(ref(db,'members','editor@hnl.test'),{active:true,role:'EDITOR'}),
    setDoc(ref(db,'members','viewer@hnl.test'),{active:true,role:'VIEWER'}),
    setDoc(doc(db,'projects','foreign'),{ownerUid:'else',deleted:false}),
    setDoc(ref(db,'work_child_catalog','legacy'),{...cat,parentId:'LEGACY',name:'Legacy',originName:'Legacy',claim:'d'.repeat(64),originClaim:'d'.repeat(64)}),
    setDoc(claim(db,'d'.repeat(64)),{childId:'legacy',parentId:'LEGACY'}),
    setDoc(ref(db,'work_child_progress_weights','LEGACY'),{parentId:'LEGACY',revision:1,childIds:['legacy'],basisPoints:[10000],updatedAt:serverTimestamp(),updatedByUid:'owner'})]);
 });
 const a=auth('owner'), e=auth('editor'), v=auth('viewer');
 const legacyGuard=ref(a,'work_child_catalog_membership','LEGACY');
 const legacyMeta=ref(a,'work_child_catalog','legacy');
 const legacyWeight=ref(a,'work_child_progress_weights','LEGACY');
 assert.equal((await getDocFromServer(legacyGuard)).exists(),false);
 assert.equal((await assertSucceeds(getDocFromServer(ref(v,'work_child_progress_weights','LEGACY')))).data().revision,1);
 await assertFails(updateDoc(legacyMeta,{revision:2,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(legacyWeight,{revision:2,updatedAt:serverTimestamp()}));
 // Rule version 0 permits a new-client weight-only save for old catalog without
 // guard migration. The first metadata save then advances atomically to 1.
 await assertSucceeds(updateDoc(legacyWeight,{revision:2,membershipVersion:0,updatedAt:serverTimestamp()}));
 assert.equal((await getDocFromServer(legacyGuard)).exists(),false);
 const bootstrap=writeBatch(a);
 bootstrap.set(legacyGuard,{parentId:'LEGACY',version:1,updatedAt:serverTimestamp(),updatedByUid:'owner'});
 bootstrap.update(legacyMeta,{revision:2,updatedAt:serverTimestamp(),legacyDisplayApproved:true});
 await assertSucceeds(bootstrap.commit());
 await assertFails(updateDoc(legacyWeight,{revision:3,membershipVersion:0,updatedAt:serverTimestamp()}));
 await assertFails(setDoc(legacyGuard,{parentId:'LEGACY',version:1,updatedAt:serverTimestamp(),updatedByUid:'owner'}));
 await assertFails(deleteDoc(legacyGuard));
 await assertFails(setDoc(ref(a,'work_child_catalog_membership','foreign','foreign'),{parentId:'foreign',version:1,updatedAt:serverTimestamp(),updatedByUid:'owner'}));
 await assertSucceeds(updateDoc(legacyWeight,{revision:3,membershipVersion:1,updatedAt:serverTimestamp()}));
 console.log('PASS legacy lazy bootstrap, old client denial, old read, monotonic and cross-project guard');
 await assertFails(setDoc(meta(a),cat));
 const batch=writeBatch(a); batch.set(guard(a),membership(1));batch.set(meta(a),cat); batch.set(claim(a),{childId:'child',parentId:'PARENT'});
 await assertSucceeds(batch.commit());
 await assertSucceeds(setDoc(rate(a),price));
 assert.equal((await getDocFromServer(rate(a))).data().amount,12000);
 await assertFails(updateDoc(meta(a),{amount:8000,revision:2,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(meta(a),{unit:'Bộ',revision:2,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(claim(a),{childId:'stolen'}));
 const rename=writeBatch(a);rename.set(guard(a),membership(2));rename.set(claim(a,'b'.repeat(64)),{childId:'child',parentId:'PARENT'});
 rename.update(meta(a),{name:'Khung đổi tên',claim:'b'.repeat(64),revision:2,updatedAt:serverTimestamp()});
 await assertSucceeds(rename.commit());
 await assertFails(deleteDoc(claim(a)));
 // A correction is an Admin-only display unit; immutable billing/source unit and price stay unchanged.
 const correction={displayUnit:'m',displayClaim:'c'.repeat(64),revision:3,updatedAt:serverTimestamp()};
 await assertFails(updateDoc(meta(a),correction));
 await assertFails(updateDoc(meta(v),{...correction,updatedByUid:'viewer'}));
 const changeUnit=writeBatch(a);changeUnit.set(guard(a),membership(3));changeUnit.set(claim(a,'c'.repeat(64)),{childId:'child',parentId:'PARENT'});changeUnit.update(meta(a),correction);
 await assertSucceeds(changeUnit.commit());
 assert.equal((await getDocFromServer(meta(v))).data().displayUnit,'m');
 assert.equal((await getDocFromServer(meta(a))).data().unit,'m²');
 assert.equal((await getDocFromServer(rate(a))).data().unit,'m²');
 await assertFails(deleteDoc(claim(a,'c'.repeat(64))));
 // A stale client cannot silently drop the correction by replacing old metadata.
 await assertFails(setDoc(meta(a),{...cat,name:'Khung đổi tên',claim:'b'.repeat(64),revision:4,updatedAt:serverTimestamp()}));

 const impersonate=writeBatch(a);impersonate.set(guard(a),membership(4));
 impersonate.set(ref(a,'work_child_catalog','child-duplicate'),{...cat,claim:'a'.repeat(64),originClaim:'a'.repeat(64)});
 impersonate.set(claim(a),{childId:'child-duplicate',parentId:'PARENT'});
 await assertFails(impersonate.commit());
 assert.equal((await getDocFromServer(claim(a))).data().childId,'child');
 assert.equal((await getDocFromServer(rate(a))).data().amount,12000);
 for(const db of [e,v]){
  assert.equal((await assertSucceeds(getDocFromServer(meta(db)))).data().name,'Khung đổi tên');
  await assertFails(getDocFromServer(guard(db)));
  await assertFails(setDoc(guard(db),membership(4)));
  await assertFails(getDocFromServer(rate(db)));
  await assertFails(getDocsFromServer(collection(db,'projects',project,'work_child_catalog_rates')));
  await assertFails(updateDoc(meta(db),{name:'Cấm',revision:4,updatedAt:serverTimestamp()}));
 }
 await assertFails(getDocFromServer(ref(a,'work_child_catalog_rates','child','foreign')));
 console.log('PASS exact rules: Admin atomic catalog/rate before room, immutable unit, duplicate claim, rename keeps price, Viewer/Editor metadata only, project isolation');
} finally {await env.cleanup();}
