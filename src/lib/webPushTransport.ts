import { APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,firebaseApp,getCurrentRealFirebaseUser } from './firebaseBase';
import { normalizePushGroups,type PushGroup } from './pushPreferences';
import {deliveryKey,setPushGrant,setPushIdentity} from './pushDeviceGrants';
const gateway=String(import.meta.env.VITE_HNL_PUSH_GATEWAY_URL||'').trim().replace(/\/$/,'');
const vapid=String(import.meta.env.VITE_HNL_PUSH_VAPID_KEY||'').trim();
export const pushTransportConfigured=()=>APP_ENVIRONMENT==='DEV'&&!FIREBASE_EMULATOR_ENABLED &&
  /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(gateway) && /^[A-Za-z0-9_-]{60,140}$/.test(vapid);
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
  await setPushGrant(key,uid,[]);
  if(!pushTransportConfigured())throw Error('PUSH_NOT_CONFIGURED');
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  // Turning OFF does not request OS permission, acquire a token or start a foreground service.
  if(groups.length===0){
    await endpoint(uid,{deviceId,projectId,groups:[],platform:'web'});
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
  await setPushIdentity(uid);
  if(!stillCurrent())throw Error('PUSH_ACCOUNT_CHANGED');
  await setPushGrant(key,uid,groups);
  return 'enabled';
}
export type {PushGroup};

export function synchronizeWebPushIdentity(uid:string){return APP_ENVIRONMENT==='DEV' && !FIREBASE_EMULATOR_ENABLED && typeof indexedDB!=='undefined' ? setPushIdentity(uid).catch(()=>undefined):Promise.resolve();}
