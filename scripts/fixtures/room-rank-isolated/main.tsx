import React from 'react';
import {createRoot} from 'react-dom/client';
import {RoomHighlightModal} from '../../../src/components/RoomHighlightModal';
import {recalculateLinkedRoomQuantities} from '../../../src/utils/roomQuantityAutoUpdate';
import type {RoomProgressItem,WorkVolume} from '../../../src/types';
import '../../../src/index.css';
const c=(id:string,title:string):WorkVolume=>({id,workCategoryId:id,title,floor:'Tầng kiểm',floorId:'F1',floorIds:['F1'],category:title,unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'});
const catalog=[c('C1','Trần'),c('C2','Vách'),c('C3','Không có con'),c('C4','Sơn')];
const initial:RoomProgressItem={id:'R1',floorId:'F1',floorName:'Tầng kiểm',roomName:'Phòng giả lập',workCategory:'Trần',workCategoryId:'C1',workVolume:25,volumeUnit:'m²',categoryVolumes:{Trần:25,Vách:12,'Không có con':9},categoryVolumeUnits:{Trần:'m²',Vách:'m²','Không có con':'m²'},x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Đã hoàn thành',targetFrameDate:'2026-12-21',targetBoardDate:'2026-12-22',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Khung',category:'Trần',workCategoryId:'C1',status:'Chưa làm',targetDate:'2026-12-21',workVolume:20,volumeUnit:'m²'},{id:'S2',name:'Tấm',category:'Trần',workCategoryId:'C1',status:'Đã hoàn thành',targetDate:'2026-12-22',workVolume:8,volumeUnit:'m²'},{id:'S3',name:'Con vách',category:'Vách',workCategoryId:'C2',status:'Chưa làm',workVolume:12,volumeUnit:'m²'}]};
const mixed = new URLSearchParams(location.search).get('mixed') === '1';
const seed = mixed ? { ...initial, subItems: initial.subItems?.map(item =>
  item.id === 'S2' ? { ...item, category: 'Trần ' } : item) } : initial;
function App(){
 const [saved,setSaved]=React.useState<RoomProgressItem>(()=>JSON.parse(localStorage.getItem('room-order-fixture')||'null')||seed);
 const [open,setOpen]=React.useState(true);
 return <><button onClick={()=>setOpen(true)}>Mở lại fixture</button><RoomHighlightModal isOpen={open} onClose={()=>setOpen(false)} roomItem={saved} floorId={saved.floorId} floorName={saved.floorName} workVolumes={catalog} onDeleteRoom={()=>{throw Error('No live writes');}} onSaveRoom={next=>{
   const merged=recalculateLinkedRoomQuantities({...saved,...next,id:saved.id,updatedAt:saved.updatedAt+1},undefined,catalog);
   document.body.dataset.fixtureRankSent=String(Object.prototype.hasOwnProperty.call(next,'categoryOrder')||Object.prototype.hasOwnProperty.call(next,'childItemOrder'));localStorage.setItem('room-order-fixture',JSON.stringify(merged));setSaved(merged);
 }}/></>;
}
createRoot(document.getElementById('root')!).render(<App/>);
