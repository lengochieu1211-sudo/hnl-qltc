import type { RoomSubItem } from '../types';
import { currentChildCatalogRate, catalogCurrentUnit, resolveCatalogStage, type ChildCatalogBackupProject, type ProjectChildCatalogItem } from './projectChildCatalog';
import { isValidWeightConfig } from './projectChildProgressWeights';
import type { ProjectProgressWeightContext } from './workVolumeComputation';
import { validRateExpression } from './childRateExpression';

export interface ChildReportContext {
  projectId?: string;
  progressWeights?: ProjectProgressWeightContext;
  weightUnavailable?: boolean;
  /** Financial data must come from a server-confirmed, same-project Admin read. */
  verifiedCatalog?: ChildCatalogBackupProject;
  canViewChildRates?: boolean;
}
export interface ChildReportFields {
  childCatalogId?: string;
  name: string;
  displayUnit: string;
  weightPercent?: number;
  weightNote: string;
  rate?: number;
  rateUnit?: string;
  rateExpression?: string;
  rateNote?: string;
}
type Stage = Pick<RoomSubItem, 'name' | 'volumeUnit' | 'childCatalogId'>;
function sameItem(a:ProjectChildCatalogItem,b:ProjectChildCatalogItem){
  return a.id===b.id&&a.parentId===b.parentId&&a.revision===b.revision&&a.unit===b.unit&&a.name===b.name&&
    a.originName===b.originName&&a.displayUnit===b.displayUnit&&a.archived===b.archived&&a.legacyDisplayApproved===b.legacyDisplayApproved;
}
/** Compare complete, authoritative snapshots independent of query/document order. */
function sameCatalog(a:readonly ProjectChildCatalogItem[],b:readonly ProjectChildCatalogItem[]):boolean {
  const byId=new Map(b.map(item=>[item.id,item]));
  return a.length===b.length&&byId.size===b.length&&new Set(a.map(item=>item.id)).size===a.length&&
    a.every(item=>{const current=byId.get(item.id);return !!current&&sameItem(item,current);});
}
function sameProgressConfigs(a:ProjectProgressWeightContext['configs'],b:ProjectProgressWeightContext['configs']):boolean {
  return a.size===b.size&&[...a].every(([parentId,config])=>{
    const current=b.get(parentId);
    return !!current&&config.parentId===parentId&&current.parentId===parentId&&config.revision===current.revision&&
      Object.keys(config.basisPoints).length===Object.keys(current.basisPoints).length&&
      Object.entries(config.basisPoints).every(([id,bp])=>Object.hasOwn(current.basisPoints,id)&&current.basisPoints[id]===bp);
  });
}
function sameProgressSnapshot(a:ProjectProgressWeightContext,b:ProjectProgressWeightContext):boolean {
  return sameCatalog(a.catalog,b.catalog)&&sameProgressConfigs(a.configs,b.configs);
}
/** All report totals and child projections must use the same confirmed weight
 * state. For Admin, compare the member observer against the exact-project
 * server snapshot read immediately before export. Never blend revisions. A
 * missing/mismatched snapshot falls back to legacy progress with an explicit
 * warning; quantities, prices and payment eligibility remain independent. */
export function resolveReportProgressWeights(ctx:ChildReportContext={}) {
  const observed=ctx.progressWeights;
  const unavailable={progressWeights:undefined,weightUnavailable:true} as const;
  if(ctx.weightUnavailable||(!observed&&ctx.projectId))return unavailable;
  if(observed&&ctx.canViewChildRates===true&&ctx.projectId){
    const verified=ctx.verifiedCatalog;
    if(!verified||verified.projectId!==ctx.projectId)return unavailable;
    const configs=new Map((verified.progressWeights||[]).map(row=>[row.parentId,row]));
    if(configs.size!==(verified.progressWeights||[]).length||!sameProgressSnapshot(observed,{catalog:verified.items,configs}))return unavailable;
  }
  return {progressWeights:observed,weightUnavailable:false};
}
/** Backward-compatible plain exports may provide just progressWeights. If
 * both inputs exist, disagreement is itself unconfirmed. Keep the original
 * observer on the child context so rate metadata comparison stays intact. */
export function normalizeReportProgressInputs<T extends {progressWeights?:ProjectProgressWeightContext;weightUnavailable?:boolean;childReportContext?:ChildReportContext}>(params:T):T {
  const child=params.childReportContext;
  const bothDisagree=!!(child?.progressWeights&&params.progressWeights&&!sameProgressSnapshot(child.progressWeights,params.progressWeights));
  const observerContext={...child,progressWeights:child?.progressWeights??params.progressWeights,weightUnavailable:!!(bothDisagree||child?.weightUnavailable||params.weightUnavailable)};
  const resolved=resolveReportProgressWeights(observerContext);
  return {...params,...resolved,
    ...(child?{childReportContext:{...observerContext,weightUnavailable:resolved.weightUnavailable}}:{})};
}
function resolveConfirmed(stage:Stage,parentId:string,items:readonly ProjectChildCatalogItem[],parentUnit:string){
  const link=resolveCatalogStage(stage,parentId,items,parentUnit);
  return link.state==='linked'?link.item:
    link.state==='suggestion-only'&&!stage.childCatalogId&&link.item.legacyDisplayApproved===true?link.item:undefined;
}
/** Read-only report projection. A percentage describes the configured catalog
 * share, not physical/paid quantity. Financial numbers never participate in
 * calculation and never come from legacy/payment overrides or matching names. */
export function createChildReportProjector(ctx:ChildReportContext = {}) {
  const verified=ctx.canViewChildRates===true&&ctx.projectId&&ctx.verifiedCatalog?.projectId===ctx.projectId
    ?ctx.verifiedCatalog:undefined;
  const {progressWeights:weights,weightUnavailable}=resolveReportProgressWeights(ctx);
  const grouped=new Map<string,ProjectChildCatalogItem[]>();
  for(const item of (verified?.items||(!weightUnavailable?weights?.catalog:undefined)||[])){
    if(!grouped.has(item.parentId))grouped.set(item.parentId,[]);
    grouped.get(item.parentId)!.push(item);
  }
  const verifiedByParent=new Map<string,ProjectChildCatalogItem[]>();
  for(const item of verified?.items||[]){
    if(!verifiedByParent.has(item.parentId))verifiedByParent.set(item.parentId,[]);
    verifiedByParent.get(item.parentId)!.push(item);
  }
  const validConfigs=new Map<string,boolean>();
  return (stage:Stage,parentId:string|undefined,sourceUnit:string):ChildReportFields=>{
    const fields:ChildReportFields={name:stage.name,displayUnit:sourceUnit,
      weightNote:weightUnavailable?'Chưa xác nhận tỷ trọng':'Chưa cài tỷ trọng'};
    if(ctx.canViewChildRates===true)fields.rateNote=verified?'Chưa có đơn giá danh mục':'Chưa xác nhận đơn giá';
    if(!parentId){fields.weightNote='Chưa xác định hạng mục chính';return fields;}
    const items=grouped.get(parentId)||[];
    const item=resolveConfirmed(stage,parentId,items,sourceUnit);
    if(!item){
      if(!weightUnavailable&&(items.length||stage.childCatalogId))fields.weightNote='Cần đối chiếu liên kết danh mục';
      return fields;
    }
    fields.childCatalogId=item.id;
    fields.name=item.name;
    fields.displayUnit=catalogCurrentUnit(item);
    const config=weights?.configs.get(parentId);
    if(config){
      if(!validConfigs.has(parentId))validConfigs.set(parentId,isValidWeightConfig(config,parentId,items));
      if(validConfigs.get(parentId)){
        fields.weightPercent=config.basisPoints[item.id]/100;
        fields.weightNote='';
      }else fields.weightNote='Cần đối chiếu tỷ trọng';
    }
    if(ctx.canViewChildRates===true&&verified){
      const current=resolveConfirmed(stage,parentId,verifiedByParent.get(parentId)||[],sourceUnit);
      // Any divergent catalog revision means the displayed metadata was not the
      // exact metadata used for the rate read. Never silently substitute a price.
      const observed=ctx.progressWeights?resolveConfirmed(stage,parentId,ctx.progressWeights.catalog,sourceUnit):undefined;
      if(!current||!sameItem(item,current)||(ctx.progressWeights&&(!observed||!sameItem(observed,current)))){fields.rateNote='Danh mục đã thay đổi; cần đối chiếu đơn giá';return fields;}
      const rate=currentChildCatalogRate(current,verified.rates);
      if(rate&&rate.amount!==null&&validRateExpression(rate.amount,rate.expression,rate.expressionPreset)){
        fields.rate=rate.amount;
        fields.rateUnit=current.unit;
        fields.rateExpression=rate.expression;
        fields.rateNote='';
      }
    }
    return fields;
  };
}
