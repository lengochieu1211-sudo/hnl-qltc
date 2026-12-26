import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
let user={uid:'u'}, displayUid='u', online=true;
let catalogWatch,weightWatch,authCb;
const ev=new Map();
const firestore={
 collection:(_db,...keys)=>keys.join('/'),
 onSnapshot:(_path,options,callback,error)=>{assert.equal(options.includeMetadataChanges,true); const w={callback,error,closed:false};weightWatch=w;return()=>{w.closed=true;};},
};
const firebase={db:{},getCurrentRealFirebaseUser:()=>user,onAuthUserChanged:callback=>{authCb=callback;return()=>{};}};
const cat={getProjectChildDisplayUid:()=>displayUid,observeProjectChildDisplay:(_p,_u,value,error,unconfirmed)=>{const c={value,error,unconfirmed,closed:false};catalogWatch=c;return()=>{c.closed=true;};}};
const modules={'firebase/firestore':firestore,'./firebase':firebase,'./projectChildCatalogStore':cat,'../utils/projectChildProgressWeights':{MAX_PROGRESS_STAGES:8}};
const exports={};
const code=ts.transpileModule(fs.readFileSync(new URL('../src/lib/projectChildProgressWeightStore.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext(code,{exports,require:name=>{if(!modules[name])throw Error(name);return modules[name];},navigator:{get onLine(){return online;}},window:{addEventListener:(key,cb)=>ev.set(key,cb),removeEventListener:key=>ev.delete(key)}});
const conf={parentId:'P',revision:1,childIds:['a'],basisPoints:[10000]};
const snap=(cache=false,pending=false)=>({metadata:{fromCache:cache,hasPendingWrites:pending},docs:[{id:'P',data:()=>conf}]});
const rows=[{id:'a',parentId:'P'}];
let last=null,n=0;
const stop=exports.observeProjectProgressWeights('p','u',data=>{last=data;n++},()=>{last=null});
weightWatch.callback(snap(true));catalogWatch.value(rows,'server');assert.equal(last,null);
weightWatch.callback(snap());assert(last);assert.equal(last.configs.get('P').basisPoints.a,10000);
catalogWatch.unconfirmed();assert.equal(last,null);
catalogWatch.value(rows,'server');assert(last,'catalog alone recovers without a new weights snapshot');
weightWatch.callback(snap(true));assert.equal(last,null,'cache metadata must not retain stale progress');
weightWatch.callback(snap());assert(last,'weights alone recovers');
weightWatch.callback(snap(false,true));assert.equal(last,null);
weightWatch.callback(snap());assert(last);
catalogWatch.value(rows,'offline');assert.equal(last,null);
catalogWatch.value(rows,'server');assert(last);
const previous=weightWatch;online=false;ev.get('offline')();assert.equal(last,null);assert(previous.closed);
previous.callback(snap());assert.equal(last,null);
online=true;ev.get('online')();assert.equal(last,null);weightWatch.callback(snap());catalogWatch.value(rows,'server');assert(last);
const old=weightWatch;user={uid:'other'};displayUid='other';authCb();assert.equal(last,null);old.callback(snap());assert.equal(last,null);
stop();assert.equal(ev.size,0);
console.log('PASS independent catalog/weight cache, pending, loss, recovery, offline/reconnect, account scope; server confirmations='+n);
