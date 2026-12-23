import assert from 'node:assert/strict';
import {getCurrentProjectChildInventory} from '../src/utils/projectChildCatalogInventory.ts';
const volume={id:'main-row',workCategoryId:'PARENT',title:'Trần mẫu',floor:'Tầng 1',floorId:'F1',unit:'m²',planned:10,actual:0};
const other={...volume,id:'other-main',workCategoryId:'OTHER',title:'Hạng mục khác'};
const stage=(id,name,unit,extra={})=>({id,name,category:'Trần mẫu',workCategoryId:'PARENT',volumeUnit:unit,status:'Đang làm',workVolume:7,...extra});
const room=(id,stages,extra={})=>({id,floorId:'F1',floorName:'Tầng 1',roomName:id,workCategoryId:'PARENT',workCategory:'Trần mẫu',workVolume:7,volumeUnit:'m²',subItems:stages,...extra});
const child={id:'registered',parentId:'PARENT',name:'Khung đã đổi tên',originName:'Lắp khung',unit:'m²',archived:false,revision:2};
const rooms=[
 room('r1',[stage('1','Lắp khung','m2'),stage('2','Ốp  tấm','Bộ'),stage('3','Chưa ĐVT',''),stage('4','Không dùng','m²',{deletedAt:100}),stage('5','Alias ambiguous','m²',{childCatalogId:'missing'})]),
 room('r2',[stage('1','ỐP TẤM'.normalize('NFD'),'bộ'),stage('2','Ốp tấm','m²'),stage('3','Cùng tên khác hạng mục','Bộ',{workCategoryId:'OTHER'}),stage('4','Mã dòng cũ','m²',{workCategoryId:'main-row'}),stage('5','Tên cũ không có mã','m²',{workCategoryId:undefined})]),
 room('r3',[stage('1','Lắp khung','m²',{childCatalogId:'registered'})]),
 room('r4',[stage('1','Căn đã xóa','m²')],{deletedAt:100}),
];
const frozen=JSON.stringify(rooms);
const {rows}=getCurrentProjectChildInventory('PARENT',[child],rooms,[volume,other],[]);
assert.equal(JSON.stringify(rooms),frozen,'Projection cannot modify sources');
const registered=rows.find(row=>row.catalog?.id==='registered');
assert.equal(registered.roomRefs.size,2);
assert.equal(registered.unlinked,1);
assert.equal(rows.filter(row=>row.name.toLowerCase().replace(/\s+/g,' ')==='ốp tấm').length,2);
assert.equal(rows.find(row=>row.name==='Ốp tấm'&&row.unit==='Bộ').roomRefs.size,2);
assert(rows.some(row=>!row.issue&&row.name==='Chưa ĐVT'&&row.unit==='m²'));
const missing=getCurrentProjectChildInventory('PARENT',[],[room('missing',[stage('missing','Thật sự thiếu','')],{volumeUnit:''})],[{...volume,unit:''}],[]);
assert(missing.rows.some(row=>row.issue==='missing-unit'));
assert(rows.some(row=>row.issue==='stale-link'));
assert(rows.some(row=>row.name==='Mã dòng cũ'));
assert(rows.some(row=>row.name==='Tên cũ không có mã'));
assert(!rows.some(row=>/Cùng tên khác|Không dùng|Căn đã xóa/.test(row.name)));
const duplicate={...child,id:'duplicate',name:'Lắp khung',originName:'Tên gốc khác'};
const conflict=getCurrentProjectChildInventory('PARENT',[child,duplicate],rooms,[volume,other],[]);
assert(conflict.rows.some(row=>row.name==='Lắp khung'&&row.issue==='ambiguous'&&!row.catalog));
console.log('PASS room-sourced rows, parent aliases, old ID-less rows, unit isolation, renamed registry dedup, no inferred ambiguous mapping or mutations');
