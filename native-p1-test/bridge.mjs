import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDocFromServer, setDoc, runTransaction } from 'firebase/firestore';

const host = '127.0.0.1', port = 4818;
const emulatorPort = Number(process.env.HNL_P1_FIRESTORE_PORT ?? '4800');
if (!Number.isSafeInteger(emulatorPort) || emulatorPort < 1024 || emulatorPort > 65535 || emulatorPort === port) {
  throw new Error('Need a separate local Emulator port');
}
if (process.env.FIRESTORE_EMULATOR_HOST &&
    process.env.FIRESTORE_EMULATOR_HOST !== host + ':' + emulatorPort) {
  throw new Error('Refusing any non-fixture Firestore endpoint');
}
const control = process.env.HNL_P1_TEST_CONTROL === '1';
const env = await initializeTestEnvironment({
  projectId: 'demo-hnl-native-p1-fixture',
  firestore: { host, port: emulatorPort, rules: readFileSync(new URL('./fixture.rules', import.meta.url), 'utf8') },
});
const row = db => doc(db, 'demo/v1');
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  const snapshot = await getDocFromServer(row(db));
  if (!snapshot.exists()) await setDoc(row(db), { quantity: '12', unit: 'm²', revision: 1 });
});
const db = env.authenticatedContext('p1-fixture-editor').firestore();
const quantityOk = s => typeof s === 'string' && /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,4})?$/.test(s);
const revOk = n => Number.isSafeInteger(n) && n >= 1;
const idOk = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const reply = (res, status, value) => {
  // One fixture request per socket: removing adb reverse must really cut the
  // next request instead of reusing a previously forwarded keep-alive socket.
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Connection': 'close' });
  res.end(JSON.stringify(value));
};
const readBody = async req => {
  const body = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1024) return null;
    body.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(body).toString('utf8')); } catch { return null; }
};
function snapshotOf(snap) {
  const d = snap.data();
  if (!d || d.unit !== 'm²' || !quantityOk(d.quantity) || !revOk(d.revision)) throw new Error('Invalid fixture snapshot');
  return { quantity: d.quantity, unit: d.unit, revision: d.revision };
}
let dropOne = false;
let allowWrite = true;
const stats = { reads: 0, writes: 0 };
const app = createServer(async (req, res) => {
  if (req.headers.host !== host + ':' + port || req.headers.origin) return reply(res, 403, {error:'loopback_test_only'});
  try {
    if (control && req.method === 'POST' && req.url === '/_test/drop-ack-once') {
      dropOne = true; return reply(res, 200, {armed:true});
    }
    if (control && req.method === 'POST' && req.url === '/_test/block-writes') {
      allowWrite = false; return reply(res, 200, {blocked:true});
    }
    if (control && req.method === 'POST' && req.url === '/_test/allow-writes') {
      allowWrite = true; return reply(res, 200, {blocked:false});
    }
    if (control && req.method === 'GET' && req.url === '/_test/stats') {
      return reply(res, 200, stats);
    }
    if (req.url !== '/v1/quantity') return reply(res, 404, {error:'fixture_route_not_found'});
    if (control) {
      const tag = req.headers['x-hnl-pilot-client'];
      console.log('fixture request', tag === 'android' || tag === 'windows' ? tag : 'other', req.method, '/v1/quantity');
    }
    if (req.method === 'GET') {
      stats.reads += 1;
      return reply(res, 200, snapshotOf(await getDocFromServer(row(db))));
    }
    if (req.method !== 'POST') return reply(res, 405, {error:'method_not_allowed'});
    stats.writes += 1;
    if (!allowWrite) return reply(res, 403, {error:'fixture_edit_blocked'});
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
      return reply(res, 415, {error:'expected_json'});
    }
    const body = await readBody(req);
    if (!body || !idOk(body.opId) || !revOk(body.baseRevision) || !quantityOk(body.quantity) ||
        Object.keys(body).length !== 3) return reply(res, 400, {error:'invalid_fixture_edit'});
    const { opId, baseRevision, quantity } = body;
    const receipt = doc(db, 'demo/v1/receipts', opId.toLowerCase());
    const outcome = await runTransaction(db, async tx => {
      const current = snapshotOf(await tx.get(row(db)));
      const prior = await tx.get(receipt);
      if (prior.exists()) {
        const data = prior.data();
        if (data.baseRevision !== baseRevision || data.quantity !== quantity) {
          return {status:422,value:{error:'operation_id_reused'}};
        }
        return {status:200,value:{outcome:'duplicate',snapshot:{quantity:data.quantity,unit:current.unit,revision:data.baseRevision + 1}}};
      }
      if (current.revision !== baseRevision) return {status:409,value:{outcome:'conflict',snapshot:current}};
      const snapshot = {quantity, unit:current.unit, revision:current.revision + 1};
      tx.update(row(db), {quantity,revision:snapshot.revision});
      tx.set(receipt, {baseRevision,quantity});
      return {status:200,value:{outcome:'applied',snapshot}};
    }).catch(async error => {
      if (error.code !== 'permission-denied') throw error;
      // In an emulator transaction, a concurrent committed revision can reject
      // the stale write at the fixture rule before the SDK reports conflict.
      // Never assume "permission denied" alone is a stale write.
      try {
        const prior = await getDocFromServer(receipt);
        const current = snapshotOf(await getDocFromServer(row(db)));
        if (prior.exists()) {
          const data = prior.data();
          return data.baseRevision === baseRevision && data.quantity === quantity
            ? {status:200,value:{outcome:'duplicate',snapshot:{quantity:data.quantity,unit:current.unit,revision:data.baseRevision+1}}}
            : {status:422,value:{error:'operation_id_reused'}};
        }
        if (current.revision !== baseRevision) return {status:409,value:{outcome:'conflict',snapshot:current}};
      } catch (readError) {
        if (readError.code !== 'permission-denied') throw readError;
      }
      return {status:403,value:{error:'fixture_edit_blocked'}};
    });
    if (dropOne && outcome.value.outcome === 'applied') {
      dropOne = false;
      req.socket.destroy(); // only test mode can arm this; commit has already completed.
      return;
    }
    return reply(res, outcome.status, outcome.value);
  } catch (error) {
    console.error('Fixture route failed:', error.code ?? error.name);
    if (!res.headersSent && !res.destroyed) return reply(res, 503, {error:'fixture_emulator_unavailable'});
  }
});
app.requestTimeout = 5000;
app.headersTimeout = 4000;
app.listen(port, host, () => console.log('TEST Firestore emulator bridge listening at loopback /v1/quantity.'));
const shutdown = () => app.close(async () => { await env.cleanup(); process.exit(0); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

