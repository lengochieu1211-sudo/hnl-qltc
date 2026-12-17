import type { PhotoAttachment } from './photoStorage';
import type { CrewRecord, DefectItem, InventoryItem, FloorPlan } from '../types';

export type LibraryMutation = 'delete' | 'restore' | 'purge';
export type LibrarySource = 'crewRecord' | 'defect' | 'inventory' | 'floorPlan';
// UI-only projection: never persisted as a PhotoAttachment.
type LibraryPhoto = Omit<PhotoAttachment, 'entityType'> & { entityType: PhotoAttachment['entityType'] | 'floorPlan' };
export interface LibraryRow {
  key: string;
  photo: LibraryPhoto;
  source: LibrarySource;
  label: string;
  parentNote: string;
  floor: string;
  team: string;
  date: string;
}
export interface LibraryParents {
  crewRecords: readonly CrewRecord[];
  defects: readonly DefectItem[];
  inventory: readonly InventoryItem[];
  floorPlans: readonly FloorPlan[];
}
// Match only the same attachment categories used by the existing source pickers.
export function libraryParentCollection(row:LibraryRow):'crew_records'|'defects'|'inventory'|null {
  if(row.source==='crewRecord' && row.photo.entityType==='crewRecord' && row.photo.category==='crew_progress')return 'crew_records';
  if(row.source==='defect' && row.photo.entityType==='defect' && (row.photo.category==='defect_before'||row.photo.category==='defect_after'))return 'defects';
  if(row.source==='inventory' && row.photo.entityType==='inventory' && row.photo.category==='warehouse_receipt')return 'inventory';
  return null;
}
export function photoTrashRecoverable(photo: Pick<PhotoAttachment,'deleted'|'deletedAt'|'trashDiscardedAt'|'binaryPurgedAt'|'binaryRetainedSharedAt'>):boolean {
  return Boolean(photo.deleted || photo.deletedAt) && !photo.trashDiscardedAt && !photo.binaryPurgedAt && !photo.binaryRetainedSharedAt;
}
// Legacy rows inherit the selected retention, but expiry NEVER implicitly deletes
// existing files: an ADMIN must confirm the overdue targets.
export function photoTrashExpiry(photo: Pick<PhotoAttachment,'deletedAt'|'photoTrashExpiresAt'>, retentionDays:number):number {
  const fixed=Number(photo.photoTrashExpiresAt||0), deleted=Number(photo.deletedAt||0);
  if(Number.isFinite(fixed)&&fixed>0)return fixed;
  return Number.isFinite(deleted)&&deleted>0 ? deleted+([3,7,15,30,60,90].includes(retentionDays)?retentionDays:7)*86400000 : 0;
}
export function canMutateLibraryRow(role:string,row:LibraryRow,operation:LibraryMutation):boolean {
  return Boolean(libraryParentCollection(row)) && (operation!=='delete'
    ? role==='ADMIN' && photoTrashRecoverable(row.photo)
    : (role==='ADMIN'||role==='EDITOR') && !row.photo.deleted && row.photo.deletedAt==null && row.photo.binaryUploadState!=='deleted' && row.photo.binaryUploadState!=='pending');
}
const active = (v: {deletedAt?: number | null}) => v.deletedAt == null && !(v as {deleted?: boolean}).deleted;
export function collectLibraryRows(projectId: string, photos: readonly PhotoAttachment[], parents: LibraryParents, readyFloorPlans: readonly FloorPlan[] = [], deletedOnly=false): LibraryRow[] {
  const crews = new Map(parents.crewRecords.filter(active).map(v => [v.id,v]));
  const defects = new Map(parents.defects.filter(active).map(v => [v.id,v]));
  const inventory = new Map(parents.inventory.filter(active).map(v => [v.id,v]));
  const floors = new Map(parents.floorPlans.filter(active).map(v => [v.id,v.floorName]));
  const seen = new Set<string>();
  const out: LibraryRow[] = [];
  for (const photo of photos) {
    if (!photo.id || photo.projectId !== projectId || (deletedOnly ? !photoTrashRecoverable(photo) : (!active(photo) || photo.binaryUploadState === 'deleted')) || photo.binaryUploadState === 'pending' || seen.has(photo.id)) continue;
    const source = photo.entityType;
    if (source === 'crewRecord' && photo.category === 'crew_progress') {
      const parent = crews.get(photo.entityId); if (!parent) { if(deletedOnly && photo.photoTrashExpiresAt)out.push({key:'photo:'+photo.id,photo,source,label:photo.fileName || 'Ảnh quân số',parentNote:'Bản ghi gốc không còn hiệu lực',floor:floors.get(photo.floorId||'')||'',team:'',date:''}); continue; }
      out.push({key:'photo:'+photo.id,photo,source,label:parent.taskDescription || 'Báo quân số',parentNote:parent.notes || '',floor:floors.get(photo.floorId || parent.floorId || '') || parent.floorName || '',team:parent.teamName || '',date:parent.date || ''});
    } else if (source === 'defect' && (photo.category === 'defect_before' || photo.category === 'defect_after')) {
      const parent = defects.get(photo.entityId); if (!parent) { if(deletedOnly && photo.photoTrashExpiresAt)out.push({key:'photo:'+photo.id,photo,source,label:photo.fileName || 'Ảnh Defect',parentNote:'Bản ghi gốc không còn hiệu lực',floor:floors.get(photo.floorId||'')||'',team:'',date:''}); continue; }
      out.push({key:'photo:'+photo.id,photo,source,label:(photo.category === 'defect_before' ? 'Trước khi sửa: ' : 'Sau khi sửa: ') + (parent.description || 'Defect'),parentNote:parent.description || '',floor:floors.get(photo.floorId || parent.floorId || '') || '',team:parent.assignedTo || '',date:parent.createdAt || ''});
    } else if (source === 'inventory' && photo.category === 'warehouse_receipt') {
      const parent = inventory.get(photo.entityId); if (!parent) { if(deletedOnly && photo.photoTrashExpiresAt)out.push({key:'photo:'+photo.id,photo,source,label:photo.fileName || 'Ảnh kho',parentNote:'Bản ghi gốc không còn hiệu lực',floor:floors.get(photo.floorId||'')||'',team:'',date:''}); continue; }
      out.push({key:'photo:'+photo.id,photo,source,label:(parent.type === 'in' ? 'Nhập kho: ' : 'Xuất kho: ') + parent.materialName,parentNote:parent.notes || '',floor:floors.get(photo.floorId || parent.sourceFloorId || '') || '',team:'',date:parent.date || ''});
    } else continue;
    seen.add(photo.id);
  }
  const listedFloors = new Set<string>();
  for (const plan of deletedOnly ? [] : readyFloorPlans) {
    if (!plan.id || !active(plan) || !floors.has(plan.id) || listedFloors.has(plan.id)) continue;
    listedFloors.add(plan.id);
    const photo: LibraryPhoto = {id:plan.id,projectId,entityType:'floorPlan',entityId:plan.id,fileName:plan.floorName || plan.id,mimeType:plan.imageMimeType || '',fileSize:plan.imageFileSize,createdAt:Number(plan.createdAt || Date.parse(plan.uploadedAt) || 0),updatedAt:Number(plan.updatedAt || 0),revision:plan.revision};
    out.push({key:'floor:'+plan.id,photo,source:'floorPlan',label:plan.floorName || 'Mặt bằng',parentNote:'',floor:plan.floorName || '',team:'',date:plan.uploadedAt || ''});
  }
  return out.sort((a,b) => (Number(b.photo.takenAt || b.photo.createdAt) || 0) - (Number(a.photo.takenAt || a.photo.createdAt) || 0) || a.key.localeCompare(b.key));
}
export const librarySourceLabel: Record<LibrarySource,string> = {crewRecord:'Quân số',defect:'Defect',inventory:'Kho vật tư',floorPlan:'Mặt bằng'};
export function libraryFilterValues(rows: readonly LibraryRow[], field: 'floor' | 'team'): string[] {
  const collator = new Intl.Collator('vi',{numeric:true,sensitivity:'base'});
  return Array.from(new Set(rows.map(r=>r[field]).filter(Boolean))).sort((a,b)=>collator.compare(a,b)||a.localeCompare(b,'vi'));
}
export function searchLibraryRows(rows: readonly LibraryRow[], source: string | readonly string[], query: string, floor: string | readonly string[] = '', team: string | readonly string[] = ''): LibraryRow[] {
  const q = query.trim().normalize('NFC').toLocaleLowerCase('vi-VN');
  const matches=(value:string, choices:string|readonly string[], all:string)=>typeof choices==='string'?(choices===all||choices===value):(choices.length===0||choices.includes(value));
  return rows.filter(r => matches(r.source,source,'all') && matches(r.floor,floor,'') && matches(r.team,team,'') &&
    (!q || [r.label,r.parentNote,r.photo.caption,r.photo.fileName,r.photo.id,r.photo.entityId,r.floor,r.team,r.date].some(v=>String(v || '').normalize('NFC').toLocaleLowerCase('vi-VN').includes(q))));
}
export function safeLibraryFileName(name: string): string {
  return String(name || 'anh').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/^\.+|[. ]+$/g,'').slice(0,100) || 'anh';
}
export function imageFileExtension(mime: string): string {
  return mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : mime === 'image/bmp' ? 'bmp' : mime === 'image/avif' ? 'avif' : mime === 'image/heic' ? 'heic' : mime === 'image/jpeg' ? 'jpg' : 'bin';
}
export const LIBRARY_BATCH_LIMIT = 30;
export const LIBRARY_BYTES_LIMIT = 100 * 1024 * 1024;
const crcTable = Array.from({length:256},(_,n)=>{let c=n;for(let j=0;j<8;j++) c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes: Uint8Array): number { let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0; }
/** ZIP STORE, bounded; binary files remain unchanged. UTF-8 file names, no paths from user input. */
export async function makePhotoLibraryZip(items: readonly {name:string;blob:Blob}[]): Promise<Blob> {
  if (!items.length || items.length > LIBRARY_BATCH_LIMIT+1 || items.reduce((sum,i)=>sum+i.blob.size,0)>LIBRARY_BYTES_LIMIT) throw Error('Vượt giới hạn tải ZIP.');
  const chunks: BlobPart[] = [], central: BlobPart[] = []; let offset=0,centralSize=0;
  const seen = new Set<string>();
  for(const item of items){
    const name=safeLibraryFileName(item.name);
    if(seen.has(name)) throw Error('Tên file trùng trong ZIP.');seen.add(name);
    const n=new TextEncoder().encode(name), b=new Uint8Array(await item.blob.arrayBuffer()), crc=crc32(b);
    const local=new Uint8Array(30+n.length);const l=new DataView(local.buffer);
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,b.length,true);l.setUint32(22,b.length,true);l.setUint16(26,n.length,true);local.set(n,30);
    const cd=new Uint8Array(46+n.length);const c=new DataView(cd.buffer);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,b.length,true);c.setUint32(24,b.length,true);c.setUint16(28,n.length,true);c.setUint32(42,offset,true);cd.set(n,46);
    chunks.push(local.buffer,item.blob);central.push(cd.buffer);offset+=local.length+b.length;centralSize+=cd.length;
  }
  const end=new Uint8Array(22);const e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,items.length,true);e.setUint16(10,items.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return new Blob([...chunks,...central,end.buffer],{type:'application/zip'});
}
export function libraryCsv(rows: readonly {row:LibraryRow;name:string}[]): Blob {
  const escape = (v: unknown) => {let s=String(v??'');if(/^[\s\uFEFF]*[=+@-]/.test(s)) s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const data = [['Tệp ảnh','Nguồn','ID bản ghi','Nội dung','Ghi chú ảnh','Ghi chú bản ghi','Tầng','Đội','Ngày'],...rows.map(({row:r,name})=>[name,librarySourceLabel[r.source],r.photo.entityId,r.label,r.photo.caption,r.parentNote,r.floor,r.team,r.date])];
  return new Blob(['\ufeff'+data.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
}

export type LibraryPageSize = 30 | 50 | 100 | 'all';
export type LibraryViewMode = 'extra-large' | 'large' | 'medium' | 'small' | 'list' | 'details';
export const libraryViewLabels: Record<LibraryViewMode,string> = {'extra-large':'Biểu tượng rất lớn',large:'Biểu tượng lớn',medium:'Biểu tượng vừa',small:'Biểu tượng nhỏ',list:'Danh sách',details:'Chi tiết'};
export function libraryPage<T>(rows: readonly T[], requested: number, size: LibraryPageSize) {
  const count = size === 'all' ? 1 : Math.max(1, Math.ceil(rows.length / size));
  const page = Math.max(1, Math.min(count, Math.floor(requested) || 1));
  const start = size === 'all' ? 0 : (page - 1) * size;
  const end = size === 'all' ? rows.length : Math.min(rows.length, start + size);
  return {page,count,start,end,visible:rows.slice(start,end)};
}
/** Keep selection within the current filter, but not just the current page. */
export function librarySelectionInFilter(ids: readonly string[], filtered: readonly LibraryRow[]): string[] {
  const keys = new Set(filtered.map(r=>r.key));
  return [...new Set(ids)].filter(id=>keys.has(id)).slice(0,LIBRARY_BATCH_LIMIT);
}
export function libraryFileName(row: LibraryRow): string {
  return row.photo.fileName?.trim() || row.label || row.photo.id;
}
export function formatLibraryBytes(bytes: number | undefined): string {
  if(typeof bytes!=='number'||!Number.isFinite(bytes)||bytes<=0)return '—';
  return bytes>=1048576?(bytes/1048576).toFixed(2)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';
}
export function libraryRowDate(row: LibraryRow): string | number {
  return row.date?.trim() || Number(row.photo.takenAt||row.photo.createdAt)||0;
}
export type LibrarySort = 'date' | 'name' | 'source' | 'floor' | 'size';
export function sortLibraryRows(rows: readonly LibraryRow[], key: LibrarySort, descending: boolean): LibraryRow[] {
  const collator = new Intl.Collator('vi',{numeric:true,sensitivity:'base'});
  return [...rows].sort((a,b)=>{
    const dateValue=(r:LibraryRow)=>{
      if(r.photo.deleted||r.photo.deletedAt)return Number(r.photo.deletedAt)||0;
      const raw=libraryRowDate(r);
      if(typeof raw==='number')return raw;
      // Legacy Vietnamese dates must not be interpreted as US month/day.
      const civil=/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/.exec(raw);
      if(civil){
        const [day,month,year]=civil.slice(1).map(Number);
        const ms=Date.UTC(year,month-1,day),d=new Date(ms);
        if(d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day)return ms;
      }
      return Date.parse(raw)||Number(r.photo.takenAt||r.photo.createdAt)||0;
    };
    const n = key==='date' ? dateValue(a)-dateValue(b)
      : key==='size' ? (Number(a.photo.fileSize)||0)-(Number(b.photo.fileSize)||0)
      : collator.compare(key==='name'?libraryFileName(a):key==='source'?librarySourceLabel[a.source]:a.floor,key==='name'?libraryFileName(b):key==='source'?librarySourceLabel[b.source]:b.floor);
    return (descending?-n:n)||a.key.localeCompare(b.key);
  });
}
