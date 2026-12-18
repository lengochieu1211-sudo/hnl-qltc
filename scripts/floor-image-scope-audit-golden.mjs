import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const floor=readFileSync(new URL('../src/components/FloorPlanDefectTab.tsx',import.meta.url),'utf8');
const start=app.indexOf('  const handleUpdateFloorPlanImage = ');
const end=app.indexOf('  const handleUseExistingFloorPlanAsset',start);
assert(start>=0&&end>start);
const handler=stripTypeScriptTypes(app.slice(start,end));
function fixture(o={}) {
 const state={project:'A',uid:'u1',present:{floorPlans:[{id:'F',imageUrl:'old',revision:7}]}};
 const staged=[],diagnostics=[],queued=[];
 const build=new Function('state','o','staged','diagnostics','queued',`
 const activeProjectId='A', activeProjectIdRef={get current(){return state.project}};
 const switchingProjectRef={get current(){return Boolean(state.switching)}};
 const FIREBASE_ONLY_RUNTIME=true,businessDataSource=o.source||'cloud';
 const isProjectRoleResolved=true,currentUserRole='ADMIN',canManageFloorPlanStructure=()=>true;
 const floorPlans=state.present.floorPlans,getCurrentRealFirebaseUser=()=>({uid:state.uid});
 const stageFloorPlanImageOutbox=async (project,id,revision,url)=>{staged.push([project,id,revision,url]);if(o.fail) throw Error('fixture outbox');o.stage?.(state);};
 const appendRuntimeDiagnostic=e=>diagnostics.push(e),updateAppData=fn=>queued.push(fn),toLocalDateInputValue=()=> '2026-12-18';
 ${handler}
 return handleUpdateFloorPlanImage;
 `);
 return {run:build(state,o,staged,diagnostics,queued),apply:()=>{for(const fn of queued)state.present=fn(state.present)},state,staged,diagnostics,queued};
}
const bad=fixture({fail:true});await assert.rejects(bad.run('F','new'),/Ảnh chưa được thay/);assert.equal(bad.queued.length,0);
assert.equal(bad.diagnostics[0].code,'OUTBOX_STAGE_FAILED');
for(const stage of [s=>{s.project='B'},s=>{s.uid='u2'},s=>{s.switching=true}]){
 const f=fixture({stage});await assert.rejects(f.run('F','new'),/Dự án hoặc tài khoản/);assert.equal(f.queued.length,0);assert.equal(f.staged[0][0],'A');
}
const old=fixture();old.state.project='B';await assert.rejects(old.run('F','new'),/Dự án hoặc tài khoản/);assert.equal(old.staged.length,0);
const readonly=fixture({source:'legacy-migration-fallback'});await assert.rejects(readonly.run('F','new'),/chỉ đọc/);
const ok=fixture();await ok.run('F','new');ok.apply();assert.equal(ok.state.present.floorPlans[0].imageUrl,'new');assert.equal(ok.state.present.floorPlans[0].imageUploadState,'pending');
const during=fixture();await during.run('F','new');during.state.project='B';during.apply();assert.equal(during.state.present.floorPlans[0].imageUrl,'old');
for(const exp of ['existingFloor.id, pendingDxfImport.cadFloorPlanDataUrl','effectiveTargetIds[0], planUrl']){
 const i=floor.indexOf('await onUpdateFloorPlanImage('+exp+');');assert(i>=0);
 assert(floor.slice(i-25,i).includes('try {'));assert(floor.slice(i,i+350).includes('catch (error)'));assert(floor.slice(i,i+350).includes('return;'));
}
assert(floor.includes('Chưa xác nhận đồng bộ lên máy chủ'));
console.log('PASS single floor replacement: local staging required, project/account scope, no false Cloud success');

const backupStart=app.indexOf('  const hydrateFloorPlansForBackup =');
const backupEnd=app.indexOf('\n  };',backupStart)+5;
assert(backupStart>=0&&backupEnd>backupStart);
const backupSource=stripTypeScriptTypes(app.slice(backupStart,backupEnd));
const runBackup=new Function('plan','cloud',`
 const isFloorPlanCloudBinaryReady=p=>p.imageUploadState==='ready';
 const loadFloorPlanImageFromCloud=async()=>cloud instanceof Error?Promise.reject(cloud):cloud;
 const fetch=()=>{throw Error('Unexpected network fallback in fixture');};
 const blobToBackupDataUrl=()=>{throw Error('Unexpected blob fallback in fixture');};
 ${backupSource}
 return hydrateFloorPlansForBackup('fixture',[plan]);
`);
const oldCache='data:image/png;base64,T0xE', current='data:image/png;base64,TkVX';
const ready={id:'f',floorName:'Tầng 1',storagePath:'v2',imageCloudRevision:2,imageUploadState:'ready',imageUrl:oldCache};
await assert.rejects(runBackup(ready,new Error('fixture R2 error')),/Không xuất JSON bằng ảnh cũ/);
await assert.rejects(runBackup(ready,'not-image'),/Không xuất JSON bằng ảnh cũ/);
assert.deepEqual(await runBackup(ready,current),[{...ready,imageUrl:current}]);
const pending={id:'local',imageUploadState:'pending',imageUrl:oldCache};
assert.deepEqual(await runBackup(pending,null),[pending],'Local pending image remains portable');
console.log('PASS backup uses verified authoritative floor image; does not package stale cache');
