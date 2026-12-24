import React from 'react';
import {createRoot} from 'react-dom/client';
import {doc,setDoc,getDocFromServer,getDocsFromServer,collection} from 'firebase/firestore';
import {APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID,db,auth,signInWithEmulatorTestAccount,commitRoomQuantityAdjustment} from '../../../src/lib/firebaseBase';
import {FloorPlanDefectTab} from '../../../src/components/FloorPlanDefectTab';
import {createFloorMetricCalibration} from '../../../src/utils/highlightMetricGeometry';
import {planRoomQuantityAdjustment,geometryEditFromRoom, type QuantityAdjustmentRequest} from '../../../src/utils/roomQuantityAdjustment';
import type {FloorPlan,RoomProgressItem,WorkVolume} from '../../../src/types';
import '../../../src/index.css';
import '../../../src/styles/desktopWorkspace.css';
import '../../../src/styles/desktopWorkspaceDeep.css';
import '../../../src/styles/desktopWorkspaceCompact.css';

if(APP_ENVIRONMENT!=='DEV'||!FIREBASE_EMULATOR_ENABLED||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev'||auth.app.options.projectId!=='demo-hnl-qltc-dev')throw Error('REFUSE NON-EMULATOR');
const pid='quantity-adjustment-golden-'+(new URLSearchParams(location.search).get('id')||'pc');
const floor:FloorPlan={id:'F1',floorName:'Tầng kiểm thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="white"/><path d="M0 250H1000M500 0V500" stroke="#cbd5e1"/></svg>'),uploadedAt:'2026-12-23',revision:1,updatedAt:1};
floor.highlightMetricCalibration=createFloorMetricCalibration(floor,{width:1000,height:500},{x:0,y:0},{x:10,y:0},1,10)!;
const work={id:'C1',workCategoryId:'C1',title:'Trần kiểm thử',floor:floor.floorName,floorId:floor.id,category:'Trần',unit:'m²',planned:100,actual:0,status:'Chưa thi công'} as WorkVolume;
const initial:RoomProgressItem={id:'R1',floorId:'F1',floorName:floor.floorName,roomName:'P.101',workCategory:work.title,workCategoryId:work.id,categoryVolumes:{[work.title]:8},categoryVolumeUnits:{[work.title]:'m²'},workVolume:8,volumeUnit:'m²',x:10,y:10,width:40,height:40,points:[],isPolyline:false,revision:1,updatedAt:1,frameStatus:'Đã hoàn thành',boardStatus:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',subItems:[{id:'S1',name:'Khung đã NT',category:work.title,workCategoryId:work.id,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:16,volumeUnit:'Theo hạng mục chính',childCatalogId:'existing-catalog-id'},{id:'S2',name:'Nhập tay',category:work.title,workCategoryId:work.id,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:7,volumeUnit:'m²'}],quantityFormulaSettings:{'main:id:C1':{expression:'S',auto:true,categoryKey:'id:C1',unit:'m²',value:8},'sub:S1':{expression:'KL*2',auto:true,categoryKey:'id:C1',unit:'m²',value:16},'sub:S2':{expression:'3+4',auto:false,categoryKey:'id:C1',unit:'m²',value:7}}};
const other:RoomProgressItem={...initial,id:'R2',roomName:'P.102',x:55,inspectionStatus:'Chưa nghiệm thu',subItems:initial.subItems!.map(s=>({...s,inspectionStatus:'Chưa nghiệm thu'}))};
const projectRef=doc(db,'projects',pid),floorRef=doc(db,'projects',pid,'floor_plans','F1'),rr=(id:string)=>doc(db,'projects',pid,'rooms',id);
const forbidden=()=>{throw Error('UNEXPECTED NONREVIEWED WRITE')};
const read=async()=>({floor:(await getDocFromServer(floorRef)).data() as FloorPlan,rooms:await Promise.all(['R1','R2'].map(async id=>(await getDocFromServer(rr(id))).data() as RoomProgressItem)),logs:(await getDocsFromServer(collection(db,'projects',pid,'activityLogs'))).docs.map(d=>d.data())});
let getLocal:()=>{floor:FloorPlan;rooms:RoomProgressItem[]};
let lastRequest:QuantityAdjustmentRequest|undefined;
let commits=0;
const init=async()=>{
 const user=await signInWithEmulatorTestAccount('ADMIN');
 if(!(await getDocFromServer(projectRef)).exists()){
  await setDoc(projectRef,{id:pid,name:'Synthetic quantity review',ownerUid:user.uid,ownerEmail:user.email,createdAt:Date.now(),updatedAt:Date.now()});
  await setDoc(floorRef,{...floor,deleted:false,deletedAt:null});
  await setDoc(doc(db,'projects',pid,'work_volumes',work.id),{...work,revision:1,updatedAt:1,deleted:false,deletedAt:null});
  await setDoc(rr('R1'),{...initial,deleted:false,deletedAt:null});
  await setDoc(rr('R2'),{...other,deleted:false,deletedAt:null});
 }
 return read();
};
function Fixture({seed}:{seed:Awaited<ReturnType<typeof read>>}){
 const [rooms,setRooms]=React.useState(seed.rooms);
 const [fp,setFloor]=React.useState(seed.floor);
 getLocal=()=>({rooms,floor:fp});
 return <FloorPlanDefectTab projectId={pid} isActive roleResolved userRole="ADMIN" floorPlans={[fp]} roomProgressList={rooms} defects={[]} workVolumes={[work]}
 onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}
 onCommitRoomQuantityAdjustment={async request=>{lastRequest=request;const result=await commitRoomQuantityAdjustment(pid,request);commits++;if(result.floor)setFloor(result.floor);setRooms(old=>old.map(r=>result.rooms.find(n=>n.id===r.id)||r));}}/>;
}
Object.assign(window,{adjustFixture:{
 local:()=>({...getLocal(),commits}),server:read,
 conflict:async()=>{const x=(await getDocFromServer(rr('R1'))).data()!;await setDoc(rr('R1'),{revision:Number(x.revision)+1,updatedAt:Number(x.updatedAt)+1,notes:'concurrent change'},{merge:true});},
 replay:async()=>{try{await commitRoomQuantityAdjustment(pid,lastRequest!);return false}catch{return true}},
 assertEditorDenied:async()=>{await signInWithEmulatorTestAccount('EDITOR');try{await commitRoomQuantityAdjustment(pid,lastRequest!);return false}catch{return true}finally{await signInWithEmulatorTestAccount('ADMIN')}},
 selectiveCalibration:async()=>{const data=await read();const cal=createFloorMetricCalibration(data.floor,{width:1000,height:500},{x:0,y:0},{x:10,y:0},2,20)!;
   const input={kind:'calibration' as const,floorId:'F1',calibration:cal,acceptedRoomIds:['R1']};
   const plan=planRoomQuantityAdjustment(input,data.floor,data.rooms,[work]);
   return commitRoomQuantityAdjustment(pid,{...input,token:plan.token,projectId:pid});}
}});
init().then(seed=>createRoot(document.getElementById('root')!).render(<Fixture seed={seed}/>)).catch(e=>{document.body.dataset.fixtureError=String(e?.stack||e);console.error(e)});
