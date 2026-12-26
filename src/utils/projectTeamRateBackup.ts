import {validRateExpression,rateExpressionFields,sameRateValue} from './childRateExpression.ts';
import { isTeamRateStageRef, MAX_TEAM_RATE_REFS, resolveTeamRateItems, teamRateKey,
  type EligibleTeamRateItem, type TeamRateVersion } from './projectTeamRates.ts';
import { unitKey } from './unitUtils.ts';

export const TEAM_RATE_BACKUP_KEY = 'teamPaymentRateBackup';
type BackupProject = { projectId: string; records: TeamRateVersion[] };
type PreviewRow = { record: TeamRateVersion; item?: EligibleTeamRateItem; existing?: TeamRateVersion;
  status: 'missing' | 'same' | 'keep' | 'unsafe' };

function safeId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 1500 && !/[\/\x00-\x1f]/u.test(id) && id !== '.' && id !== '..';
}
function validate(row: unknown): TeamRateVersion {
  const r = row as TeamRateVersion;
  if (!r || !safeId(r.id) || typeof r.categoryId !== 'string' || typeof r.childName !== 'string' ||
    typeof r.unit !== 'string' || !teamRateKey(r.categoryId,r.childName,r.unit) ||
    !validRateExpression(r.amount,r.expression,r.expressionPreset) || !Number.isFinite(r.createdAtMs) || r.createdAtMs < 0 ||
    (r.kind !== undefined && r.kind !== 'current')) throw new Error('Tệp JSON có đơn giá không hợp lệ.');
  const base = { id:r.id, categoryId:r.categoryId, childName:r.childName, unit:r.unit, amount:r.amount,...rateExpressionFields(r), createdAtMs:r.createdAtMs };
  if (r.kind !== 'current') return base;
  if (!/^current-[a-f0-9]{64}$/.test(r.id) || typeof r.originChildName !== 'string' ||
    !teamRateKey(r.categoryId,r.originChildName,r.unit) || !Array.isArray(r.stageRefs) ||
    !r.stageRefs.length || r.stageRefs.length > MAX_TEAM_RATE_REFS || !r.stageRefs.every(isTeamRateStageRef) ||
    new Set(r.stageRefs).size !== r.stageRefs.length ||
    new TextEncoder().encode(JSON.stringify(r.stageRefs)).length > 650000 ||
    !Number.isSafeInteger(r.revision) || (r.revision ?? 0) < 1) throw new Error('Tệp JSON có liên kết ID đơn giá không hợp lệ.');
  return {...base,kind:'current',originChildName:r.originChildName,stageRefs:[...r.stageRefs].sort(),revision:r.revision};
}
export function makeTeamRateBackupProject(projectId: string, records: readonly TeamRateVersion[]): BackupProject {
  if (!safeId(projectId)) throw new Error('ID dự án sao lưu không hợp lệ.');
  const ids = new Set<string>(), latest = new Map<string,TeamRateVersion>(), current: TeamRateVersion[] = [];
  for (const raw of records) {
    const r=validate(raw);
    if (ids.has(r.id)) throw new Error('Tệp JSON có mã đơn giá trùng.');
    ids.add(r.id);
    if (r.kind==='current') current.push(r);
    else {
      const key=teamRateKey(r.categoryId,r.childName,r.unit)!;
      const old=latest.get(key);
      if (!old || r.createdAtMs>old.createdAtMs || (r.createdAtMs===old.createdAtMs && r.id>old.id)) latest.set(key,r);
    }
  }
  return {projectId,records:[...current,...latest.values()].sort((a,b)=>a.id.localeCompare(b.id))};
}
export function readTeamRateBackup(raw: unknown, projectId: string): TeamRateVersion[] {
  const section=(raw as Record<string,unknown> | null)?.[TEAM_RATE_BACKUP_KEY] as {schemaVersion?:unknown;projects?:unknown} | undefined;
  if (!section) throw new Error('Tệp JSON này chưa có phần sao lưu đơn giá.');
  if (section.schemaVersion!==1 || !Array.isArray(section.projects)) throw new Error('Định dạng sao lưu đơn giá không hỗ trợ.');
  const ids=new Set<string>();
  for (const p of section.projects) {
    if (!p || !safeId(p.projectId) || ids.has(p.projectId) || !Array.isArray(p.records)) throw new Error('Danh sách dự án trong phần đơn giá không hợp lệ.');
    ids.add(p.projectId);
  }
  const target=section.projects.find(p=>p.projectId===projectId);
  if (!target) throw new Error('Tệp JSON không chứa đơn giá của đúng ID dự án đang mở.');
  return makeTeamRateBackupProject(projectId,target.records).records;
}
const names=(r:TeamRateVersion)=>[teamRateKey(r.categoryId,r.childName,r.unit),teamRateKey(r.categoryId,r.originChildName ?? r.childName,r.unit)];
export function planTeamRateRestore(backup: readonly TeamRateVersion[], live: readonly TeamRateVersion[], items: readonly EligibleTeamRateItem[]): PreviewRow[] {
  const source=resolveTeamRateItems(backup,items).rows, target=resolveTeamRateItems(live,items).rows;
  return backup.map(record=>{
    const matches=items.filter(i=>record.kind==='current' && i.workCategoryId===record.categoryId && unitKey(i.unit)===unitKey(record.unit) &&
      i.stageRefs.some(ref=>record.stageRefs?.includes(ref)));
    const item=matches.length===1?matches[0]:undefined;
    if (!item || source.get(item.key)?.conflict || source.get(item.key)?.rate?.id!==record.id ||
      item.stageRefs.length!==record.stageRefs?.length || !item.stageRefs.every(ref=>record.stageRefs?.includes(ref))) return {record,item,status:'unsafe'};
    const resolved=target.get(item.key);
    const related=live.filter(r=>r.id===record.id || (r.categoryId===record.categoryId && unitKey(r.unit)===unitKey(record.unit) &&
      (names(r).some(k=>k===item.key || names(record).includes(k)) || r.stageRefs?.some(ref=>record.stageRefs?.includes(ref)))));
    const existing=resolved?.rate ?? (related.length===1?related[0]:undefined);
    if (resolved?.conflict || related.length>1 || (resolved?.rate && related.some(r=>r.id!==resolved.rate!.id))) return {record,item,existing,status:'unsafe'};
    if (existing) return {record,item,existing,status:sameRateValue(existing,record)?'same':'keep'};
    return {record,item,status:'missing'};
  });
}
export function rateRestoreFingerprint(row: PreviewRow): string {
  return JSON.stringify([row.status,row.record,row.item?.key,[...(row.item?.stageRefs??[])].sort()]);
}
