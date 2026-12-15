import assert from 'node:assert/strict';
import type { RoomProgressItem, RoomSubItem } from '../src/types';
import { prepareRoomPasteFormulaFields } from '../src/utils/floorPlanDuplicateMetadata';

const stage: RoomSubItem = { id:'s1', name:'Ty', category:'Trần', workCategoryId:'c1', status:'Chưa làm', workVolume:24, volumeUnit:'m²' };
const room: RoomProgressItem = {id:'r1',floorId:'f1',roomName:'A1',workCategory:'Trần',workCategoryId:'c1',
  x:0,y:0,width:20,height:20,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,
  workVolume:12,volumeUnit:'m²',categoryVolumes:{'Trần':12},categoryVolumeUnits:{'Trần':'m²'},subItems:[stage],
  quantityFormulaSettings:{'main:id:c1':{expression:'S*1.05',auto:true,categoryKey:'id:c1',unit:'m²',value:12},
    'sub:s1':{expression:'KL*2',auto:true,categoryKey:'id:c1',unit:'m²',value:24}}};
const clones=[{...stage,id:'s2'}];
const resolve=(name:string,floor:string)=>name==='Trần' && ['f1','f2'].includes(floor)?'c1':undefined;
const snap=JSON.stringify(room);
const copy=prepareRoomPasteFormulaFields(room,clones,undefined,'f1',resolve);
assert.equal(copy.workCategoryId,'c1');
assert.deepEqual(copy.categoryVolumeUnits,room.categoryVolumeUnits);
assert.notEqual(copy.categoryVolumeUnits,room.categoryVolumeUnits);
assert.deepEqual(copy.quantityFormulaSettings?.['main:id:c1'],room.quantityFormulaSettings?.['main:id:c1']);
assert.notEqual(copy.quantityFormulaSettings?.['main:id:c1'],room.quantityFormulaSettings?.['main:id:c1']);
assert.deepEqual(copy.quantityFormulaSettings?.['sub:s2'],room.quantityFormulaSettings?.['sub:s1']);
assert.equal(copy.quantityFormulaSettings?.['sub:s1'],undefined);
assert.equal(JSON.stringify(room),snap);
assert.deepEqual(prepareRoomPasteFormulaFields(room,clones,undefined,'f2',resolve),copy);
assert.throws(()=>prepareRoomPasteFormulaFields(room,clones,undefined,'f3',resolve),/tầng đích/);
assert.throws(()=>prepareRoomPasteFormulaFields(room,clones,undefined,'f2',(n,f)=>f==='f2'?'c2':resolve(n,f)),/tầng đích/);
assert.throws(()=>prepareRoomPasteFormulaFields(room,[],undefined,'f1',resolve),/ID công đoạn/);
assert.throws(()=>prepareRoomPasteFormulaFields({...room,subItems:[stage,stage]},[...clones,{...stage,id:'s3'}],undefined,'f1',resolve),/ID công đoạn/);
assert.throws(()=>prepareRoomPasteFormulaFields({...room,quantityFormulaSettings:{...room.quantityFormulaSettings,'sub:orphan':room.quantityFormulaSettings!['sub:s1']}},clones,undefined,'f1',resolve),/ID công đoạn/);
assert.throws(()=>prepareRoomPasteFormulaFields(room,clones,room,'f1',resolve),/Căn đích đã có công thức/);
const legacy={...room,quantityFormulaSettings:undefined};
assert.deepEqual(prepareRoomPasteFormulaFields(legacy,clones,undefined,'f1',resolve),{});
assert.throws(()=>prepareRoomPasteFormulaFields(legacy,clones,room,'f1',resolve),/Căn đích đã có công thức/);
assert.throws(()=>prepareRoomPasteFormulaFields(room,clones,{...legacy,positionLocked:true},'f1',resolve),/khóa/);
assert.throws(()=>prepareRoomPasteFormulaFields(room,clones,{...legacy,inspectionStatus:'Đạt nghiệm thu'},'f1',resolve),/nghiệm thu/);
assert.deepEqual(prepareRoomPasteFormulaFields(room,clones,legacy,'f1',resolve),copy);
assert.throws(()=>prepareRoomPasteFormulaFields(room,[{...stage}],undefined,'f1',resolve),/không độc lập/);
assert.throws(()=>prepareRoomPasteFormulaFields({...room,subItemProgressMigrated:true},clones,undefined,'f1',resolve),/chuyển cấu trúc/);
assert.throws(()=>prepareRoomPasteFormulaFields(room,clones,{...legacy,subItemProgressMigrated:true},'f1',resolve),/chuyển cấu trúc/);
assert.throws(()=>prepareRoomPasteFormulaFields({...room,workCategoryId:undefined},clones,legacy,'f1',resolve),/thiếu ID/);
assert.deepEqual(prepareRoomPasteFormulaFields({...room,categoryVolumeUnits:undefined},clones,legacy,'f1',resolve).categoryVolumeUnits,{});
console.log('Room paste formula safety Golden PASS (25 assertions)');
