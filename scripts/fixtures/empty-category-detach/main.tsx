import React from 'react';
import { createRoot } from 'react-dom/client';
import { doc, setDoc, getDocFromServer, disableNetwork, enableNetwork } from 'firebase/firestore';
import { APP_ENVIRONMENT, FIREBASE_EMULATOR_ENABLED, FIREBASE_EMULATOR_PROJECT_ID, db, auth, signInWithEmulatorTestAccount, queueProjectDiffsToFirestoreOffline, commitEmptyRoomCategoryDetach } from '../../../src/lib/firebaseBase';
import { GlobalConfirmModal } from '../../../src/components/GlobalConfirmModal';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';

const pid = 'detach-golden-'+(new URLSearchParams(location.search).get('id')||'pc');
const plan:FloorPlan={id:'F1',floorName:'Tầng kiểm thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="white"/></svg>'),uploadedAt:'2026-12-15'};
const work:WorkVolume={id:'C1',workCategoryId:'C1',title:'Trần kiểm thử',floor:'Tầng kiểm thử',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const extra:WorkVolume={...work,id:'C2',workCategoryId:'C2',title:'Trần nổi kiểm thử'};
const initial:RoomProgressItem={id:'R1',floorId:'F1',floorName:plan.floorName,roomName:'Phòng kiểm thử vẽ lại',workCategory:work.title,workCategoryId:work.id,categoryVolumes:{[work.title]:25,[extra.title]:0,C2:0},categoryVolumeUnits:{[work.title]:'m²',[extra.title]:'m²',C2:'m²'},workVolume:25,volumeUnit:'m²',x:10,y:10,width:20,height:20,points:[{x:10,y:10},{x:30,y:10},{x:30,y:30},{x:10,y:30}],isPolyline:true,revision:1,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Khung kiểm thử',category:work.title,workCategoryId:work.id,status:'Chưa làm',workVolume:25,volumeUnit:'m²'}]};
if(APP_ENVIRONMENT!=='DEV'||!FIREBASE_EMULATOR_ENABLED||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev'||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('REFUSE NON-EMULATOR');
const projectRef=doc(db,'projects',pid),roomRef=doc(db,'projects',pid,'rooms','R1');
const forbidden=()=>{throw Error('unexpected fixture write')};
let pending:Promise<void>=Promise.resolve();
let writes=0;
let readCurrent:()=>RoomProgressItem;
let replaceCurrent:(room:RoomProgressItem)=>void;
const init=async()=>{
 const user=await signInWithEmulatorTestAccount('ADMIN');
 const root=await getDocFromServer(projectRef);
 if(!root.exists()){
  await setDoc(projectRef,{id:pid,name:'Synthetic redraw test',ownerUid:user.uid,ownerEmail:user.email,createdAt:Date.now(),updatedAt:Date.now()});
  await setDoc(doc(db,'projects',pid,'floor_plans',plan.id),{id:plan.id,floorName:plan.floorName,revision:1,updatedAt:1,deleted:false,deletedAt:null});
  // The canonical operational collection must not contain financial fields.
  const {unitPrice: _workPrice, ...workDoc}=work;
  const {unitPrice: _extraPrice, ...extraDoc}=extra;
  await setDoc(doc(db,'projects',pid,'work_volumes','C1'),{...workDoc,revision:1,updatedAt:1,deleted:false,deletedAt:null});
  await setDoc(doc(db,'projects',pid,'work_volumes','C2'),{...extraDoc,revision:1,updatedAt:1,deleted:false,deletedAt:null});
  await setDoc(roomRef,{...initial,deleted:false,deletedAt:null});
 }
 return (await getDocFromServer(roomRef)).data() as RoomProgressItem;
};
function Fixture({seed}:{seed:RoomProgressItem}){
 const [room,setRoom]=React.useState(seed);
 readCurrent=()=>room;
 replaceCurrent=setRoom;
 const save=(patch:Omit<RoomProgressItem,'id'|'updatedAt'>&{id?:string})=>{
  if(patch.id!==room.id)throw Error('room identity changed');
  const next={...room,...patch,id:room.id,revision:(room.revision||0)+1,updatedAt:Date.now()};
  const result=queueProjectDiffsToFirestoreOffline(pid,'Synthetic redraw test','','','',{addedOrModified:{rooms:[next]},deletedIds:{}});
  pending=Promise.all(result.commitPromises).then(()=>{});
  pending.catch(e=>{document.body.dataset.fixtureError=String(e?.message||e)});
  writes++;setRoom(next);
 };
 return <><GlobalConfirmModal/><FloorPlanDefectTab projectId={pid} isActive roleResolved userRole="ADMIN" floorPlans={[plan]} roomProgressList={[room]} defects={[]} workVolumes={[work,extra]} onDetachEmptyRoomCategory={async request=>{await commitEmptyRoomCategoryDetach(pid,request);setRoom((await getDocFromServer(roomRef)).data() as RoomProgressItem)}} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={save} onDeleteRoomProgress={forbidden}/></>;
}
Object.assign(window,{redrawFixture:{
 local:()=>({room:readCurrent(),writes}),
 stale:async()=>{const {planEmptyRoomCategoryDetach}=await import('../../../src/utils/emptyRoomCategoryDetach');const req=planEmptyRoomCategoryDetach(initial,[work,extra],extra.title)!.request;try{await commitEmptyRoomCategoryDetach(pid,req);return false}catch{return true}}, server:async()=>{await pending;return (await getDocFromServer(roomRef)).data()},
 offline:()=>disableNetwork(db),online:()=>enableNetwork(db),
 conflict:()=>replaceCurrent({...readCurrent(),updatedAt:Date.now()+1000,revision:(readCurrent().revision||0)+1})
}});
init().then(seed=>createRoot(document.getElementById('root')!).render(<Fixture seed={seed}/>)).catch(e=>{document.body.dataset.fixtureError=String(e?.stack||e);console.error('Detach fixture initialization failed:',e)});
