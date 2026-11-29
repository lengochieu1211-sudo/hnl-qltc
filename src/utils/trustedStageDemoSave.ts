import type { RoomProgressItem, RoomSubItem, TeamInfo } from '../types';

type StageChanges = Partial<Pick<RoomSubItem,'status'|'inspectionStatus'|'targetDate'>> & {teamId?: string|null};
export type TrustedStagePatch = {id:string; changes:StageChanges};
const operational = new Set(['status','inspectionStatus','targetDate','assignedTeam','teamId']);
const same=(a:unknown,b:unknown):boolean=>JSON.stringify(a,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v)===JSON.stringify(b,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const goodId=(id:unknown):id is string=>typeof id==='string'&&id.length>0&&id===id.trim()&&!id.includes('/')&&id!=='.'&&id!=='..';
/** Only existing stage IDs can change; never send a full room or auto-recalculate KL.
 * Teams are resolved uniquely by ID or exact display name, never by a fuzzy alias. */
export function planTrustedStageEdits(source:RoomProgressItem,edited:readonly RoomSubItem[],teams:readonly TeamInfo[]):TrustedStagePatch[]{
 const originals=source.subItems;
 if(!Array.isArray(originals)||!originals.length||!Array.isArray(edited)||originals.length!==edited.length||
    source.subItemProgressMigrated===true||!Object.hasOwn(source,'quantityFormulaSettings'))throw Error('STAGE_UNVERIFIED_ROOM');
 const seen=new Set<string>();
 const patches:TrustedStagePatch[]=[];
 for(let i=0;i<originals.length;i++){
  const old=originals[i],next=edited[i];
  if(!old||!next||!goodId(old.id)||seen.has(old.id)||old.id!==next.id)throw Error('STAGE_IDENTITY_CHANGED');
  seen.add(old.id);
  for(const k of new Set([...Object.keys(old),...Object.keys(next)])){
   if(!operational.has(k)&&!same((old as unknown as Record<string,unknown>)[k],(next as unknown as Record<string,unknown>)[k]))throw Error('STAGE_PROTECTED_FIELD');
  }
  const changes:StageChanges={};
  if(old.status!==next.status){if(!['Chưa làm','Đang làm','Đã hoàn thành'].includes(next.status))throw Error('STAGE_INVALID_VALUE');changes.status=next.status;}
  if(old.inspectionStatus!==next.inspectionStatus){if(!next.inspectionStatus||!['Chưa nghiệm thu','Đạt nghiệm thu','Chưa đạt (Cần sửa)'].includes(next.inspectionStatus))throw Error('STAGE_INVALID_VALUE');changes.inspectionStatus=next.inspectionStatus;}
  if(next.inspectionStatus==='Đạt nghiệm thu'&&next.status!=='Đã hoàn thành')throw Error('STAGE_INSPECTION_CONFLICT');
  if((old.targetDate||'')!==(next.targetDate||'')){
   const value=next.targetDate||'';
   if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value))throw Error('STAGE_INVALID_VALUE');
   changes.targetDate=value;
  }
  if((old.assignedTeam||'')!==(next.assignedTeam||'')||old.teamId!==next.teamId){
   const name=next.assignedTeam||'';
   if(!name){changes.teamId=null;}
   else{
    const matching=teams.filter(t=>t.deletedAt==null&&t.name===name&&goodId(t.id));
    if(matching.length!==1)throw Error('STAGE_TEAM_AMBIGUOUS');
    if(next.teamId!==old.teamId&&next.teamId!==matching[0].id)throw Error('STAGE_TEAM_AMBIGUOUS');
    changes.teamId=matching[0].id;
   }
  }
  if(Object.keys(changes).length)patches.push({id:old.id,changes});
 }
 return patches;
}
