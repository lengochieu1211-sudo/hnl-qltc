import type { RoomProgressItem } from '../types';

export const ROOM_FORMULA_REFERENCE_SHEET = 'Cong_Thuc_KL';
const headers = ['__recordId','__floorId','__settingId','Công thức (tham chiếu)','Tự cập nhật','Mã hạng mục','Đơn vị','Giá trị'];
type Row = (string|number|boolean)[];
const hasSettings = (r:RoomProgressItem|undefined) => !!r?.quantityFormulaSettings && Object.keys(r.quantityFormulaSettings).length>0;
const fail = (name:string,reason:string):never => {throw new Error('Căn / Phòng '+name+': '+reason+' Hãy chỉnh công thức và khối lượng trực tiếp trong Highlight; chưa áp dụng tệp Excel.');};
function same(a:unknown,b:unknown):boolean {
 if(Object.is(a,b))return true;
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
 const x=a as Record<string,unknown>,y=b as Record<string,unknown>;
 const keys=Object.keys(x).filter(k=>x[k]!==undefined),other=Object.keys(y).filter(k=>y[k]!==undefined);
 return keys.length===other.length&&keys.every(k=>Object.hasOwn(y,k)&&same(x[k],y[k]));
}
const protectedRoomKeys = ['id','floorId','workCategory','workCategoryId','workVolume','volumeUnit','categoryVolumes','categoryVolumeUnits','x','y','width','height','points','isPolyline','cadSource','positionLocked','categoryHighlightRegions','categoryHighlightShapes','categoryHighlightTotalVolumes','categoryHighlightTotalShapes','categoryHighlightAutoMode','quantityFormulaSettings'] as const;
const operationalStageKeys = new Set(['status','inspectionStatus','targetDate','assignedTeam','teamId']);
function protectedStages(r:RoomProgressItem) {
 return (r.subItems||[]).map(s=>Object.fromEntries(Object.entries(s).filter(([key])=>!operationalStageKeys.has(key))));
}
/** Existing-room protection only. Never activate formula metadata from a workbook. */
export function assertRoomExcelFormulaMutationSafe(existing:RoomProgressItem[], incoming:RoomProgressItem[], obsoleteIds:string[]) {
 const byId=new Map(existing.map(r=>[r.id,r]));
 for(const id of obsoleteIds)if(hasSettings(byId.get(id)))fail(byId.get(id)!.roomName,'Không được xóa phòng đang có công thức qua nhập thay thế.');
 const seen=new Set<string>();
 for(const r of incoming){
  const prev=byId.get(r.id);
  if(seen.has(r.id))fail(r.roomName,'ID phòng bị trùng.');
  seen.add(r.id);
  if(!hasSettings(prev)&&!hasSettings(r))continue;
  if(!prev||!hasSettings(prev))fail(r.roomName,'Không hỗ trợ tạo hoặc sao chép công thức sang phòng khác qua Excel.');
  if(prev.revision!==r.revision||prev.updatedAt!==r.updatedAt)fail(r.roomName,'Phiên bản phòng đã thay đổi.');
  if(protectedRoomKeys.some(k=>!same(prev[k],r[k]))||!same(protectedStages(prev),protectedStages(r)))fail(r.roomName,'Có thay đổi khối lượng, định nghĩa hạng mục hoặc nguồn hình học đang liên kết công thức.');
 }
}
function referenceRows(rooms:RoomProgressItem[]):Row[]{
 const rows:Row[]=[];
 for(const r of rooms){
  for(const [id,s] of Object.entries(r.quantityFormulaSettings||{})){
   if(!r.id||!r.floorId||!id||!s||typeof s.expression!=='string'||s.expression.length>256||typeof s.auto!=='boolean'||typeof s.categoryKey!=='string'||typeof s.unit!=='string'||typeof s.value!=='number'||!Number.isFinite(s.value)||s.value<0)fail(r.roomName,'Thông tin công thức cũ không hợp lệ, cần kiểm tra trên ứng dụng.');
   rows.push([r.id,r.floorId,id,s.expression,s.auto,s.categoryKey,s.unit,s.value]);
  }
 }
 return rows;
}
/** Export text, never an executable Excel formula. */
export function appendRoomFormulaReferenceSheet(XLSX:typeof import('xlsx'), wb:import('xlsx').WorkBook, rooms:RoomProgressItem[]) {
 const rows=referenceRows(rooms);if(!rows.length)return;
 const ws=XLSX.utils.aoa_to_sheet([headers,...rows]);
 ws['!cols']=[{wch:24,hidden:true},{wch:24,hidden:true},{wch:30,hidden:true},{wch:38},{wch:15},{wch:26},{wch:12},{wch:18}];
 XLSX.utils.book_append_sheet(wb,ws,ROOM_FORMULA_REFERENCE_SHEET);
}
/** A reference sheet must agree with current app data. A legacy workbook may
 * omit it, but the separate mutation guard still protects formula dependencies. */
export function assertRoomFormulaReferenceSheet(XLSX:typeof import('xlsx'), wb:import('xlsx').WorkBook, rooms:RoomProgressItem[]) {
 const sheet=wb.Sheets[ROOM_FORMULA_REFERENCE_SHEET];
 if(!sheet)return;
 for(const [key,cell] of Object.entries(sheet)){
  if(!key.startsWith('!') && cell && typeof cell==='object' && ('f' in cell || 'F' in cell))throw new Error('Sheet Cong_Thuc_KL chỉ chấp nhận văn bản tham chiếu, không chấp nhận công thức Excel.');
 }
 const all=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:null,blankrows:false});
 if(!same(all[0],headers))throw new Error('Sheet Cong_Thuc_KL sai cấu trúc. Hãy xuất lại từ ứng dụng.');
 const encode=(row:unknown[])=>JSON.stringify(row);
 const expected=referenceRows(rooms).map(encode).sort();
 const actual=all.slice(1).map(encode).sort();
 if(!same(expected,actual))throw new Error('Sheet Cong_Thuc_KL không khớp công thức hiện tại. Hãy xuất lại từ ứng dụng, không sửa sheet tham chiếu.');
}
