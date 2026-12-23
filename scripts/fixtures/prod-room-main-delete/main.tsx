import React from 'react';
import {createRoot} from 'react-dom/client';
import {collection,doc,setDoc,getDocFromServer,getDocsFromServer} from 'firebase/firestore';
import {APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID,db,auth,signInWithEmulatorTestAccount,saveProjectDiffsToCloud} from '../../../src/lib/firebaseBase';
import {FloorPlanDefectTab} from '../../../src/components/FloorPlanDefectTab';
import {GlobalConfirmModal} from '../../../src/components/GlobalConfirmModal';
import {captureScopedUndoStep,applyScopedUndoStep,type ScopedUndoStep} from '../../../src/utils/undoRedoScoped';
import type {FloorPlan,RoomProgressItem,WorkVolume} from '../../../src/types';
import '../../../src/index.css';
if(APP_ENVIRONMENT!=='DEV'||!FIREBASE_EMULATOR_ENABLED||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev'||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('REFUSE NON-EMULATOR');
const params=new URLSearchParams(location.search),primary=params.has('primary'),formula=params.has('formula');
const pid='prod-delete-room-test-'+(params.get('id')||'pc')+(primary?'-primary':'')+(formula?'-formula':'');
const plan:FloorPlan={id:'F1',floorName:'Tầng thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="white"/></svg>'),uploadedAt:'2026-12-23'};
const work:WorkVolume={id:'C1',workCategoryId:'C1',title:'Nhóm cũ',floor:plan.floorName,floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const target:WorkVolume={...work,id:'ROW-C2',workCategoryId:'C2',title:'Nhóm cần xóa',unit:'m'};
const catalog=[work,target];
const initial:RoomProgressItem={id:'R1',floorId:'F1',floorName:plan.floorName,roomName:'Phòng kiểm thử xóa',workCategory:work.title,workCategoryId:'C1',
 categoryVolumes:{[work.title]:24,[target.title]:5,'ROW-C2':5,'C2':5},categoryVolumeUnits:{[work.title]:'m²',[target.title]:'m','ROW-C2':'m','C2':'m'},
 workVolume:24,volumeUnit:'m²',x:10,y:10,width:20,height:20,revision:1,updatedAt:1,frameStatus:primary?'Chưa làm':'Đang làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',
 subItems:[{id:'S1',name:'Khung cũ',category:work.title,workCategoryId:'C1',status:primary?'Chưa làm':'Đang làm',inspectionStatus:'Chưa nghiệm thu',workVolume:24,volumeUnit:'m²'},
  ...(!primary?[{id:'S2',name:'Con chưa làm',category:target.title,workCategoryId:'C2',status:'Chưa làm' as const,inspectionStatus:'Chưa nghiệm thu' as const,workVolume:5,volumeUnit:'m'}]:[])],
 ...(formula?{quantityFormulaSettings:{'main:id:C1':{expression:'6*4',auto:false,categoryKey:'id:C1',unit:'m²',value:24},'main:id:C2':{expression:'2+3',auto:false,categoryKey:'id:C2',unit:'m',value:5},'sub:S2':{expression:'2+3',auto:false,categoryKey:'id:C2',unit:'m',value:5}}}:{})};
const projectRef=doc(db,'projects',pid);
const read=async()=> (await getDocsFromServer(collection(db,'projects',pid,'rooms'))).docs.map(d=>d.data() as RoomProgressItem);
let pending:Promise<void>=Promise.resolve(),writes=0,local:()=>RoomProgressItem[],undoRedo:(direction:'undo'|'redo')=>void;
const forbidden=()=>{throw Error('Unexpected fixture write')};
async function init(){
 const u=await signInWithEmulatorTestAccount('ADMIN');
 if(!(await getDocFromServer(projectRef)).exists()){
  await setDoc(projectRef,{id:pid,name:'Synthetic delete group test',ownerUid:u.uid,ownerEmail:u.email,createdAt:Date.now(),updatedAt:Date.now()});
  await setDoc(doc(db,'projects',pid,'floor_plans','F1'),{id:'F1',floorName:plan.floorName,revision:1,updatedAt:1,deleted:false,deletedAt:null});
  for(const {unitPrice,...row} of catalog)await setDoc(doc(db,'projects',pid,'work_volumes',row.id),{...row,revision:1,updatedAt:1,deleted:false,deletedAt:null});
  await setDoc(doc(db,'projects',pid,'rooms','R1'),{...initial,deleted:false,deletedAt:null});
 }
 return read();
}
function Fixture({seed}:{seed:RoomProgressItem[]}){
 const [rooms,setRooms]=React.useState(seed);
 const ref=React.useRef(rooms);ref.current=rooms;local=()=>ref.current;
 const history=React.useRef<ScopedUndoStep|null>(null);
 const write=(next:RoomProgressItem)=>{
  const old=ref.current.find(r=>r.id===next.id)!;
  const stamped={...next,revision:(old.revision||0)+1,updatedAt:Math.max(Date.now(),old.updatedAt+1)};
  const updated=ref.current.map(r=>r.id===stamped.id?stamped:r);
  pending=pending.then(()=>saveProjectDiffsToCloud(pid,'Synthetic delete group test','','','',{addedOrModified:{rooms:[stamped]},deletedIds:{}},{allowRootMetadataWrite:false,auditDetailLimit:0}));
  pending.catch(e=>{document.body.dataset.fixtureError=String(e?.message||e)});
  writes++;ref.current=updated;setRooms(updated);
 };
 const save=(patch:Omit<RoomProgressItem,'id'|'updatedAt'>&{id?:string})=>{
  const old=ref.current.find(r=>r.id===patch.id)!;if(!old)throw Error('Missing room ID');
  const next={...old,...patch,id:old.id};const step=captureScopedUndoStep({roomProgressList:ref.current},{roomProgressList:ref.current.map(r=>r.id===next.id?next:r)},pid);
  if(!step)throw Error('Missing shared Undo step');history.current=step;write(next);
 };
 undoRedo=direction=>{
  if(!history.current)throw Error('No history');
  const next=applyScopedUndoStep({roomProgressList:ref.current},history.current,direction,pid);
  if(next.ok===false)throw Error('Undo/redo: '+next.reason);
  write(next.state.roomProgressList[0]);
 };
 return <><GlobalConfirmModal/><FloorPlanDefectTab projectId={pid} isActive roleResolved userRole="ADMIN" floorPlans={[plan]} roomProgressList={rooms} defects={[]} workVolumes={catalog} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={save} onDeleteRoomProgress={forbidden}/></>;
}
Object.assign(window,{deleteFixture:{local:()=>({rooms:local(),writes}),server:async()=>{await pending;return read()},replay:(direction:'undo'|'redo')=>undoRedo(direction),catalog:async()=> (await getDocsFromServer(collection(db,'projects',pid,'work_volumes'))).docs.map(d=>d.id).sort()}});
init().then(seed=>createRoot(document.getElementById('root')!).render(<Fixture seed={seed}/>)).catch(e=>{document.body.dataset.fixtureError=String(e?.stack||e);console.error('Fixture init failed',e)});
