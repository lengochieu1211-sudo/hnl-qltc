// Disposable authenticated audit of current Rules only. No live project access.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,setDoc,updateDoc,getDocFromServer,terminate} from 'firebase/firestore';
const project='demo-hnl-qltc-highlight-audit';
if(process.env.GCLOUD_PROJECT!==project || process.env.FIREBASE_PROJECT_ID!==project ||
 process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099') throw Error('EMULATOR_ONLY');
const nonce=Date.now().toString(36), pid='highlight-audit-'+nonce;
const actors=[], results=[];
async function actor(role){
 const app=initializeApp({apiKey:'demo-key',projectId:project,authDomain:project+'.firebaseapp.com'},role+'-'+nonce);
 const auth=getAuth(app),db=getFirestore(app);
 connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
 connectFirestoreEmulator(db,'127.0.0.1',8080);
 const email=role+'-'+nonce+'@example.test';
 const user=(await createUserWithEmailAndPassword(auth,email,'DisposableFixture-123456!')).user;
 const a={app,db,email,uid:user.uid};actors.push(a);return a;
}
const ref=(a,...parts)=>doc(a.db,'projects',pid,...parts);
let fixtureTime=Date.now();
const stage={id:'S1',name:'Khung',category:'Trần',workCategoryId:'CAT1',workVolume:10,volumeUnit:'m²',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu'};
const fixture=(id)=>({id,floorId:'F1',roomName:'Fixture '+id,x:10,y:10,width:20,height:20,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workCategory:'Trần',workCategoryId:'CAT1',workVolume:10,volumeUnit:'m²',categoryVolumes:{CAT1:10},subItems:[stage],quantityFormulaSettings:{'sub:S1':{expression:'KL',auto:true,categoryKey:'id:CAT1',unit:'m²',value:10}},revision:1,createdAt:fixtureTime,updatedAt:fixtureTime,deleted:false,deletedAt:null});
async function probe(admin,who,label,expected,patch,roomStages=[stage]){
 const id='ROOM-'+results.length;
 const original={...fixture(id),subItems:roomStages};
 await setDoc(ref(admin,'rooms',id),original);
 let actual='ALLOW';
 try{await updateDoc(ref(who,'rooms',id),{...patch,revision:2,updatedAt:fixtureTime+1,updatedByUid:who.uid});}
 catch(e){if(e?.code!=='permission-denied')throw e;actual='DENY';}
 const persisted=(await getDocFromServer(ref(admin,'rooms',id))).data();
 assert.equal(persisted.revision,actual==='ALLOW'?2:1);
 if(actual==='DENY')assert.deepEqual(persisted,original);
 if(actual==='ALLOW')for(const [key,value] of Object.entries(patch))assert.deepEqual(persisted[key],value);
 results.push({label,expected,actual,pass:actual===expected});
 console.log((actual===expected?'PASS':'UNSAFE')+' '+label+' expected='+expected+' actual='+actual);
}
try{
 const admin=await actor('owner'),editor=await actor('editor'),viewer=await actor('viewer');
 await setDoc(ref(admin),{id:pid,ownerUid:admin.uid,ownerEmail:admin.email,name:'Disposable QA',createdAt:fixtureTime,updatedAt:fixtureTime});
 for(const [a,role] of [[editor,'EDITOR'],[viewer,'VIEWER']])await setDoc(ref(admin,'members',a.email),{email:a.email,role,active:true,assignedAt:fixtureTime});
 await setDoc(ref(admin,'floor_plans','F1'),{id:'F1',floorName:'Fixture floor',revision:1,updatedAt:fixtureTime,deleted:false,deletedAt:null});
 await probe(admin,editor,'Operational stage status stays writable','ALLOW',{subItems:[{...stage,status:'Đang làm'}]});
 await probe(admin,editor,'Top-level progress stays writable','ALLOW',{frameStatus:'Đang làm'});
 await probe(admin,editor,'Nested stage quantity protected','DENY',{subItems:[{...stage,workVolume:999}]});
 await probe(admin,editor,'Nested stage identity protected','DENY',{subItems:[{...stage,id:'OTHER'}]});
 await probe(admin,editor,'Nested stage geometry protected','DENY',{subItems:[{...stage,highlightRegions:[{x:1,y:1,width:99,height:99}]}]});
 await probe(admin,editor,'Nested stage unit protected','DENY',{subItems:[{...stage,volumeUnit:'m³'}]});
 await probe(admin,editor,'Top-level formula metadata protected','DENY',{quantityFormulaSettings:{'sub:S1':{expression:'KL*2',auto:true,categoryKey:'id:CAT1',unit:'m²',value:20}}});
 await probe(admin,viewer,'Viewer cannot write stage progress','DENY',{subItems:[{...stage,status:'Đang làm'}]});
 await probe(admin,admin,'Admin may edit stage quantity','ALLOW',{subItems:[{...stage,workVolume:12}]});
 const s2={...stage,id:'S2',name:'Tấm',legacyMarker:'keep-me'};
 const two=[stage,s2];
 await probe(admin,editor,'Multiple stage operational edits preserve metadata','ALLOW',{subItems:[{...stage,status:'Đang làm',teamId:'T1'},{...s2,status:'Đã hoàn thành',targetDate:'2026-12-01'}]},two);
 await probe(admin,editor,'Stage insert denied','DENY',{subItems:two});
 await probe(admin,editor,'Stage removal denied','DENY',{subItems:[stage]},two);
 await probe(admin,editor,'Stage reorder denied','DENY',{subItems:[s2,stage]},two);
 await probe(admin,editor,'Unknown legacy metadata immutable','DENY',{subItems:[stage,{...s2,legacyMarker:'changed'}]},two);
 for(const count of [36,60]){
  const many=Array.from({length:count},(_,i)=>({...stage,id:'S'+i,name:'Stage '+i}));
  await probe(admin,editor,'All '+count+' legitimate stage updates fit rules budget','ALLOW',{subItems:many.map(s=>({...s,status:'Đang làm'}))},many);
  await probe(admin,editor,'Protected final stage of '+count+' denied','DENY',{subItems:many.map((s,i)=>i===count-1?{...s,workVolume:999}:s)},many);
 }
 const over=Array.from({length:61},(_,i)=>({...stage,id:'S'+i,name:'Stage '+i}));
 await probe(admin,editor,'Over-ceiling room top-level progress still writable','ALLOW',{frameStatus:'Đang làm'},over);
 await probe(admin,editor,'Over-ceiling embedded edit fails closed (compatibility limit)','DENY',{subItems:over.map((s,i)=>i===0?{...s,status:'Đang làm'}:s)},over);
 const unsafe=results.filter(x=>!x.pass);
 console.log('HIGHLIGHT RBAC AUDIT '+JSON.stringify({cases:results.length,unsafe:unsafe.length,results}));
 if(unsafe.length)process.exitCode=1;
}catch(e){console.error('AUDIT_EXECUTION_ERROR',e);process.exitCode=2;}
finally{
 await fs.mkdir('runtime-evidence/highlight-rbac',{recursive:true});
 await fs.writeFile('runtime-evidence/highlight-rbac/result.json',JSON.stringify({project,results,unsafe:results.filter(x=>!x.pass),complete:results.length===20},null,2));
 await Promise.allSettled(actors.map(async a=>{await terminate(a.db);await deleteApp(a.app)}));
}
