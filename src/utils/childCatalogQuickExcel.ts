// Explicit editable catalog template, deliberately different from read-only reports.
// The workbook is a draft; it cannot grant authority or write to Firestore.
import * as XLSX from 'xlsx';
import type { QuickGridRow } from '../components/QuickEditGridModal';
import type { RateExpressionPreset } from './childRateExpression';
export const CHILD_CATALOG_EDIT_SHEET='Hạng mục con - Chỉnh sửa';
const META='HNL_CATALOG_QUICK_V1';
const MAX_ROWS=10000;
const fields=['name','unit','price','weight'] as const;
type Field=typeof fields[number];
export type CatalogWorkbookRow={row:QuickGridRow;parentId:string;revisionToken:string};
const headers=['__schema','__projectId','__preset','__parentId','__rowKey','__revision','Hạng mục chính','Hạng mục con','ĐVT','Đơn giá hiện hành (VNĐ)','Tỷ trọng (%)','Nguồn'];
const val=(value:unknown)=>String(value??'');
const editable=(row:QuickGridRow,key:Field)=>key==='weight'?row.__weightWritable===true:key==='price'?row.__priceWritable===true:row.__catalogWritable===true;
export async function catalogWorkbookRevision(value:unknown):Promise<string>{
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
function validateRows(rows:readonly CatalogWorkbookRow[]){
 if(!rows.length||rows.length>MAX_ROWS||new Set(rows.map(x=>x.row.__rowKey)).size!==rows.length||
 rows.some(x=>!x.parentId||!x.row.__rowKey||!/^[a-f0-9]{64}$/.test(x.revisionToken)))throw Error('Danh mục rỗng hoặc không đủ định danh để trao đổi Excel.');
}
export function buildChildCatalogQuickWorkbook(projectId:string,preset:RateExpressionPreset,rows:readonly CatalogWorkbookRow[]):XLSX.WorkBook{
 validateRows(rows);
 const matrix=[headers,...rows.map(({row,parentId,revisionToken})=>[META,projectId,preset,parentId,row.__rowKey,revisionToken,val(row.parent),...fields.map(f=>val(row[f])),val(row.source)])];
 const ws=XLSX.utils.aoa_to_sheet(matrix);
 ws['!cols']=[...Array.from({length:6},()=>({hidden:true})),{wch:36},{wch:32},{wch:12},{wch:24},{wch:16},{wch:34}];
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,CHILD_CATALOG_EDIT_SHEET);
 return wb;
}
function readCell(cell:XLSX.CellObject|undefined,key:Field,preset:RateExpressionPreset):string{
 if(!cell)return '';
 if(cell.f){
  if(key!=='price'||!/^[-+*/().0-9 ]{1,150}$/.test(cell.f))throw Error('Chỉ cho phép công thức số học đơn giá, không tham chiếu ô.');
  return '='+ (preset==='dot_comma'?cell.f.replace(/\./g,','):cell.f);
 }
 if(cell.t==='e'||cell.t==='b'||cell.t==='d'||typeof cell.v==='object')throw Error('Kiểu dữ liệu ô không hợp lệ.');
 if(cell.t==='n'){
  let n=Number(cell.v);
  if(!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER||key==='name'||key==='unit')throw Error('Ô số không hợp lệ.');
  // Excel stores a formatted 40% as numeric 0.4. Only explicit, conventional
  // percent formats qualify; an ordinary 0.4 remains 0.4 percentage points.
  if(key==='weight'&&typeof cell.z==='string'&&cell.z.includes('%')){
   if(!/^0(?:[.]0{1,2})?%$/.test(cell.z))throw Error('Định dạng phần trăm không hợp lệ.');
   const bp=Math.round(n*10000);
   if(Math.abs(n*10000-bp)>1e-7)throw Error('Tỷ trọng tối đa hai chữ số lẻ.');
   n=bp/100;
  }
  if(key==='price'&&typeof cell.z==='string'&&cell.z.includes('%'))throw Error('Đơn giá không dùng định dạng phần trăm.');
  const s=String(n);
  if(/e/i.test(s))throw Error('Không dùng dạng số mũ.');
  return preset==='dot_comma'?s.replace('.',','):s;
 }
 return val(cell.v);
}
export function readChildCatalogQuickWorkbook(wb:XLSX.WorkBook,projectId:string,preset:RateExpressionPreset,current:readonly CatalogWorkbookRow[]){
 validateRows(current);
 // Only the dedicated template is accepted; no report or arbitrary workbook.
 if(wb.SheetNames.length!==1||wb.SheetNames[0]!==CHILD_CATALOG_EDIT_SHEET)throw Error('Chọn đúng mẫu Excel xuất từ Bảng chỉnh nhanh Hạng mục con.');
 const ws=wb.Sheets[CHILD_CATALOG_EDIT_SHEET];
 const range=XLSX.utils.decode_range(ws['!fullref']||ws['!ref']||'A1');
 if(range.s.r!==0||range.s.c!==0||range.e.c!==headers.length-1||range.e.r>MAX_ROWS||range.e.r!==current.length)throw Error('Mẫu Excel sai số cột/dòng. Không được thêm hoặc xóa dòng.');
 const cell=(r:number,c:number)=>ws[XLSX.utils.encode_cell({r,c})];
 const exact=(r:number,c:number)=>{const x=cell(r,c);if(x?.f||x?.t==='e')throw Error('Cột định danh không được chứa công thức.');return val(x?.v);};
 if(headers.some((header,c)=>exact(0,c)!==header))throw Error('Tên cột mẫu đã thay đổi.');
 const indexed=new Map(current.map(x=>[x.row.__rowKey,x])),seen=new Set<string>();
 const edited=new Map<string,QuickGridRow>(),dirty=new Set<string>();
 const review:string[]=[];
 for(let r=1;r<=range.e.r;r++){
  const id=exact(r,4),source=indexed.get(id);
  if(!source||seen.has(id)||exact(r,0)!==META||exact(r,1)!==projectId||exact(r,2)!==preset||exact(r,3)!==source.parentId||exact(r,5)!==source.revisionToken||
    exact(r,6)!==val(source.row.parent)||exact(r,11)!==val(source.row.source))throw Error('Dự án, định danh hoặc phiên bản dữ liệu đã đổi. Xuất mẫu mới.');
  seen.add(id);
  const row={...source.row};
  for(const [i,key] of fields.entries()){
   const next=readCell(cell(r,i+7),key,preset);
   if(next===val(row[key]))continue;
   if(!editable(row,key))throw Error('Mẫu có thay đổi tại ô chỉ đọc: '+headers[i+7]);
   if(next.length>200||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(next))throw Error('Giá trị ô quá dài hoặc không hợp lệ.');
   row[key]=next;dirty.add(id+'::'+key);review.push(val(source.row.name)+' · '+headers[i+7]+': '+(val(source.row[key])||'—')+' → '+(next||'—'));
  }
  edited.set(id,row);
 }
 return {rows:current.map(x=>edited.get(x.row.__rowKey)!),dirty,review};
}
