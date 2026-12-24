import assert from 'node:assert/strict';
import { createFloorMetricCalibration } from '../src/utils/highlightMetricGeometry';
import { applyRoomGridQuantities, resolveRoomQuantityGroup, readRoomQuantityRaw, readRoomQuantityFormula } from '../src/utils/roomQuickQuantity';
import type { FloorPlan,RoomProgressItem,WorkVolume } from '../src/types';
const f:FloorPlan={id:'F1',floorName:'F1',imageUrl:'https://example.invalid/f.png',uploadedAt:'2026-11-30'};
f.highlightMetricCalibration=createFloorMetricCalibration(f,{width:1000,height:500},{x:0,y:0},{x:10,y:0},1)!;
const c:WorkVolume={id:'C1',workCategoryId:'C1',title:'Trần',floor:f.floorName,floorId:f.id,category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const catalog=[c,{...c,id:'C2',workCategoryId:'C2',title:'Vách',unit:'md'}];
const r:RoomProgressItem={id:'R',roomName:'R',floorId:f.id,x:10,y:10,width:40,height:40,updatedAt:1,workCategory:'Trần',workCategoryId:'C1',workVolume:25,volumeUnit:'m²',categoryVolumes:{C1:25,C2:12},categoryVolumeUnits:{C1:'m²',C2:'md'},frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Khung',category:'Trần',workCategoryId:'C1',workVolume:20,status:'Chưa làm'},{id:'S2',name:'Tấm',category:'Trần',workCategoryId:'C1',workVolume:8,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu'},{id:'S3',name:'Vách',category:'Vách',workCategoryId:'C2',workVolume:12,status:'Chưa làm'}]};
const before=JSON.stringify(r);
const a=applyRoomGridQuantities(r,f,catalog,[{category:'Trần',raw:'S*2',volumeDirty:true},{category:'Trần',stageId:'S1',raw:'KL*1.5',volumeDirty:true},{category:'Vách',raw:'P',volumeDirty:true}]);
assert.equal(a.workVolume,16);assert.deepEqual(a.categoryVolumes,{C1:16,C2:12});assert.equal(a.subItems![0].workVolume,24);assert.equal(a.subItems![1].workVolume,8);
assert.equal(a.quantityFormulaSettings!['main:id:C1'].expression,'S*2');assert.equal(a.quantityFormulaSettings!['sub:S1'].expression,'KL*1.5');
assert.equal(readRoomQuantityRaw(a,resolveRoomQuantityGroup(a,'Trần',catalog),a.subItems![0]),'KL*1.5');
const b=applyRoomGridQuantities(a,f,catalog,[{category:'Trần',raw:'10*5',volumeDirty:true}]);
assert.equal(b.workVolume,50);assert.equal(b.subItems![0].workVolume,75);assert.equal(b.subItems![1].workVolume,8);
const d=applyRoomGridQuantities(b,f,catalog,[{category:'Trần',stageId:'S1',unit:'Bộ',unitDirty:true,volumeDirty:false}]);
assert.equal(d.subItems![0].workVolume,75);assert.equal(d.subItems![0].volumeUnit,'Bộ');assert.equal(d.quantityFormulaSettings!['sub:S1'].auto,false);
assert.equal(d.categoryVolumes!.C2,12);
assert.throws(()=>applyRoomGridQuantities(r,f,catalog,[{category:'Trần',stageId:'S2',raw:'10',volumeDirty:true}]));
assert.throws(()=>applyRoomGridQuantities(r,f,catalog,[{category:'Trần',raw:'KL',volumeDirty:true}]));
assert.throws(()=>applyRoomGridQuantities(r,f,catalog,[{category:'Trần',raw:'1/0',volumeDirty:true}]));
assert.throws(()=>applyRoomGridQuantities({...r,positionLocked:true},f,catalog,[{category:'Trần',raw:'5',volumeDirty:true}]));
assert.throws(()=>applyRoomGridQuantities({...r,categoryVolumes:{...r.categoryVolumes,Trần:25}},f,catalog,[{category:'Trần',raw:'5',volumeDirty:true}]));
assert.equal(JSON.stringify(r),before);
assert.equal(applyRoomGridQuantities(r,f,catalog,[]),r);
console.log('ROOM QUICK QUANTITY GOLDEN PASS: per-category aliases, formulas, linked auto, units, locks, no mutation');

for(const marker of ['', 'Theo chính','Theo hạng mục chính']){
 const inherited={...a,subItems:a.subItems!.map((s,i)=>!i?{...s,volumeUnit:marker}:s)};
 assert.equal(readRoomQuantityFormula(inherited,resolveRoomQuantityGroup(inherited,'Trần',catalog),inherited.subItems[0])?.warning,undefined);
 const edited=applyRoomGridQuantities(inherited,f,catalog,[{category:'Trần',stageId:'S1',raw:'KL',volumeDirty:true}]);
 assert.equal(edited.subItems![0].workVolume,16);
 assert.equal(edited.subItems![0].volumeUnit,marker);
 const len={...r,subItems:r.subItems!.map((s,i)=>i===2?{...s,volumeUnit:marker}:s)};
 assert.equal(applyRoomGridQuantities(len,f,catalog,[{category:'Vách',stageId:'S3',raw:'L',volumeDirty:true}]).subItems![2].workVolume,12);
}
