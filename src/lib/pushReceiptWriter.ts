import {doc,serverTimestamp,type Firestore,type Transaction} from 'firebase/firestore';
import {planAtomicPushReceipts,type PushMutationIntent} from './pushReceiptPlan';
// Default OFF; no change to any existing business write unless separately enabled
// after exact DEV Rules certification. Not the old raw HTTP event flag.
export function appendAtomicPushReceipts(
  db:Firestore,tx:Transaction,projectId:string,collectionName:string,actorUid:string,
  intent:PushMutationIntent|undefined,before:unknown,after:unknown
):number {
  const env=import.meta.env;
  if(env?.VITE_APP_ENV!=='DEV'||env?.VITE_HNL_PUSH_ENABLE_ATOMIC_OUTBOX!=='true'||
    db.app.options.projectId!=='hnl-qltc-dev'||!intent||!projectId)return 0;
  const planned=planAtomicPushReceipts({firebaseProject:db.app.options.projectId,collectionName,actorUid,intent,before,after});
  for(const {eventId,...data} of planned)tx.set(doc(db,'projects',projectId,'push_events',eventId),{...data,createdAt:serverTimestamp()});
  return planned.length;
}
