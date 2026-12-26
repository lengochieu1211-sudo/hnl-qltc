import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const get=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const manager=get('src/components/ProjectManagerModal.tsx'), app=get('src/App.tsx');
const a=manager.indexOf('      let payload: any = null;', manager.indexOf('for (const [projectIndex, projectId]'));
const b=manager.indexOf('      const projectName = payload.projectName',a);
assert.ok(a>=0 && b>a);
const select=new Function('projectId','activeId','projects','buildCanonicalActiveBackupSnapshot','fetchProjectFromCloud','getCloudPayload','fullAppData','normalizeImportedData','return (async()=>{'+manager.slice(a,b).replace('payload: any','payload')+';return payload;})()');
const server={inventory:[{id:'existing'},{id:'new-on-server'}]};
const localTombstones={inventory_old:1704100000000};
const call=(activeId, canonical)=>select('P',activeId,[],canonical,async(_p, options)=>{assert.equal(options.serverOnly,true);return server;},p=>p,{inventory:[{id:'existing'}]},p=>p);
assert.equal((await call('P',async p=>{assert.equal(p,'P');return {...server,tombstones:localTombstones};})).inventory.length,2);
assert.deepEqual((await call('P',async()=>({...server,tombstones:localTombstones}))).tombstones,localTombstones);
assert.equal((await call('other',undefined)).inventory.length,2);
await assert.rejects(call('P',undefined),/Không có bộ xác minh/);
await assert.rejects(call('P',async()=>{throw Error('server unavailable');}),/server unavailable/);
assert.match(manager,/appendProjectBackupDump\(data, projectId, payload, floorPlansForBackup, sharedSettings/);
assert.match(get('src/utils/projectBackupSerialization.ts'),/put\('construction_tombstones',JSON.stringify\(payload.tombstones\)\)/);
const c=app.slice(app.indexOf('const buildFirebaseOnlyCanonicalBackupSnapshot'),app.indexOf('const buildSingleProjectBackupObject'));
assert.match(c,/fetchProjectFromCloud\(projectId, \{ serverOnly: true, forBackup: true \}\);\s*assertActiveSnapshotScope\(\);/);
assert.match(c,/reconcileBackupSnapshot\(cloudPayload, localSnapshot\)/);
assert.equal((app.match(/buildCanonicalActiveBackupSnapshot=\{buildFirebaseOnlyCanonicalBackupSnapshot\}/g)||[]).length,2);
const old='data:image/png;base64,T0xE', current='data:image/png;base64,TkVX';
for(const source of [manager,app]){
 const h=source.indexOf('const hydrateFloorPlansForBackup');
 const s=source.indexOf('    const result:',h), e=source.indexOf('    return result;',s)+18;
 const body=source.slice(s,e).replace(/const result: (?:any|FloorPlan)\[\]/,'const result').replace('plan as any','plan');
 const exec=new Function('projectId','plans','sourcePlans','onPlanProgress','isFloorPlanCloudBinaryReady','loadFloorPlanImageFromCloud','return (async()=>{'+body+'})()');
 const plan={id:'F1',imageUrl:old,storagePath:'fixture-v2',imageCloudRevision:2};
 const run=(p,ready,read)=>exec('P',[p],[p],undefined,()=>ready,read);
 for(const read of [async()=>null,async()=>{throw Error('offline');}]){
  let downloaded=0;
  await assert.rejects(async()=>{await run(plan,true,read);downloaded++;},/Chưa xác minh được ảnh mặt bằng/);
  assert.equal(downloaded,0);
 }
 assert.deepEqual((await run(plan,true,async()=>current))[0],{...plan,imageUrl:current});
 assert.equal((await run({id:'local',imageUrl:old},false,async()=>assert.fail('Cloud called for local-only')))[0].imageUrl,old);
}
console.log('PASS: canonical Manager backup scope, tombstones, fail-closed Manager and App bitmap hydration');
