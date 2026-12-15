import localforage from 'localforage';
import {createEntityId} from './idUtils';
import {makeRecoveryEntry,persistRecovery,clearAcknowledgedRecovery,recoveryPrefix,recoveryKey,matchesRecoveryScope,type RoomRecoveryEntry,type RecoveryScope} from './roomWriteRecoveryPolicy';
export const ROOM_RECOVERY_CHANGED='hnl-room-recovery-changed';
const db=localforage.createInstance({name:'ConstructionAppDB',storeName:'room_write_recovery',driver:localforage.INDEXEDDB});
const adapter={put:(key:string,value:string)=>db.setItem(key,value),read:(key:string)=>db.getItem<string>(key),remove:(key:string)=>db.removeItem(key)};
const changed=()=>{if(typeof window!=='undefined')window.dispatchEvent(new Event(ROOM_RECOVERY_CHANGED));};
export function hasProtectedRoomDiff(diffs:{addedOrModified:Record<string,any[]>}):boolean{
  return (diffs.addedOrModified.rooms||[]).some(row=>Number(row?.categoryWriteFenceRevision||0)>0);
}
export async function preserveRoomWriteRecovery(scope:RecoveryScope,data:unknown):Promise<RoomRecoveryEntry>{
  const entry=makeRecoveryEntry(scope,createEntityId('ROOM-RECOVERY'),Date.now(),data);
  try{
    await db.ready();
    if(db.driver()!==localforage.INDEXEDDB)throw Error('IndexedDB required');
    await persistRecovery(adapter,entry);changed();return entry;
  }catch{changed();throw Error('Không lưu được bản phục hồi trên thiết bị. Chưa gửi Cloud. Kiểm tra dung lượng và thử lại.');}
}
export async function acknowledgeRoomWriteRecovery(entry:RoomRecoveryEntry):Promise<void>{
  try{await clearAcknowledgedRecovery(adapter,entry);}
  catch(error){console.warn('Room recovery cleanup deferred',error);}
  finally{changed();}
}
export async function listRoomWriteRecovery(scope:RecoveryScope):Promise<RoomRecoveryEntry[]>{
  const prefix=recoveryPrefix(scope),rows:RoomRecoveryEntry[]=[];
  await db.iterate<string,void>((raw,key)=>{
    if(!key.startsWith(prefix))return;
    const entry=JSON.parse(raw) as RoomRecoveryEntry;
    if(!matchesRecoveryScope(entry,scope)||recoveryKey(entry)!==key)throw Error('Bản phục hồi không hợp lệ.');
    rows.push(entry);
  });
  return rows.sort((a,b)=>a.createdAt-b.createdAt);
}
