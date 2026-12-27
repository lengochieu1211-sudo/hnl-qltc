import type { ProjectChildCatalogItem } from './projectChildCatalog.ts';
import { buildWeightConfig, isValidWeightConfig, MAX_PROGRESS_STAGES, parseProgressPercentage, type ParentProgressWeightConfig } from './projectChildProgressWeights.ts';

/** Quick-grid groups use catalog identity, never names, prices or room quantities. */
export type QuickWeightRow = {
  key: string;
  parentId: string;
  catalog?: ProjectChildCatalogItem;
  issue?: string;
  stageRefs: ReadonlySet<string>;
  unlinked: number;
};

export type QuickWeightEdit = {
  next: ParentProgressWeightConfig;
  expectedRevision: number;
  expectedCatalog: readonly ProjectChildCatalogItem[];
};

// Excel displays formatted percentages as e.g. 40% (not 0.4). Accept the explicit
// suffix; never infer a fraction from a bare number or evaluate formulas here.
const quickWeightText=(value:string)=>value.trim().replace(/\s*%$/,'');
export const parseQuickWeightPercentage=(value:string)=>parseProgressPercentage(quickWeightText(value));

export const quickWeightGroupEditable = (rows: readonly QuickWeightRow[]):boolean =>
  rows.length > 0 && rows.length <= MAX_PROGRESS_STAGES && rows.every(row => row.parentId === rows[0].parentId && !!row.catalog && !row.catalog.archived && row.catalog.parentId === row.parentId && !row.issue)
  && new Set(rows.map(row => row.catalog!.id)).size === rows.length;

export function quickWeightInput(row: QuickWeightRow, config: ParentProgressWeightConfig | undefined, catalog: readonly ProjectChildCatalogItem[], decimalSeparator:'.'|','='.'): string {
  if(!row.catalog||!config||!isValidWeightConfig(config,row.parentId,catalog))return '';
  const bp=config.basisPoints[row.catalog.id];
  // Integer basis-point formatting: no locale rounding, grouping or display precision.
  const whole=Math.floor(bp/100),fraction=String(bp%100).padStart(2,'0').replace(/0+$/,'');
  return String(whole)+(fraction?decimalSeparator+fraction:'');
}

const sorted = (values: ReadonlySet<string>) => [...values].sort();
export const quickWeightCatalogIdentity = (rows: readonly ProjectChildCatalogItem[]) =>
  JSON.stringify(rows.filter(row=>!row.archived).map(row=>[row.id,row.parentId,row.originName,row.name,row.unit,row.displayUnit??null,row.legacyDisplayApproved??null,row.revision])
    .sort(([a],[b])=>String(a).localeCompare(String(b))));
const groupIdentity = (rows: readonly QuickWeightRow[]) =>
  JSON.stringify(rows.map(row=>[row.key,row.parentId,row.catalog?.id??null,row.issue??null,sorted(row.stageRefs),row.unlinked])
    .sort(([a],[b])=>String(a).localeCompare(String(b))));
const weightIdentity = (config: ParentProgressWeightConfig | undefined) =>
  config ? JSON.stringify([config.parentId,config.revision,Object.entries(config.basisPoints).sort(([a],[b])=>a.localeCompare(b))]) : '';

/** Validate a complete group before any name/rate or weight writes. A clean group
 * is never auto-filled. Blank means unconfigured, not an implicit equal split. */
export function planQuickWeightEdit(params:{
  parentId:string;
  loadedRows:readonly QuickWeightRow[];
  freshRows:readonly QuickWeightRow[];
  loadedConfig?:ParentProgressWeightConfig;
  freshConfig?:ParentProgressWeightConfig;
  draft:ReadonlyMap<string,string>;
}):QuickWeightEdit{
  const {parentId,loadedConfig,freshConfig,draft}=params;
  const old=params.loadedRows.filter(row=>row.parentId===parentId);
  const fresh=params.freshRows.filter(row=>row.parentId===parentId);
  if(!quickWeightGroupEditable(old)||!quickWeightGroupEditable(fresh))
    throw Error('Đăng ký/đối chiếu đủ hạng mục con trước khi nhập tỷ trọng (tối đa 8 mục mỗi nhóm).');
  const catalog=fresh.map(row=>row.catalog!);
  if(groupIdentity(old)!==groupIdentity(fresh)||quickWeightCatalogIdentity(old.map(row=>row.catalog!))!==quickWeightCatalogIdentity(catalog)||weightIdentity(loadedConfig)!==weightIdentity(freshConfig))
    throw Error('Danh mục hoặc tỷ trọng vừa thay đổi. Chưa lưu dòng nào; mở lại bảng.');
  if(fresh.some(row=>!draft.has(row.key)))throw Error('Chưa nhập đủ tỷ trọng từng hạng mục con.');
  const values=Object.fromEntries(fresh.map(row=>[row.catalog!.id,quickWeightText(draft.get(row.key)!)]));
  const total=Object.values(values).map(parseProgressPercentage).reduce<number>((sum,bp)=>sum+(bp??0),0);
  const next=buildWeightConfig(parentId,values,catalog,freshConfig?.revision??0);
  if(!next)throw Error('Nhập đủ tỷ trọng 0,01–100%, tổng 100% cho hạng mục chính (hiện '+total/100+'%). Chưa lưu dòng nào.');
  return {next,expectedRevision:freshConfig?.revision??0,expectedCatalog:catalog};
}
