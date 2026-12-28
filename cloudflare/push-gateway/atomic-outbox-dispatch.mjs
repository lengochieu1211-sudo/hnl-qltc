// DEV-only server-owned receipts. No client or raw Firestore mutation is a trigger.
// This module contains no network access of its own: caller injects the authorized
// document query, current membership and FCM adapter. All identity is opaque.
import {createHash,randomUUID} from 'node:crypto';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const id=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,150}$/.test(v)&&v!=='.'&&v!=='..';
const groups={crew_records:['crew'],inventory:['warehouse_in','warehouse_out'],floor_plans:['floorplan'],rooms:['floorplan','acceptance'],defects:['defect'],checklist:['checklist']};
const STALE=15*60000,POLL_LIMIT=6,PAGE_LIMIT=2,LEASE=120000;
const earliest=t=>new Date(t-STALE).toISOString();
const nowMs=()=>Date.now();
const kv=(d,k,t)=>d?.fields?.[k]?.[t];
const changes=r=>r?.meta?.changes||0;
const q=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const rows=async stmt=>(await stmt.all()).results||[];
export function parseCommittedReceipt(raw,project,now){
  if(!id(project)||!raw||typeof raw.name!=='string')return null;
  const root='projects/hnl-qltc-dev/databases/(default)/documents/projects/'+project+'/push_events/';
  if(!raw.name.startsWith(root))return null;
  const collection=kv(raw,'collectionName','stringValue'),recordId=kv(raw,'recordId','stringValue'),
    actorUid=kv(raw,'actorUid','stringValue'),group=kv(raw,'group','stringValue'),
    rev=Number(kv(raw,'revision','integerValue')),createdAt=kv(raw,'createdAt','timestampValue'),createdMs=Date.parse(createdAt);
  if(!Object.hasOwn(groups,collection)||!groups[collection].includes(group)||!id(recordId)||!id(actorUid)||
      !Number.isSafeInteger(rev)||rev<1||!Number.isSafeInteger(createdMs)||createdMs>now+1000||now-createdMs>STALE)return null;
  if(typeof raw.createTime!=='string'||typeof raw.updateTime!=='string'||raw.createTime!==raw.updateTime||Math.abs(Date.parse(raw.createTime)-createdMs)>1000||!Number.isFinite(Date.parse(raw.createTime)))return null;
  const legacy=collection==='crew_records'||collection==='inventory';
  if(legacy&&rev!==1)return null;
  const receiptId=collection+'__'+recordId+(legacy?'':'__'+group+'__'+rev);
  if(raw.name!==root+receiptId)return null;
  const permitted=new Set(['collectionName','recordId','actorUid','group','revision','createdAt','oldStageIndex','newStageIndex']);
  if(Object.keys(raw.fields||{}).some(k=>!permitted.has(k)))return null;
  return {eventId:hash(['DEV','hnl-qltc-dev',raw.name,createdAt]),projectId:project,collection,recordId,actorUid,group,revision:rev,createdMs,receiptName:raw.name};
}
export function eventQuery(project,now,cursor){
  const cutoff=earliest(now);
  const query={from:[{collectionId:'push_events'}],where:{fieldFilter:{field:{fieldPath:'createdAt'},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:cutoff}}},
    orderBy:[{field:{fieldPath:'createdAt'},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:POLL_LIMIT};
  // Timestamp string retains nanoseconds. The cutoff comparison is time-based,
  // not lexicographic: Firestore uses variable fractional-second precision.
  if(cursor?.receipt_time&&cursor?.receipt_name&&Date.parse(cursor.receipt_time)>=now-STALE&&cursor.receipt_name.startsWith('projects/hnl-qltc-dev/databases/(default)/documents/projects/'+project+'/push_events/')){
    query.startAt={values:[{timestampValue:cursor.receipt_time},{referenceValue:cursor.receipt_name}],before:false};
  }
  return query;
}
function deliveryEnvelope(event,row,now){
  if(row.uid===event.actor_uid||row.project_id!==event.project_id||!id(row.uid)||!id(row.device_id)||row.updated_ms>=event.created_ms||now-event.created_ms>STALE||
      !['web','android'].includes(row.platform)||typeof row.token!=='string'||row.token.length<20||row.token.length>4096)return null;
  let enabled;try{enabled=JSON.parse(row.groups_json);}catch{return null;}
  if(!Array.isArray(enabled)||!enabled.includes(event.group_id))return null;
  const eventId=event.event_id,receiptKey=hash([eventId,row.uid,row.device_id]);
  return {receiptKey,data:{eventId,group:event.group_id,environment:'DEV',deliveryKey:hash([row.uid,event.project_id,row.device_id])},token:row.token};
}
// An explicit HTTP rejection can be retried using the same stable delivery key.
// A lost response/timeout is UNKNOWN and is not blindly retried.
export function classifyFcmResult(response){
  if(response?.accepted===true)return {state:'ACCEPTED'};
  if(response?.unknown===true)return {state:'UNKNOWN'};
  const status=response?.status,code=response?.code;
  if(status===404&&code==='UNREGISTERED')return {state:'UNREGISTERED'};
  if((status===429&&['QUOTA_EXCEEDED','RESOURCE_EXHAUSTED'].includes(code))||
    (status===503&&code==='UNAVAILABLE')||(status===500&&code==='INTERNAL')){
    const retryMs=Math.min(5*60000,Math.max(60000,Number(response.retryMs)||60000));
    return {state:'RETRY',retryMs};
  }
  return {state:'REJECTED'};
}
async function pollOneProject(env,io,now){
  let last=await q(env,"SELECT value FROM outbox_meta WHERE key='project_cursor'").first();
  let project=await q(env,'SELECT DISTINCT project_id FROM subscriptions WHERE project_id>? ORDER BY project_id LIMIT 1',last?.value||'').first();
  if(!project)project=await q(env,'SELECT DISTINCT project_id FROM subscriptions ORDER BY project_id LIMIT 1').first();
  if(!project||!id(project.project_id))return 0;
  const pid=project.project_id;
  const cursor=await q(env,'SELECT receipt_time,receipt_name FROM outbox_poll_cursor WHERE project_id=?',pid).first();
  const raw=await io.query(pid,eventQuery(pid,now,cursor));
  if(!Array.isArray(raw))throw Error('OUTBOX_QUERY_SHAPE');
  const statements=[];let tail=null,inserted=0;
  const root='projects/hnl-qltc-dev/databases/(default)/documents/projects/'+pid+'/push_events/';
  for(const d of raw.slice(0,POLL_LIMIT)){
    const t=kv(d,'createdAt','timestampValue');
    if(typeof d?.name!=='string'||!d.name.startsWith(root)||!Number.isFinite(Date.parse(t)))throw Error('OUTBOX_CURSOR_INVALID');
    tail={time:t,name:d.name};
    const event=parseCommittedReceipt(d,pid,now);
    if(!event)continue;
    statements.push(q(env,'INSERT OR IGNORE INTO outbox_queue(event_id,project_id,collection_name,record_id,actor_uid,group_id,revision,created_ms,state) VALUES(?,?,?,?,?,?,?,?,?)',
      event.eventId,pid,event.collection,event.recordId,event.actorUid,event.group,event.revision,event.createdMs,'READY'));
    statements.push(q(env,'INSERT OR IGNORE INTO events(event_id,project_id,collection_name,record_id,group_id,created_ms) VALUES(?,?,?,?,?,?)',
      event.eventId,pid,event.collection,event.recordId,event.group,event.createdMs));
    inserted++;
  }
  if(tail)statements.push(q(env,'INSERT INTO outbox_poll_cursor(project_id,receipt_time,receipt_name) VALUES(?,?,?) ON CONFLICT(project_id) DO UPDATE SET receipt_time=excluded.receipt_time,receipt_name=excluded.receipt_name',pid,tail.time,tail.name));
  statements.push(q(env,"INSERT INTO outbox_meta(key,value) VALUES('project_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",pid));
  await env.DB.batch(statements);
  return inserted;
}
async function attempt(env,io,event,row,now,retry=false){
  const envelope=deliveryEnvelope(event,row,now);
  if(!envelope)return 'SKIPPED';
  // Membership is read fresh before each actual send. Re-read the device to reject
  // a concurrent opt-out/token change; the local grant gate also rejects late packets.
  if(!await io.isMember(event.project_id,{uid:row.uid,email:row.email}))return 'SKIPPED';
  const current=await q(env,'SELECT * FROM subscriptions WHERE uid=? AND project_id=? AND device_id=?',row.uid,row.project_id,row.device_id).first();
  if(!current||current.updated_ms!==row.updated_ms||current.token!==row.token||current.groups_json!==row.groups_json)return 'SKIPPED';
  // Revalidate target immediately before claiming EACH delivery, including retries.
  // A target may have been deleted or archived after a previous transient failure.
  if(!await io.sourceActive(event.project_id,event.collection_name,event.record_id,event.revision))return 'SKIPPED';
  const key=envelope.receiptKey;
  const statement=retry
    ? q(env,"UPDATE outbox_delivery SET state='CLAIMED',attempts=attempts+1 WHERE receipt_key=? AND state='RETRY' AND next_attempt_ms<=? AND attempts<3",key,now)
    : q(env,"INSERT OR IGNORE INTO outbox_delivery(receipt_key,event_id,uid,device_id,state,attempts,next_attempt_ms) VALUES(?,?,?,?,?,1,0)",key,event.event_id,row.uid,row.device_id,'CLAIMED');
  if(changes(await statement.run())!==1)return 'ALREADY_CLAIMED';
  await q(env,'INSERT OR IGNORE INTO receipts(receipt_key,event_id,uid,device_id,state,created_ms) VALUES(?,?,?,?,?,?)',key,event.event_id,row.uid,row.device_id,'CLAIMED',now).run();
  let outcome;
  try{outcome=classifyFcmResult(await io.send(row.platform,envelope));}catch{outcome={state:'UNKNOWN'};}
  if(outcome.state==='RETRY'){
    const previous=await q(env,'SELECT attempts FROM outbox_delivery WHERE receipt_key=?',key).first();
    if(previous?.attempts>=3||now+outcome.retryMs-event.created_ms>STALE)outcome={state:'REJECTED'};
  }
  const next=outcome.state==='RETRY'?now+outcome.retryMs:0;
  const statements=[q(env,'UPDATE outbox_delivery SET state=?,next_attempt_ms=? WHERE receipt_key=?',outcome.state,next,key),
    q(env,'UPDATE receipts SET state=? WHERE receipt_key=?',outcome.state,key)];
  if(outcome.state==='UNREGISTERED')statements.push(q(env,'DELETE FROM subscriptions WHERE uid=? AND project_id=? AND device_id=? AND token=?',row.uid,row.project_id,row.device_id,row.token));
  await env.DB.batch(statements);
  return outcome.state;
}
async function retryOne(env,io,now){
  const r=await q(env,"SELECT d.*,e.project_id,e.group_id,e.actor_uid,e.created_ms,e.collection_name,e.record_id,e.revision FROM outbox_delivery d JOIN outbox_queue e ON e.event_id=d.event_id WHERE d.state='RETRY' AND d.next_attempt_ms<=? ORDER BY d.next_attempt_ms,d.receipt_key LIMIT 1",now).first();
  if(!r)return 0;
  const row=await q(env,'SELECT * FROM subscriptions WHERE uid=? AND project_id=? AND device_id=?',r.uid,r.project_id,r.device_id).first();
  const result=row?await attempt(env,io,r,row,now,true):'SKIPPED';
  if(result==='SKIPPED')await env.DB.batch([
    q(env,"UPDATE outbox_delivery SET state='SKIPPED' WHERE receipt_key=? AND state='RETRY'",r.receipt_key),
    q(env,"UPDATE receipts SET state='SKIPPED' WHERE receipt_key=? AND state='RETRY'",r.receipt_key)]);
  return 1;
}
async function dispatchOnePage(env,io,now){
  // Expire old unprocessed pages without querying or delivering historical events.
  await q(env,"UPDATE outbox_queue SET state='EXPIRED' WHERE state='READY' AND created_ms<?",now-STALE).run();
  const event=await q(env,"SELECT * FROM outbox_queue WHERE state='READY' AND lease_until<=? ORDER BY created_ms,event_id LIMIT 1",now).first();
  if(!event)return 0;
  const lease=randomUUID();
  if(changes(await q(env,"UPDATE outbox_queue SET lease_token=?,lease_until=? WHERE event_id=? AND state='READY' AND lease_until<=?",lease,now+LEASE,event.event_id,now).run())!==1)return 0;
  let count=0,lastUid=event.cursor_uid,lastDevice=event.cursor_device,done=false;
  try{
    const target=await io.sourceActive(event.project_id,event.collection_name,event.record_id,event.revision);
    if(!target){done=true;return 0;}
    const page=await rows(q(env,"SELECT * FROM subscriptions WHERE project_id=? AND uid<>? AND updated_ms<? AND (uid>? OR (uid=? AND device_id>?)) ORDER BY uid,device_id LIMIT ?",event.project_id,event.actor_uid,event.created_ms,lastUid,lastUid,lastDevice,PAGE_LIMIT+1));
    for(const row of page.slice(0,PAGE_LIMIT)){
      // Unknown delivery stops retry but progresses to other recipients.
      await attempt(env,io,event,row,now);
      lastUid=row.uid;lastDevice=row.device_id;count++;
      // Advance after each processed device, not before.
      await q(env,'UPDATE outbox_queue SET cursor_uid=?,cursor_device=? WHERE event_id=? AND lease_token=?',lastUid,lastDevice,event.event_id,lease).run();
    }
    done=page.length<=PAGE_LIMIT;
    return count;
  }finally{
    await q(env,'UPDATE outbox_queue SET state=?,lease_token=NULL,lease_until=0 WHERE event_id=? AND lease_token=?',done?'DONE':'READY',event.event_id,lease).run();
  }
}
export async function runAtomicOutboxTick(env,io,clock=nowMs){
  if(env.PUSH_MODE!=='DEV'||env.FIREBASE_DEV_PROJECT_ID!=='hnl-qltc-dev'||env.PUSH_ATOMIC_OUTBOX!=='P05'||!env.DB)return {disabled:true};
  const now=clock();
  // One query page, one dispatch page, and at most one due retry per cron tick.
  let polled=0,pollFailed=false;
  try{polled=await pollOneProject(env,io,now);}catch{pollFailed=true;}
  const retried=await retryOne(env,io,now);
  const dispatched=retried?0:await dispatchOnePage(env,io,now);
  return {polled,pollFailed,retried,dispatched};
}
