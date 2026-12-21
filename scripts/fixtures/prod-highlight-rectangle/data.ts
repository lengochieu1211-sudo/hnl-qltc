import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
export const plan: FloorPlan = {id:'F1',floorName:'Tầng 1',uploadedAt:'2026-12-17',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="white"/><path d="M100 100H900V500H100Z M500 100V500" fill="none" stroke="#64748b" stroke-width="3"/></svg>')};
const base: WorkVolume = {id:'CAT',workCategoryId:'CAT',title:'Trần đổi tên',floor:'Tầng 1',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
export const catalog: WorkVolume[] = [base,{...base,id:'LEN',workCategoryId:'LEN',title:'Len',unit:'m'},{...base,id:'DEL',workCategoryId:'DEL',title:'Trần đổi tên',deletedAt:1}];
const room: RoomProgressItem = {id:'R1',floorId:'F1',floorName:plan.floorName,roomName:'Căn A01',x:0,y:0,width:30,height:50,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,workCategory:base.title,workVolume:42,volumeUnit:'m²'};
export const rooms: RoomProgressItem[] = [
  room,
  {...room,id:'R2',roomName:'Căn A02',x:40,y:15,points:[{x:40,y:15},{x:70,y:15},{x:70,y:55},{x:40,y:55},{x:40,y:15}]},
  {...room,id:'R3',roomName:'Căn đa giác',x:40,y:60,points:[{x:40,y:60},{x:70,y:60},{x:72,y:90},{x:40,y:95}]},
  {...room,id:'R4',roomName:'Đường ghi chú',x:5,y:65,isPolyline:true,points:[{x:5,y:65},{x:25,y:70},{x:8,y:85}]},
];
