import {validRateExpression,rateExpressionFields,type RateExpression} from './childRateExpression.ts';
import type { RoomSubItem } from '../types';
import {validWeightShape,type ParentProgressWeightConfig} from './projectChildProgressWeights.ts';
import { normalizeUnit, resolveEffectiveChildUnit } from './unitUtils.ts';

/** Project-scoped metadata only. Amounts belong to a separate Admin-only record. */
export interface ProjectChildCatalogItem {
  id: string;
  parentId: string;
  name: string;
  originName: string; // Immutable room/payment alias; label rename never changes legacy draft keys.
  unit: string; // Immutable source/billing unit.
  displayUnit?: string; // Confirmed current unit; source quantity and billing identity unchanged.
  legacyDisplayApproved?: boolean; // Explicit opt-in for the original parent/name/unit display alias.
  archived: boolean;
  revision: number;
}
export interface ProjectChildCatalogRate extends RateExpression {
  childId: string;
  parentId: string;
  unit: string;
  amount: number | null;
  revision: number;
}
type StageIdentity = Pick<RoomSubItem, 'name' | 'volumeUnit'> & { childCatalogId?: string };
const text = (s: string) => s.trim().normalize('NFC');
const key = (s: string) => text(s).toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
const unitKey = (s: string) => key(normalizeUnit(s) || s);
export const catalogCurrentUnit=(item:Pick<ProjectChildCatalogItem,'unit'|'displayUnit'>)=>normalizeUnit(item.displayUnit||item.unit)||item.displayUnit||item.unit;
const validId = (s: string) => !!s && s.length <= 160 && s!=='.' && s!=='..' && !/[\/\x00-\x1f]/u.test(s);
export function validateChildCatalogEdit(old: ProjectChildCatalogItem | undefined, next: ProjectChildCatalogItem,
  siblings: readonly ProjectChildCatalogItem[]): void {
  if (!validId(next.id) || !validId(next.parentId) || !text(next.name) || text(next.name).length > 200
    || !text(next.originName) || text(next.originName).length > 200
    || !text(next.unit) || text(next.unit).length > 50
    || (next.displayUnit!==undefined&&(typeof next.displayUnit!=='string'||!text(next.displayUnit)||text(next.displayUnit).length>50))
    || (next.legacyDisplayApproved!==undefined && typeof next.legacyDisplayApproved!=='boolean')
    || next.revision !== (old?.revision ?? 0) + 1)
    throw Error('Tên, đơn vị, mã hoặc phiên bản danh mục không hợp lệ.');
  if(old?.displayUnit!==undefined&&next.displayUnit===undefined)throw Error('Không được bỏ ĐVT hiện hành đã xác nhận.');
  if (old && (old.id !== next.id || old.parentId !== next.parentId || old.originName !== next.originName || unitKey(old.unit) !== unitKey(next.unit)))
    throw Error('Không đổi mã, hạng mục chính hoặc ĐVT của mục đã tạo. Hãy tạo mục mới cho ĐVT khác.');
  if (!next.archived && siblings.some(x => !x.archived && x.id !== next.id && x.parentId === next.parentId
    && (key(x.name) === key(next.name) || key(x.originName) === key(next.originName)
      || key(x.name)===key(next.originName)||key(x.originName)===key(next.name)) && [x.unit,catalogCurrentUnit(x)].some(u=>[next.unit,catalogCurrentUnit(next)].some(v=>unitKey(u)===unitKey(v)))))
    throw Error('Tên và ĐVT này đã có trong cùng hạng mục chính.');
}
export function resolveCatalogStage(stage: StageIdentity, parentId: string, rows: readonly ProjectChildCatalogItem[], parentUnit?:string) {
  const sourceUnit=resolveEffectiveChildUnit(stage.volumeUnit,parentUnit);
  const siblings=rows.filter(row=>row.parentId===parentId && !row.archived);
  if(stage.childCatalogId) {
    const linked=siblings.filter(row=>row.id===stage.childCatalogId && unitKey(row.unit)===unitKey(sourceUnit));
    return linked.length===1 ? {state:'linked' as const,item:linked[0]} : {state:'invalid-link' as const};
  }
  if(!sourceUnit)return {state:'needs-unit' as const};
  const matches=siblings.filter(row=>key(row.originName)===key(stage.name)&&unitKey(row.unit)===unitKey(sourceUnit));
  return matches.length===1 ? {state:'suggestion-only' as const,item:matches[0]}
    : {state:matches.length>1?'ambiguous' as const:'unmatched' as const};
}
export function linkStageToCatalog<T extends StageIdentity>(stage:T,parentId:string,item:ProjectChildCatalogItem,
  preserveExistingQuantity:boolean,parentUnit?:string):T & {childCatalogId:string} {
  if (item.parentId!==parentId || item.archived || !validId(item.id)) throw Error('Mục danh mục không thuộc đúng hạng mục chính.');
  if (preserveExistingQuantity && key(stage.name)!==key(item.originName))
    throw Error('Tên lịch sử không khớp mục danh mục; giữ nguyên liên kết và thanh toán cũ.');
  if (preserveExistingQuantity && unitKey(resolveEffectiveChildUnit(stage.volumeUnit,parentUnit))!==unitKey(item.unit))
    throw Error('ĐVT hiện tại khác hoặc chưa rõ; không tự đổi hay quy đổi khối lượng cũ.');
  return {...stage,childCatalogId:item.id,name:preserveExistingQuantity?stage.name:item.originName,volumeUnit:preserveExistingQuantity?stage.volumeUnit:item.unit};
}
export function currentChildCatalogRate(item:ProjectChildCatalogItem, rows:readonly ProjectChildCatalogRate[]) {
  if(item.archived)return undefined;
  const matches=rows.filter(row=>row.childId===item.id && row.parentId===item.parentId && unitKey(row.unit)===unitKey(item.unit));
  return matches.length===1?matches[0]:undefined;
}

export function childCatalogPaymentRateKey(parentId:string,childId:string,unit:string) {
  return 'catalog:'+JSON.stringify([parentId,childId,unitKey(unit)]);
}

export const CHILD_CATALOG_BACKUP_KEY='projectChildCatalogBackup';
export interface ChildCatalogBackupProject {projectId:string;items:ProjectChildCatalogItem[];rates:ProjectChildCatalogRate[];progressWeights?:ParentProgressWeightConfig[]}
export function previewChildCatalogBackup(saved:ChildCatalogBackupProject, active:ChildCatalogBackupProject) {
  if (!saved.projectId || active.projectId!==saved.projectId) throw Error('Bản sao thuộc dự án khác.');
  const ids=new Set(active.items.map(item=>item.id)), rates=new Set(active.rates.map(rate=>rate.childId));
  return {missing:saved.items.filter(item=>!ids.has(item.id)),protected:saved.items.filter(item=>ids.has(item.id)),
    missingRates:saved.rates.filter(rate=>!rates.has(rate.childId)),protectedRates:saved.rates.filter(rate=>rates.has(rate.childId))};
}

/** Validate the complete embedded project section before any import write.
 * A restored catalog keeps stable IDs; revision restarts only for absent documents. */
export function readChildCatalogBackupProject(raw:unknown,projectId:string):ChildCatalogBackupProject|undefined {
 const section=(raw as Record<string,unknown>|null)?.[CHILD_CATALOG_BACKUP_KEY] as {schemaVersion?:unknown;projects?:unknown}|undefined;
 if(section===undefined)return undefined;
 if(section?.schemaVersion!==1||!Array.isArray(section.projects)||section.projects.length>1000)
  throw Error('Định dạng sao lưu danh mục hạng mục con không hợp lệ.');
 const seen=new Set<string>();
 for(const p of section.projects){
  if(!p||typeof p.projectId!=='string'||!validId(p.projectId)||seen.has(p.projectId)||!Array.isArray(p.items)||!Array.isArray(p.rates)||p.items.length>10000||p.rates.length>10000)
   throw Error('Danh sách dự án/danh mục trong JSON không hợp lệ.');
  seen.add(p.projectId);
 }
 const target=section.projects.find(p=>p.projectId===projectId);
 if(!target)return undefined;
 const items:ProjectChildCatalogItem[]=[],ids=new Set<string>();
 for(const x of target.items){
  if(!x||typeof x.id!=='string'||typeof x.parentId!=='string'||typeof x.name!=='string'||typeof x.originName!=='string'||typeof x.unit!=='string'||typeof x.archived!=='boolean'||
    !Number.isSafeInteger(x.revision)||x.revision<1||ids.has(x.id)||(x.displayUnit!==undefined&&(typeof x.displayUnit!=='string'||!x.displayUnit.trim()||x.displayUnit.length>50))||(x.legacyDisplayApproved!==undefined&&typeof x.legacyDisplayApproved!=='boolean'))
   throw Error('JSON có metadata hạng mục con không hợp lệ/trùng ID.');
  const item:ProjectChildCatalogItem={id:x.id,parentId:x.parentId,name:x.name.trim(),originName:x.originName.trim(),unit:x.unit.trim(),archived:x.archived,revision:x.revision,
    ...(x.legacyDisplayApproved!==undefined?{legacyDisplayApproved:x.legacyDisplayApproved}:{}),...(x.displayUnit!==undefined?{displayUnit:x.displayUnit.trim()}:{})};
  validateChildCatalogEdit(undefined,{...item,revision:1},items);
  items.push(item);ids.add(item.id);
 }
 const rates:ProjectChildCatalogRate[]=[],rateIds=new Set<string>(),byId=new Map(items.map(x=>[x.id,x]));
 for(const r of target.rates){
  const item=byId.get(r?.childId);
  if(!item||rateIds.has(item.id)||r.parentId!==item.parentId||r.unit!==item.unit||!Number.isSafeInteger(r.revision)||r.revision<1||
    !validRateExpression(r.amount,r.expression,r.expressionPreset))
   throw Error('JSON có đơn giá hạng mục con không khớp ID/ĐVT hoặc không hợp lệ.');
  rates.push({childId:item.id,parentId:item.parentId,unit:item.unit,amount:r.amount,...rateExpressionFields(r),revision:r.revision});rateIds.add(item.id);
 }
 const weightRows:ParentProgressWeightConfig[]=[];
 if(target.progressWeights!==undefined){
  if(!Array.isArray(target.progressWeights)||target.progressWeights.length>10000)throw Error('JSON tỷ trọng không hợp lệ.');
  const seenParents=new Set<string>();
  for(const cfg of target.progressWeights){
   if(!cfg||!validWeightShape(cfg,cfg.parentId)||seenParents.has(cfg.parentId))throw Error('JSON tỷ trọng sai ID, trùng nhóm hoặc tổng khác 100%.');
   seenParents.add(cfg.parentId);weightRows.push({parentId:cfg.parentId,revision:cfg.revision,basisPoints:{...cfg.basisPoints}});
  }
 }
 return {projectId,items,rates,...(target.progressWeights!==undefined?{progressWeights:weightRows}:{})};
}

/** Missing only; existing ID, price 0/null/current are never overwritten.
 * A conflicting alias or changed parent/unit must be resolved manually. */
export function planMissingChildCatalogRestore(saved:ChildCatalogBackupProject,live:ChildCatalogBackupProject,activeParents:ReadonlySet<string>){
 const preview=previewChildCatalogBackup(saved,live);
 const byId=new Map(live.items.map(x=>[x.id,x]));
 const additions:ProjectChildCatalogItem[]=[];
 const skipped:string[]=[];
 for(const item of saved.items){
  const current=byId.get(item.id);
  if(current){
   if(current.parentId!==item.parentId||current.originName!==item.originName||current.unit!==item.unit)
    throw Error('ID hạng mục con '+item.id+' không còn khớp parent/tên gốc/ĐVT. Dừng phục hồi danh mục.');
   continue;
  }
  if(item.archived){skipped.push(item.id);continue;}
  if(!activeParents.has(item.parentId))throw Error('Thiếu hạng mục chính của '+item.name+'. Dừng phục hồi danh mục.');
  const next={...item,revision:1};
  validateChildCatalogEdit(undefined,next,[...live.items,...additions]);
  additions.push(next);byId.set(next.id,next);
 }
 const rates=preview.missingRates.filter(r=>{
  const item=byId.get(r.childId);
  if(!item||item.archived){skipped.push(r.childId);return false;}
  if(item.parentId!==r.parentId||item.unit!==r.unit||!activeParents.has(item.parentId))
   throw Error('Đơn giá '+r.childId+' không khớp danh mục hiện hành.');
  return true;
 });
 return {additions,rates,skipped:[...new Set(skipped)],protected:preview.protected.length+preview.protectedRates.length};
}
