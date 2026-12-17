import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildRoomReportDetails,formatRoomReportQuantity,formatRoomReportSubSummary,getRoomReportCategorySubQuantities } from '../src/utils/roomReportDetails';
import { exportAllToExcelBase64 } from '../src/utils/excelExport';
import { ROOM_QUANTITY_SHEET } from '../src/utils/roomQuantityExcel';
import { room,catalog,plan,polygon } from './fixtures/room-report/data';
const before=JSON.stringify({room,catalog});
const details=buildRoomReportDetails(room,catalog);
assert.deepEqual(details.mainQuantities,[{category:'Trần đổi tên',value:42,unit:'m²'},{category:'Len',value:0,unit:'m'}]);
assert.deepEqual(details.subs.map(r=>[r.sub.id,r.category,r.value,r.unit]),[
 ['S1','Trần đổi tên',20,'bộ'],['S2','Trần đổi tên',0,'cái'],['S3','Len',12,'m'],['S4','Len',undefined,'m'],['S6','Trần đổi tên',5,'m²'],
]);
assert.deepEqual(getRoomReportCategorySubQuantities(room,catalog,catalog[0]).map(r=>r.sub.id),['S1','S2','S6']);
assert.deepEqual(getRoomReportCategorySubQuantities(room,catalog,catalog[1]).map(r=>r.sub.id),['S3','S4']);
assert.deepEqual(getRoomReportCategorySubQuantities(room,catalog,catalog[0],undefined,{name:'Đội thi công'}).map(r=>r.sub.id),['S1']);
assert.equal(JSON.stringify({room,catalog}),before);
assert.equal(formatRoomReportQuantity({value:0,unit:'cái'}),'0 cái');
assert.equal(formatRoomReportQuantity({value:undefined,unit:'m'}),'—');
assert.equal(formatRoomReportQuantity({value:3,unit:''}),'3 (chưa rõ ĐVT)');
const legacy=buildRoomReportDetails({...room,workCategoryId:undefined,categoryVolumes:undefined,workVolume:0,subItems:[]},[]);
assert.equal(legacy.mainQuantities[0].value,0);
const legacyUnassigned=buildRoomReportDetails({...room,workCategory:undefined,workCategoryId:undefined,categoryVolumes:undefined,
 subItems:[{id:'L1',name:'Hạng mục cũ',status:'Chưa làm',workVolume:3,volumeUnit:'bộ'}]},[]);
assert.equal(legacyUnassigned.subs[0].category,'Chưa xác định hạng mục');
assert.equal(formatRoomReportQuantity(legacyUnassigned.subs[0]),'3 bộ');

const deleted=buildRoomReportDetails({...room,workCategory:'Trần đổi tên',workCategoryId:'DEL',categoryVolumes:undefined,subItems:[]},catalog);
assert.equal(deleted.mainQuantities.length,0);
const summary=formatRoomReportSubSummary(room,catalog);
assert.match(summary,/Ty trần: 20 bộ/);assert.match(summary,/Tấm 0: 0 cái/);assert.match(summary,/Len viền: 12 m/);assert.doesNotMatch(summary,/Hạng mục đã xóa/);
const b64=exportAllToExcelBase64({projectName:'Fixture',inventory:[],materialNorms:[],workVolumes:catalog,roomProgressList:[room,polygon],defects:[],checklist:[],floorPlans:[plan],selectedModules:{floorPlan:true,workVolumes:true},canViewFinancials:false});
const book=XLSX.read(b64,{type:'base64'});
const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets['Tien Do Can Ho']);
assert.equal(rows.length,2);assert.equal(rows[0]['Chi Tiết Hạng Mục Con'],summary);
const detailRows=XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets['Chi Tiết Khối Lượng']);
const mainRow=detailRows.find(r=>r.__roomId==='R1'&&r.__workCategoryId==='CAT')!;
assert.match(String(mainRow['Hạng Mục Con (KL / ĐVT)']),/Ty trần: 20 bộ/);
assert.match(String(mainRow['Hạng Mục Con (KL / ĐVT)']),/Tấm 0: 0 cái/);
assert.doesNotMatch(String(mainRow['Hạng Mục Con (KL / ĐVT)']),/Len viền/);
assert.equal(mainRow['KL Phân Bổ'],42);
assert(book.SheetNames.includes(ROOM_QUANTITY_SHEET),'editable structured quantity sheet retained');
assert.equal(JSON.stringify({room,catalog}),before);
console.log('ROOM REPORT DETAILS PASS: durable IDs, legacy, deleted category, alias priority, mixed units, zero/absent, immutable source, XLSX bytes and existing editable sheet');
