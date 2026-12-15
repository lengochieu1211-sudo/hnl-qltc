/** A fence is a destination-server control, never portable backup business data. */
export const ROOM_PROTECTED_FIELDS=['workCategory','workCategoryId','categoryVolumes','categoryVolumeUnits',
  'quantityFormulaSettings','subItems','workVolume','volumeUnit'] as const;

export function destinationRoomPayload<T extends Record<string,any>>(incoming:T,current:Record<string,any>|null|undefined):T {
  const payload={...incoming};
  // New IDs or an unfenced destination cannot acquire a historical source fence.
  delete payload.categoryWriteFenceRevision;
  if(Number(current?.categoryWriteFenceRevision||0)>0)
    (payload as Record<string,any>).categoryWriteFenceRevision=current!.categoryWriteFenceRevision;
  return payload;
}

export function assertOrdinaryFullRoomSaveSafe(incoming:Record<string,any>,current:Record<string,any>|null|undefined):void{
  if(!Number(current?.categoryWriteFenceRevision||0))return;
  if(Number(incoming.updatedAt||0)<=Number(current!.updatedAt||0))return; // Existing UPSERT skips older rows.
  throw Error('Phòng được bảo vệ cần lưu từ màn hình chỉnh sửa có phiên bản gốc; không dùng bản lưu toàn dự án để ghi đè.');
}

export function assertRestoreRoomBase(observed:Record<string,any>,actual:Record<string,any>|null|undefined):void{
  if(!actual||observed.id!==actual.id||observed.revision!==actual.revision||
    observed.updatedAt!==actual.updatedAt||
    String(observed.updatedByDeviceId||'')!==String(actual.updatedByDeviceId||'')||
    observed.categoryWriteFenceRevision!==actual.categoryWriteFenceRevision)
    throw Error('Phòng đã thay đổi từ lúc kiểm tra bản sao lưu. Dừng khôi phục và đối chiếu lại.');
}

export function planFencedBackupRoomRestore(incoming:Record<string,any>,observed:Record<string,any>,
  projectId:string,actor:{uid:string;email:string;deviceId:string;deviceName:string},now:number){
  const fence=observed.categoryWriteFenceRevision;
  if(!projectId||!actor.uid||!actor.email||!incoming.id||String(incoming.id).includes('/')||
    incoming.id!==observed.id||!Number.isSafeInteger(fence)||fence<1||
    !Number.isSafeInteger(observed.revision)||observed.revision<fence||
    !Number.isSafeInteger(observed.updatedAt)||observed.updatedAt<1)
    throw Error('Không xác minh được phòng đích khi khôi phục.');
  const revision=observed.revision+1;
  const updatedAt=Math.max(now,observed.updatedAt+1,Number(incoming.updatedAt||0));
  if(!Number.isSafeInteger(revision)||!Number.isSafeInteger(updatedAt))throw Error('Phiên bản phòng không hợp lệ.');
  const payload:Record<string,any>={...destinationRoomPayload(incoming,observed),
    id:observed.id,deleted:false,deletedAt:null,deletedByUid:null,deletedBy:null,
    revision,updatedAt,updatedByUid:actor.uid,updatedByEmail:actor.email,
    updatedByDeviceId:actor.deviceId,updatedByDeviceName:actor.deviceName};
  // Only the known protected business fields absent from this backup are explicitly removed.
  // Other fields keep the existing authoritative full-save semantics.
  const remove=ROOM_PROTECTED_FIELDS.filter(key=>!Object.prototype.hasOwnProperty.call(incoming,key)||incoming[key]===undefined);
  const id='room-category-write-'+observed.id+'-'+revision;
  const receipt={id,projectId,userUid:actor.uid,userEmail:actor.email,deviceId:actor.deviceId,deviceName:actor.deviceName,
    module:'rooms',recordId:observed.id,action:'UPDATE',description:'HNL_ROOM_WRITE_BASE:'+observed.revision,
    roomWriteKind:'restore',baseUpdatedAt:observed.updatedAt,baseDeviceId:String(observed.updatedByDeviceId||''),
    clientTimestamp:updatedAt,timestamp:updatedAt,createdAt:updatedAt};
  return {payload,remove,receipt};
}
