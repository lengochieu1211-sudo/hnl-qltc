// Separate database so service worker can deny old account/project pushes even while offline.
import type {PushGroup} from './pushPreferences';
const DB='hnl-push-grants-v1';
function withStore<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('grants');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      try{
        const tx=db.transaction('grants',mode);const op=run(tx.objectStore('grants'));
        tx.oncomplete=()=>{db.close();resolve(op.result);};
        tx.onabort=tx.onerror=()=>{db.close();reject(tx.error);};
      }catch(err){db.close();reject(err);}
    };
  });
}
export const setPushIdentity=(uid:string)=>withStore('readwrite',s=>s.put(uid,'activeUid'));
export const setPushGrant=(deliveryKey:string,uid:string,groups:PushGroup[])=>withStore('readwrite',s=>s.put({uid,groups},deliveryKey));
export async function deliveryKey(uid:string,projectId:string,deviceId:string){
  const bytes=new TextEncoder().encode(JSON.stringify([uid,projectId,deviceId]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
}
