// Plain Node/TSX entry paths (backup, XLSX, APK/EXE gates) have no Vite env.
import assert from 'node:assert/strict';
const originalFetch=globalThis.fetch;
let requests=0;
globalThis.fetch=async()=>{requests++;throw Error('unexpected request from disabled push');};
try{
  const push=await import('../src/lib/webPushTransport.ts');
  assert.equal(push.pushGatewayConfigured(),false,'no Vite gateway in plain Node');
  assert.equal(push.pushTransportConfigured(),false,'default-off transport');
  await assert.rejects(()=>push.resolvePushEvent('fixture','a'.repeat(64),new AbortController().signal),/PUSH_UNAVAILABLE/);
  assert.equal(requests,0,'import and disabled resolution cannot make any requests');
  console.log('P12 plain Node transport import and disabled configuration PASS');
}finally{globalThis.fetch=originalFetch;}
