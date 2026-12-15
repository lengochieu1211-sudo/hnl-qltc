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
export function selectIsolatedFencedRoom(diffs:{addedOrModified:Record<string,any[]>;deletedIds:Record<string,any[]>},touchMetadata:boolean):any|null{
  const rooms=(diffs.addedOrModified.rooms||[]).filter(r=>Number(r?.categoryWriteFenceRevision||0)>0);
  if(!rooms.length)return null;
  const added=Object.values(diffs.addedOrModified).reduce((sum,rows)=>sum+rows.length,0);
  const deleted=Object.values(diffs.deletedIds).reduce((sum,rows)=>sum+rows.length,0);
  if(rooms.length!==1||added!==1||deleted||touchMetadata)throw Error('Phòng được bảo vệ: chưa hỗ trợ lưu chung với dữ liệu liên kết. Không gửi một phần thay đổi.');
  return rooms[0];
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
