import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {desktopRefreshProblem as check} from '../src/utils/desktopRefreshGate.ts';
const known={ready:true,online:true,draft:false,dirty:false,pending:false,busy:false,failed:false};
assert.equal(check(known,'clean'),undefined);
for (const key of ['draft','dirty','pending','busy','failed']) assert.ok(check({...known,[key]:true},'clean'),key);
for (const key of ['online','ready']) assert.ok(check({...known,[key]:false},'clean'),key);
for (const chat of ['unknown','pending']) assert.ok(check(known,chat),chat);
const src=readFileSync('src/App.tsx','utf8');
const entry=src.slice(src.indexOf('    const request = async () => {',src.indexOf('const desktopRefreshInputs')),
  src.indexOf("    document.addEventListener('input', track, true)"));
async function run({first,late,chat='clean',switching=false,error=false}={}){
 const notices=[];let reloads=0, gets=0;
 const scope={current:'a'}, bridge={};
 const sandbox={bridge,activeProjectIdRef:scope,desktopRefreshBusy:{current:false},
  desktopRefreshCheck:{current:()=>gets?late:first},getCurrentRealFirebaseUser:()=>({uid:'u'}),
  getChatRefreshOutboxState:async()=>{gets++;if(switching)scope.current='b';if(error)throw Error('unknown');return chat;},
  window:{alert:x=>notices.push(x),location:{reload:()=>reloads++}}};
 vm.createContext(sandbox);
 await vm.runInContext(entry+'\nbridge.hNLRequestSafeReloadV1=request; request()',sandbox);
 return {notices,reloads,gets};
}
assert.deepEqual(await run(),{notices:[],reloads:1,gets:1});
for(const c of [{first:'dirty'}, {first:'pending'}, {first:'offline'}, {first:'failed'},{first:'unknown'},
  {late:'new write'},{chat:'unknown'},{chat:'pending'},{switching:true},{error:true}]){
 const result=await run(c);assert.equal(result.reloads,0);assert.equal(result.notices.length,1);
}
console.log('PASS actual web callback (synthetic state), clean only; local/pending/failure/unknown or scope changes stay on the page');
