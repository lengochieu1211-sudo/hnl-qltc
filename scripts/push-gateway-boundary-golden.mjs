import assert from 'node:assert/strict';
import worker from '../cloudflare/push-gateway/worker.mjs';
let n=0;
const env={PUSH_MODE:'DEV',FIREBASE_DEV_PROJECT_ID:'hnl-qltc-dev',DB:{},ALLOWED_ORIGIN:'https://hnl-qltc-dev.web.app'};
const req=(origin,method='POST',auth='')=>new Request('https://dev-push.example/v1/business-event',{method,headers:{Origin:origin,Authorization:auth}});
async function test(name,run){await run();n++;console.log('PASS '+name);}
await test('default or missing worker config refuses all',async()=>assert.equal((await worker.fetch(req(env.ALLOWED_ORIGIN),{})).status,503));
await test('PROD explicitly refuses',async()=>assert.equal((await worker.fetch(req(env.ALLOWED_ORIGIN),{...env,FIREBASE_DEV_PROJECT_ID:'com-example-qlct-61329'})).status,503));
await test('other project even DEV rejected',async()=>assert.equal((await worker.fetch(req(env.ALLOWED_ORIGIN),{...env,FIREBASE_DEV_PROJECT_ID:'some-other-dev'})).status,503));
await test('production origin rejected',async()=>assert.equal((await worker.fetch(req('https://hnlqltc.web.app'),env)).status,403));
await test('no auth rejected before Google calls',async()=>assert.equal((await worker.fetch(req(env.ALLOWED_ORIGIN),env)).status,401));
await test('preflight only recognized origin',async()=>assert.equal((await worker.fetch(req(env.ALLOWED_ORIGIN,'OPTIONS'),env)).status,204));
console.log(n+' gateway boundary tests PASS');
