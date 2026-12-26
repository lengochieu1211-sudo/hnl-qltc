import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash,webcrypto} from 'node:crypto';
import ts from 'typescript';

// Exercise the actual Firestore adapter + React hook with deterministic metadata,
// delayed reads, delayed writes, and scope changes. No production data.
let uid='admin',online=true;
const watches=[],events=new Map(),alerts=[];
let nextRead=async()=>snapshot(),activeWrite,digestGate;
const testCrypto={subtle:{digest:async(...args)=>{
  const gate=digestGate;digestGate=undefined;
  if(gate)await gate.promise;
  return webcrypto.subtle.digest(...args);
}}};
const firestore={
  collection:(_db,...keys)=>keys.join('/'),
  onSnapshot:(_path,options,callback,error)=>{
    assert.equal(options.includeMetadataChanges,true);
    const watch={callback,error,closed:false,stopCount:0};watches.push(watch);
    return ()=>{watch.closed=true;watch.stopCount++;};
  },
  getDocsFromServer:()=>nextRead(),
};
const identity={db:{},getCurrentRealFirebaseUser:()=>({uid})};
const payment={
  isAdvancePeriod:s=>/^2026-12-[0-9]{2}$/.test(s),
  isPaymentCellValue:(v)=>typeof v==='number'&&v>=0,
  isPersistedPaymentCellValue:(v)=>typeof v==='number'&&v>=0,
};
const compile=(path,modules,extra={})=>{
  const exports={};
  const code=ts.transpileModule(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{exports,require:name=>{if(!modules[name])throw Error(name);return modules[name];},crypto:webcrypto,TextEncoder,Uint8Array,...extra});
  return exports;
};
const store=compile('src/lib/teamPaymentDraftStore.ts',{'firebase/firestore':firestore,'./firebaseBase':identity,'../utils/teamPaymentAdvance':payment,'../utils/jsonRestorePreflight':{assertPaymentRestoreTeams:()=>{throw Error('Unexpected restore in observer suite');},planMissingPaymentRows:()=>{throw Error('Unexpected restore in observer suite');}}},{crypto:testCrypto});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return {promise,resolve,reject};};
const hookStore={...store,persistPaymentCells:(_p,_u,team,edits)=>{
  assert.equal(team,'A');assert(edits.length);activeWrite=deferred();return activeWrite.promise;
}};
const states=[],refs=[],effects=[];
let si,ri,ei,queued=[];
const react={
  useState:init=>{const i=si++;if(!Object.hasOwn(states,i))states[i]=typeof init==='function'?init():init;return [states[i],v=>states[i]=typeof v==='function'?v(states[i]):v];},
  useRef:init=>{const i=ri++;return refs[i]??={current:init};},
  useEffect:(cb,deps)=>{const i=ei++;if(!effects[i]||deps.some((v,j)=>v!==effects[i].deps[j]))queued.push(()=>{effects[i]?.clean?.();effects[i]={deps,clean:cb()};});}
};
const hook=compile('src/lib/useTeamPaymentDraftSync.ts',{
  react,'./teamPaymentDraftStore':hookStore,'../utils/projectTeamRates':{teamRateVietnamDate:()=> '2026-12-26'},
},{navigator:{get onLine(){return online;}},window:{alert:s=>alerts.push(s),addEventListener:(k,v)=>events.set(k,v),removeEventListener:(k,v)=>{if(events.get(k)===v)events.delete(k);}}});
const scope=JSON.stringify(['P','admin']),scopeB=JSON.stringify(['Q','admin']);
const key=JSON.stringify(['P','admin','A']),period='2026-12-26';
function render(s=scope){
  si=ri=ei=0;
  const result=hook.useTeamPaymentDraftSync(s);
  const run=queued;queued=[];run.forEach(f=>f());return result;
}
function snapshot(value=100,cache=false,pending=false) {
  const data={teamId:'A',period,cellKey:'advance',kind:'advance',value,revision:1};
  return {metadata:{fromCache:cache,hasPendingWrites:pending},docs:[{id:'cell-'+createHash('sha256').update(JSON.stringify(['A',period,'advance'])).digest('hex'),data:()=>data}]};
}
assert.equal(render().ready,false);
const first=watches.at(-1);
await first.callback(snapshot(100,true));assert.equal(render().ready,false);
await first.callback(snapshot(100));assert.equal(render().ready,true);
let trusted=render();
assert.equal(trusted.drafts.get(key).amounts[period],100);
const malformed=()=>{const bad=snapshot(999);bad.docs[0].id='cell-'+'0'.repeat(64);return bad;};
const invalidObserver=first.callback(malformed());
assert.equal(render().ready,false,'Identity checks invalidate readiness synchronously');
await assert.rejects(trusted.verifyForExport(key),/đồng bộ/);
assert.equal(await trusted.change(key,{period,amounts:{[period]:101}},trusted.drafts.get(key)),false);
await invalidObserver;
assert.equal(render().ready,false);
assert.equal(render().drafts.get(key).amounts[period],100,'Malformed hash does not replace verified draft');
assert.match(render().error,/Không đọc được thanh toán/);
await first.callback(snapshot(100));assert.equal(render().ready,true);
// Cache and pending metadata must invalidate immediately before React renders.
await first.callback(snapshot(999,true));
assert.equal(await trusted.change(key,{period,amounts:{[period]:101}},trusted.drafts.get(key)),false);
await assert.rejects(trusted.verifyForExport(key),/đồng bộ/);
let current=render();assert.equal(current.ready,false);
assert.equal(current.drafts.get(key).amounts[period],100);
await first.callback(snapshot(999,false,true));assert.equal(render().ready,false);
await first.callback(snapshot(120));assert.equal(render().ready,true);
assert.equal(render().drafts.get(key).amounts[period],120);
nextRead=async()=>snapshot(125);
assert.equal((await render().verifyForExport(key)).amounts[period],125,'Export uses fresh server data even when listener value differs');
assert.equal(render().drafts.get(key).amounts[period],120,'One-off export must not overwrite listener');
nextRead=async()=>snapshot(500,false,true);
await assert.rejects(render().verifyForExport(key),/chưa được máy chủ xác nhận/);
assert.equal(render().ready,false);assert(first.closed);
let active=watches.at(-1);
await active.callback(snapshot(120));assert.equal(render().ready,true);
// Browser offline and reconnect require a new server event, ignore stale watch.
online=false;events.get('offline')();assert.equal(render().ready,false);assert(active.closed);
await active.callback(snapshot(900));assert.equal(render().ready,false);
assert.equal(render().drafts.get(key).amounts[period],120);
online=true;events.get('online')();assert.equal(render().ready,false);
active=watches.at(-1);
await active.callback(snapshot(800,true));assert.equal(render().ready,false);
await active.callback(snapshot(130));assert.equal(render().ready,true);
assert.equal(render().drafts.get(key).amounts[period],130);
// A delayed verified read cannot be used across a disconnect/reconnect.
let read=deferred();nextRead=()=>read.promise;
const delayed=render().verifyForExport(key);
await active.callback(snapshot(130,true));await active.callback(snapshot(140));
read.resolve(snapshot(130));
await assert.rejects(delayed,/thay đổi trạng thái/);
active=watches.at(-1);await active.callback(snapshot(140));
assert.equal(render().ready,true);
// Pending saves inhibit all new edits and exports. Retained history can be used again.
trusted=render();
const save=trusted.change(key,{period,amounts:{[period]:150}},trusted.drafts.get(key));
assert.equal(render().saving,true);
await assert.rejects(render().verifyForExport(key),/đồng bộ/);
await active.callback(snapshot(150,false,true));assert.equal(render().ready,false);
activeWrite.resolve();
assert.equal(await save,true);
assert.equal(render().ready,false);
await active.callback(snapshot(150));assert.equal(render().ready,true);
assert.equal(render().drafts.get(key).amounts[period],150);
// Same scope -> different project -> old scope must not admit old async events.
const oldCallback=render(),oldWatch=active;
read=deferred();nextRead=()=>read.promise;
const oldExport=oldCallback.verifyForExport(key);
assert.equal(render(scopeB).ready,false);
assert.equal(render(scopeB).drafts.has(key),false);
assert.equal(render(scope).ready,false);
active=watches.at(-1);await active.callback(snapshot(160));
await oldWatch.callback(snapshot(999));
assert.equal(render().drafts.get(key).amounts[period],160);
read.resolve(snapshot(100));
await assert.rejects(oldExport,/thay đổi trạng thái/);
await assert.rejects(oldCallback.verifyForExport(key),/đồng bộ/);
assert.equal(await oldCallback.change(key,{period,amounts:{[period]:170}},oldCallback.drafts.get(key)),false);
await assert.rejects(render().verifyForExport(JSON.stringify(['OTHER','admin','A'])),/đồng bộ/);
// The direct server adapter refuses cache, malformed IDs, and expired account.
nextRead=async()=>snapshot(100,true);
await assert.rejects(store.readVerifiedProjectPaymentCells('P','admin'),/chưa được máy chủ xác nhận/);
nextRead=async()=>{const copy=snapshot();copy.docs[0].id='bad';return copy;};
await assert.rejects(store.readVerifiedProjectPaymentCells('P','admin'),/ID ô thanh toán không khớp/);
uid='other';await assert.rejects(store.readVerifiedProjectPaymentCells('P','admin'),/Phiên đăng nhập/);
render('');assert.equal(render('').drafts.size,0);assert.equal(events.size,0);
uid='admin';

// Store-level hash races, independently of the hook's scope/generation guards.
// The async crypto gate deliberately completes snapshots out of order.
const values=[],errors=[];
let unconfirmed=0;
const stop=store.watchProjectPaymentCells('P','admin',rows=>values.push(rows[0]?.value),e=>errors.push(e.message),()=>unconfirmed++);
const hashWatch=watches.at(-1);
const older=deferred();digestGate=older;
const olderValidation=hashWatch.callback(snapshot(201));
assert.equal(unconfirmed,1);
assert.deepEqual(values,[]);
await hashWatch.callback(snapshot(202));
assert.deepEqual(values,[202]);
older.resolve();await olderValidation;
assert.deepEqual(values,[202],'Older verified snapshot must not overwrite a newer snapshot');

const oldBad=deferred();digestGate=oldBad;
const oldBadValidation=hashWatch.callback(malformed());
await hashWatch.callback(snapshot(203));
oldBad.resolve();await oldBadValidation;
assert.deepEqual(values,[202,203]);
assert.deepEqual(errors,[],'A stale malformed snapshot cannot invalidate a newer verified snapshot');

await hashWatch.callback(malformed());
assert.deepEqual(values,[202,203]);
assert.match(errors.at(-1),/ID ô thanh toán không khớp/);
const duplicate=snapshot(204);duplicate.docs.push(duplicate.docs[0]);
await hashWatch.callback(duplicate);
assert.match(errors.at(-1),/Trùng ID ô thanh toán/);

for(const metadata of [snapshot(205,true),snapshot(205,false,true)]){
  const delayedHash=deferred();digestGate=delayedHash;
  const pending=hashWatch.callback(snapshot(205));
  await hashWatch.callback(metadata);
  delayedHash.resolve();await pending;
  assert.deepEqual(values,[202,203],'Cache/pending metadata invalidates outstanding digest');
}
await hashWatch.callback(snapshot(206));
assert.deepEqual(values,[202,203,206]);

const accountGate=deferred();digestGate=accountGate;
const accountValidation=hashWatch.callback(snapshot(207));
uid='other';accountGate.resolve();await accountValidation;
assert.deepEqual(values,[202,203,206]);
assert.match(errors.at(-1),/Phiên đăng nhập/);
uid='admin';

const terminalGate=deferred();digestGate=terminalGate;
const terminalValidation=hashWatch.callback(snapshot(208));
hashWatch.error(Error('terminal failure'));
terminalGate.resolve();await terminalValidation;
assert.deepEqual(values,[202,203,206]);
assert.equal(errors.at(-1),'terminal failure');
const errorCount=errors.length,unconfirmedCount=unconfirmed;
await hashWatch.callback(snapshot(209));
assert.equal(errors.length,errorCount);
assert.equal(unconfirmed,unconfirmedCount);
stop();stop();assert.equal(hashWatch.stopCount,1,'Terminal error still releases listener exactly once');

const stop2=store.watchProjectPaymentCells('P','admin',rows=>values.push(rows[0]?.value),e=>errors.push(e.message),()=>unconfirmed++);
const secondHashWatch=watches.at(-1);
const disposeGate=deferred();digestGate=disposeGate;
const disposeValidation=secondHashWatch.callback(snapshot(210));
stop2();stop2();disposeGate.resolve();await disposeValidation;
await secondHashWatch.callback(snapshot(211));secondHashWatch.error(Error('late error'));
assert.deepEqual(values,[202,203,206]);
assert.equal(errors.length,errorCount);
assert.equal(secondHashWatch.stopCount,1,'Unsubscribe cancels all outstanding validation and callbacks');

// Server and backup adapters must apply the same identity and duplicate checks.
nextRead=async()=>malformed();
await assert.rejects(store.readVerifiedProjectPaymentCells('P','admin'),/ID ô thanh toán không khớp/);
await assert.rejects(store.readPaymentBackup('P','admin'),/ID ô thanh toán không khớp/);
nextRead=async()=>duplicate;
await assert.rejects(store.readVerifiedProjectPaymentCells('P','admin'),/Trùng ID ô thanh toán/);
await assert.rejects(store.readPaymentBackup('P','admin'),/Trùng ID ô thanh toán/);
nextRead=async()=>snapshot(null);
assert.equal((await store.readVerifiedProjectPaymentCells('P','admin'))[0].value,undefined);
assert.equal((await store.readPaymentBackup('P','admin'))[0].value,null,'Intentional cleared cells retain null in backup');
console.log('PASS exact hash identity shared by observer, export and backup; malformed, duplicate, out-of-order, cache/pending, auth, terminal error, unsubscribe, null preservation.');
console.log('PASS actual payment observer + hook + server adapter: cache, pending, browser offline/reconnect, stale callback, delayed export, scope, retained draft, pending save and server validation.');
