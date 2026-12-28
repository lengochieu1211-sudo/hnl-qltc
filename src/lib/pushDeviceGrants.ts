// Separate database so service worker can deny old account/project pushes even while offline.
import type {PushGroup} from './pushPreferences';
const DB='hnl-push-grants-v1';
/** All identity changes and grant checks share one readwrite transaction. No stale
 * account may recreate grants after logout; switching back requires a new opt-in. */
function mutateGrants(run:(store:IDBObjectStore,abort:(err:Error)=>void)=>void):Promise<void>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('grants');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;let failure:Error|undefined;
      try{
        const tx=db.transaction('grants','readwrite');
        const abort=(err:Error)=>{failure=err;tx.abort();};
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=tx.onerror=()=>{db.close();reject(failure||tx.error||Error('PUSH_LOCAL_STORAGE'));};
        run(tx.objectStore('grants'),abort);
      }catch(err){db.close();reject(err);}
    };
  });
}
export const setPushIdentity=(uid:string,stillCurrent:()=>boolean=()=>true)=>mutateGrants((s,abort)=>{
  const prior=s.get('activeUid');
  prior.onsuccess=()=>{
    if(!stillCurrent())return abort(Error('PUSH_ACCOUNT_CHANGED'));
    if(!uid||prior.result!==uid){s.clear();s.put(uid,'activeUid');}
  };
});
export const setPushGrant=(deliveryKey:string,uid:string,groups:PushGroup[],stillCurrent:()=>boolean=()=>true)=>mutateGrants((s,abort)=>{
  const prior=s.get('activeUid');
  prior.onsuccess=()=>{
    if(!stillCurrent())return abort(Error('PUSH_ACCOUNT_CHANGED'));
    // Reducing settings is safe even when the prior identity has already been cleared.
    if(!groups.length){s.delete(deliveryKey);return;}
    if(!uid||prior.result!==uid)return abort(Error('PUSH_ACCOUNT_CHANGED'));
    s.put({uid,groups},deliveryKey);
  };
});
export async function deliveryKey(uid:string,projectId:string,deviceId:string){
  const bytes=new TextEncoder().encode(JSON.stringify([uid,projectId,deviceId]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
}
