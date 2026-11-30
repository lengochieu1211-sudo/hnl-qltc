import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assertRoomFormulaSnapshotSafe } from '../src/utils/roomFormulaSnapshotGuard.ts';
import type { RoomProgressItem } from '../src/types.ts';
const room: RoomProgressItem = {id:'R',roomName:'A',floorId:'F',frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,workCategory:'Trần',workCategoryId:'C',workVolume:10,volumeUnit:'m²',
  categoryVolumes:{C:10},categoryVolumeUnits:{C:'m²'},x:0,y:0,width:10,height:10,
  subItems:[{id:'S1',name:'Khung',workVolume:20,volumeUnit:'m²',category:'Trần',workCategoryId:'C',status:'Chưa làm'}],
  quantityFormulaSettings:{'main:id:C':{expression:'S',value:10,unit:'m²',categoryKey:'id:C',auto:true},
    'sub:S1':{expression:'KL*2',value:20,unit:'m²',categoryKey:'id:C',auto:true}}};
assert.doesNotThrow(()=>assertRoomFormulaSnapshotSafe(room,{...room,notes:'Ghi chú'}));
assert.doesNotThrow(()=>assertRoomFormulaSnapshotSafe(room,{...room,subItems:room.subItems!.map(s=>({...s,assignedTeam:'Đội A'}))}));
for(const changes of [{workVolume:11},{volumeUnit:'m'},{workCategoryId:'OTHER'},{width:12},{categoryVolumes:{C:11}},{subItems:[]},
  {subItems:room.subItems!.map(s=>({...s,workVolume:21}))},{subItems:room.subItems!.map(s=>({...s,volumeUnit:'m'}))}]) {
  assert.throws(()=>assertRoomFormulaSnapshotSafe(room,{...room,...changes} as RoomProgressItem),/công thức khối lượng đã lưu/);
}
assert.doesNotThrow(()=>assertRoomFormulaSnapshotSafe({...room,quantityFormulaSettings:undefined},{...room,workVolume:11}));
const source=fs.readFileSync('src/components/FloorPlanDefectTab.tsx','utf8');
assert.match(source,/assertRoomFormulaSnapshotSafe\(existingRoomObj, preparedRoom\);\s*preparedRooms.push/);
assert.match(source,/assertRoomFormulaSnapshotSafe\(existing, next\);\s*next.updatedAt/);
assert.match(source,/\(mainVolumeDirty \|\| categoryDirty\) && mainVolumeValue/);
console.log('Room formula snapshot safety: PASS');
