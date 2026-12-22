import type { RoomSubItem } from '../types';
import { normalizeUnit } from './unitUtils.ts';

/** Project-scoped metadata only. Amounts belong to a separate Admin-only record. */
export interface ProjectChildCatalogItem {
  id: string;
  parentId: string;
  name: string;
  originName: string; // Immutable room/payment alias; label rename never changes legacy draft keys.
  unit: string;
  legacyDisplayApproved?: boolean; // Explicit opt-in for the original parent/name/unit display alias.
  archived: boolean;
  revision: number;
}
export interface ProjectChildCatalogRate {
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
const validId = (s: string) => !!s && s.length <= 160 && !s.includes('/');
export function validateChildCatalogEdit(old: ProjectChildCatalogItem | undefined, next: ProjectChildCatalogItem,
  siblings: readonly ProjectChildCatalogItem[]): void {
  if (!validId(next.id) || !validId(next.parentId) || !text(next.name) || text(next.name).length > 200
    || !text(next.originName) || text(next.originName).length > 200
    || !text(next.unit) || text(next.unit).length > 50
    || (next.legacyDisplayApproved!==undefined && typeof next.legacyDisplayApproved!=='boolean')
    || (!old && next.name!==next.originName && !next.legacyDisplayApproved) || next.revision !== (old?.revision ?? 0) + 1)
    throw Error('Tên, đơn vị, mã hoặc phiên bản danh mục không hợp lệ.');
  if (old && (old.id !== next.id || old.parentId !== next.parentId || old.originName !== next.originName || unitKey(old.unit) !== unitKey(next.unit)))
    throw Error('Không đổi mã, hạng mục chính hoặc ĐVT của mục đã tạo. Hãy tạo mục mới cho ĐVT khác.');
  if (!next.archived && siblings.some(x => !x.archived && x.id !== next.id && x.parentId === next.parentId
    && (key(x.name) === key(next.name) || key(x.originName) === key(next.originName)
      || ((x.legacyDisplayApproved||next.legacyDisplayApproved)&&(key(x.name)===key(next.originName)||key(x.originName)===key(next.name)))) && unitKey(x.unit) === unitKey(next.unit)))
    throw Error('Tên và ĐVT này đã có trong cùng hạng mục chính.');
}
export function resolveCatalogStage(stage: StageIdentity, parentId: string, rows: readonly ProjectChildCatalogItem[]) {
  const siblings=rows.filter(row=>row.parentId===parentId && !row.archived);
  if(stage.childCatalogId) {
    const linked=siblings.filter(row=>row.id===stage.childCatalogId && unitKey(row.unit)===unitKey(stage.volumeUnit || ''));
    return linked.length===1 ? {state:'linked' as const,item:linked[0]} : {state:'invalid-link' as const};
  }
  if(!text(stage.volumeUnit||''))return {state:'needs-unit' as const};
  const matches=siblings.filter(row=>key(row.originName)===key(stage.name)&&unitKey(row.unit)===unitKey(stage.volumeUnit||''));
  return matches.length===1 ? {state:'suggestion-only' as const,item:matches[0]}
    : {state:matches.length>1?'ambiguous' as const:'unmatched' as const};
}
export function linkStageToCatalog<T extends StageIdentity>(stage:T,parentId:string,item:ProjectChildCatalogItem,
  preserveExistingQuantity:boolean):T & {childCatalogId:string} {
  if (item.parentId!==parentId || item.archived || !validId(item.id)) throw Error('Mục danh mục không thuộc đúng hạng mục chính.');
  if (preserveExistingQuantity && key(stage.name)!==key(item.originName))
    throw Error('Tên lịch sử không khớp mục danh mục; giữ nguyên liên kết và thanh toán cũ.');
  if (preserveExistingQuantity && unitKey(stage.volumeUnit || '')!==unitKey(item.unit))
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
export interface ChildCatalogBackupProject {projectId:string;items:ProjectChildCatalogItem[];rates:ProjectChildCatalogRate[]}
export function previewChildCatalogBackup(saved:ChildCatalogBackupProject, active:ChildCatalogBackupProject) {
  if (!saved.projectId || active.projectId!==saved.projectId) throw Error('Bản sao thuộc dự án khác.');
  const ids=new Set(active.items.map(item=>item.id)), rates=new Set(active.rates.map(rate=>rate.childId));
  return {missing:saved.items.filter(item=>!ids.has(item.id)),protected:saved.items.filter(item=>ids.has(item.id)),
    missingRates:saved.rates.filter(rate=>!rates.has(rate.childId)),protectedRates:saved.rates.filter(rate=>rates.has(rate.childId))};
}
