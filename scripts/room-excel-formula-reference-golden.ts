import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type { RoomProgressItem } from '../src/types';
import { appendRoomFormulaReferenceSheet, assertRoomFormulaReferenceSheet, assertRoomExcelFormulaMutationSafe, ROOM_FORMULA_REFERENCE_SHEET } from '../src/utils/roomExcelFormulaSafety';
const room:RoomProgressItem={id:'R1',floorId:'F1',roomName:'A01',x:0,y:0,width:20,height:10,workCategory:'Trần',workCategoryId:'C1',workVolume:10,volumeUnit:'m²',categoryVolumes:{C1:10},categoryVolumeUnits:{C1:'m²'},frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:100,revision:3,subItems:[{id:'S1',name:'Khung',workCategoryId:'C1',category:'Trần',status:'Chưa làm',workVolume:0,volumeUnit:'m²'},{id:'S2',name:'Tấm',status:'Chưa làm'}],quantityFormulaSettings:{'main:id:C1':{expression:'=S*2',auto:true,categoryKey:'id:C1',unit:'m²',value:10},'sub:S1':{expression:'KL*0',auto:true,categoryKey:'id:C1',unit:'m²',value:0}}};
let count=0;
const ok=(name:string,fn:()=>void)=>{fn();count++;console.log('PASS '+name)};
const clone=()=>JSON.parse(JSON.stringify(room)) as RoomProgressItem;
const workbook=()=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Tên Căn / Phòng'],['A01']]),'Can_Phong');appendRoomFormulaReferenceSheet(XLSX,w,[room]);return XLSX.read(XLSX.write(w,{bookType:'xlsx',type:'buffer'}),{type:'buffer'});};
ok('actual XLSX formula text and numeric zero preserved, never executable',()=>{const w=workbook();const s=w.Sheets[ROOM_FORMULA_REFERENCE_SHEET];assert.equal(s.D2.t,'s');assert.equal(s.D2.v,'=S*2');assert.equal(s.D2.f,undefined);assert.equal(s.H3.v,0);assertRoomFormulaReferenceSheet(XLSX,w,[room]);});
ok('same room roundtrip and progress-only edit preserves all metadata',()=>{const r=clone();r.subItems![0].status='Đang làm';r.notes='updated';assertRoomExcelFormulaMutationSafe([room],[r],[]);assert.deepEqual(r.quantityFormulaSettings,room.quantityFormulaSettings)});
ok('legacy workbook absent reference allowed for unchanged formula room',()=>{const w=XLSX.utils.book_new();assertRoomFormulaReferenceSheet(XLSX,w,[room]);assertRoomExcelFormulaMutationSafe([room],[clone()],[])});
for(const [name,change] of [
 ['parent KL',(r:RoomProgressItem)=>r.workVolume=99],
 ['zero child KL',(r:RoomProgressItem)=>r.subItems![0].workVolume=99],
 ['blank child becomes zero',(r:RoomProgressItem)=>r.subItems![1].workVolume=0],
 ['unit',(r:RoomProgressItem)=>r.volumeUnit='m³'],
 ['geometry',(r:RoomProgressItem)=>r.x=20],
 ['category ID',(r:RoomProgressItem)=>r.workCategoryId='OTHER'],
 ['stage ID',(r:RoomProgressItem)=>r.subItems![0].id='OTHER'],
 ['removed stage',(r:RoomProgressItem)=>r.subItems!.pop()],
 ['formula cleared',(r:RoomProgressItem)=>delete r.quantityFormulaSettings],
 ['stale revision',(r:RoomProgressItem)=>r.revision=2],
] as const)ok('reject '+name,()=>{const r=clone();change(r);assert.throws(()=>assertRoomExcelFormulaMutationSafe([room],[r],[]))});
ok('reject deletion and copied/new formula room',()=>{assert.throws(()=>assertRoomExcelFormulaMutationSafe([room],[],['R1']));assert.throws(()=>assertRoomExcelFormulaMutationSafe([],[clone()],[]))});
ok('reject duplicate incoming room ID',()=>assert.throws(()=>assertRoomExcelFormulaMutationSafe([room],[clone(),clone()],[])));
ok('reject edited reference and stale reference',()=>{const w=workbook();w.Sheets[ROOM_FORMULA_REFERENCE_SHEET].D2.v='=S*3';assert.throws(()=>assertRoomFormulaReferenceSheet(XLSX,w,[room]));assert.throws(()=>assertRoomFormulaReferenceSheet(XLSX,workbook(),[]))});
ok('reject active Excel formula cells',()=>{const w=workbook();w.Sheets[ROOM_FORMULA_REFERENCE_SHEET].D2.f='1+1';assert.throws(()=>assertRoomFormulaReferenceSheet(XLSX,w,[room]))});
ok('legacy manual room remains editable',()=>{const r=clone();delete r.quantityFormulaSettings;const n={...r,workVolume:15};assertRoomExcelFormulaMutationSafe([r],[n],[])});
console.log('ROOM EXCEL FORMULA REFERENCE/PROTECTION '+count+' PASS');
