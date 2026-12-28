import { APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,firebaseApp,getCurrentRealFirebaseUser } from './firebaseBase';
import { normalizePushGroups,type PushGroup } from './pushPreferences';
import {deliveryKey,setPushGrant,setPushIdentity} from './pushDeviceGrants';
import {nativePushAvailable,nativePushRequest} from './nativePushBridge';
const gateway=String(import.meta.env?.VITE_HNL_PUSH_GATEWAY_URL||'').trim().replace(/\/$/,'');
const vapid=String(import.meta.env?.VITE_HNL_PUSH_VAPID_KEY||'').trim();
export const pushGatewayConfigured=()=>APP_ENVIRONMENT==='DEV'&&!FIREBASE_EMULATOR_ENABLED && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(gateway);
export const pushTransportConfigured=()=>pushGatewayConfigured() && (nativePushAvailable()||/^[A-Za-z0-9_-]{60,140}$/.test(vapid));
const current=(uid:string)=>{let u=getCurrentRealFirebaseUser();if(!u||u.uid!==uid)throw Error('PUSH_ACCOUNT_CHANGED');return u;};
const endpoint=async(uid:string,body:Record<string,unknown>)=>{
  const token=await current(uid).getIdToken();current(uid);
  const response=await fetch(gateway+'/v1/device/subscription',{method:'PUT',credentials:'omit',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(body)});
  if(!response.ok)throw Error('PUSH_GATEWAY_'+response.status);
  const result=await response.json();current(uid);
  if(!result || result.ok!==true)throw Error('PUSH_UNCONFIRMED');
};
const deviceKey='hnl.push.web.device.v1';
function getDeviceId():string {
  let id=localStorage.getItem(deviceKey);
  if(!id){id=crypto.randomUUID();localStorage.setItem(deviceKey,id);}
  return id;
}
function isWebWrapper(){
  // Android and desktop wrappers need native app-specific registration, not browser FCM.
  return /; wv\)|\bAndroidWebView\b|\bHNL-QLTC\b/i.test(navigator.userAgent) ||
    Boolean((window as any).AndroidStartup || (window as any).chrome?.webview);
}
export async function applyWebPush(uid:string,projectId:string,raw:unknown,stillCurrent:()=>boolean):Promise<'enabled'|'disabled'> {
  const groups=normalizePushGroups(raw);
  current(uid);
  if(nativePushAvailable())return applyNativePush(uid,projectId,groups,stillCurrent);
  if(groups.length>0){
    if(!pushTransportConfigured())throw Error('PUSH_NOT_CONFIGURED');
    if(isWebWrapper())throw Error('PUSH_NATIVE_REQUIRED');
    if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window))throw Error('PUSH_UNSUPPORTED');
    if(Notification.permission!=='granted' && await Notification.requestPermission()!=='granted')throw Error('PUSH_PERMISSION_DENIED');
  }
  if(isWebWrapper())throw Error('PUSH_NATIVE_REQUIRED');
  const deviceId=getDeviceId();
  const key=await deliveryKey(uid,projectId,deviceId);
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  // Reducing settings must locally suppress first (even if endpoint is offline).
  // Preserve new opt-ins only after server acknowledgement.
  await setPushGrant(key,uid,[],stillCurrent);
  if(!pushTransportConfigured())throw Error('PUSH_NOT_CONFIGURED');
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  // Turning OFF does not request OS permission, acquire a token or start a foreground service.
  if(groups.length===0){
    try{await endpoint(uid,{deviceId,projectId,groups:[],platform:'web'});}catch{throw Error('PUSH_LOCAL_OFF_REMOTE_PENDING');}
    return 'disabled';
  }
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  const {isSupported,getMessaging,getToken}=await import('firebase/messaging');
  if(!await isSupported())throw Error('PUSH_UNSUPPORTED');
  const registration=await navigator.serviceWorker.register('/hnl-push/sw.js',{scope:'/hnl-push/'});
  const token=await getToken(getMessaging(firebaseApp),{vapidKey:vapid,serviceWorkerRegistration:registration});
  if(!token||!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  await endpoint(uid,{deviceId,projectId,groups,token,platform:'web'});
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  // The auth observer owns identity. Never restore a prior identity from a delayed save.
  await setPushGrant(key,uid,groups,stillCurrent);
  return 'enabled';
}
export type {PushGroup};

async function applyNativePush(uid:string,projectId:string,groups:PushGroup[],stillCurrent:()=>boolean):Promise<'enabled'|'disabled'>{
  if(!pushGatewayConfigured())throw Error('PUSH_NOT_CONFIGURED');
  const identity=await nativePushRequest({op:'identity',uid});if(identity.status!=='OK'||!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  if(!groups.length){
    const result=await nativePushRequest({op:'revoke',uid,projectId});
    if(result.status!=='OK'||!result.data?.deviceId||!stillCurrent())throw Error('PUSH_NATIVE_REVOKE_PENDING');
    try{await endpoint(uid,{deviceId:result.data.deviceId,projectId,groups:[],platform:'android'});}catch{throw Error('PUSH_LOCAL_OFF_REMOTE_PENDING');}
    return 'disabled';
  }
  const prepared=await nativePushRequest({op:'prepare',uid,projectId,groups});
  if(prepared.status==='PERMISSION_REQUESTED_RETRY')throw Error('PUSH_PERMISSION_REQUESTED_RETRY');
  if(prepared.status!=='TOKEN_READY'||!prepared.data?.token||!prepared.data.deviceId||!prepared.data.nonce||!stillCurrent())throw Error('PUSH_NATIVE_NOT_READY');
  await endpoint(uid,{deviceId:prepared.data.deviceId,projectId,groups,platform:'android',token:prepared.data.token});
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  const ack=await nativePushRequest({op:'ack',uid,projectId,nonce:prepared.data.nonce,serverConfirmed:true});
  if(ack.status!=='ACTIVE'||!stillCurrent())throw Error('PUSH_NATIVE_ACK_FAILED');
  return 'enabled';
}
/** A draft save without a server must not leave a previous local grant alive.
 * Only existing device IDs are used; no token/permission is requested. */
export async function suppressLocalPush(uid:string,projectId:string,stillCurrent:()=>boolean){
  if(APP_ENVIRONMENT!=='DEV'||FIREBASE_EMULATOR_ENABLED)return;
  current(uid);if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  if(nativePushAvailable()){
    const identity=await nativePushRequest({op:'identity',uid});
    if(identity.status!=='OK'||!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
    const result=await nativePushRequest({op:'revoke',uid,projectId});
    if(result.status!=='OK'||!stillCurrent())throw Error('PUSH_NATIVE_REVOKE_PENDING');
    return;
  }
  const id=localStorage.getItem(deviceKey);
  if(!id)return;
  const key=await deliveryKey(uid,projectId,id);
  await setPushGrant(key,uid,[],stillCurrent);
}
export async function synchronizeWebPushIdentity(uid:string){
  if(APP_ENVIRONMENT!=='DEV'||FIREBASE_EMULATOR_ENABLED)return;
  const stillCurrent=()=> (getCurrentRealFirebaseUser()?.uid||'')===uid;
  if(!stillCurrent())return;
  const localUid=pushGatewayConfigured()?uid:'';
  if(typeof indexedDB!=='undefined')await setPushIdentity(localUid,stillCurrent).catch(()=>undefined);
  // Removing gateway configuration clears all local grants, without fetching a token.
  if(stillCurrent()&&nativePushAvailable())await nativePushRequest(!pushGatewayConfigured()?{op:'identity',uid:''}:uid?{op:'identity',uid}:{op:'logout'}).catch(()=>undefined);
}

/** Read-only lookup; real auth and exact DEV origin only. No routing from unchecked data. */
export async function resolvePushEvent(uid:string,eventId:string,signal:AbortSignal):Promise<unknown>{
  if(!pushGatewayConfigured()||location.origin!=='https://hnl-qltc-dev.web.app'||!/^[a-f0-9]{64}$/.test(eventId))throw Error('PUSH_UNAVAILABLE');
  const token=await current(uid).getIdToken(true);current(uid);
  if(signal.aborted)throw Error('PUSH_CANCELLED');
  const response=await fetch(gateway+'/v1/event/resolve',{method:'POST',credentials:'omit',cache:'no-store',signal,
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({eventId})});
  if(!response.ok)throw Error('PUSH_RESOLVE_'+response.status);
  const result=await response.json();current(uid);return result;
}
