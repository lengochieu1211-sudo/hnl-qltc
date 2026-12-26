import type { ProjectChildCatalogItem } from './projectChildCatalog.ts';
import { resolveCatalogStage } from './projectChildCatalog.ts';
import type { RoomSubItem } from '../types.ts';
import { confirmedProgressPercent } from './progressPercent.ts';

export const TOTAL_PROGRESS_BASIS_POINTS = 10000;
export const MAX_PROGRESS_STAGES=8;
export type ParentProgressWeightConfig = {
  parentId: string;
  revision: number;
  basisPoints: Record<string,number>;
};
export type RoomWeightedProgress = {
  mode:'weighted'; completedBasisPoints:number; assignedBasisPoints:number; percent:number;
} | {mode:'legacy';reason:'not-configured'|'catalog-changed'|'unlinked-stage'|'missing-stage'|'duplicate-stage'};

export function parseProgressPercentage(value: string):number|null {
  const raw=value.trim();
  if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(raw)) return null;
  const [whole,part='']=raw.replace(',','.').split('.');
  const basis=Number(whole)*100+Number(part.padEnd(2,'0'));
  return Number.isInteger(basis)&&basis>0&&basis<=TOTAL_PROGRESS_BASIS_POINTS?basis:null;
}
function validId(value:unknown):value is string {
  return typeof value==='string'&&value.length>0&&value.length<=160&&value!=='.'&&value!=='..'&&!/[\/\x00-\x1f]/.test(value)&&!['__proto__','prototype','constructor'].includes(value);
}
export function validWeightShape(config:unknown,parentId:string):config is ParentProgressWeightConfig {
  if (!config||typeof config!=='object')return false;
  const c=config as ParentProgressWeightConfig;
  if(!validId(parentId)||c.parentId!==parentId||!Number.isSafeInteger(c.revision)||c.revision<1||!c.basisPoints||typeof c.basisPoints!=='object'||Array.isArray(c.basisPoints))return false;
  const entries=Object.entries(c.basisPoints);
  return entries.length>0&&entries.length<=MAX_PROGRESS_STAGES&&entries.every(([id,bp])=>validId(id)&&Number.isSafeInteger(bp)&&bp>0&&bp<=TOTAL_PROGRESS_BASIS_POINTS)&&entries.reduce((sum,[,bp])=>sum+bp,0)===TOTAL_PROGRESS_BASIS_POINTS;
}
export function isValidWeightConfig(config:unknown,parentId:string,catalog:readonly ProjectChildCatalogItem[]):config is ParentProgressWeightConfig {
  if(!validWeightShape(config,parentId))return false;
  const ids=catalog.filter(row=>row.parentId===parentId&&!row.archived).map(row=>row.id);
  const keys=Object.keys(config.basisPoints);
  return ids.length>0&&new Set(ids).size===ids.length&&ids.every(validId)&&keys.length===ids.length&&keys.every(id=>ids.includes(id));
}
export function buildWeightConfig(parentId:string,draft:Record<string,string>,catalog:readonly ProjectChildCatalogItem[],expectedRevision:number):ParentProgressWeightConfig|null{
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision===Number.MAX_SAFE_INTEGER)return null;
  const entries=Object.entries(draft).map(([key,value])=>[key,parseProgressPercentage(value)] as const);
  if(entries.some(([,bp])=>bp===null))return null;
  const config:ParentProgressWeightConfig={parentId,revision:expectedRevision+1,basisPoints:Object.fromEntries(entries) as Record<string,number>};
  return isValidWeightConfig(config,parentId,catalog)?config:null;
}
/** A legacy alias is allowed for the read-only progress projection only after explicit catalog approval. No physical linkage, conversion or financial mutation. */
export function calculateWeightedRoomProgress(config:ParentProgressWeightConfig|undefined,parentId:string,catalog:readonly ProjectChildCatalogItem[],stages:readonly RoomSubItem[],parentUnit:string,teamFilter?:(stage:RoomSubItem)=>boolean, completed:(stage:RoomSubItem)=>boolean = stage=>stage.status==='Đã hoàn thành'):RoomWeightedProgress{
  if(!config)return{mode:'legacy',reason:'not-configured'};
  if(!isValidWeightConfig(config,parentId,catalog))return{mode:'legacy',reason:'catalog-changed'};
  const seen=new Set<string>();
  let completedBasisPoints=0,assignedBasisPoints=0;
  for(const stage of stages){
    const linked=resolveCatalogStage(stage,parentId,catalog,parentUnit);
    const item=linked.state==='linked'?linked.item:
      linked.state==='suggestion-only'&&!stage.childCatalogId&&linked.item.legacyDisplayApproved===true?linked.item:undefined;
    if(!item)return{mode:'legacy',reason:'unlinked-stage'};
    const id=item.id;
    if(seen.has(id))return{mode:'legacy',reason:'duplicate-stage'};
    seen.add(id);
    if(teamFilter&&!teamFilter(stage))continue;
    const bp=config.basisPoints[id];
    assignedBasisPoints+=bp;
    if(completed(stage))completedBasisPoints+=bp;
  }
  if(seen.size!==Object.keys(config.basisPoints).length)return{mode:'legacy',reason:'missing-stage'};
  return{mode:'weighted',assignedBasisPoints,completedBasisPoints,percent:confirmedProgressPercent(assignedBasisPoints,completedBasisPoints)};
}
