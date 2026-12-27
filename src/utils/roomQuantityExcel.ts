import type { WorkBook, WorkSheet } from 'xlsx';
import type { FloorPlan,RoomProgressItem,RoomSubItem,WorkVolume } from '../types';
import { resolveRoomQuantityGroup,readRoomQuantityRaw,readRoomQuantityFormula,applyRoomGridQuantities,isRoomQuantityLocked, type GridQuantityEdit } from './roomQuickQuantity';
import { evaluateRoomQuantityFormula,hasLinkedQuantityVariables } from './roomQuantityFormula';
import { normalizeMathExpression } from './numberUtils';
import { normalizeUnit,areSameUnit,isInheritedChildUnit } from './unitUtils';
import { readExcelFormulaByHeaders } from './excelImportUtils';
export const ROOM_QUANTITY_SHEET='Khoi_Luong_HNL';
const HEADERS=['__recordId','__floorId','__workCategoryId','__subItemId','Tầng','Căn / Phòng','Hạng mục chính','Hạng mục con','Khối lượng','Đơn vị','Công thức HNL','Cảnh báo'];
type Api=typeof import('xlsx');
type Data=Record<string,unknown>;
const rawText=(value:unknown)=>String(value??'').trim().replace(/^=/,'');
const present=(value:unknown)=>value!==undefined&&value!==null&&String(value).trim()!=='';
function arithmetic(raw:string,value:number|undefined){
 if(!raw||hasLinkedQuantityVariables(raw)||!Number.isFinite(value))return null;
 const formula=normalizeMathExpression(raw);
 if(!formula)return null;
 const r=evaluateRoomQuantityFormula(formula);
 return r.valid&&Math.abs(r.value-value!)<1e-8?formula:null;
}
export function roomQuantityExcelRows(rooms:RoomProgressItem[],catalog:WorkVolume[]):Data[]{
 const rows:Data[]=[];
 for(const room of rooms){
  if(room.deletedAt)continue;
  const cats=[room.workCategory||'',...(room.subItems||[]).map(s=>s.category||room.workCategory||''),...Object.keys(room.categoryVolumes||{})].filter(Boolean);
  const seen=new Set<string>();
  for(const cat of cats){
   const group=resolveRoomQuantityGroup(room,cat,catalog);
   if(seen.has(group.categoryKey))continue;seen.add(group.categoryKey);
   const savedUnit=room.categoryVolumeUnits?.[group.key]||room.categoryVolumeUnits?.[group.category]||(group.primary?room.volumeUnit:'');
   const base={'__recordId':room.id,'__floorId':room.floorId,'__workCategoryId':group.workCategoryId||'','Tầng':room.floorName||'','Căn / Phòng':room.roomName,'Hạng mục chính':group.category};
   const raw=readRoomQuantityRaw(room,group);
   rows.push({...base,'__subItemId':'','Hạng mục con':'','Khối lượng':group.value??'','Đơn vị':savedUnit||group.unit,'Công thức HNL':typeof raw==='string'?raw:'','Cảnh báo':[group.reason,readRoomQuantityFormula(room,group)?.warning,isRoomQuantityLocked(room)?'Đã khóa':''].filter(Boolean).join(' · ')});
   for(const stage of room.subItems||[]){
    const sg=resolveRoomQuantityGroup(room,stage.category||room.workCategory||'',catalog,stage);
    if(sg.categoryKey!==group.categoryKey)continue;
    const raw=readRoomQuantityRaw(room,sg,stage);
    rows.push({...base,'__subItemId':stage.id,'Hạng mục con':stage.name,'Khối lượng':stage.workVolume??'','Đơn vị':stage.volumeUnit||'Theo chính','Công thức HNL':typeof raw==='string'?raw:'','Cảnh báo':[sg.reason,readRoomQuantityFormula(room,sg,stage)?.warning,isRoomQuantityLocked(room,stage)?'Đã khóa':''].filter(Boolean).join(' · ')});
   }
  }
 }
 return rows;
}
export function appendRoomQuantityExcelSheet(XLSX:Api,wb:WorkBook,rooms:RoomProgressItem[],catalog:WorkVolume[],floors:FloorPlan[]=[]){
 const floorNames=new Map(floors.map(f=>[f.id,f.floorName]));
 const rows=roomQuantityExcelRows(rooms,catalog).map(row=>({...row,'Tầng':floorNames.get(String(row.__floorId))||row['Tầng']}));
 const ws=XLSX.utils.json_to_sheet(rows,{header:HEADERS});
 const qtyCol=HEADERS.indexOf('Khối lượng'),rawCol=HEADERS.indexOf('Công thức HNL');
 rows.forEach((row,i)=>{
   const raw=String(row['Công thức HNL']||'');
   const formula=arithmetic(raw,typeof row['Khối lượng']==='number'?row['Khối lượng']:undefined);
   if(formula)ws[XLSX.utils.encode_cell({r:i+1,c:qtyCol})]={t:'n',v:row['Khối lượng'],f:formula};
   // Always keep the HNL expression as text, never executable Excel formula.
   if(raw)ws[XLSX.utils.encode_cell({r:i+1,c:rawCol})]={t:'s',v:raw};
 });
 ws['!cols']=[{wch:24,hidden:true},{wch:24,hidden:true},{wch:24,hidden:true},{wch:24,hidden:true},{wch:16},{wch:22},{wch:30},{wch:28},{wch:16},{wch:16},{wch:30},{wch:44}];
 ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(1,rows.length),c:HEADERS.length-1}})};
 XLSX.utils.book_append_sheet(wb,ws,ROOM_QUANTITY_SHEET);
}
export function readRoomExcelQuantityRows(XLSX:Api,ws:WorkSheet):Data[]{
 const rows=XLSX.utils.sheet_to_json<Data>(ws,{defval:''});
 return rows.map(row=>{
  const formula=readExcelFormulaByHeaders(ws,XLSX.utils,Number(row.__rowNum__),['Khối lượng']);
  if(formula){
   // Reject external references/functions and contradictory HNL text.
   const parsed=evaluateRoomQuantityFormula(formula);
   if(parsed.valid===false)throw Error('Công thức Excel chỉ hỗ trợ số và phép toán; dùng cột Công thức HNL cho S, L, P, KL.');
   row.__excelFormula=formula;
  }
  return row;
 });
}
export function applyRoomExcelQuantityRows(room:RoomProgressItem,before:RoomProgressItem,rows:Data[],floor:FloorPlan|undefined,catalog:WorkVolume[]){
 if(!rows.length)return room;
 const edits:GridQuantityEdit[]=[];
 const seen=new Set<string>();
 for(const row of rows){
   if(String(row.__recordId)!==room.id||String(row.__floorId)!==room.floorId)throw Error('ID phòng/tầng không khớp trong Khoi_Luong_HNL.');
   const stageId=String(row.__subItemId||'').trim();
   const stage=stageId?before.subItems?.find(s=>s.id===stageId):undefined;
   if(stageId&&!stage)throw Error('ID hạng mục con không tồn tại: '+stageId);
   const category=String(row['Hạng mục chính']||'').trim();
   const group=resolveRoomQuantityGroup(before,category,catalog,stage);
   const currentStage=stageId?room.subItems?.find(s=>s.id===stageId):undefined;
   const currentGroup=resolveRoomQuantityGroup(room,category,catalog,currentStage);
   const id=stageId?'sub:'+stageId:'main:'+group.categoryKey;
   if(seen.has(id))throw Error('Trùng dòng khối lượng: '+id);seen.add(id);
   if(String(row.__workCategoryId||'')!==String(group.workCategoryId||'')||currentGroup.categoryKey!==group.categoryKey)throw Error('ID hạng mục không khớp: '+category);
   if(stageId&&(!currentStage||resolveRoomQuantityGroup(before,stage?.category||before.workCategory||'',catalog,stage).categoryKey!==group.categoryKey||resolveRoomQuantityGroup(room,currentStage.category||room.workCategory||'',catalog,currentStage).categoryKey!==group.categoryKey))throw Error('Hạng mục con đã đổi nhóm.');
   const actual=stage?stage.workVolume:group.value;
   const oldRaw=readRoomQuantityRaw(before,group,stage);
   const oldText=typeof oldRaw==='string'?rawText(oldRaw):'';
   let text=rawText(row['Công thức HNL']);
   const excelFormula=rawText(row.__excelFormula);
   if(excelFormula){
     const oldExcel=arithmetic(oldText,actual),same=(a:string,b:string)=>normalizeMathExpression(a)!==null&&normalizeMathExpression(a)===normalizeMathExpression(b);
     if(!text)text=excelFormula;
     else if(!same(text,excelFormula)){
       if(oldExcel&&same(excelFormula,oldExcel)&&text!==oldText){/* explicit HNL edit wins over unchanged Excel cell */}
       else if(oldExcel&&text===oldText&&!same(excelFormula,oldExcel))text=excelFormula;
       else throw Error('Hai công thức đã thay đổi khác nhau; hãy sửa cho thống nhất.');
     }
   }
   const numeric=row['Khối lượng'];
   if(present(numeric)&&!(typeof numeric==='number'&&Number.isFinite(numeric)&&numeric>=0))throw Error('Cột Khối lượng phải là số không âm.');
   const numericChanged=present(numeric)&&numeric!==actual;
   const textChanged=text!==oldText;
   // Cached Excel numbers may be stale only if the user explicitly changed the HNL expression.
   if(text&&!textChanged&&numericChanged)throw Error('Giá trị và công thức HNL không khớp; sửa công thức hoặc xóa công thức để nhập tay.');
   if(!text&&!present(numeric)&&actual!==undefined)throw Error('Không được xóa khối lượng bằng ô trống; nhập 0 nếu cần.');
   const unit=String(row['Đơn vị']||'').trim();
   const oldUnit=stage?(stage.volumeUnit||'Theo chính'):(before.categoryVolumeUnits?.[group.key]||before.categoryVolumeUnits?.[group.category]||(group.primary?before.volumeUnit:'')||group.unit);
   const inherited=(value:string)=>!value.trim()||isInheritedChildUnit(value);
   const unitDirty=Boolean(stage)&&!(inherited(unit)&&inherited(oldUnit))&&!areSameUnit(unit||'Theo chính',oldUnit);
   if(!stage&&!areSameUnit(unit,oldUnit))throw Error('Đơn vị chính lấy từ danh mục; không đổi bằng Excel.');
   if(stage?.childCatalogId&&unitDirty)throw Error('ĐVT hạng mục con đã liên kết danh mục; chỉ đổi trong Khối lượng, không đổi ĐVT gốc bằng Excel.');
   const volumeDirty=Boolean(textChanged||numericChanged);
   if(!volumeDirty&&!unitDirty)continue;
   if(!group.writable||!currentGroup.writable||isRoomQuantityLocked(before,stage))throw Error(group.reason||'Khối lượng đã khóa hoặc đã chốt.');
   if(!text&&!present(numeric)&&volumeDirty)throw Error('Cần nhập khối lượng hợp lệ.');
   edits.push({category,stageId:stageId||undefined,raw:text||numeric,volumeDirty,unitDirty,unit});
 }
 return applyRoomGridQuantities(room,floor,catalog,edits);
}
