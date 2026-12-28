import {doc,serverTimestamp,type Firestore,type Transaction,type WriteBatch} from 'firebase/firestore';
import {planAtomicPushReceipts,runReceiptFallback,type PushMutationIntent} from './pushReceiptPlan.ts';
export function isAtomicPushOutboxEnabled(db:Firestore):boolean {
  const env=import.meta.env;
  return Boolean(env?.VITE_APP_ENV==='DEV'&&env?.VITE_HNL_PUSH_ENABLE_ATOMIC_OUTBOX==='true'&&db.app.options.projectId==='hnl-qltc-dev');
}
export function isOfflineCreatePushOutboxEnabled(db:Firestore):boolean {
  return isAtomicPushOutboxEnabled(db)&&import.meta.env?.VITE_HNL_PUSH_ENABLE_OFFLINE_CREATE_OUTBOX==='true';
}
// Default OFF; no change to any existing business write unless separately enabled
// after exact DEV Rules certification. Not the old raw HTTP event flag.
export function appendAtomicPushReceipts(
  db:Firestore,tx:Transaction|WriteBatch,projectId:string,collectionName:string,actorUid:string,
  intent:PushMutationIntent|undefined,before:unknown,after:unknown
):number {
  if(!isAtomicPushOutboxEnabled(db)||!intent||!projectId)return 0;
  const planned=planAtomicPushReceipts({firebaseProject:db.app.options.projectId,collectionName,actorUid,intent,before,after});
  for(const {eventId,...data} of planned){
    const ref=doc(db,'projects',projectId,'push_events',eventId),payload={...data,createdAt:serverTimestamp()};
    // Firebase generic overloads of Transaction.set and WriteBatch.set differ in their
    // return types; narrow explicitly rather than casting or disabling type checks.
    if('get' in tx)tx.set(ref,payload);else tx.set(ref,payload);
  }
  return planned.length;
}

/** Receipt errors must not turn an otherwise authorized business operation into
 * a lost write. Only a definitive Firestore permission denial is eligible for
 * the unchanged business-only transaction; unknown commit results never retry. */
export async function runWithOptionalPush<T>(db:Firestore,intent:PushMutationIntent|undefined,stillCurrent:()=>boolean,run:(allowedIntent:PushMutationIntent|undefined)=>Promise<T>):Promise<T>{
  return runReceiptFallback(isAtomicPushOutboxEnabled(db),intent,stillCurrent,run);
}
