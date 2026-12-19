import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const url = 'http://127.0.0.1:4818';
const call = async (route, method = 'GET', value) => {
  const res = await fetch(url + route, {
    method, signal:AbortSignal.timeout(8000),
    ...(value ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(value)} : {}),
  });
  return {status:res.status,value:await res.json()};
};
const path = '/v1/quantity';
const snapshot = async () => (await call(path)).value;
assert.deepEqual(await snapshot(), {quantity:'12',unit:'m²',revision:1});
const edit = {opId:randomUUID(),baseRevision:1,quantity:'13.5'};
assert.equal((await call('/_test/drop-ack-once','POST')).status,200);
await assert.rejects(call(path,'POST',edit));
assert.deepEqual(await snapshot(), {quantity:'13.5',unit:'m²',revision:2});
assert.deepEqual(await call(path,'POST',edit),{status:200,value:{outcome:'duplicate',snapshot:{quantity:'13.5',unit:'m²',revision:2}}});
assert.equal((await call(path,'POST',{...edit,quantity:'14'})).status,422);
assert.equal((await call(path,'POST',{...edit,opId:randomUUID(),quantity:'8.55555'})).status,400);
assert.deepEqual(await call(path,'POST',{opId:randomUUID(),baseRevision:1,quantity:'18'}),
  {status:409,value:{outcome:'conflict',snapshot:{quantity:'13.5',unit:'m²',revision:2}}});
assert.equal((await call('/_test/block-writes','POST')).status,200);
const edit2={opId:randomUUID(),baseRevision:2,quantity:'16'};
assert.equal((await call(path,'POST',edit2)).status,403);
assert.equal((await snapshot()).quantity,'13.5');
assert.equal((await call('/_test/allow-writes','POST')).status,200);
const [a,b]=await Promise.all([call(path,'POST',edit2),call(path,'POST',{...edit2,opId:randomUUID(),quantity:'19'})]);
assert.deepEqual([a.status,b.status].sort(),[200,409]);
assert.equal((await snapshot()).revision,3);
assert.deepEqual(await call(path,'POST',edit),{status:200,value:{outcome:'duplicate',snapshot:{quantity:'13.5',unit:'m²',revision:2}}});
assert.equal((await snapshot()).revision,3,'Late ACK must not revert the authoritative row');
assert.equal((await call('/other-project/v1/quantity')).status,404);
const crossOrigin = await fetch(url + path,{headers:{Origin:'http://127.0.0.1:9999'}});
assert.equal(crossOrigin.status,403);
console.log('PASS Firestore Emulator bridge: one revision after dropped ACK, duplicate, payload reuse, invalid decimal, conflict, deny, same-base race and loopback-only.');

