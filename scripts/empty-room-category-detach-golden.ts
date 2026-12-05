import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { RoomProgressItem, WorkVolume } from '../src/types';
import { planEmptyRoomCategoryDetach, validateEmptyRoomCategoryDetach } from '../src/utils/emptyRoomCategoryDetach';
const c:WorkVolume={id:'main',workCategoryId:'main',title:'Giàn treo',floor:'F',floorId:'F',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const old:WorkVolume={...c,id:'old',workCategoryId:'old-canonical',title:'Trần nổi'};
const catalog=[c,old];
const room:RoomProgressItem={id:'R',floorId:'F',roomName:'Zone 1',workCategory:c.title,workCategoryId:c.id,workVolume:1866.1,volumeUnit:'m²',categoryVolumes:{main:1866.1,old:0,'Trần nổi':0},categoryVolumeUnits:{main:'m²',old:'m²','Trần nổi':'m²'},subItems:[{id:'S',name:'Ty',category:c.title,workCategoryId:c.id,status:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',workVolume:1295.9}],x:0,y:0,width:10,height:10,updatedAt:123,revision:7,frameStatus:'Đã hoàn thành',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu'};
const snapshot=JSON.stringify(room);
const plan=planEmptyRoomCategoryDetach(room,catalog,old.title)!;
assert.ok(plan);assert.deepEqual(plan.request.volumeKeys,['Trần nổi','old'].sort());
assert.deepEqual(plan.categoryVolumes,{main:1866.1});assert.deepEqual(plan.categoryVolumeUnits,{main:'m²'});
assert.equal(JSON.stringify(room),snapshot);
assert.deepEqual(validateEmptyRoomCategoryDetach(room,[old],plan.request).categoryVolumes,{main:1866.1});
assert.equal(planEmptyRoomCategoryDetach(room,catalog,c.title),null);
for (const patch of [
 {positionLocked:true}, {inspectionStatus:'Đạt nghiệm thu' as const}, {deletedAt:1},
 {revision:undefined}, {subItems:[]}, {workCategoryId:old.workCategoryId},
 {categoryVolumes:{...room.categoryVolumes,old:1}},
 {categoryHighlightAutoMode:{old:false}},
 {quantityFormulaSettings:{'main:id:old-canonical':{expression:'0',auto:false,categoryKey:'id:old-canonical',unit:'m²',value:0}}},
 {subItems:[...room.subItems!,{...room.subItems![0],id:'S2',workCategoryId:old.id}]},
]) assert.equal(planEmptyRoomCategoryDetach({...room,...patch},catalog,old.title),null);
assert.equal(planEmptyRoomCategoryDetach(room,[...catalog,{...old,id:'duplicate'}],old.title),null);
assert.throws(()=>validateEmptyRoomCategoryDetach({...room,revision:8},catalog,plan.request));
assert.throws(()=>validateEmptyRoomCategoryDetach({...room,categoryVolumes:{...room.categoryVolumes,'old-canonical':0}},catalog,plan.request));
const cloud=fs.readFileSync('src/lib/firebaseBase.ts','utf8').split('export async function commitEmptyRoomCategoryDetach')[1].split('/** Create a new team')[0];
assert.ok(cloud.includes("role.role !== 'ADMIN'"));assert.ok(cloud.includes('transaction.update(roomRef'));assert.ok(!cloud.includes('transaction.set('));assert.ok(cloud.includes('validateEmptyRoomCategoryDetach(current'));
console.log('EMPTY ROOM CATEGORY DETACH PASS: explicit zero-only, aliases, no mutation, stale/locked/active/formula/geometry guards and scoped cloud update');
