import React from 'react';
import { createRoot } from 'react-dom/client';
import { RoomHighlightModal } from '../../../src/components/RoomHighlightModal';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import { subscribeConfirm } from '../../../src/utils/confirmAsync';
import { validateEmptyRoomCategoryDetach } from '../../../src/utils/emptyRoomCategoryDetach';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';
import '../../../src/styles/desktopWorkspace.css';
import '../../../src/styles/desktopWorkspaceDeep.css';
import '../../../src/styles/desktopWorkspaceCompact.css';
const work:WorkVolume={id:'FIXTURE-C1',workCategoryId:'FIXTURE-C1',title:'Trần kiểm thử',floor:'Tầng kiểm thử',floorId:'F1',floorIds:['F1'],category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const room:RoomProgressItem={id:'R1',floorId:'F1',floorName:'Tầng kiểm thử',roomName:'Phòng kiểm thử',workCategory:work.title,workCategoryId:work.id,categoryVolumes:{[work.title]:25},categoryVolumeUnits:{[work.title]:'m²'},workVolume:25,volumeUnit:'m²',x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'FIXTURE-S1',name:'Khung',category:work.title,workCategoryId:work.id,status:'Chưa làm',workVolume:20,volumeUnit:'bộ'},{id:'FIXTURE-S2',name:'Tấm',category:work.title,workCategoryId:work.id,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:8,volumeUnit:'bộ'}]};
const forbidden=()=>{document.body.dataset.fixtureUnexpectedWrite='true';throw new Error('Synthetic fixture: business write forbidden');};
if(new URLSearchParams(location.search).get('dark')==='1')document.documentElement.dataset.hnlTheme='dark';
const params=new URLSearchParams(location.search);
const plan:FloorPlan={id:'F1',floorName:'Tầng kiểm thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="white"/></svg>'),uploadedAt:'2026-11-30'};
const work2:WorkVolume={...work,id:'FIXTURE-C2',workCategoryId:'FIXTURE-C2',title:'Vách kiểm thử',unit:'md'};
const catalog=[work,work2],floors=[plan];
const gridRoom:RoomProgressItem={...room,categoryVolumes:{...room.categoryVolumes,[work2.id]:12},categoryVolumeUnits:{...room.categoryVolumeUnits,[work2.id]:'md'},subItems:[...room.subItems!,{id:'FIXTURE-S3',name:'Vách',category:work2.title,workCategoryId:work2.id,status:'Chưa làm',workVolume:12,volumeUnit:'md'}]};
function GridFixture(){
 const [rooms,setRooms]=React.useState([params.get('mode')==='detach'?{...room,revision:1,categoryVolumes:{...room.categoryVolumes,[work2.id]:0},categoryVolumeUnits:{...room.categoryVolumeUnits,[work2.id]:'md'}}:gridRoom]);
 React.useEffect(()=>subscribeConfirm(req=>{if(req)queueMicrotask(()=>req.resolve(true));}),[]);
 return <FloorPlanDefectTab projectId="fixture-quick-no-cloud" isActive roleResolved userRole={params.get('role')==='VIEWER'?'VIEWER':'ADMIN'} quickEditEnabled floorPlans={floors} structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={rooms} defects={[]} workVolumes={catalog} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}
 onDetachEmptyRoomCategory={params.get('mode')==='detach'?async request=>{
  if(params.get('role')==='VIEWER')forbidden();
  setRooms(prev=>prev.map(r=>{if(r.id!==request.roomId)return r;const p=validateEmptyRoomCategoryDetach(r,catalog,request);return {...r,categoryVolumes:p.categoryVolumes,categoryVolumeUnits:p.categoryVolumeUnits,revision:2,updatedAt:2};}));
  document.body.dataset.fixtureDetached='true';
 }:undefined}
 onBatchSaveRooms={(changed)=>{if(params.get('role')==='VIEWER')forbidden();document.body.dataset.fixtureSavedRooms=JSON.stringify(changed);setRooms(prev=>prev.map(r=>changed.find(x=>x.id===r.id)||r));}}/>;
}
createRoot(document.getElementById('root')!).render(['grid','detach'].includes(params.get('mode')||'')?<GridFixture/>:<RoomHighlightModal isOpen onClose={()=>{}} roomItem={room} floorId={room.floorId} floorName={room.floorName} workVolumes={[work]} onSaveRoom={forbidden} onDeleteRoom={forbidden}/>);
