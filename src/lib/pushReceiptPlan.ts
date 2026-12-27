// Candidate-only planner. It proposes opaque receipts from explicit user intent.
// Actual authority comes from same-transaction Firestore Rules, not these inputs.
export type PushReceiptGroup='crew'|'warehouse_in'|'warehouse_out'|'floorplan'|'acceptance'|'defect'|'checklist';
export type PushMutationIntent='USER_CREATE'|'USER_UPDATE';
export interface PushReceipt {
  eventId:string;
  collectionName:string;
  recordId:string;
  revision:number;
  actorUid:string;
  group:PushReceiptGroup;
  oldStageIndex?:number;
  newStageIndex?:number;
}
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,150}$/.test(v)&&v!=='.'&&v!=='..';
const active=(v:Record<string,any>)=>v.deleted!==true&&v.deletedAt==null;
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):object(v)?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
const diff=(a:Record<string,any>,b:Record<string,any>,ks:readonly string[])=>ks.some(k=>JSON.stringify(canonical(a[k]))!==JSON.stringify(canonical(b[k])));
const geometry=['floorId','x','y','width','height','points','isPolyline','cadSource','categoryHighlightRegions','categoryHighlightShapes','categoryHighlightTotalShapes'];
const stageGeometry=['highlightRegions','highlightShapes','highlightColor','highlightCountPoints','highlightCountRegionMode'];
const progress=['frameStatus','boardStatus','frameInspectionStatus','boardInspectionStatus','inspectionStatus'];
const stageProgress=['status','inspectionStatus'];
const floorFields=['floorName','structureGroupId','imageRevision','imageCloudRevision','imageAssetId','storagePath','driveFileId','highlightMetricCalibration','cadAlignment'];
const defectFields=['status','category','description','severity','assignedTo','teamId','dueDate','completedAt','floorId','roomId'];
const checklistFields=['status','category','title','teamId','dueDate','notes','inspectedBy','inspectedAt','floorId','roomId'];
function indexStages(items:unknown){
  if(items==null)return new Map<string,{row:Record<string,any>;index:number}>();
  if(!Array.isArray(items))return null;
  const result=new Map<string,{row:Record<string,any>;index:number}>();
  for(let index=0;index<items.length;index++){
    const row=items[index];if(!object(row)||!validId(row.id)||result.has(row.id))return null;
    result.set(row.id,{row,index});
  }
  return result;
}
function statusOn(row:Record<string,any>){
  return ['Đang làm','Đã hoàn thành'].includes(row.status)||['Đạt nghiệm thu','Chưa đạt (Cần sửa)'].includes(row.inspectionStatus);
}
function rootProgressOn(row:Record<string,any>){
  return [row.frameStatus,row.boardStatus].some(v=>['Đang làm','Đã hoàn thành'].includes(v))||
    [row.frameInspectionStatus,row.boardInspectionStatus,row.inspectionStatus].some(v=>['Đạt nghiệm thu','Chưa đạt (Cần sửa)'].includes(v));
}
export function planAtomicPushReceipts(input:{firebaseProject:string;collectionName:string;actorUid:string;intent:PushMutationIntent;before:unknown;after:unknown}):PushReceipt[]{
  const {firebaseProject,collectionName,actorUid,intent,before,after}=input;
  if(firebaseProject!=='hnl-qltc-dev'||!validId(actorUid)||!object(after)||!active(after)||!validId(after.id)||
    after.updatedByUid!==actorUid||!Number.isSafeInteger(after.revision)||after.revision<1)return [];
  const creation=before===null;
  if(creation?(intent!=='USER_CREATE'||after.revision!==1||after.createdByUid!==actorUid):
    (intent!=='USER_UPDATE'||!object(before)||!active(before)||before.id!==after.id||!Number.isSafeInteger(before.revision)||before.revision>=after.revision))return [];
  const legacy=collectionName==='crew_records'||collectionName==='inventory';
  const results:PushReceipt[]=[];
  const add=(group:PushReceiptGroup,witness:Pick<PushReceipt,'oldStageIndex'|'newStageIndex'>={})=>{
    const eventId=collectionName+'__'+after.id+(legacy?'':'__'+group+'__'+after.revision);
    results.push({eventId,collectionName,recordId:after.id,revision:after.revision,actorUid,group,...witness});
  };
  if(legacy){
    if(creation&&collectionName==='crew_records')add('crew');
    if(creation&&collectionName==='inventory'&&(after.type==='in'||after.type==='out'))add(after.type==='in'?'warehouse_in':'warehouse_out');
    return results;
  }
  if(collectionName==='floor_plans'){if(creation||diff(before as Record<string,any>,after,floorFields))add('floorplan');return results;}
  if(collectionName==='defects'){if(creation||diff(before as Record<string,any>,after,defectFields))add('defect');return results;}
  if(collectionName==='checklist'){if(creation||diff(before as Record<string,any>,after,checklistFields))add('checklist');return results;}
  if(collectionName!=='rooms')return [];
  const next=indexStages(after.subItems),prior=creation?new Map<string,{row:Record<string,any>;index:number}>():indexStages((before as Record<string,any>).subItems);
  if(!next||!prior)return [];
  if(creation){
    add('floorplan');
    if(rootProgressOn(after))add('acceptance');
    else {const stage=[...next.values()].find(v=>statusOn(v.row));if(stage)add('acceptance',{newStageIndex:stage.index});}
    return results;
  }
  // Only witnessed existing child identity; structural child insertion/removal alone
  // is not proof of geometry or progress and is intentionally not emitted.
  const root=before as Record<string,any>;
  const witness=(keys:readonly string[])=>{
    for(const [id,old] of prior){const fresh=next.get(id);if(fresh&&diff(old.row,fresh.row,keys))return {oldStageIndex:old.index,newStageIndex:fresh.index};}
    return null;
  };
  if(diff(root,after,geometry))add('floorplan');
  else {const w=witness(stageGeometry);if(w)add('floorplan',w);}
  if(diff(root,after,progress))add('acceptance');
  else {const w=witness(stageProgress);if(w)add('acceptance',w);}
  return results;
}

/** Only explicit rejection of the optional atomic attempt permits the same existing
 * business-only transaction. Unknown delivery/commit or changed actor never retry. */
export async function runReceiptFallback<T>(enabled:boolean,intent:PushMutationIntent|undefined,stillCurrent:()=>boolean,run:(allowedIntent:PushMutationIntent|undefined)=>Promise<T>):Promise<T>{
  const active=enabled?intent:undefined;
  try{return await run(active);}catch(err){
    if(!active||!stillCurrent()||String((err as {code?:string})?.code||'')!=='permission-denied')throw err;
    return run(undefined);
  }
}
