import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { collection, doc, getDocFromServer, getDocsFromServer, setDoc, updateDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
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
const cat={parentId:'PARENT',name:'Khung',originName:'Khung',unit:'m²',archived:false,revision:1,claim:'a'.repeat(64),updatedAt:serverTimestamp(),updatedByUid:'owner'};
const price={parentId:'PARENT',unit:'m²',amount:12000,revision:1,updatedAt:serverTimestamp(),updatedByUid:'owner'};
try {
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();
  const stamp=serverTimestamp();
  const price=(parent,child,stage,amount)=>({kind:'current',categoryId:parent,childName:child,originChildName:child,unit:'m²',
    amount,stageRefs:[JSON.stringify(['legacy-room',stage])],revision:1,updatedAt:stamp,updatedByUid:'owner'});
  await Promise.all([setDoc(ref(db,'team_payment_rates','current-'+'d'.repeat(64)),price('PARENT','Giá cũ mẫu','legacy-stage',9500)),
    setDoc(ref(db,'team_payment_rates','current-'+'e'.repeat(64)),price('OTHER','Ngoài nhóm mẫu','other-stage',30000)),setDoc(doc(db,'projects',project),{ownerUid:'owner',deleted:false}),
    setDoc(ref(db,'members','editor@hnl.test'),{active:true,role:'EDITOR'}),
    setDoc(ref(db,'members','viewer@hnl.test'),{active:true,role:'VIEWER'}),
    setDoc(doc(db,'projects','foreign'),{ownerUid:'else',deleted:false}),
    setDoc(doc(db,'projects','p-catalog-restore'),{ownerUid:'owner',deleted:false}),
    setDoc(doc(db,'projects','p-catalog-restore','work_volumes','master-1'),{id:'master-1',workCategoryId:'master-1',title:'Mẫu',unit:'m²',deleted:false,deletedAt:null})]);
 });
} finally {await env.cleanup();}
