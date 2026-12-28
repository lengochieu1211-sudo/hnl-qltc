// Candidate P03: classify ONLY an authoritative before/after pair read by a trusted
// server process. Never pass the browser request, cache, or client audit description.
// This is intentionally not wired to the current relay until a Rules-bound outbox exists.
const ids=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,150}$/.test(v)&&v!=='.'&&v!=='..';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ACTIVE=v=>object(v)&&v.deleted!==true&&!v.deletedAt;
const stable=v=>{
  if(Array.isArray(v))return v.map(stable);
  if(object(v))return Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,stable(v[k])]));
  return v;
};
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const differed=(a,b,keys)=>keys.some(k=>!equal(a[k],b[k]));
const roomGeometry=['floorId','x','y','width','height','points','isPolyline','cadSource','categoryHighlightRegions','categoryHighlightShapes','categoryHighlightTotalShapes'];
const stageGeometry=['highlightRegions','highlightShapes','highlightColor','highlightCountPoints','highlightCountRegionMode'];
const roomProgress=['frameStatus','boardStatus','frameInspectionStatus','boardInspectionStatus','inspectionStatus'];
const stageProgress=['status','inspectionStatus'];
const floorMeaningful=['floorName','structureGroupId','imageRevision','imageCloudRevision','imageAssetId','storagePath','driveFileId','highlightMetricCalibration','cadAlignment'];
const defectMeaningful=['status','category','description','severity','assignedTo','teamId','dueDate','completedAt','floorId','roomId'];
const checklistMeaningful=['status','category','title','teamId','dueDate','notes','inspectedBy','inspectedAt','floorId','roomId'];
function stableStages(items){
  if(items===undefined||items===null)return new Map();
  if(!Array.isArray(items))return null;
  const map=new Map();
  for(const row of items){
    if(!object(row)||!ids(row.id)||map.has(row.id))return null;
    map.set(row.id,row);
  }
  return map;
}
function stageDiff(before,after,fields,{geometry=false}={}){
  const a=stableStages(before.subItems),b=stableStages(after.subItems);
  if(!a||!b)return false;
  for(const [id,row] of a) {
    const next=b.get(id);
    if(next&&differed(row,next,fields))return true;
    // Structural stage insertion/deletion is not automatically an acceptance change.
    if(geometry&&!next&&fields.some(k=>row[k]!==undefined&&row[k]!==null))return true;
  }
  if(geometry)for(const [id,row] of b)if(!a.has(id)&&fields.some(k=>row[k]!==undefined&&row[k]!==null))return true;
  return false;
}
function hasCompletedWork(doc){
  const statuses=['Đang làm','Đã hoàn thành'],inspections=['Đạt nghiệm thu','Chưa đạt (Cần sửa)'];
  if(statuses.includes(doc.frameStatus)||statuses.includes(doc.boardStatus)||[doc.frameInspectionStatus,doc.boardInspectionStatus,doc.inspectionStatus].some(s=>inspections.includes(s)))return true;
  const stages=stableStages(doc.subItems);
  return !!stages&&[...stages.values()].some(r=>statuses.includes(r.status)||inspections.includes(r.inspectionStatus));
}
/** Authority caller MUST construct exact server snapshot pair, including atomic
 * user-write origin. 'UNKNOWN', migration, restore, cache, delete, replays are silent.
 * Current data contract deliberately sends new crew logs/stock records only. */
export function classifyCommittedChange(input){
  if(!input||input.confirmedByServer!==true||input.firebaseProject!=='hnl-qltc-dev'||input.origin!=='USER_BUSINESS_WRITE'||!ids(input.actorUid))return [];
  const {before,after,collection}=input;
  if(!ACTIVE(after)||after.updatedByUid!==input.actorUid||!ids(after.id)||!Number.isSafeInteger(after.revision)||after.revision<1)return [];
  const creation=before===null;
  if(!creation&&(!ACTIVE(before)||before.id!==after.id||!Number.isSafeInteger(before.revision)||before.revision>=after.revision))return [];
  if(creation&&after.revision!==1)return []; // legacy migration or historical import not a new record.
  if(collection==='crew_records')return creation?['crew']:[];
  if(collection==='inventory')return creation?(after.type==='in'?['warehouse_in']:after.type==='out'?['warehouse_out']:[]):[];
  if(collection==='floor_plans')return creation||differed(before,after,floorMeaningful)?['floorplan']:[];
  if(collection==='defects')return creation||differed(before,after,defectMeaningful)?['defect']:[];
  if(collection==='checklist')return creation||differed(before,after,checklistMeaningful)?['checklist']:[];
  if(collection!=='rooms')return [];
  if(!stableStages(after.subItems)||(!creation&&!stableStages(before.subItems)))return []; // ambiguous child identity.
  if(creation)return hasCompletedWork(after)?['floorplan','acceptance']:['floorplan'];
  const groups=[];
  if(differed(before,after,roomGeometry)||stageDiff(before,after,stageGeometry,{geometry:true}))groups.push('floorplan');
  if(differed(before,after,roomProgress)||stageDiff(before,after,stageProgress))groups.push('acceptance');
  return groups;
}
