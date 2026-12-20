import React from 'react';
import { createRoot } from 'react-dom/client';
import { mergeOperationalFloorRoomOrder } from '../../../src/utils/operationalFloorCategories';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import type { FloorPlan, RoomProgressItem, RoomSubItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';
const url='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="white"/></svg>');
const plan:FloorPlan={id:'F1',floorName:'Tầng một',imageUrl:url,uploadedAt:'2026-12-15'};
const other={...plan,id:'F2',floorName:'Tầng hai'};
const first:WorkVolume={id:'C1',workCategoryId:'C1',title:'Trần chính',floor:'Tầng một',floorIds:['F1','F2'],category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const second:WorkVolume={...first,id:'C2',workCategoryId:'C2',title:'Vách chính',unit:'m'};
const stage=(id:string,name:string,workVolume:number,volumeUnit?:string,workCategoryId=first.id):RoomSubItem=>({id,name,workCategoryId,status:'Chưa làm',workVolume,volumeUnit});
const fixtureRoom=(id:string,floor:FloorPlan,subItems:RoomSubItem[]):RoomProgressItem=>({id,floorId:floor.id,floorName:floor.floorName,roomName:'Phòng '+id,workCategory:first.title,workCategoryId:first.id,workVolume:25,categoryVolumes:{[first.title]:25},volumeUnit:'m²',x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems});
const rooms=[
 fixtureRoom('A',plan,[stage('S','Lắp khung',2,'m2'),stage('S2','Lắp khung',4,'Bộ'),stage('S3','Lắp khung',11,'m',second.id)]),
 fixtureRoom('B',plan,[stage('S','lắp khung',3,'m²'),stage('S4','Lắp khung',2,'Hộp mẫu'),stage('S5','Bắn tấm',7,'Tấm')]),
 fixtureRoom('C',other,[stage('S','Lắp khung',999,'m²')]),
 {...fixtureRoom('D',plan,[stage('S','Lắp khung',19),stage('DU','Công đoạn chưa rõ ĐVT',10)]),volumeUnit:'Bộ',categoryVolumeUnits:{C1:'Bộ'}},
];
const forbidden=()=>{document.body.dataset.fixtureUnexpectedWrite='true';throw Error('Business write forbidden')};
const manual = new URLSearchParams(location.search).get('manual') === '1';
function Fixture() {
 const [items,setItems]=React.useState<RoomProgressItem[]>(()=>{
  const stored = manual ? localStorage.getItem('prod-room-list-rank-fixture') : null;
  if (stored) return JSON.parse(stored).sort((a: RoomProgressItem,b: RoomProgressItem)=>a.id.localeCompare(b.id));
  return manual ? rooms.map(r=>r.id==='A'?{...r,categoryOrder:['id:C2','id:C1'],childItemOrder:['S2','S','S3']}:r) : rooms;
 });
 const reorder=(visible:RoomProgressItem[])=>{
  const next=mergeOperationalFloorRoomOrder(items,visible);
  localStorage.setItem('prod-room-list-rank-fixture',JSON.stringify(next));setItems(next);
 };
 return <FloorPlanDefectTab projectId="fixture-child-quantity-no-cloud" isActive roleResolved userRole="ADMIN" floorPlans={[plan,other]} roomProgressList={items} onReorderRoomProgressList={manual ? reorder : forbidden} defects={[]} workVolumes={[first,second]} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}/>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
