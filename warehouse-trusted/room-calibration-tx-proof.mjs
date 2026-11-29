/** Recalibration transaction proof: disposable emulator ONLY. Shared DEV
 * computation is used unchanged; no endpoint, UI, or deployment wiring.
 * Requires an existing source-bound calibration. First calibration requires
 * separate authoritative asset dimensions, NOT trusted client dimensions. */
import {createHash} from 'node:crypto';
import {assertWarehouseRole} from './security.mjs';
import {verifyFloorOriginal} from './room-calibration-source-proof.mjs';
import {createFloorMetricCalibration,getValidFloorMetricCalibration} from '../src/utils/highlightMetricGeometry.ts';
import {previewFloorCalibrationQuantities} from '../src/utils/roomQuantityAutoUpdate.ts';
const PROJECT='demo-hnl-qltc-calibration-tx';
const fail=code=>{throw new Error(code)};
const id=x=>typeof x==='string'&&x.length>0&&x.trim()===x&&x!=='.'&&x!=='..'&&!x.includes('/')&&!/^__.*__$/.test(x)&&Buffer.byteLength(x,'utf8')<=1500;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const active=x=>x&&x.deleted!==true&&x.deletedAt==null;
const versioned=x=>Number.isSafeInteger(x.revision)&&x.revision>=0&&x.revision<Number.MAX_SAFE_INTEGER&&Number.isSafeInteger(x.updatedAt)&&x.updatedAt>=0&&x.updatedAt<Number.MAX_SAFE_INTEGER;
const canonical=x=>JSON.stringify(x,(_key,v)=>obj(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
const digest=x=>createHash('sha256').update(canonical(x)).digest('hex');
const MAX_ROOMS=1200,MAX_CATALOG=600,MAX_CHANGED=399;
function validateInput(input){
 if(!obj(input)||Object.keys(input).sort().join(',')!=='actualMetres,first,second')fail('CALIBRATION_INVALID_INPUT');
 for(const p of [input.first,input.second])if(!obj(p)||Object.keys(p).sort().join(',')!=='x,y'||![p.x,p.y].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=100))fail('CALIBRATION_INVALID_INPUT');
 if(typeof input.actualMetres!=='number'||!Number.isFinite(input.actualMetres)||input.actualMetres<=0||input.actualMetres>1000000)fail('CALIBRATION_INVALID_INPUT');
}
async function run({db,actor,projectId,floorId,input,expectedToken},commit,serverSource){
 if(process.env.GCLOUD_PROJECT!==PROJECT||process.env.FIREBASE_PROJECT_ID!==PROJECT||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')fail('CALIBRATION_EMULATOR_ONLY');
 if(!db||!id(projectId)||!id(floorId)||!id(actor?.uid)||!id(actor?.email))fail('CALIBRATION_INVALID_REQUEST');
 validateInput(input);
 if(commit&&(typeof expectedToken!=='string'||!/^\w{64}$/.test(expectedToken)))fail('CALIBRATION_TOKEN_REQUIRED');
 const root='projects/'+projectId;
 return db.runTransaction(async tx=>{
  const read=async(path)=>{const s=await tx.get(db.doc(path));return s.exists?s.data():null};
  const [project,emailMembership,uidMembership,floor,roomSnap,catSnap]=await Promise.all([
   read(root),read(root+'/members/'+actor.email.trim().toLowerCase()),read(root+'/members/'+actor.uid),read(root+'/floor_plans/'+floorId),
   tx.get(db.collection(root+'/rooms').where('floorId','==',floorId).limit(MAX_ROOMS+1)),
   tx.get(db.collection(root+'/work_volumes').limit(MAX_CATALOG+1))
  ]);
  assertWarehouseRole({project,emailMembership,uidMembership,actor,permission:'ADMIN'});
  if(!active(floor)||floor.id!==floorId||!versioned(floor)||floor.imageOfflineStale)fail('CALIBRATION_FLOOR_INVALID');
  if(roomSnap.size>MAX_ROOMS||catSnap.size>MAX_CATALOG)fail('CALIBRATION_READ_LIMIT');
  const rows=snap=>snap.docs.map(d=>{const row=d.data();if(row.id!==d.id||!id(row.id))fail('CALIBRATION_IDENTITY_MISMATCH');return row}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const allRooms=rows(roomSnap),allCatalog=rows(catSnap);
  const rooms=allRooms.filter(active),catalog=allCatalog.filter(active);
  if(rooms.some(row=>!versioned(row)||row.floorId!==floorId||row.subItemProgressMigrated===true))fail('CALIBRATION_ROOM_REVIEW_REQUIRED');
  const prior=floor.highlightMetricCalibration;
  // The old isolated proof remains for regression. The verified-source variant
  // is internal only and never accepts dimensions or a reader from client input.
  const verified=serverSource?await verifyFloorOriginal({projectId,floor,readOriginal:serverSource.readOriginal,decodeOriginal:serverSource.decodeOriginal}):null;
  if(!prior&&!verified)fail('CALIBRATION_FIRST_SOURCE_REVIEW_REQUIRED');
  const dimensions=verified?{width:verified.width,height:verified.height}:{width:prior.sourceWidthPx,height:prior.sourceHeightPx};
  if(prior&&!getValidFloorMetricCalibration(floor,dimensions).valid)fail('CALIBRATION_SOURCE_CHANGED');
  const proposed=createFloorMetricCalibration(floor,dimensions,input.first,input.second,input.actualMetres,floor.updatedAt+1);
  if(!proposed)fail('CALIBRATION_INVALID_INPUT');
  const plan=previewFloorCalibrationQuantities(floor,proposed,rooms,catalog);
  if(!plan)fail('CALIBRATION_INVALID_PLAN');
  if(plan.changedRooms.size>MAX_CHANGED||Buffer.byteLength(canonical([...plan.changedRooms]),'utf8')>5*1024*1024)fail('CALIBRATION_WRITE_LIMIT');
  // Include every query member, not just changed rooms; added/moved/deleted
  // rooms, catalog edits, image changes and unrelated room edits invalidate.
  const token=digest([projectId,actor.uid,floor,allRooms,allCatalog,input,plan.token,verified]);
  if(!commit)return {token,changes:plan.changes,changedRooms:plan.changedRooms.size,scannedRooms:rooms.length,calibration:proposed};
  if(token!==expectedToken)fail('CALIBRATION_PREVIEW_STALE');
  const now=Math.max(Date.now(),floor.updatedAt+1);
  const patchMeta=old=>({revision:old.revision+1,updatedAt:Math.max(now,old.updatedAt+1),updatedByUid:actor.uid,updatedByEmail:actor.email.trim().toLowerCase()});
  for(const [roomId,next] of plan.changedRooms){
   const old=rooms.find(r=>r.id===roomId);if(!old)fail('CALIBRATION_IDENTITY_MISMATCH');
   const patch={...patchMeta(old)};
   for(const key of ['workVolume','categoryVolumes','quantityFormulaSettings','subItems'])if(next[key]!==undefined&&canonical(next[key])!==canonical(old[key]))patch[key]=next[key];
   tx.update(db.doc(root+'/rooms/'+roomId),patch);
  }
  tx.update(db.doc(root+'/floor_plans/'+floorId),{...patchMeta(floor),highlightMetricCalibration:{...proposed,updatedAt:now}});
  return {floorId,revision:floor.revision+1,updatedAt:now,changedRooms:plan.changedRooms.size,changes:plan.changes};
 });
}
export const previewCalibrationProof=args=>run(args,false);
export const commitCalibrationProof=args=>run(args,true);
export const previewVerifiedCalibrationProof=(args,serverSource)=>{if(!serverSource)fail('ASSET_SERVER_READER_REQUIRED');return run(args,false,serverSource);};
export const commitVerifiedCalibrationProof=(args,serverSource)=>{if(!serverSource)fail('ASSET_SERVER_READER_REQUIRED');return run(args,true,serverSource);};
