/** Isolated emulator proof, NOT a deployed callable or production migration. */
import {assertWarehouseRole} from './security.mjs';
const PROJECT='demo-hnl-qltc-stage-tx';
const fail=code=>{throw new Error(code)};
const id=x=>typeof x==='string'&&x.length>0&&x.trim()===x&&x!=='.'&&x!=='..'&&!x.includes('/')&&!/^__.*__$/.test(x)&&Buffer.byteLength(x,'utf8')<=1500;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x,k)=>Object.hasOwn(x,k);
const active=x=>x&&x.deleted!==true&&x.deletedAt==null;
const statuses=new Set(['Chưa làm','Đang làm','Đã hoàn thành']);
const inspections=new Set(['Chưa nghiệm thu','Đạt nghiệm thu','Chưa đạt (Cần sửa)']);
function dateValid(x){
 if(x==='')return true;
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
 const d=new Date(x+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===x;
}
export function prepareStageProgressPatch(room,patches,teamNames){
 if(!Array.isArray(room.subItems)||!Array.isArray(patches)||patches.length===0)fail('STAGE_INVALID_REQUEST');
 const byId=new Map();
 for(const s of room.subItems){
  if(!plain(s)||!id(s.id)||byId.has(s.id))fail('STAGE_AMBIGUOUS_ID');
  byId.set(s.id,s);
 }
 const updates=new Map();
 for(const p of patches){
  if(!plain(p)||!id(p.id)||updates.has(p.id)||!byId.has(p.id)||!plain(p.changes))fail('STAGE_INVALID_ID');
  const c=p.changes,keys=Object.keys(c);
  if(!keys.length||Object.keys(p).some(k=>!['id','changes'].includes(k))||keys.some(k=>!['status','inspectionStatus','targetDate','teamId'].includes(k)))fail('STAGE_PROTECTED_FIELD');
  if(own(c,'status')&&!statuses.has(c.status)||own(c,'inspectionStatus')&&!inspections.has(c.inspectionStatus)||own(c,'targetDate')&&!dateValid(c.targetDate))fail('STAGE_INVALID_VALUE');
  const next={...byId.get(p.id)};
  for(const k of ['status','inspectionStatus','targetDate'])if(own(c,k))next[k]=c[k];
  if(own(c,'teamId')){
   if(c.teamId===null){delete next.teamId;delete next.assignedTeam;}
   else{
    if(!id(c.teamId)||!teamNames.has(c.teamId))fail('STAGE_TEAM_NOT_FOUND');
    next.teamId=c.teamId;next.assignedTeam=teamNames.get(c.teamId);
   }
  }
  if(next.inspectionStatus==='Đạt nghiệm thu'&&next.status!=='Đã hoàn thành')fail('STAGE_INSPECTION_CONFLICT');
  updates.set(p.id,next);
 }
 return room.subItems.map(s=>updates.get(s.id)||s);
}
/** Match the existing room form's legacy status mirrors, derived exclusively
 * from authoritative ordered stages, never from a submitted full room. */
export function deriveStageProgressMirrors(subItems){
 if(!Array.isArray(subItems)||subItems.length===0)fail('STAGE_INVALID_REQUEST');
 const first=subItems[0],second=subItems[1]||first;
 for(const stage of subItems){
  if(!statuses.has(stage.status)||stage.inspectionStatus!==undefined&&!inspections.has(stage.inspectionStatus)||
     stage.targetDate!==undefined&&!dateValid(stage.targetDate)||
     stage.inspectionStatus==='Đạt nghiệm thu'&&stage.status!=='Đã hoàn thành')
   fail('STAGE_LEGACY_PROGRESS_REVIEW_REQUIRED');
 }
 const allPassed=subItems.every(s=>s.inspectionStatus==='Đạt nghiệm thu');
 const anyFailed=subItems.some(s=>s.inspectionStatus==='Chưa đạt (Cần sửa)');
 return {frameStatus:first.status,boardStatus:second.status,
  frameInspectionStatus:first.inspectionStatus||'Chưa nghiệm thu',
  boardInspectionStatus:second.inspectionStatus||'Chưa nghiệm thu',
  inspectionStatus:allPassed?'Đạt nghiệm thu':anyFailed?'Chưa đạt (Cần sửa)':'Chưa nghiệm thu',
  targetFrameDate:first.targetDate||'',targetBoardDate:second.targetDate||''};
}
export async function commitStageProgressProof({db,actor,projectId,roomId,expectedRevision,expectedUpdatedAt,patches}){
 // No production entry point. Refuse every non-loopback environment.
 if(process.env.GCLOUD_PROJECT!==PROJECT||process.env.FIREBASE_PROJECT_ID!==PROJECT||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')fail('STAGE_EMULATOR_ONLY');
 if(!db||!id(projectId)||!id(roomId)||!id(actor?.uid)||!id(actor?.email)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER||!Number.isSafeInteger(expectedUpdatedAt)||expectedUpdatedAt<0||expectedUpdatedAt>=Number.MAX_SAFE_INTEGER||!Array.isArray(patches)||JSON.stringify(patches).length>500000)fail('STAGE_INVALID_REQUEST');
 const root='projects/'+projectId,ref=db.doc(root+'/rooms/'+roomId);
 const read=async(tx,path)=>{const s=await tx.get(db.doc(path));return s.exists?s.data():null;};
 return db.runTransaction(async tx=>{
  const [project,emailMembership,uidMembership,room]=await Promise.all([read(tx,root),read(tx,root+'/members/'+actor.email.trim().toLowerCase()),read(tx,root+'/members/'+actor.uid),read(tx,root+'/rooms/'+roomId)]);
  assertWarehouseRole({project,emailMembership,uidMembership,actor,permission:'EDITOR'});
  if(!active(room)||room.id!==roomId||(room.projectId&&room.projectId!==projectId)||room.subItemProgressMigrated===true)fail('STAGE_ROOM_UNAVAILABLE');
  if(room.revision!==expectedRevision||room.updatedAt!==expectedUpdatedAt)fail('STAGE_REVISION_CONFLICT');
  const teamIds=new Set();
  for(const p of patches)if(plain(p?.changes)&&own(p.changes,'teamId')&&p.changes.teamId!==null){if(!id(p.changes.teamId))fail('STAGE_TEAM_NOT_FOUND');teamIds.add(p.changes.teamId);}
  const teamNames=new Map();
  await Promise.all([...teamIds].map(async teamId=>{const team=await read(tx,root+'/teams/'+teamId);if(!active(team)||team.id!==teamId||typeof team.name!=='string'||!team.name.trim())fail('STAGE_TEAM_NOT_FOUND');teamNames.set(teamId,team.name);}));
  const subItems=prepareStageProgressPatch(room,patches,teamNames);
  const revision=expectedRevision+1,updatedAt=Math.max(Date.now(),expectedUpdatedAt+1);
  tx.update(ref,{subItems,...deriveStageProgressMirrors(subItems),revision,updatedAt,updatedByUid:actor.uid,updatedByEmail:actor.email.trim().toLowerCase()});
  return {roomId,revision,updatedAt};
 });
}
