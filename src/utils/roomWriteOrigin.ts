/** Candidate-only room write lineage. No storage, schema or user secret in this tracker.
 * Object identity is used so a realtime baseline advance cannot authorize an old edit.
 * Missing provenance fails closed for fenced rooms. */
type RoomVersion={id:string;revision:number;updatedAt:number;deviceId:string;categoryId:string;categoryTitle:string;fence:number};
type Lineage={before:RoomVersion|null;parent?:Lineage;submitted?:RoomVersion};
const origins=new WeakMap<object,Lineage>();
const version=(row:any):RoomVersion|null=>{
  if(!row||typeof row.id!=='string'||!row.id||!Number.isSafeInteger(row.revision)||row.revision<1||
    !Number.isSafeInteger(row.updatedAt)||row.updatedAt<1)return null;
  return {id:row.id,revision:row.revision,updatedAt:row.updatedAt,deviceId:String(row.updatedByDeviceId||''),
    categoryId:String(row.workCategoryId||''),categoryTitle:String(row.workCategory||''),fence:Number(row.categoryWriteFenceRevision||0)};
};
export function captureRoomWriteOrigin<T extends object>(previous:any,next:T):T{
  const row=next as any;
  if(!previous||previous.id!==row.id||!Number.isSafeInteger(previous.categoryWriteFenceRevision)||previous.categoryWriteFenceRevision<1)return next;
  // An older undo snapshot may omit the marker. It may not erase it.
  row.categoryWriteFenceRevision=previous.categoryWriteFenceRevision;
  row.updatedAt=Math.max(Number(row.updatedAt||0),Number(previous.updatedAt||0)+1);
  origins.set(next,{before:version(previous),parent:origins.get(previous)});
  return next;
}
export function carryRoomWriteOrigin(source:object,copy:object):void{
  const node=origins.get(source);
  if(node)origins.set(copy,node);
}
export function observedRoomWriteBase(item:object):RoomVersion|null{
  let node=origins.get(item);
  if(!node)return null;
  // Local coalescing can traverse only actual mutation ancestors, not a newer
  // lastSyncedPresentRef or a server read performed when sending the write.
  while(node.parent){
    if(node.parent.submitted)return node.parent.submitted;
    node=node.parent;
  }
  return node.before;
}
export function markRoomWriteSubmitted(item:object,payload:object):void{
  const node=origins.get(item);
  const v=version(payload);
  if(node&&v)node.submitted=v;
}
export type ProtectedRoomGroupEntry={collection:string;id:string;item:any;deleted:boolean;protectedRoom:boolean};
export function selectProtectedRoomWriteGroup(diffs:{addedOrModified:Record<string,any[]>;deletedIds:Record<string,any[]>},touchMetadata:boolean):ProtectedRoomGroupEntry[]|null{
  const rooms=(diffs.addedOrModified.rooms||[]).filter(r=>Number(r?.categoryWriteFenceRevision||0)>0);
  if(!rooms.length)return null;
  const entries:ProtectedRoomGroupEntry[]=[];
  for(const [collection,rows] of Object.entries(diffs.addedOrModified)){
    for(const item of rows)entries.push({collection,id:String(item?.id||''),item,deleted:false,protectedRoom:collection==='rooms'&&Number(item?.categoryWriteFenceRevision||0)>0});
  }
  for(const [collection,rows] of Object.entries(diffs.deletedIds)){
    for(const item of rows)entries.push({collection,id:typeof item==='string'?item:String(item?.id||''),item,deleted:true,protectedRoom:false});
  }
  // Bounded candidate: two protected rooms and at most four business records.
  // Financial/structural groups remain excluded. Never silently split a
  // coupled room + linked mutation or change a second room after partial success.
  const allowed=new Set(['rooms','inventory','defects','checklist']);
  if(rooms.length>2||entries.length>4||touchMetadata||
    entries.some(e=>!allowed.has(e.collection)||!e.id||e.id.includes('/'))||
    new Set(entries.map(e=>e.collection+'/'+e.id)).size!==entries.length)
    throw Error('Nhóm phòng được bảo vệ vượt phạm vi lưu nguyên tử đã kiểm chứng. Chưa gửi thay đổi.');
  return entries;
}
export function assertProtectedRoomDraftCurrent(opened:any,latest:any):void{
  if(!opened?.categoryWriteFenceRevision&&!latest?.categoryWriteFenceRevision)return;
  if(!opened||!latest||opened.id!==latest.id||latest.deletedAt!=null||
    opened.categoryWriteFenceRevision!==latest.categoryWriteFenceRevision||
    opened.revision!==latest.revision||opened.updatedAt!==latest.updatedAt||
    String(opened.updatedByDeviceId||'')!==String(latest.updatedByDeviceId||''))
    throw Error('Phòng đã thay đổi trên thiết bị khác. Mở lại trước khi lưu.');
}
export function buildProtectedRoomReceipt(item:object,payload:object,projectId:string,actor:{uid:string;email:string;deviceId:string;deviceName:string}){
  const base=observedRoomWriteBase(item),next=version(payload);
  if(!base||!next||base.id!==next.id||base.fence<1||base.fence!==next.fence||
    next.revision<=base.revision||next.updatedAt<base.updatedAt||base.categoryId!==next.categoryId||
    base.categoryTitle!==next.categoryTitle||!actor.uid||!projectId)
    throw Error('Không xác minh được phiên bản gốc của phòng. Chưa lưu; tải lại dữ liệu Cloud.');
  const id='room-category-write-'+next.id+'-'+next.revision;
  return {id,projectId,userUid:actor.uid,userEmail:actor.email,deviceId:actor.deviceId,deviceName:actor.deviceName,
    module:'rooms',recordId:next.id,action:'UPDATE',description:'HNL_ROOM_WRITE_BASE:'+base.revision,
    roomWriteKind:'ordinary',baseUpdatedAt:base.updatedAt,baseDeviceId:base.deviceId,
    clientTimestamp:next.updatedAt,timestamp:next.updatedAt,createdAt:next.updatedAt};
}
