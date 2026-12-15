import React from 'react';
import { createRoot } from 'react-dom/client';
import { collection, doc, setDoc, getDocFromServer, getDocsFromServer, disableNetwork, enableNetwork } from 'firebase/firestore';
import { APP_ENVIRONMENT, FIREBASE_EMULATOR_ENABLED, FIREBASE_EMULATOR_PROJECT_ID, db, auth, signInWithEmulatorTestAccount, queueProjectDiffsToFirestoreOffline, saveProjectDiffsToCloud } from '../../../src/lib/firebaseBase';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import { GlobalConfirmModal } from '../../../src/components/GlobalConfirmModal';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';
if (APP_ENVIRONMENT !== 'DEV' || !FIREBASE_EMULATOR_ENABLED || FIREBASE_EMULATOR_PROJECT_ID !== 'demo-hnl-qltc-dev' || auth.app.options.projectId !== 'demo-hnl-qltc-dev') throw Error('REFUSE NON-EMULATOR');
const params=new URLSearchParams(location.search);
const completedScenario=params.get('scenario')==='completed';
const pid='formula-golden-'+(params.get('id')||'pc')+(completedScenario?'-completed':'');
const plan:FloorPlan={id:'F1',floorName:'Tầng kiểm thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="white"/></svg>'),uploadedAt:'2026-12-15'};
const work:WorkVolume={id:completedScenario?'ROW-C1':'C1',workCategoryId:'C1',title:'Trần kiểm thử',floor:'Tầng kiểm thử',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const target:WorkVolume={...work,id:'C2',workCategoryId:'C2',title:'Vách kiểm thử'};
const baseInitial:RoomProgressItem={id:'R1',floorId:'F1',floorName:plan.floorName,roomName:'Phòng công thức',workCategory:work.title,workCategoryId:'C1',categoryVolumes:{[work.title]:24},categoryVolumeUnits:{[work.title]:'m²'},workVolume:24,volumeUnit:'m²',x:10,y:10,width:20,height:20,revision:1,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Khung kiểm thử',category:work.title,workCategoryId:'C1',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workVolume:48,volumeUnit:'m²'}],quantityFormulaSettings:{'main:id:C1':{expression:'5*4+4',auto:false,categoryKey:'id:C1',unit:'m²',value:24},'sub:S1':{expression:'KL*2',auto:true,categoryKey:'id:C1',unit:'m²',value:48}}};
const independent:WorkVolume={...work,id:'C3',workCategoryId:'C3',title:'Hạng mục độc lập',unit:'m'};
const catalog=completedScenario?[work,target,independent]:[work,target];
const initial:RoomProgressItem=completedScenario?{...baseInitial,workVolume:7256.94,frameStatus:'Đã hoàn thành',
 categoryVolumes:{[work.title]:7256.94,[independent.title]:12},categoryVolumeUnits:{[work.title]:'m²',[independent.title]:'m'},
 subItems:[{...baseInitial.subItems![0],name:'Thi công ty trần',status:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',workCategoryId:work.id,workVolume:5039.54,volumeUnit:'Điểm',assignedTeam:'Đội kiểm thử'},
 {id:'S2',name:'Công đoạn độc lập',category:independent.title,workCategoryId:'C3',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workVolume:12,volumeUnit:'m'}],
 quantityFormulaSettings:{'main:id:C1':{expression:'7200+56.94',auto:false,categoryKey:'id:C1',unit:'m²',value:7256.94},
 'sub:S1':{expression:'5000+39.54',auto:false,categoryKey:'id:ROW-C1',unit:'Điểm',value:5039.54},
 'main:id:C3':{expression:'6*2',auto:false,categoryKey:'id:C3',unit:'m',value:12}}}:baseInitial;
const projectRef=doc(db,'projects',pid);
const readServer=async()=> (await getDocsFromServer(collection(db,'projects',pid,'rooms'))).docs.map(s=>s.data() as RoomProgressItem).sort((a,b)=>a.id.localeCompare(b.id));
let pending:Promise<void>=Promise.resolve(), offline=false,writes=0;
let local:()=>RoomProgressItem[];
const forbidden=()=>{throw Error('Unexpected fixture write')};
async function init(){const user=await signInWithEmulatorTestAccount('ADMIN');if(!(await getDocFromServer(projectRef)).exists()){
 await setDoc(projectRef,{id:pid,name:'Synthetic formula test',ownerUid:user.uid,ownerEmail:user.email,createdAt:Date.now(),updatedAt:Date.now()});
 await setDoc(doc(db,'projects',pid,'floor_plans','F1'),{id:'F1',floorName:plan.floorName,revision:1,updatedAt:1,deleted:false,deletedAt:null});
 for(const {unitPrice,...row} of catalog)await setDoc(doc(db,'projects',pid,'work_volumes',row.id),{...row,revision:1,updatedAt:1,deleted:false,deletedAt:null});
 await setDoc(doc(db,'projects',pid,'rooms','R1'),{...initial,deleted:false,deletedAt:null});
}return readServer();}
function Fixture({seed}:{seed:RoomProgressItem[]}){
 const [rooms,setRooms]=React.useState(seed);
 const ref=React.useRef(rooms);ref.current=rooms;local=()=>ref.current;
 const save=(patch:Omit<RoomProgressItem,'id'|'updatedAt'>&{id?:string})=>{
  if(!patch.id)throw Error('Missing room ID');const old=ref.current.find(r=>r.id===patch.id);
  const next:RoomProgressItem={...old,...patch,id:patch.id,revision:(old?.revision||0)+1,updatedAt:Math.max(Date.now(),(old?.updatedAt||0)+1)};
  const diffs={addedOrModified:{rooms:[next]},deletedIds:{}};
  if(offline){const q=queueProjectDiffsToFirestoreOffline(pid,'Synthetic formula test','','','',diffs);pending=Promise.all([pending,...q.commitPromises]).then(()=>{});}
  else pending=pending.then(()=>saveProjectDiffsToCloud(pid,'Synthetic formula test','','','',diffs,{allowRootMetadataWrite:false,auditDetailLimit:0}));
  pending.catch(e=>{document.body.dataset.fixtureError=String(e?.message||e)});
  writes++;const nextRooms=old?ref.current.map(r=>r.id===next.id?next:r):[...ref.current,next];ref.current=nextRooms;setRooms(nextRooms);
 };
 return <><GlobalConfirmModal/><FloorPlanDefectTab projectId={pid} isActive roleResolved userRole="ADMIN" floorPlans={[plan]} roomProgressList={rooms} defects={[]} workVolumes={catalog} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={save} onDeleteRoomProgress={forbidden}/></>;
}
Object.assign(window,{formulaFixture:{local:()=>({rooms:local(),writes}),server:async()=>{await pending;return readServer()},offline:async()=>{await disableNetwork(db);offline=true},online:async()=>{await enableNetwork(db);offline=false;await pending}}});
init().then(seed=>createRoot(document.getElementById('root')!).render(<Fixture seed={seed}/>)).catch(e=>{document.body.dataset.fixtureError=String(e?.stack||e);console.error('Formula fixture init failed',e)});
