import assert from 'node:assert/strict';
import type { RoomProgressItem, RoomSubItem, WorkVolume } from '../src/types';
import { buildFloorChildQuantitySummaries } from '../src/utils/floorChildQuantities';

const category = (id: string, title: string, unit: string, floorId = 'F1'): WorkVolume =>
  ({ id, title, unit, floorId, floor: floorId, category: 'Trần', planned:0,actual:0,unitPrice:0,status:'Chưa thi công' });
const child = (id: string, name: string, workVolume?: number, volumeUnit?: string, workCategoryId?: string): RoomSubItem =>
  ({ id, name, workVolume, volumeUnit, workCategoryId, status:'Chưa làm' });
const room = (id: string, subItems: RoomSubItem[], floorId = 'F1', main = 'A'): RoomProgressItem =>
  ({id, floorId, floorName:floorId, roomName:id, workCategory:'Trần chính', workCategoryId:main, x:0, y:0,width:1,height:1,
    assignedTeam:'', frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems,updatedAt:1});
const catalog = [category('A','Trần chính','m²'), category('B','Vách chính','m'), category('U','Không có ĐVT',''),
  {...category('D','Đã xóa','m²'),deletedAt:1}, category('AF2','Trần tầng 2','m²','F2')];
const a = room('1',[child('x',' Lắp  khung ',2,'m2'), child('weighted','Lắp khung',1,'m²'),child('y','Lắp khung',5,'Bộ'),
  child('z','Lắp khung',11,'m','B'),child('deleted','Lắp khung',999,'m²','D'),child('inherit','Lắp khung',2),
  child('noninteger','Đóng tấm',0,'Tấm'), child('typed','Thi công sơn',0.123456789,'kg')]);
const b = room('2',[child('x','lắp khung',3,'m²'), child('same-name-different-accent','Lap khung',8,'m²'),
  child('missing','Chưa đo',undefined,'m²'),child('bad','Số lỗi',NaN,'m²')]);
const c = room('3',[child('no-unit','Thi công mẫu',10)],'F1','U');
const foreign = room('4',[child('x','Lắp khung',444,'m²')],'F2','AF2');
const tr = buildFloorChildQuantitySummaries([a, a, b, c, {...b,id:'deleted',deletedAt:1}], catalog);
const rows = (name: string) => tr.get(name)?.rows.map(({ name, unit, quantity }) => [name, unit, quantity]);
assert.deepEqual(rows('Trần chính'), [['Đóng tấm','Tấm',0],['Lap khung','m²',8],['Lắp khung','Bộ',5],
  ['Lắp khung','m²',8],['Thi công sơn','kg',0.123456789]]);
assert.deepEqual(rows('Vách chính'), [['Lắp khung','m',11]]);
assert.deepEqual(rows('Không có ĐVT'), []);
assert.equal(tr.get('Trần chính')?.unresolved,2);
assert.equal(tr.get('Không có ĐVT')?.unresolved,1);
assert.equal(tr.has('Đã xóa'),false);
assert.equal(tr.has('Trần tầng 2'),false,'Only the supplied current floor is rolled up');
const conflicting = buildFloorChildQuantitySummaries([room('x',[child('s','Khung',5,'m²'),child('s','Khung',6,'m²')])],catalog).get('Trần chính');
assert.deepEqual(conflicting?.rows,[]);
assert.equal(conflicting?.unresolved,1);
const duplicateTitle = buildFloorChildQuantitySummaries([a,room('parallel',[child('z','Lắp khung',30,'m²')],'F1','P')],
  [...catalog,category('P','Trần chính','m²')]).get('Trần chính');
assert.equal(duplicateTitle?.ambiguousCategory,true);
assert.deepEqual(duplicateTitle?.rows,[]);
const ambiguousUnit = buildFloorChildQuantitySummaries([room('x',[child('s','Khung',5)])], [...catalog,{...category('alternate','Trần chính','m'),workCategoryId:'A'}]).get('Trần chính');
assert.equal(ambiguousUnit?.unresolved,1);
// An inherited unit needs agreement, not simply the current catalog or the newest name.
const confirmed = room('reliable',[child('one','Lắp khung',12,'m²')]);
const contradictory = {
  ...room('conflict',[child('two','Lắp khung',3),child('three','Tên riêng có đơn vị mâu thuẫn',10)]),
  categoryVolumeUnits:{A:'Bộ'},volumeUnit:'Bộ',
};
const byUnit = (input: RoomProgressItem[]) => {
  const summary = buildFloorChildQuantitySummaries(input,catalog).get('Trần chính')!;
  return [summary.rows.map(row=>[row.name,row.unit,row.quantity]),summary.unresolved];
};
assert.deepEqual(byUnit([confirmed,{...contradictory,subItems:[contradictory.subItems![0]]}]),[[['Lắp khung','m²',12]],1]);
assert.deepEqual(byUnit([confirmed,{...contradictory,subItems:[child('two','Lắp khung',3,'Bộ')]}]),
  [[['Lắp khung','Bộ',3],['Lắp khung','m²',12]],0]);
const matchingChild = {...contradictory,categoryVolumeUnits:{A:'m2'},volumeUnit:'m²',subItems:[child('two','Lắp khung',3)]};
assert.deepEqual(byUnit([confirmed,matchingChild]),[[['Lắp khung','m²',15]],0]);
assert.deepEqual(byUnit([confirmed,{...matchingChild,volumeUnit:'Bộ'}]),[[['Lắp khung','m²',12]],1]);
assert.deepEqual(byUnit([confirmed,{...matchingChild,workCategory:'Trần tên cũ',categoryVolumeUnits:{A:'m2',' TRẦN  TÊN CŨ ':'Bộ'}}]),
  [[['Lắp khung','m²',12]],1]);
const nonPrimary={...room('secondary',[child('w','Ghép vách',3,undefined,'B')]),volumeUnit:'Bộ',categoryVolumeUnits:{A:'Bộ'}};
const secondary=buildFloorChildQuantitySummaries([nonPrimary],catalog).get('Vách chính')!;
assert.deepEqual(secondary.rows.map(row=>[row.name,row.unit,row.quantity]),[['Ghép vách','m',3]]);
assert.equal(secondary.unresolved,0);
console.log('PASS inferred unit ownership: no catalog relabel, explicit child and equivalent symbols retained');
