import assert from 'node:assert/strict';
import { roomCategoryOrderKeys, orderRoomCategories, orderRoomChildren } from '../src/utils/roomCategoryOrder.ts';
const key = title => ({Trần:'id:tr', Vách:'id:va', 'Chưa có':'id:empty','Trần mới':'id:tr'}[title] || 'legacy:'+title);
const active=['Trần','Vách','Chưa có'];
const order=roomCategoryOrderKeys(['Chưa có','Vách','Trần'],key);
assert.deepEqual(order,['id:empty','id:va','id:tr']);
assert.deepEqual(orderRoomCategories(active,JSON.parse(JSON.stringify(order)),key),['Chưa có','Vách','Trần']);
assert.deepEqual(orderRoomCategories(['Trần mới','Vách','Chưa có','Mới'],order,key),['Chưa có','Vách','Trần mới','Mới']);
assert.deepEqual(orderRoomCategories(active,['legacy:Vách','invalid',null,'id:va'],key),['Vách','Trần','Chưa có']);
assert.deepEqual(orderRoomCategories(active,undefined,key),active);
assert.deepEqual(roomCategoryOrderKeys(['Trần','Trần mới'],key),['legacy:Trần','legacy:Trần mới']);
assert.deepEqual(orderRoomCategories(['Trần','Trần mới'],['legacy:Trần mới','legacy:Trần'],key),['Trần mới','Trần']);
console.log('PASS room display rank: JSON reopen, stable ID rename, legacy, collision, and untouched default.');

const children=[{id:'frame',status:'Chưa làm'},{id:'board',status:'Đã hoàn thành'},{id:'new',status:'Chưa làm'}];
assert.deepEqual(orderRoomChildren(children,['board','frame']).map(c=>c.id),['board','frame','new']);
assert.deepEqual(children.map(c=>[c.id,c.status]),[['frame','Chưa làm'],['board','Đã hoàn thành'],['new','Chưa làm']]);
assert.equal(orderRoomChildren([...children,children[0]],['frame']).length,4);
console.log('PASS independent child display rank preserves raw order, status and duplicates.');
