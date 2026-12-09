import assert from 'node:assert/strict';
import type { RoomProgressItem, RoomQuantityFormulaSetting, WorkVolume } from '../src/types';
import { inspectRoomFormula,storeRoomFormulaDraft,assertRoomFormulaSnapshotCurrent,isStoredRoomExpression } from '../src/utils/roomFormulaRetention';
import { resolveRoomQuantityGroup,readRoomQuantityRaw } from '../src/utils/roomQuickQuantity';
import { roomQuantityExcelRows,applyRoomExcelQuantityRows } from '../src/utils/roomQuantityExcel';
const c={id:'CAT',workCategoryId:'CID',title:'Trần',floorId:'F',unit:'m²'} as WorkVolume;
const settings:Record<string,RoomQuantityFormulaSetting>={
 'main:id:CID':{expression:'10*5',auto:false,categoryKey:'id:CID',unit:'m²',value:50},
 'sub:S':{expression:'KL*2',auto:true,categoryKey:'id:CID',unit:'m²',value:100}
};
const room:RoomProgressItem={id:'R',floorId:'F',roomName:'R',x:0,y:0,width:10,height:10,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,revision:1,workCategory:'Trần',workCategoryId:'CID',workVolume:52,volumeUnit:'m²',categoryVolumes:{CAT:52},categoryVolumeUnits:{CAT:'m²'},subItems:[{id:'S',name:'Khung',category:'Trần',workCategoryId:'CID',workVolume:101,status:'Chưa làm'}],quantityFormulaSettings:settings};
const before=JSON.stringify(room);
const group=resolveRoomQuantityGroup(room,'Trần',[c]);
assert.equal(readRoomQuantityRaw(room,group),'10*5');
assert.equal(readRoomQuantityRaw(room,group,room.subItems![0]),'KL*2');
for(const [id,unit,actual] of [['main:id:CID','m²',52],['sub:S','m²',101]] as const){
 const state=inspectRoomFormula(settings[id],'id:CID',unit,actual)!;
 assert.equal(state.conflict,true);assert.equal(state.auto,false);assert.ok(state.warning);
}
assert.equal(inspectRoomFormula(settings['sub:S'],'id:CID','m²',100)?.auto,true);
assert.equal(inspectRoomFormula(settings['sub:S'],'id:CID','m',100)?.auto,false);
assert.equal(inspectRoomFormula(settings['sub:S'],'id:OTHER','m²',100)?.conflict,true);
const rows=roomQuantityExcelRows([room],[c]);
assert.equal(rows[0]['Công thức HNL'],'10*5');assert.equal(rows[1]['Công thức HNL'],'KL*2');
assert.ok(String(rows[0]['Cảnh báo']).includes('Khối lượng khác'));
assert.equal(applyRoomExcelQuantityRows(room,room,rows,undefined,[c]),room);
assert.equal(JSON.stringify(room),before);
const copy={...settings};
storeRoomFormulaDraft(copy,'main:id:CID','id:CID','m²','7*8',56,{expression:'7*8',unit:'m²',value:56});
assert.equal(copy['main:id:CID'].expression,'7*8');
assert.throws(()=>storeRoomFormulaDraft(copy,'sub:S','id:CID','m²','KL*2',101,{expression:'KL*2',unit:'m²',value:100}));
storeRoomFormulaDraft(copy,'sub:S','id:CID','m²','101',101);
assert.equal(copy['sub:S'].expression,'101');assert.equal(copy['sub:S'].auto,false);
assert.equal(inspectRoomFormula(copy['sub:S'],'id:CID','m²',101),undefined);
storeRoomFormulaDraft(copy,'sub:S','id:CID','m²','',undefined);
assert.equal(copy['sub:S'].expression,'');assert.equal(copy['sub:S'].auto,false);
assert.equal(isStoredRoomExpression('1e-7'),false);
assert.equal(isStoredRoomExpression('1e+21'),false);
assert.equal(isStoredRoomExpression('1+2'),true);
assert.doesNotThrow(()=>assertRoomFormulaSnapshotCurrent(room,JSON.parse(before),room));
assert.throws(()=>assertRoomFormulaSnapshotCurrent(room,{...room,revision:2},room));
assert.throws(()=>assertRoomFormulaSnapshotCurrent(room,{...room,quantityFormulaSettings:{...settings,'sub:S':{...settings['sub:S'],expression:'KL*3'}}},room));
assert.throws(()=>assertRoomFormulaSnapshotCurrent(room,undefined,room));
console.log('ROOM FORMULA RETENTION PASS: exact expression, conflict display/no auto, Excel unchanged, explicit numeric tombstone, stale snapshot, no mutation');
