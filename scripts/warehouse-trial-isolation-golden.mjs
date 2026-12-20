import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {changeTrial,startTrial,trialTotals} from '../warehouse-trial/model.mjs';

const issue=(state,qty)=>changeTrial(state,{action:'create',type:'out',qty});
const receipt=(state,qty)=>changeTrial(state,{action:'create',type:'in',qty});
const before=startTrial();
assert.deepEqual(trialTotals(before),{display:2200,available:2200});
let state=issue(before,1000);
assert.deepEqual(trialTotals(state),{display:1200,available:1200});
assert.equal(before.rows.length,0);
state=changeTrial(state,{action:'edit',id:1,type:'out',qty:2000});
assert.equal(trialTotals(state).available,200);
assert.throws(()=>changeTrial(state,{action:'edit',id:1,type:'out',qty:2400}),{code:'TRIAL_INSUFFICIENT_STOCK'});
assert.equal(trialTotals(changeTrial(state,{action:'delete',id:1})).available,2200);
state=issue(receipt(startTrial(),500),2500);
assert.throws(()=>changeTrial(state,{action:'delete',id:1}),{code:'TRIAL_INSUFFICIENT_STOCK'});
assert.equal(trialTotals(state).available,200);
const mismatch=startTrial('balance-zero');
assert.deepEqual(trialTotals(mismatch),{display:2200,available:0});
assert.throws(()=>issue(mismatch,1000),{code:'TRIAL_INSUFFICIENT_STOCK'});
assert.deepEqual(mismatch.rows,[]);
for (const qty of [0,-1,1.03,NaN,Infinity,1e9]) assert.throws(()=>issue(before,qty),{code:'TRIAL_QUANTITY'});
assert.throws(()=>startTrial('PROD'),{code:'TRIAL_SCENARIO'});
const html=readFileSync('warehouse-trial/index.html','utf8');
assert(html.includes("connect-src 'none'")&&html.includes("form-action 'none'")&&html.includes("worker-src 'none'"));
assert(!html.includes('https://')&&!html.includes('http://'));
const code=['trial','model'].map(x=>readFileSync(`warehouse-trial/${x}.mjs`,'utf8')).join('\n');
assert(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|serviceWorker|innerHTML)\b/.test(code));
assert.equal((code.match(/^import /gm)||[]).length,1);
const sw=readFileSync('public/sw.js','utf8');
assert(sw.indexOf("url.pathname.startsWith('/warehouse-trial/')")<sw.indexOf("// Navigation & HTML document requests"));
if(process.argv.includes('--dev-dist')){
 for(const p of ['index.html','trial.css','trial.mjs','model.mjs']) {
  assert.deepEqual(readFileSync(`dist/warehouse-trial/${p}`),readFileSync(`warehouse-trial/${p}`));
 }
 assert(!readFileSync('dist/sw-assets.json','utf8').includes('warehouse-trial'));
}
if(process.argv.includes('--prod-dist'))assert(!existsSync('dist/warehouse-trial'),'PROD must not package trial files');
console.log('PASS isolated warehouse trial: CRUD, stock mismatch, no network/storage, non-mutating failure, and service-worker isolation');
