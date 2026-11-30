import React from 'react';
import { assertBasicQuantityDraftCurrent } from '../../../src/utils/roomQuantityFormula';
import { createFloorMetricCalibration } from '../../../src/utils/floorMetricCalibration';
import { measureBasicRoomQuantity } from '../../../src/utils/basicRoomMetric';
import { createRoot } from 'react-dom/client';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import { RoomHighlightModal } from '../../../src/components/RoomHighlightModal';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';
import '../../../src/styles/desktopWorkspace.css';
import '../../../src/styles/desktopWorkspaceDeep.css';
import '../../../src/styles/desktopWorkspaceCompact.css';

const q=new URLSearchParams(location.search);
const role=q.get('role')==='ADMIN'?'ADMIN':q.get('role')==='EDITOR'?'EDITOR':'VIEWER';
if(q.get('dark')==='1') document.documentElement.dataset.hnlTheme='dark';
const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="white"/><path d="M100 100H900V500H100Z M500 100V500" stroke="black" stroke-width="4" fill="none"/></svg>');
const floor:FloorPlan={id:'FIXTURE-F1',floorName:'Tầng kiểm thử',imageUrl:image,uploadedAt:'2026-11-29'};
const imageDimensions={width:1000,height:600};
const calibratedFloor={...floor,highlightMetricCalibration:createFloorMetricCalibration(floor,imageDimensions,{x:0,y:0},{x:100,y:0},10,123) || undefined};
const work:WorkVolume={id:'FIXTURE-C1',workCategoryId:'FIXTURE-C1',title:'Trần kiểm thử',floor:floor.floorName,floorId:floor.id,floorIds:[floor.id],category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const room:RoomProgressItem={id:'FIXTURE-R1',floorId:floor.id,floorName:floor.floorName,roomName:'Phòng kiểm thử',workCategory:work.title,workCategoryId:work.id,categoryVolumes:{[work.title]:25},categoryVolumeUnits:{[work.title]:'m²'},workVolume:25,volumeUnit:'m²',x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'FIXTURE-S1',name:'Khung',category:work.title,workCategoryId:work.id,status:'Chưa làm',workVolume:20,volumeUnit:'m²'}]};
const forbidden=()=>{document.body.dataset.fixtureUnexpectedWrite='true';throw new Error('Synthetic fixture: business writes forbidden');};
const root=createRoot(document.getElementById('root')!);
function MapFixture() {
 const [plan,setPlan]=React.useState(floor);
 const attempts=React.useRef(0);
 const enabled=q.get('calibration')==='1';
 return <FloorPlanDefectTab projectId="fixture-basic-map-no-cloud" isActive roleResolved userRole={role} quickEditEnabled={false} floorPlans={[plan]} structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={[room]} defects={[]} workVolumes={[work]} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}
 metricCalibrationWriteReady={enabled && role==='ADMIN'}
 onSaveFloorMetricCalibration={enabled?async(id,c,token)=>{
   if(role!=='ADMIN'||id!==plan.id||c.floorId!==plan.id||!token)forbidden();
   attempts.current++;
   document.body.dataset.fixtureCalibrationAttempts=String(attempts.current);
   if(q.get('rejectFirst')==='1'&&attempts.current===1)throw new Error('Fixture: giao dịch bị từ chối');
   document.body.dataset.fixtureCalibration=JSON.stringify(c);
   setPlan(prev=>({...prev,highlightMetricCalibration:c,revision:(prev.revision||0)+1}));
 }:undefined}/>;
}
const work2:WorkVolume={...work,id:'FIXTURE-C2',workCategoryId:'FIXTURE-C2',title:'Ty trần kiểm thử',unit:'Cái'};
const catalog=[work,work2];
function RoomFixture(){
 const edit=q.get('editRoom')==='1';
 const lockTest=q.get('lockTest')==='1';
 const [saved,setSaved]=React.useState<RoomProgressItem>(lockTest?{...room,positionLocked:q.get('positionLocked')==='1',subItems:[
 {...room.subItems![0],id:'FIXTURE-DONE',name:'Thi công ty trần',status:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',workVolume:undefined,volumeUnit:undefined},
 {...room.subItems![0],id:'FIXTURE-FAIL',name:'Lỗi nghiệm thu',status:'Đã hoàn thành',inspectionStatus:'Chưa đạt (Cần sửa)'},
 {...room.subItems![0],id:'FIXTURE-ACCEPT',name:'Đã nghiệm thu',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:8}
 ]}:edit?{...room,subItems:[...room.subItems!,{id:'FIXTURE-LOCK',name:'Đã chốt',category:work.title,workCategoryId:work.id,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:8,volumeUnit:'m²'}]}:room);
 const [open,setOpen]=React.useState(true);
 return <><button type="button" onClick={()=>setOpen(true)}>Mở lại phòng kiểm thử</button>
 <RoomHighlightModal isOpen={open} onClose={()=>{if(edit||lockTest)setOpen(false);}} roomItem={saved} floorId={floor.id} floorName={floor.floorName} workVolumes={edit?catalog:[work]} structureReadOnly={role!=='ADMIN'} onMeasureBasicRoom={q.get('metricRoom')==='1'&&role==='ADMIN'?(r,source)=>measureBasicRoomQuantity(calibratedFloor,r,imageDimensions,source):undefined}
 onSaveRoom={edit||lockTest?(value)=>{if(role!=='ADMIN')forbidden();assertBasicQuantityDraftCurrent(saved,saved,value);const next={...saved,...value,id:saved.id,updatedAt:saved.updatedAt+1};document.body.dataset.fixtureSavedRoom=JSON.stringify(next);setSaved(next);}:forbidden} onDeleteRoom={forbidden} onStartRedraw2Point={forbidden}/></>;
}
root.render(q.get('mode')==='room'?<RoomFixture/>:<MapFixture/>);
