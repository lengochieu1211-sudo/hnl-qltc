import type { RoomSubItem } from '../types';

/** Client-side defense in depth: only operational values on known existing stages.
 * This does NOT authorize a Cloud write or protect old clients. The server gate remains required. */
export function mergeEditorRoomStages(existing: RoomSubItem[] | undefined, incoming: RoomSubItem[] | undefined): RoomSubItem[] | undefined {
  if (!Array.isArray(existing) || !Array.isArray(incoming)) return existing;
  const valid = (stages: RoomSubItem[]) => stages.every(s=>s&&typeof s.id==='string'&&s.id.length>0) && new Set(stages.map(s=>s.id)).size===stages.length;
  if (!valid(existing)||!valid(incoming)) return existing;
  const byId=new Map(incoming.map(s=>[s.id,s]));
  let changed=false;
  const result=existing.map(stage=>{
    const patch=byId.get(stage.id);
    if(!patch)return stage;
    const next={...stage};
    if(Object.prototype.hasOwnProperty.call(patch,'status')&&['Chưa làm','Đang làm','Đã hoàn thành'].includes(patch.status))next.status=patch.status;
    if(Object.prototype.hasOwnProperty.call(patch,'inspectionStatus')&&patch.inspectionStatus!==undefined&&['Chưa nghiệm thu','Đạt nghiệm thu','Chưa đạt (Cần sửa)'].includes(patch.inspectionStatus))next.inspectionStatus=patch.inspectionStatus;
    if(next.inspectionStatus==='Đạt nghiệm thu'&&next.status!=='Đã hoàn thành')next.inspectionStatus='Chưa nghiệm thu';
    if(typeof patch.targetDate==='string')next.targetDate=patch.targetDate;
    if(typeof patch.assignedTeam==='string')next.assignedTeam=patch.assignedTeam;
    if(typeof patch.teamId==='string')next.teamId=patch.teamId;
    else if(Object.prototype.hasOwnProperty.call(patch,'assignedTeam')&&patch.assignedTeam===''&&Object.prototype.hasOwnProperty.call(patch,'teamId'))delete next.teamId;
    if(JSON.stringify(next)===JSON.stringify(stage))return stage;
    changed=true;return next;
  });
  return changed?result:existing;
}
