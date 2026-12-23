import { unitKey } from './unitUtils.ts';

export const MAX_TEAM_UNIT_RATE = 1_000_000_000_000;
export const MAX_TEAM_RATE_REFS = 5000;
const label = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ');

export type TeamRateItem = {
  workCategoryId?: string;
  workCategoryName: string;
  name: string;
  unit: string;
  stageRef?: string;
};
export type TeamRateVersion = import('./childRateExpression.ts').RateExpression & {
  categoryId: string;
  childName: string;
  unit: string;
  amount: number | null;
  createdAtMs: number;
  id: string;
  kind?: 'current';
  originChildName?: string;
  stageRefs?: string[];
  revision?: number;
};
export type EligibleTeamRateItem = TeamRateItem & { key: string; workCategoryId: string; stageRefs: string[] };
export function teamRateKey(categoryId?: string, childName = '', unit = ''): string | undefined {
  const parent = categoryId?.trim();
  const child = label(childName).toLocaleLowerCase('vi-VN');
  const measure = unitKey(unit);
  if (!parent || parent.length > 160 || !child || child.length > 200 || !measure || measure.length > 50) return;
  return JSON.stringify([parent, child, measure]);
}
export function makeTeamRateStageRef(roomId?: string, subItemId?: string): string | undefined {
  if (typeof roomId !== 'string' || typeof subItemId !== 'string' || !roomId.trim() || !subItemId.trim()) return;
  const ref = JSON.stringify([roomId,subItemId]);
  return ref.length <= 500 ? ref : undefined;
}
export function isTeamRateStageRef(ref: unknown): ref is string {
  if (typeof ref !== 'string') return false;
  try { const v=JSON.parse(ref); return Array.isArray(v)&&v.length===2&&makeTeamRateStageRef(v[0],v[1])===ref; }
  catch { return false; }
}
export function collectTeamRateItems(items: readonly TeamRateItem[]): EligibleTeamRateItem[] {
  const unique = new Map<string, EligibleTeamRateItem>();
  for (const item of items) {
    const key = teamRateKey(item.workCategoryId, item.name, item.unit);
    if (!key || !item.workCategoryId) continue;
    let row=unique.get(key);
    if (!row) {
      row={...item,name:label(item.name),key,workCategoryId:item.workCategoryId.trim(),stageRefs:[]};
      unique.set(key,row);
    }
    if (isTeamRateStageRef(item.stageRef) && !row.stageRefs.includes(item.stageRef)) row.stageRefs.push(item.stageRef);
  }
  return [...unique.values()].sort((a,b) => a.workCategoryName.localeCompare(b.workCategoryName,'vi-VN',{numeric:true})
    || a.name.localeCompare(b.name,'vi-VN',{numeric:true}) || a.unit.localeCompare(b.unit,'vi-VN'));
}
export function isTeamUnitRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TEAM_UNIT_RATE;
}
export function teamRateVietnamDate(ms = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year:'numeric',month:'2-digit',day:'2-digit' }).formatToParts(ms);
  const part = (name: string) => parts.find(p => p.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
const scope = (categoryId:string,unit:string) => JSON.stringify([categoryId,unitKey(unit)]);
const scopedRef = (categoryId:string,unit:string,ref:string) => JSON.stringify([scope(categoryId,unit),ref]);
export type TeamRateResolution = { rate?: TeamRateVersion; conflict?: boolean; shared?: boolean };

/** Current records follow stable per-room child IDs; legacy records match their exact old
 * label only until linked explicitly. Never infer identity across parent IDs or units. */
export function resolveTeamRateItems(records: readonly TeamRateVersion[], items: readonly EligibleTeamRateItem[]) {
  const latestLegacy = new Map<string,TeamRateVersion>();
  const boundNames = new Set<string>();
  const byRef = new Map<string,Set<string>>();
  const matches = new Map<string,TeamRateVersion[]>();
  const ambiguous = new Set<string>();
  const unmatchedCurrent: TeamRateVersion[] = [];
  for(const item of items) for(const ref of item.stageRefs){
    const k=scopedRef(item.workCategoryId,item.unit,ref);
    const keys=byRef.get(k)??new Set<string>();
    keys.add(item.key);byRef.set(k,keys);
  }
  for(const keys of byRef.values()) if(keys.size>1) for(const key of keys) ambiguous.add(key);
  for(const rate of records){
    const key=teamRateKey(rate.categoryId,rate.childName,rate.unit);
    if(!key||!Number.isFinite(rate.createdAtMs)||(rate.amount!==null&&!isTeamUnitRate(rate.amount))) continue;
    if(rate.kind==='current'){
      boundNames.add(key);
      const origin=teamRateKey(rate.categoryId,rate.originChildName,rate.unit);
      if(origin)boundNames.add(origin);
      const keys=new Set<string>();
      for(const ref of rate.stageRefs??[]) for(const k of byRef.get(scopedRef(rate.categoryId,rate.unit,ref))??[])keys.add(k);
      if(!keys.size)unmatchedCurrent.push(rate);
      for(const k of keys){const list=matches.get(k)??[];list.push(rate);matches.set(k,list);}
    }else{
      const prev=latestLegacy.get(key);
      if(!prev||rate.createdAtMs>prev.createdAtMs||(rate.createdAtMs===prev.createdAtMs&&rate.id>prev.id))latestLegacy.set(key,rate);
    }
  }
  const counts=new Map<string,number>();
  for(const list of matches.values())for(const r of list)counts.set(r.id,(counts.get(r.id)??0)+1);
  const rows=new Map<string,TeamRateResolution>();
  const matchedLegacy=new Set<string>();
  for(const item of items){
    const list=matches.get(item.key)??[];
    if(ambiguous.has(item.key)||list.length>1){rows.set(item.key,{conflict:true});continue;}
    if(list.length===1){
      const current=list[0];
      const legacy=latestLegacy.get(item.key);
      const ownNames=[teamRateKey(current.categoryId,current.originChildName,current.unit),teamRateKey(current.categoryId,current.childName,current.unit)];
      if(legacy&&!ownNames.includes(item.key)){
        // A rename may have merged two previously separate price groups, one
        // still using the name-only legacy format. Do not apply either price.
        rows.set(item.key,{conflict:true});continue;
      }
      rows.set(item.key,{rate:current,shared:(counts.get(current.id)??0)>1});continue;
    }
    if(boundNames.has(item.key)){
      // Never revive an old name-based rate after its durable identity moved away.
      rows.set(item.key,{});continue;
    }
    const rate=latestLegacy.get(item.key);
    if(rate)matchedLegacy.add(item.key);
    rows.set(item.key,{rate});
  }
  return {rows,unmatched:[...unmatchedCurrent,...[...latestLegacy].filter(([k])=>!matchedLegacy.has(k)&&!boundNames.has(k)&&!matches.has(k)).map(([,r])=>r)]};
}
export function selectTeamRates(records: readonly TeamRateVersion[], items: readonly EligibleTeamRateItem[]): ReadonlyMap<string, number> {
  return new Map([...resolveTeamRateItems(records,items).rows].flatMap(([key,{rate,conflict}]) =>
    !conflict&&rate?.amount!=null ? [[key,rate.amount] as const] : []));
}
