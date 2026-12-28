import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {parseCommittedReceipt,eventQuery,classifyFcmResult,runAtomicOutboxTick} from './atomic-outbox-dispatch.mjs';
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
let qCount=0;
const adapter={prepare(sql){return {bind(...args){const s=db.prepare(sql);return {
  run:async()=>{qCount++;const r=s.run(...args);return {meta:{changes:Number(r.changes)}};},
  all:async()=>{qCount++;return {results:s.all(...args)};},
  first:async()=>{qCount++;return s.get(...args)||null;},
  _run:()=>{qCount++;const r=s.run(...args);return {meta:{changes:Number(r.changes)}};}
};}};},async batch(stmts){db.exec('BEGIN');try{const r=stmts.map(x=>x._run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
let now=Date.UTC(2026,11,27,13,0),created=now-1000,n=0;
const env={PUSH_MODE:'DEV',FIREBASE_DEV_PROJECT_ID:'hnl-qltc-dev',PUSH_ATOMIC_OUTBOX:'P05',DB:adapter};
const root=p=>'projects/hnl-qltc-dev/databases/(default)/documents/projects/'+p+'/push_events/';
function document(project='siteA',collection='crew_records',record='record1',group='crew',revision=1,ms=created){
  const time=new Date(ms).toISOString(),legacy=['crew_records','inventory'].includes(collection);
  const name=root(project)+collection+'__'+record+(legacy?'':'__'+group+'__'+revision);
  return {name,createTime:time,updateTime:time,fields:{collectionName:{stringValue:collection},recordId:{stringValue:record},group:{stringValue:group},revision:{integerValue:String(revision)},actorUid:{stringValue:'actor'},createdAt:{timestampValue:time}}};
}
const check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);console.log('PASS '+name);n++};
const a=document(),map=document('siteA','rooms','room','floorplan',2),accept=document('siteA','rooms','room','acceptance',2);
assert.ok(parseCommittedReceipt(a,'siteA',now));check('valid immutable receipt route',parseCommittedReceipt(a,'siteA',now).group,'crew');
check('wrong project denied',parseCommittedReceipt(a,'siteB',now),null);
check('wrong group denied',parseCommittedReceipt(document('siteA','crew_records','record1','acceptance'),'siteA',now),null);
check('mutable document denied',parseCommittedReceipt({...a,updateTime:new Date(now).toISOString()},'siteA',now),null);
check('stale receipt denied',parseCommittedReceipt(document('siteA','crew_records','old','crew',1,now-16*60000),'siteA',now),null);
check('extra content denied',parseCommittedReceipt({...a,fields:{...a.fields,private:{stringValue:'example'}}},'siteA',now),null);
check('legacy revision other than 1 denied',parseCommittedReceipt(document('siteA','inventory','old-in','warehouse_in',2),'siteA',now),null);
check('room group IDs distinct',parseCommittedReceipt(map,'siteA',now).eventId===parseCommittedReceipt(accept,'siteA',now).eventId,false);
check('query uses exclusive timestamp/name cursor',eventQuery('siteA',now,{receipt_time:a.fields.createdAt.timestampValue,receipt_name:a.name}).startAt.before,false);
check('query limit bounded',eventQuery('siteA',now,null).limit,6);
check('arbitrary 404 does not remove token',classifyFcmResult({status:404,code:'NOT_FOUND'}).state,'REJECTED');
check('verified unregistered',classifyFcmResult({status:404,code:'UNREGISTERED'}).state,'UNREGISTERED');
check('explicit service unavailable retry',classifyFcmResult({status:503,code:'UNAVAILABLE'}),{state:'RETRY',retryMs:60000});
check('unknown transport no blind retry',classifyFcmResult({unknown:true}).state,'UNKNOWN');
const add=(uid,groups,project='siteA',time=created-100,platform='android')=>db.prepare('INSERT INTO subscriptions(uid,email,project_id,device_id,token,groups_json,platform,updated_ms) VALUES(?,?,?,?,?,?,?,?)').run(uid,uid+'@example.test',project,'device',('test-token-000000000000000-'+uid),JSON.stringify(groups),platform,time);
for(let i=0;i<10;i++)add('member-'+String(i).padStart(2,'0'),['crew']);
add('actor',['crew']);add('off',[]);add('viewer-other',['crew'],'siteB');add('late',['crew'],'siteA',created+10);add('denied',['crew']);add('unregistered',['crew']);add('retry',['crew']);add('unknown',['crew']);add('acceptance-user',['acceptance']);add('map-user',['floorplan'],'siteA',created-100,'web');
const docs=[a,map,accept].sort((x,y)=>x.name.localeCompare(y.name));
const calls=[],countByToken=new Map();let membershipReads=0;
const io={
 query:async(p,query)=>{
   assert.ok(query.limit<=6);
   if(p!=='siteA')return [];
   const after=query.startAt?.values?.[1]?.referenceValue||'';
   return docs.filter(d=>!after||d.name>after).slice(0,query.limit);
 },
 isMember:async(p,who)=>{membershipReads++;return p==='siteA'&&who.uid!=='denied';},
 sourceActive:async()=>true,
 send:async(platform,envelope)=>{
   const token=envelope.token, uid=token.replace('test-token-000000000000000-','');
   assert.deepEqual(Object.keys(envelope.data).sort(),['deliveryKey','environment','eventId','group']);
   assert.equal(envelope.data.environment,'DEV');
   assert.ok(!JSON.stringify(envelope.data).includes('siteA'));
   calls.push({uid,eventId:envelope.data.eventId,group:envelope.data.group,platform});
   const key=uid+envelope.data.eventId,v=(countByToken.get(key)||0)+1;countByToken.set(key,v);
   if(uid==='unregistered')return {status:404,code:'UNREGISTERED'};
   if(uid==='retry'&&v===1)return {status:503,code:'UNAVAILABLE'};
   if(uid==='unknown')throw Error('synthetic timeout');
   return {accepted:true};
 }
};
check('disabled flag no network or D1',await runAtomicOutboxTick({...env,PUSH_ATOMIC_OUTBOX:'off'},io,()=>now),{disabled:true});
for(let i=0;i<40;i++){
 qCount=0;await runAtomicOutboxTick(env,io,()=>now);assert.ok(qCount<50,'D1 per invocation budget '+qCount);now+=5000;
}
check('all ten granted recipients paged beyond old eight limit',calls.filter(x=>x.uid.startsWith('member-')&&x.group==='crew').length,10);
check('no cross-project, actor, revoked, opt-out or late subscription',calls.filter(x=>['actor','off','viewer-other','late','denied'].includes(x.uid)).length,0);
check('map user gets only floorplan',calls.filter(x=>x.uid==='map-user').map(x=>x.group),['floorplan']);
check('acceptance user gets only acceptance',calls.filter(x=>x.uid==='acceptance-user').map(x=>x.group),['acceptance']);
check('unregistered token removed',db.prepare("SELECT uid FROM subscriptions WHERE uid='unregistered'").get(),undefined);
check('unknown response not retried',calls.filter(x=>x.uid==='unknown').length,1);
check('temporary rejection retried once',calls.filter(x=>x.uid==='retry').length,2);
check('same event ID across retry',new Set(calls.filter(x=>x.uid==='retry').map(x=>x.eventId)).size,1);
const prev=calls.length;db.prepare('DELETE FROM outbox_poll_cursor').run();
for(let i=0;i<4;i++)await runAtomicOutboxTick(env,io,()=>now);
check('replayed Firestore query no duplicate provider calls',calls.length,prev);
check('all queues completed',db.prepare("SELECT count(*) n FROM outbox_queue WHERE state='READY'").get().n,0);
check('membership checks before each delivery',membershipReads>=calls.length,true);
// Isolate retry regression: the source is valid for the first attempt, then archived/deleted.
db.exec('DELETE FROM outbox_delivery; DELETE FROM receipts; DELETE FROM events; DELETE FROM outbox_queue; DELETE FROM outbox_poll_cursor; DELETE FROM outbox_meta; DELETE FROM subscriptions;');
created=now-1000;
const deletedAfterRetry=document('siteR','rooms','gone','floorplan',2,created);
add('retry-target',['floorplan'],'siteR',created-100);
let activeTarget=true,targetCalls=0,sourceReads=0;
const regressionIO={
  query:async(p,q)=>p==='siteR'&&!q.startAt?[deletedAfterRetry]:[],
  isMember:async()=>true,
  sourceActive:async(p,c,r,rev)=>{sourceReads++;assert.deepEqual([p,c,r,rev],['siteR','rooms','gone',2]);return activeTarget;},
  send:async()=>{targetCalls++;activeTarget=false;return {status:503,code:'UNAVAILABLE'};}
};
await runAtomicOutboxTick(env,regressionIO,()=>now);
check('transient failure first attempts valid target',targetCalls,1);
check('retry queued',db.prepare("SELECT state FROM outbox_delivery").get().state,'RETRY');
now+=61000;
await runAtomicOutboxTick(env,regressionIO,()=>now);
check('archived/deleted target is not retried',targetCalls,1);
check('stale target retry marked skipped',db.prepare("SELECT state FROM outbox_delivery").get().state,'SKIPPED');
check('stale target receipt marked skipped',db.prepare("SELECT state FROM receipts").get().state,'SKIPPED');
check('retry receives full target provenance and rechecks source',sourceReads>=3,true);
// A deletion during delivery of a page must not notify the next recipient.
db.exec('DELETE FROM outbox_delivery; DELETE FROM receipts; DELETE FROM events; DELETE FROM outbox_queue; DELETE FROM outbox_poll_cursor; DELETE FROM outbox_meta; DELETE FROM subscriptions;');
created=now-1000;
const midPage=document('siteP','rooms','page','floorplan',2,created);
add('page-a',['floorplan'],'siteP',created-100);add('page-b',['floorplan'],'siteP',created-100);
let pageActive=true,pageSends=0;
await runAtomicOutboxTick(env,{
  query:async()=>[midPage],isMember:async()=>true,
  sourceActive:async()=>pageActive,
  send:async()=>{pageSends++;pageActive=false;return {accepted:true};}
},()=>now);
check('target removal during page prevents next send',pageSends,1);
console.log(n+' P11 durable outbox queue tests PASS (SQLite/fake provider; no actual send)');
db.close();
