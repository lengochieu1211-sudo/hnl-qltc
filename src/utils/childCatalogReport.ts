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
  const weights=!ctx.weightUnavailable?ctx.progressWeights:undefined;
  const grouped=new Map<string,ProjectChildCatalogItem[]>();
  for(const item of (weights?.catalog||verified?.items||[])){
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
      weightNote:(ctx.weightUnavailable||!!ctx.projectId&&!ctx.progressWeights)?'Chưa xác nhận tỷ trọng':'Chưa cài tỷ trọng'};
    if(ctx.canViewChildRates===true)fields.rateNote=verified?'Chưa có đơn giá danh mục':'Chưa xác nhận đơn giá';
    if(!parentId){fields.weightNote='Chưa xác định hạng mục chính';return fields;}
    const items=grouped.get(parentId)||[];
    const item=resolveConfirmed(stage,parentId,items,sourceUnit);
    if(!item){
      if(items.length||stage.childCatalogId)fields.weightNote='Cần đối chiếu liên kết danh mục';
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
      if(!current||!sameItem(item,current)){fields.rateNote='Danh mục đã thay đổi; cần đối chiếu đơn giá';return fields;}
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
