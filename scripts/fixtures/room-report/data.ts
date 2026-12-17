import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
export const plan: FloorPlan = {id:'F1',floorName:'Tầng 1',uploadedAt:'2026-12-17',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="white"/><path d="M100 100H900V500H100Z M500 100V500" fill="none" stroke="#64748b" stroke-width="3"/></svg>')};
const base: WorkVolume = {id:'CAT',workCategoryId:'CAT',title:'Trần đổi tên',floor:'Tầng 1',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
export const catalog: WorkVolume[] = [base,{...base,id:'LEN',workCategoryId:'LEN',title:'Len',unit:'m'},{...base,id:'DEL',workCategoryId:'DEL',title:'Trần đổi tên',deletedAt:1}];
export const room: RoomProgressItem = {id:'R1',floorId:'F1',floorName:plan.floorName,roomName:'Căn A01',x:10,y:17,width:30,height:50,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,workCategory:'Trần tên cũ',workCategoryId:'CAT',workVolume:42,volumeUnit:'m²',categoryVolumes:{'Trần tên cũ':999,CAT:42,LEN:0},categoryVolumeUnits:{CAT:'m²',LEN:'m'},subItems:[
 {id:'S1',name:'Ty trần',category:'Trần tên cũ',workCategoryId:'CAT',workVolume:20,volumeUnit:'bộ',status:'Chưa làm',assignedTeam:'Đội thi công'},
 {id:'S2',name:'Tấm 0',category:'Trần tên cũ',workCategoryId:'CAT',workVolume:0,volumeUnit:'cái',status:'Chưa làm'},
 {id:'S3',name:'Len viền',category:'Len',workCategoryId:'LEN',workVolume:12,status:'Đang làm'},
 {id:'S4',name:'Chưa nhập KL',category:'Len',workCategoryId:'LEN',progressWeight:25,status:'Chưa làm'},
 {id:'S5',name:'Hạng mục đã xóa',category:'Trần đổi tên',workCategoryId:'DEL',workVolume:123,volumeUnit:'m²',status:'Chưa làm'},
 {id:'S6',name:'Tên <kiểm tra>',category:'Trần tên cũ',workCategoryId:'CAT',workVolume:5,status:'Chưa làm'},
]};
export const polygon: RoomProgressItem = {...room,id:'R2',roomName:'Căn A02',x:51,y:17,width:30,height:50,points:[{x:51,y:17},{x:81,y:17},{x:81,y:67},{x:51,y:67}],categoryVolumes:{CAT:7},categoryVolumeUnits:{CAT:'m²'},workVolume:7,subItems:[]};
