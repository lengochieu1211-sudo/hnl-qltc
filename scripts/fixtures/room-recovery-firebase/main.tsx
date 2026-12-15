import React from 'react';
import {createRoot} from 'react-dom/client';
import {createUserWithEmailAndPassword,signInWithCustomToken,signInWithEmailAndPassword,getIdTokenResult} from 'firebase/auth';
import {doc,setDoc,getDocFromServer,disableNetwork,enableNetwork} from 'firebase/firestore';
import {auth,db,firebaseApp,APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,queueProjectDiffsToFirestoreOffline,getCurrentRealFirebaseUser} from '../../../src/lib/firebaseBase';
import {queueRoomWriteWithRecovery,listRoomWriteRecovery} from '../../../src/utils/roomWriteRecovery';
import {RoomWriteRecoveryBanner} from '../../../src/components/RoomWriteRecoveryBanner';
const project=firebaseApp.options.projectId;
if(APP_ENVIRONMENT!=='DEV'||(FIREBASE_EMULATOR_ENABLED?project!=='demo-hnl-room-recovery':project!=='hnl-qltc-dev'))throw Error('Wrong environment');
const root=createRoot(document.getElementById('root')!);
let pending:Promise<void>[]=[];
const check=(pid:string)=>{if(!/^dev-room-recovery-[0-9a-z-]+$/.test(pid))throw Error('Refusing non-test project');};
const roomRef=(pid:string)=>{check(pid);return doc(db,'projects',pid,'rooms','ROOM-1');};
const current=()=>{if(!auth.currentUser)throw Error('Auth missing');return auth.currentUser;};
Object.assign(window,{fixture:{
  async login(email:string,password:string,token:string){
    if(!email.endsWith('@example.test'))throw Error('Non-test identity');
    if(FIREBASE_EMULATOR_ENABLED){try{await createUserWithEmailAndPassword(auth,email,password);}catch(e:any){if(e.code!=='auth/email-already-in-use')throw e;await signInWithEmailAndPassword(auth,email,password);}}
    else{await signInWithCustomToken(auth,token);const claims=await getIdTokenResult(current());if(claims.claims.email!==email)throw Error('Custom token email mismatch');}
    return current().uid;
  },
  async ready(pid:string){check(pid);await auth.authStateReady();const u=current();if(FIREBASE_EMULATOR_ENABLED&&getCurrentRealFirebaseUser()?.uid!==u.uid)throw Error('Emulator real auth gate');root.render(<RoomWriteRecoveryBanner projectId={pid} uid={u.uid}/>);return u.uid;},
  async seed(pid:string,ownerEmail:string,editorEmail:string,viewerEmail:string,now:number){
    check(pid);const uid=current().uid;
    await setDoc(doc(db,'projects',pid),{id:pid,name:'Synthetic recovery test',ownerUid:uid,ownerEmail,createdAt:now,updatedAt:now});
    for(const [email,role] of [[editorEmail,'EDITOR'],[viewerEmail,'VIEWER']])await setDoc(doc(db,'projects',pid,'members',email),{email,role,active:true,assignedAt:now});
    await setDoc(roomRef(pid),{id:'ROOM-1',floorId:'F1',roomName:'Synthetic',notes:'initial',frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',quantityFormulaSettings:{'main:id:A':{expression:'S*2',value:20,auto:true,categoryKey:'id:A',unit:'m²'}},revision:1,updatedAt:now,deleted:false,deletedAt:null,deletedByUid:null,deletedBy:null});
  },
  async read(pid:string){const s=await getDocFromServer(roomRef(pid));if(!s.exists())throw Error('Room missing');return s.data();},
  offline:()=>disableNetwork(db),online:()=>enableNetwork(db),
  async enqueue(pid:string,row:any){
    check(pid);const uid=current().uid;const diffs={addedOrModified:{rooms:[row]},deletedIds:{}};
    const q=await queueRoomWriteWithRecovery({projectId:pid,uid},{diffs},()=>auth.currentUser?.uid===uid,()=>queueProjectDiffsToFirestoreOffline(pid,'Synthetic recovery test','','','',diffs,{touchProjectMetadata:false,allowFinancialWrites:false}));
    pending=q.commitPromises;return q.queuedRecords;
  },
  async settle(){return (await Promise.allSettled(pending)).map(x=>x.status==='fulfilled'?'ACK':String((x.reason as any)?.code||'REJECTED'));},
  rows:(pid:string)=>{check(pid);return listRoomWriteRecovery({projectId:pid,uid:current().uid});},
  crossScope:(pid:string,uid:string)=>listRoomWriteRecovery({projectId:pid,uid})
}});
