import { APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,getCurrentRealFirebaseUser } from './firebaseBase';
import {pushTransportConfigured} from './webPushTransport';
const gateway=String(import.meta.env.VITE_HNL_PUSH_GATEWAY_URL||'').trim().replace(/\/$/,'');
const allowed=new Set(['crew_records','inventory','floor_plans','rooms','defects','checklist']);
/** Invoke only after an authoritative business write (not a cache snapshot). Worker
 * verifies current server record revision+actor+membership, independently of this client.
 * DEV flag remains off until endpoint and end-to-end delivery are tested. */
export async function submitConfirmedBusinessEvent(actorUid:string,event:{projectId:string,collection:string,recordId:string,revision:number}){
  if(APP_ENVIRONMENT!=='DEV'||FIREBASE_EMULATOR_ENABLED||!pushTransportConfigured()||import.meta.env.VITE_HNL_PUSH_ENABLE_EVENT_OUTBOX!=='true')return false;
  if(!allowed.has(event.collection)||!Number.isSafeInteger(event.revision)||event.revision<1)return false;
  const user=getCurrentRealFirebaseUser();if(!user||user.uid!==actorUid)return false;
  const token=await user.getIdToken();
  if(getCurrentRealFirebaseUser()?.uid!==actorUid)return false;
  const res=await fetch(gateway+'/v1/business-event',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(event)});
  const data=await res.json().catch(()=>null);
  return res.ok&&data?.ok===true;
}
