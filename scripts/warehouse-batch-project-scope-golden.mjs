import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const start = source.indexOf('  const beginWarehouseBatchScope =');
const end = source.indexOf('  // Handlers for Work Volume', start);
assert(start >= 0 && end > start, 'Missing warehouse batch handlers');
const handlers = stripTypeScriptTypes(source.slice(start, end));

function fixture(mode, change, trusted = false) {
  const state = { project: 'A', actor: 'u1', switching: false };
  const called = [];
  const create = new Function('state', 'mode', 'change', 'called', 'trusted', `
    const activeProjectId = 'A';
    const activeProjectIdRef = { get current() { return state.project; } };
    const switchingProjectRef = { get current() { return state.switching; } };
    const trashSettingsRef = { current: {} };
    const getCurrentRealFirebaseUser = () => state.actor ? { uid: state.actor } : null;
    const present = { inventory: mode === 'update' ? [{id:'a',unit:'Cái'},{id:'b',unit:'Cái'}] : [] };
    const navigator = { onLine: true };
    const FIREBASE_ONLY_RUNTIME = true;
    const TRUSTED_WAREHOUSE_DEMO_MODE = trusted;
    const isProjectRoleResolved = true, currentUserRole = 'ADMIN';
    const canDeleteBusinessData = () => true, canImportData = () => true;
    const areSameUnit = (a,b) => a === b, prepareInventoryLedgerItem = x => x;
    const hit = async (op, project, id) => {
      called.push([op,project,id]);
      await Promise.resolve();
      if (called.length === 1) change?.(state);
    };
    const softDeleteWarehouseTransactionAtomic = (p,id) => hit('delete',p,id);
    const updateWarehouseTransactionAtomic = (p,id) => hit('update',p,id);
    const commitWarehouseTransactionAtomic = (p,item) => hit('create',p,item.id);
    const trustedImportDemo = (p,items) => hit('trusted',p,items.length);
    const updateAppData = () => { throw Error('Unexpected local mutation'); };
    ${handlers}
    return { handleImportInventory, handleDeleteMultipleInventory };
  `);
  const h = create(state, mode, change, called, trusted);
  const run = () => mode === 'delete' ? h.handleDeleteMultipleInventory(['a','b'])
    : h.handleImportInventory([{id:'a',unit:'Cái'},{id:'b',unit:'Cái'}]);
  return { state, called, run };
}
for (const mode of ['create','update','delete']) {
  const normal=fixture(mode);
  await normal.run();
  assert.deepEqual(normal.called, [[mode,'A','a'],[mode,'A','b']]);
  for (const change of [s=>{s.project='B'},s=>{s.actor='u2'},s=>{s.switching=true}]) {
    const switched=fixture(mode,change);
    await assert.rejects(switched.run(),/xác nhận cho 1 phiếu/);
    assert.deepEqual(switched.called,[[mode,'A','a']]);
  }
  const oldHandler=fixture(mode);
  oldHandler.state.project='B';
  await assert.rejects(oldHandler.run(),/xác nhận cho 0 phiếu/);
  assert.deepEqual(oldHandler.called,[],'Old callback cannot start a batch in project B');
}
const trusted=fixture('create',s=>{s.project='B'},true);
await assert.rejects(trusted.run(),/xác nhận cho 2 phiếu/);
assert.deepEqual(trusted.called,[['trusted','A',2]]);
console.log('PASS warehouse batch project/account scope; no real Firestore writes');
