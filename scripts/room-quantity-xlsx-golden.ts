import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type { FloorPlan,RoomProgressItem,WorkVolume } from '../src/types';
import { applyRoomGridQuantities } from '../src/utils/roomQuickQuantity';
import { ROOM_QUANTITY_SHEET,appendRoomQuantityExcelSheet,readRoomExcelQuantityRows,applyRoomExcelQuantityRows } from '../src/utils/roomQuantityExcel';
const f:FloorPlan={id:'F1',floorName:'F1',imageUrl:'https://example.invalid/f.png',uploadedAt:'2026-11-30'};
const c:WorkVolume={id:'C1',workCategoryId:'C1',title:'Trần',floor:'F1',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const r:RoomProgressItem={id:'R',roomName:'R',floorId:'F1',x:0,y:0,width:10,height:10,updatedAt:1,workCategory:'Trần',workCategoryId:'C1',workVolume:10,volumeUnit:'m²',categoryVolumes:{C1:10},categoryVolumeUnits:{C1:'m²'},frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Khung',category:'Trần',workCategoryId:'C1',workVolume:20,status:'Chưa làm'}]};
const a=applyRoomGridQuantities(r,f,[c],[{category:'Trần',raw:'5*2',volumeDirty:true},{category:'Trần',stageId:'S1',raw:'KL*2',volumeDirty:true}]);
const wb=XLSX.utils.book_new();appendRoomQuantityExcelSheet(XLSX,wb,[a],[c],[f]);const bytes=XLSX.write(wb,{type:'array',bookType:'xlsx'});const back=XLSX.read(bytes,{type:'array',cellFormula:true});const sheet=back.Sheets[ROOM_QUANTITY_SHEET];
assert.equal(sheet.I2.f,'5*2');assert.equal(sheet.K2.t,'s');assert.equal(sheet.K3.v,'KL*2');
const rows=readRoomExcelQuantityRows(XLSX,sheet);assert.equal(rows.length,2);assert.equal(rows[0]['Công thức HNL'],'5*2');
assert.equal(applyRoomExcelQuantityRows(a,a,rows,f,[c]),a);
const edits=rows.map(row=>({...row}));edits[0]['Công thức HNL']='8*2';
const b=applyRoomExcelQuantityRows(a,a,edits,f,[c]);assert.equal(b.workVolume,16);assert.equal(b.subItems![0].workVolume,32);
assert.throws(()=>applyRoomExcelQuantityRows(a,a,[rows[0],rows[0]],f,[c]));
assert.throws(()=>applyRoomExcelQuantityRows(a,{...a,positionLocked:true},edits,f,[c]));
assert.throws(()=>applyRoomExcelQuantityRows(a,a,[{...rows[1],__subItemId:'unknown'}],f,[c]));
assert.throws(()=>applyRoomExcelQuantityRows(a,a,[{...rows[0],'Khối lượng':999}],f,[c]));
sheet.I2={t:'n',v:1,f:'HYPERLINK("https://example.invalid","x")'};assert.throws(()=>readRoomExcelQuantityRows(XLSX,sheet));
console.log('ROOM QUANTITY XLSX ROUNDTRIP PASS: bytes, raw text, formula, IDs, linked quantities, locks, reject foreign expressions');

for(const marker of ['', 'Theo chính','Theo hạng mục chính']){
 const inherited={...a,subItems:a.subItems!.map(s=>({...s,volumeUnit:marker}))};
 const unchanged=rows.map(row=>({...row,...(row.__subItemId?{'Đơn vị':'Theo hạng mục chính'}:{})}));
 assert.equal(applyRoomExcelQuantityRows(inherited,inherited,unchanged,f,[c]),inherited,'equivalent inherited selectors do not become unit edits');
}

// Linked catalog stage: unchanged Excel round-trip (including legacy inherited
// unit aliases) must preserve the original source fields and formula.
import {assertLinkedRoomChildExcelIdentity,assertRoomLinkedChildParentsUnchanged,resolveRoomLinkedChildParent} from '../src/utils/roomChildExcelIdentity';
const linked={...a,subItems:a.subItems!.map(s=>({...s,childCatalogId:'child-C1',workCategoryId:undefined,category:undefined,volumeUnit:undefined,progressWeight:55}))};
assert.equal(resolveRoomLinkedChildParent(linked,linked.subItems[0],[c]),'C1');
const linkArgs={room:linked,stage:linked.subItems[0],workVolumes:[c],requestedParentId:'C1',requestedName:'Khung',requestedCategory:'Trần',rawUnit:'Theo chính',legacyWeight:55,weightProvided:true};
assert.doesNotThrow(()=>assertLinkedRoomChildExcelIdentity(linkArgs));
assert.doesNotThrow(()=>assertLinkedRoomChildExcelIdentity({...linkArgs,rawUnit:''}));
assert.doesNotThrow(()=>assertLinkedRoomChildExcelIdentity({...linkArgs,requestedParentId:undefined}));
assert.throws(()=>assertLinkedRoomChildExcelIdentity({...linkArgs,requestedParentId:'OTHER'}),/đã liên kết/);
assert.throws(()=>assertLinkedRoomChildExcelIdentity({...linkArgs,rawUnit:'m'}),/đã liên kết/);
assert.throws(()=>assertLinkedRoomChildExcelIdentity({...linkArgs,legacyWeight:40}),/đã liên kết/);
assert.throws(()=>assertLinkedRoomChildExcelIdentity({...linkArgs,requestedName:'Khác'}),/đã liên kết/);
assert.doesNotThrow(()=>assertRoomLinkedChildParentsUnchanged(linked,linked,[c]));
const linkedWb=XLSX.utils.book_new();appendRoomQuantityExcelSheet(XLSX,linkedWb,[linked],[c],[f]);
const linkedRead=XLSX.read(XLSX.write(linkedWb,{type:'array',bookType:'xlsx'}),{type:'array',cellFormula:true});
const linkedRows=readRoomExcelQuantityRows(XLSX,linkedRead.Sheets[ROOM_QUANTITY_SHEET]);
assert.equal(applyRoomExcelQuantityRows(linked,linked,linkedRows,f,[c]),linked);
assert.throws(()=>applyRoomExcelQuantityRows(linked,linked,linkedRows.map(row=>row.__subItemId?{...row,'Đơn vị':'m'}:row),f,[c]),/ĐVT hạng mục con đã liên kết/);
const other={...c,id:'C2',workCategoryId:'C2',title:'Vách'};
assert.throws(()=>assertRoomLinkedChildParentsUnchanged(linked,{...linked,workCategory:'Vách',workCategoryId:'C2'},[c,other]),/liên kết/);
console.log('LINKED CHILD XLSX ROUNDTRIP PASS: inherited raw unit, canonical parent, exact identity, legacy weight, reject source unit/parent changes');
