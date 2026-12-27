import vm from 'node:vm';import fs from 'node:fs';import assert from 'node:assert/strict';
const store=new Map(),handlers={},visible=[],opened=[];
const self={location:{origin:'https://hnl-qltc-dev.web.app'},addEventListener:(name,fn)=>handlers[name]=fn,
 registration:{showNotification:async(title,options)=>visible.push({title,options})},clients:{openWindow:async url=>opened.push(url)}};
const indexedDB={open:()=>{let req={};queueMicrotask(()=>{req.result={close(){},transaction(){let tx={objectStore(){return {get(key){return {result:store.get(key)}}}}};queueMicrotask(()=>tx.oncomplete());return tx;}};req.onsuccess();});return req;}};
vm.runInNewContext(fs.readFileSync('public/hnl-push/sw.js','utf8'),{self,indexedDB,URL,Object,Array,Boolean,Promise});
const eventId='a'.repeat(64),deliveryKey='b'.repeat(64);
async function push(data){let pending;handlers.push({data:{json:()=>({data})},waitUntil:p=>pending=p});await pending;}
const data={environment:'DEV',eventId,deliveryKey,group:'crew'};let n=0;
async function test(name,fn){await fn();console.log('PASS '+name);n++;}
await test('default all off silent',async()=>{await push(data);assert.equal(visible.length,0)});
store.set('activeUid','a');store.set(deliveryKey,{uid:'a',groups:['crew']});
await test('only selected crew',async()=>{await push({...data,group:'warehouse_in'});assert.equal(visible.length,0);await push(data);assert.equal(visible.length,1);});
await test('other account suppressed',async()=>{store.set('activeUid','b');await push(data);assert.equal(visible.length,1)});
await test('logout suppressed',async()=>{store.set('activeUid','');await push(data);assert.equal(visible.length,1)});
await test('all off suppressed',async()=>{store.set('activeUid','a');store.set(deliveryKey,{uid:'a',groups:[]});await push(data);assert.equal(visible.length,1)});
await test('wrong env or malformed ID ignored',async()=>{await push({...data,environment:'PROD'});await push({...data,eventId:'../x'});assert.equal(visible.length,1)});
await test('click only opaque ID same origin',async()=>{let pending;handlers.notificationclick({notification:{data:{eventId},close(){}},waitUntil:p=>pending=p});await pending;assert.equal(opened[0],'https://hnl-qltc-dev.web.app/?hnlPushEvent='+eventId);});
console.log(n+' worker tests PASS');
