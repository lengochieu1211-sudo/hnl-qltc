import assert from 'node:assert/strict';
import {createFloorMetricCalibration} from '../src/utils/highlightMetricGeometry';
import {recalculateLinkedRoomQuantities} from '../src/utils/roomQuantityAutoUpdate';
import {applyRoomGridQuantities} from '../src/utils/roomQuickQuantity';
import {planRoomQuantityAdjustment,assertQuantityAdjustmentApproved,geometryEditFromRoom,type QuantityAdjustmentInput} from '../src/utils/roomQuantityAdjustment';
import type {FloorPlan,RoomProgressItem,WorkVolume} from '../src/types';
const image={width:1000,height:500};
const floor:FloorPlan={id:'F',floorName:'Tầng 1',imageUrl:'https://example.invalid/test.png',uploadedAt:'2026-12-23',revision:1,updatedAt:1};
floor.highlightMetricCalibration=createFloorMetricCalibration(floor,image,{x:0,y:0},{x:10,y:0},1,10)!;
const catalog=[{id:'C',workCategoryId:'C',title:'Trần',floorId:'F',unit:'m²'}] as WorkVolume[];
const base:RoomProgressItem={id:'R1',roomName:'P.101',floorId:'F',x:10,y:10,width:40,height:40,revision:1,updatedAt:1,frameStatus:'Đã hoàn thành',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workCategory:'Trần',workCategoryId:'C',workVolume:8,volumeUnit:'m²',categoryVolumes:{Trần:8},categoryVolumeUnits:{Trần:'m²'},subItems:[
 {id:'done',name:'Khung',category:'Trần',workCategoryId:'C',status:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',workVolume:16,volumeUnit:'m²',childCatalogId:'CAT-1'},
 {id:'accepted',name:'Tấm',category:'Trần',workCategoryId:'C',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:8,volumeUnit:'m²'},
 {id:'manual',name:'Nhập tay',category:'Trần',workCategoryId:'C',status:'Chưa làm',workVolume:7,volumeUnit:'m²'}
],quantityFormulaSettings:{
 'main:id:C':{expression:'S',auto:true,categoryKey:'id:C',unit:'m²',value:8},'sub:done':{expression:'KL*2',auto:true,categoryKey:'id:C',unit:'m²',value:16},
 'sub:accepted':{expression:'KL',auto:true,categoryKey:'id:C',unit:'m²',value:8},'sub:manual':{expression:'15-8',auto:false,categoryKey:'id:C',unit:'m²',value:7}
}};
const original=JSON.stringify(base);
const resize={...base,width:60};
const ordinary=recalculateLinkedRoomQuantities(resize,floor,catalog);
assert.equal(ordinary.workVolume,12);assert.deepEqual(ordinary.subItems!.map(s=>s.workVolume),[24,8,7]);
assert.equal(ordinary.subItems![0].childCatalogId,'CAT-1');
const grid=applyRoomGridQuantities(base,floor,catalog,[{category:'Trần',stageId:'done',raw:'KL*3',volumeDirty:true}]);
assert.equal(grid.subItems![0].workVolume,24);
assert.throws(()=>applyRoomGridQuantities(base,floor,catalog,[{category:'Trần',stageId:'done',unit:'Bộ',unitDirty:true,volumeDirty:false}]));
assert.throws(()=>applyRoomGridQuantities(base,floor,catalog,[{category:'Trần',stageId:'accepted',raw:'12',volumeDirty:true}]));
const pInput:QuantityAdjustmentInput={kind:'geometry',floorId:'F',edits:[geometryEditFromRoom(resize)],acceptedRoomIds:[]};
const pending=planRoomQuantityAdjustment(pInput,floor,[base],catalog);
assert.deepEqual(pending.acceptedGeometryIds,['R1']);
assert.equal(pending.acceptedCandidates[0].before,8);assert.equal(pending.acceptedCandidates[0].after,12);
assert.throws(()=>assertQuantityAdjustmentApproved(pending,pending.token),/xác nhận/);
const confirmed=planRoomQuantityAdjustment({...pInput,acceptedRoomIds:['R1']},floor,[base],catalog);
assertQuantityAdjustmentApproved(confirmed,confirmed.token);
const changed=confirmed.changedRooms.get('R1')!;
assert.equal(changed.width,60);assert.deepEqual(changed.subItems!.map(s=>s.workVolume),[24,12,7]);
assert.equal(changed.subItems![1].inspectionStatus,'Đạt nghiệm thu');
assert.equal(changed.subItems![0].childCatalogId,'CAT-1');
assert.equal(JSON.stringify(base),original,'preview and cancel never mutate source');
assert.throws(()=>assertQuantityAdjustmentApproved(confirmed,pending.token));
assert.throws(()=>planRoomQuantityAdjustment(pInput,floor,[{...base,revision:2}],catalog),/thay đổi/);
assert.throws(()=>planRoomQuantityAdjustment(pInput,floor,[{...base,positionLocked:true}],catalog),/khóa/);
const translated={...base,x:15,y:12};
const move=planRoomQuantityAdjustment({...pInput,edits:[geometryEditFromRoom(translated)],acceptedRoomIds:['R1']},floor,[base],catalog);
assert.equal(move.changes.length,0);assert.equal(move.changedRooms.get('R1')!.x,15);assert.equal(move.changedRooms.get('R1')!.workVolume,8);
const acceptedRoom={...base,id:'R2',roomName:'P.102',inspectionStatus:'Đạt nghiệm thu' as const,subItems:base.subItems!.map(s=>({...s,inspectionStatus:'Đạt nghiệm thu' as const,status:'Đã hoàn thành' as const}))};
assert.equal(recalculateLinkedRoomQuantities({...acceptedRoom,width:60},floor,catalog).workVolume,8);
const scale=createFloorMetricCalibration(floor,image,{x:0,y:0},{x:10,y:0},2,20)!;
const cal:QuantityAdjustmentInput={kind:'calibration',floorId:'F',calibration:scale,acceptedRoomIds:[]};
const preview=planRoomQuantityAdjustment(cal,floor,[base,acceptedRoom],catalog);
assert.equal(preview.changedRooms.has('R2'),false);
assert.equal(preview.changedRooms.get('R1')!.subItems![1].workVolume,8);
assert.equal(preview.acceptedCandidates.find(c=>c.roomId==='R2'&&c.settingId==='main:id:C')?.after,32);
const apply=planRoomQuantityAdjustment({...cal,acceptedRoomIds:['R2']},floor,[base,acceptedRoom],catalog);
assertQuantityAdjustmentApproved(apply,apply.token);
assert.equal(apply.changedRooms.get('R2')!.workVolume,32);
assert.equal(apply.changedRooms.get('R2')!.inspectionStatus,'Đạt nghiệm thu');
assert.equal(apply.changedRooms.get('R2')!.subItems![2].workVolume,7);
assert.equal(apply.changedRooms.get('R1')!.subItems![1].workVolume,8);
assert.throws(()=>assertQuantityAdjustmentApproved(planRoomQuantityAdjustment({...cal,acceptedRoomIds:['R2']},floor,[base,{...acceptedRoom,revision:2}],catalog),apply.token));
assert.throws(()=>planRoomQuantityAdjustment({...pInput,acceptedRoomIds:['R1']},{...floor,highlightMetricCalibration:undefined},[base],catalog),/công thức/);
assert.notEqual(planRoomQuantityAdjustment({...cal,acceptedRoomIds:['R2']},floor,[base,acceptedRoom],[...catalog,{...catalog[0],id:'NEW',workCategoryId:'NEW',title:'Khác'}]).token,apply.token);
console.log('PASS: completed unaccepted edit and recalc; accepted review/on-cancel/confirm; stable child ID/status/manual; geometry translation; stale, locked, invalid formula fail closed; calibration selective accepted correction and independent scope.');
