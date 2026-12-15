export type RecoveryScope={projectId:string;uid:string};
export type RoomRecoveryEntry=RecoveryScope & {id:string;createdAt:number;format:'HNL_ROOM_RECOVERY_V1';payload:string};
export type RecoveryStore={put:(key:string,value:string)=>Promise<unknown>;read:(key:string)=>Promise<string|null>;remove:(key:string)=>Promise<unknown>};
export function recoveryPrefix(scope:RecoveryScope):string{
  if(!scope.projectId||!scope.uid)throw Error('Chưa xác minh người dùng/dự án.');
  return 'room-recovery:'+encodeURIComponent(scope.projectId)+':'+encodeURIComponent(scope.uid)+':';
}
export function recoveryKey(entry:RoomRecoveryEntry):string{
  if(!entry.id)throw Error('Thiếu mã phục hồi.');
  return recoveryPrefix(entry)+encodeURIComponent(entry.id);
}
export function makeRecoveryEntry(scope:RecoveryScope,id:string,createdAt:number,data:unknown):RoomRecoveryEntry{
  const payload=JSON.stringify(data);
  if(!payload||!Number.isSafeInteger(createdAt)||createdAt<=0)throw Error('Không thể tạo bản phục hồi.');
  const entry:RoomRecoveryEntry={...scope,id,createdAt,format:'HNL_ROOM_RECOVERY_V1',payload};
  recoveryKey(entry);return entry;
}
export function matchesRecoveryScope(entry:RoomRecoveryEntry,scope:RecoveryScope):boolean{
  return entry?.format==='HNL_ROOM_RECOVERY_V1'&&entry.projectId===scope.projectId&&entry.uid===scope.uid&&!!entry.id&&typeof entry.payload==='string';
}
export async function persistRecovery(store:RecoveryStore,entry:RoomRecoveryEntry):Promise<void>{
  const key=recoveryKey(entry),raw=JSON.stringify(entry);
  await store.put(key,raw);
  if(await store.read(key)!==raw)throw Error('Không xác minh được bản phục hồi trên thiết bị.');
}
export async function clearAcknowledgedRecovery(store:RecoveryStore,entry:RoomRecoveryEntry):Promise<void>{
  const key=recoveryKey(entry);
  if(await store.read(key)===JSON.stringify(entry))await store.remove(key);
}
