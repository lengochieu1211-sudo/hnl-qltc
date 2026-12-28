// DEV-only push relay. Deploy only with a dedicated D1, explicit DEV project,
// FCM + read-only Firestore service credentials (Worker secrets, never committed).
import { runAtomicOutboxTick } from './atomic-outbox-dispatch.mjs';
const B64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const b64url=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const enc=new TextEncoder();
const groups=['crew','warehouse_in','warehouse_out','acceptance','floorplan','defect','checklist'];
const allowedCollections=['crew_records','inventory','rooms','floor_plans','defects','checklist'];
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,150}$/.test(x)&&x!=='.'&&x!=='..';
const resolveGroups={crew:'crew_records',warehouse_in:'inventory',warehouse_out:'inventory',acceptance:'rooms',floorplan:'floor_plans',defect:'defects',checklist:'checklist'};
export function groupCollectionAllowed(group,collection){return Object.hasOwn(resolveGroups,group)&&(resolveGroups[group]===collection||(group==='floorplan'&&collection==='rooms'));}
const absent=(value)=>!value||Object.hasOwn(value,'nullValue');
export const notArchived=doc=>absent(doc?.fields?.archivedAt)||field(doc,'archivedAt')===0;
const stop=(status)=>{throw Object.assign(Error('PUSH_GATEWAY'),{status});};
let keyCache,tokenCache;
async function verifyUser(header,env) {
  const jwt=String(header||'').replace(/^Bearer /,'');
  if(jwt.length>12000)stop(401);
  const parts=jwt.split('.'); if(parts.length!==3)stop(401);
  let h,p;try{h=JSON.parse(new TextDecoder().decode(B64(parts[0])));p=JSON.parse(new TextDecoder().decode(B64(parts[1])));}catch{stop(401);}
  const now=Date.now()/1000;
  if(h.alg!=='RS256'||!h.kid||p.aud!==env.FIREBASE_DEV_PROJECT_ID||p.iss!=='https://securetoken.google.com/'+env.FIREBASE_DEV_PROJECT_ID||!safeId(p.sub)||typeof p.email!=='string'||p.email_verified!==true||p.firebase?.sign_in_provider!=='google.com'||!Number.isFinite(p.exp)||!Number.isFinite(p.iat)||p.exp<=now||p.iat>now+30)stop(401);
  if(!keyCache||keyCache.until<Date.now()||!keyCache.keys.some(k=>k.kid===h.kid)){
    const res=await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    if(!res.ok)stop(503);keyCache={keys:(await res.json()).keys||[],until:Date.now()+300000};
  }
  const jwk=keyCache.keys.find(k=>k.kid===h.kid);if(!jwk)stop(401);
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,B64(parts[2]),enc.encode(parts[0]+'.'+parts[1])))stop(401);
  return {uid:p.sub,email:p.email.toLowerCase()};
}
async function serviceToken(env) {
  if(tokenCache?.project===env.FIREBASE_DEV_PROJECT_ID && tokenCache.until>Date.now())return tokenCache.value;
  if(!env.GOOGLE_SERVICE_ACCOUNT_EMAIL||!env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)stop(503);
  const now=Math.floor(Date.now()/1000);
  const h=b64url(enc.encode(JSON.stringify({alg:'RS256',typ:'JWT'})));
  const p=b64url(enc.encode(JSON.stringify({iss:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,scope:'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3300})));
  const key=await crypto.subtle.importKey('pkcs8',B64(env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/-----[^-]+-----|\s+/g,'')),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const signature=b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(h+'.'+p))));
  const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:h+'.'+p+'.'+signature})});
  if(!res.ok)stop(503);
  const json=await res.json();if(!json.access_token)stop(503);
  tokenCache={project:env.FIREBASE_DEV_PROJECT_ID,value:json.access_token,until:Date.now()+Math.max(0,Math.min(3000,Number(json.expires_in)-60))*1000};return tokenCache.value;
}
async function readDocument(env,token,path,mask=[]) {
  const base='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(env.FIREBASE_DEV_PROJECT_ID)+'/databases/'+encodeURIComponent(env.FIRESTORE_DATABASE_ID||'(default)')+'/documents/'+path.map(encodeURIComponent).join('/');
  const url=mask.length?base+'?'+new URLSearchParams(mask.map(k=>['mask.fieldPaths',k])).toString():base;
  const r=await fetch(url,{headers:{Authorization:'Bearer '+token}});
  if(r.status===404)return null;if(!r.ok)stop(503);return await r.json();
}
const field=(doc,key)=>{const v=doc?.fields?.[key];if(v?.stringValue!==undefined)return v.stringValue;if(v?.booleanValue!==undefined)return v.booleanValue;if(v?.integerValue!==undefined)return Number(v.integerValue);return undefined;};
async function getRole(env,token,project,user){
  const root=await readDocument(env,token,['projects',project],['deleted','deletedAt','archivedAt','ownerUid','ownerEmail']);if(!root||field(root,'deleted')===true||!absent(root.fields?.deletedAt)||!notArchived(root))return null;
  if(field(root,'ownerUid')===user.uid||String(field(root,'ownerEmail')||'').toLowerCase()===user.email)return 'ADMIN';
  if(env.SUPER_ADMIN_EMAIL && user.email===env.SUPER_ADMIN_EMAIL.toLowerCase())return 'ADMIN';
  const canonical=await readDocument(env,token,['projects',project,'members',user.email],['role','active']);
  const member=canonical??await readDocument(env,token,['projects',project,'members',user.uid],['role','active']);
  if(!member||field(member,'active')===false)return null;
  const role=field(member,'role');
  return ['ADMIN','EDITOR','ENGINEER','VIEWER'].includes(role)?role:null;
}
function verifiedConfig(env){return Boolean(env.PUSH_MODE==='DEV'&&env.FIREBASE_DEV_PROJECT_ID==='hnl-qltc-dev'&&env.DB&&env.ALLOWED_ORIGIN==='https://hnl-qltc-dev.web.app');}
async function subscription(request,env,user,token) {
  const b=await request.json();if(!safeId(b.projectId)||!safeId(b.deviceId)||!Array.isArray(b.groups)||b.groups.some(x=>!groups.includes(x))||!['web','android'].includes(b.platform))stop(400);
  const selected=groups.filter(g=>b.groups.includes(g));
  // Revocation allowed even after project membership is revoked; no other account touched.
  if(!selected.length) {
    await env.DB.prepare('DELETE FROM subscriptions WHERE uid=? AND project_id=? AND device_id=?').bind(user.uid,b.projectId,b.deviceId).run();
    return {ok:true};
  }
  if(!await getRole(env,token,b.projectId,user))stop(403);
  if(typeof b.token!=='string'||b.token.length<20||b.token.length>4096)stop(400);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM subscriptions WHERE token=? AND uid<>?').bind(b.token,user.uid),
    env.DB.prepare('INSERT INTO subscriptions(uid,email,project_id,device_id,token,groups_json,platform,updated_ms) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(uid,project_id,device_id) DO UPDATE SET email=excluded.email,token=excluded.token,groups_json=excluded.groups_json,platform=excluded.platform,updated_ms=excluded.updated_ms').bind(user.uid,user.email,b.projectId,b.deviceId,b.token,JSON.stringify(selected),b.platform,Date.now())
  ]);
  return {ok:true};
}
// Scheduled DEV transport. The only source is the private Rules-proven outbox.
function scheduledIO(env){
  const getToken=()=>serviceToken(env);
  return {
    async query(project,structuredQuery){
      if(!safeId(project))stop(400);
      const r=await fetch('https://firestore.googleapis.com/v1/projects/hnl-qltc-dev/databases/(default)/documents/projects/'+encodeURIComponent(project)+':runQuery',{
        method:'POST',headers:{Authorization:'Bearer '+await getToken(),'Content-Type':'application/json'},body:JSON.stringify({structuredQuery})});
      if(!r.ok)stop(503);
      const result=await r.json();if(!Array.isArray(result))stop(503);
      return result.filter(x=>x.document).map(x=>x.document);
    },
    async isMember(project,recipient){
      return Boolean(await getRole(env,await getToken(),project,recipient));
    },
    async sourceActive(project,collection,recordId,revision){
      if(!allowedCollections.includes(collection)||!safeId(project)||!safeId(recordId))return false;
      const doc=await readDocument(env,await getToken(),['projects',project,collection,recordId],['id','revision','deleted','deletedAt','archivedAt']);
      return Boolean(doc&&field(doc,'id')===recordId&&field(doc,'deleted')!==true&&absent(doc.fields?.deletedAt)&&notArchived(doc)&&Number.isSafeInteger(revision)&&Number(field(doc,'revision'))>=revision);
    },
    async send(platform,envelope){
      const message={token:envelope.token,data:envelope.data};
      if(platform==='android')message.android={priority:'HIGH',ttl:'300s'};
      else if(platform==='web')message.webpush={headers:{TTL:'300',Urgency:'high'}};
      else return {status:400,code:'INVALID_PLATFORM'};
      const response=await fetch('https://fcm.googleapis.com/v1/projects/hnl-qltc-dev/messages:send',{
        method:'POST',headers:{Authorization:'Bearer '+await getToken(),'Content-Type':'application/json'},body:JSON.stringify({message})});
      if(response.ok)return {accepted:true};
      // Never delete a token for arbitrary HTTP 404; only documented UNREGISTERED.
      const body=await response.json().catch(()=>null);
      const detail=Array.isArray(body?.error?.details)?body.error.details.find(x=>typeof x?.errorCode==='string'):null;
      const retry=response.headers.get('Retry-After');let retryMs=Number(retry)*1000;
      if(!Number.isFinite(retryMs)&&retry)retryMs=Math.max(0,Date.parse(retry)-Date.now());
      return {status:response.status,code:detail?.errorCode||body?.error?.status||'',retryMs};
    }
  };
}
export default {async scheduled(_controller,env){
  if(!verifiedConfig(env)||env.PUSH_ATOMIC_OUTBOX!=='P05'||(env.FIRESTORE_DATABASE_ID||'(default)')!=='(default)')return;
  try{const progress=await runAtomicOutboxTick(env,scheduledIO(env));console.log(JSON.stringify({message:'DEV push tick',...progress}));}
  catch{console.warn(JSON.stringify({message:'DEV push tick incomplete'}));}
},async fetch(request,env){
  const origin=request.headers.get('Origin');
  const cors={'Access-Control-Allow-Origin':env.ALLOWED_ORIGIN||'null','Vary':'Origin','Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Allow-Methods':'PUT,POST,OPTIONS','Cache-Control':'no-store'};
  const respond=(body,status=200)=>Response.json(body,{status,headers:cors});
  if(!verifiedConfig(env))return respond({ok:false},503);
  if(origin!==env.ALLOWED_ORIGIN)return respond({ok:false},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(Number(request.headers.get('Content-Length')||0)>12000)return respond({ok:false},413);
  try{
    const user=await verifyUser(request.headers.get('Authorization'),env),token=await serviceToken(env);
    const path=new URL(request.url).pathname;
    if(path==='/v1/device/subscription'&&request.method==='PUT')return respond(await subscription(request,env,user,token));
    // P03 classification requires a trusted atomic outbox. A current record alone
    // cannot prove before-state, user origin or geometry vs acceptance. Deliberately
    // refuse raw client emits even if someone provisions the subscription gateway.
    if(path==='/v1/business-event'&&request.method==='POST')return respond({ok:false},503);
    if(path==='/v1/event/resolve'&&request.method==='POST'){
      const b=await request.json();
      if(!/^[a-f0-9]{64}$/.test(b.eventId||''))stop(400);
      const row=await env.DB.prepare('SELECT events.* FROM events JOIN receipts ON receipts.event_id=events.event_id WHERE events.event_id=? AND receipts.uid=? AND receipts.state=\'ACCEPTED\' LIMIT 1').bind(b.eventId,user.uid).first();
      if(!row||!safeId(row.project_id)||!safeId(row.record_id)||!groupCollectionAllowed(row.group_id,row.collection_name)||!await getRole(env,token,row.project_id,user))stop(403);
      const target=await readDocument(env,token,['projects',row.project_id,row.collection_name,row.record_id],['id','deleted','deletedAt','archivedAt']);
      if(!target||field(target,'id')!==row.record_id||field(target,'deleted')===true||!absent(target.fields?.deletedAt)||!notArchived(target))stop(404);
      return respond({ok:true,projectId:row.project_id,collection:row.collection_name,recordId:row.record_id,group:row.group_id});
    }
    return respond({ok:false},404);
  }catch(err){return respond({ok:false},err?.status||500);}
}};
