import {warehouseOrderKey,evaluateWarehouseOrderInput,isWarehouseOrderExpression,type WarehouseOrderValues,type WarehouseOrderItem} from './warehouseCatalogOrder.ts';
import {normalizeUnit} from './unitUtils.ts';
import {inspectWarehouseOrderIdentity,type OrderIdentityPreview} from './warehouseOrderIdentityPreview.ts';

export type RawReviewDoc={id:string;data:Record<string,unknown>};
type MaterialEvidence={materialId?:string;materialName:string;unit:string;deletedAt?:number|null;deleted?:boolean};
export type MaterialOrderReviewRow={key:string;name:string;unit:string;revision:number;values:WarehouseOrderValues;
  active:boolean;preview:OrderIdentityPreview;candidateIds:string[]};
const canonicalKey=(name:string,unit:string)=>warehouseOrderKey('material',name,normalizeUnit(unit)||unit.trim());
const stableId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.~-]+$/.test(v)&&(!/^MAT-LEGACY-/i.test(v)||/^MAT-LEGACY-[0-9a-f]{8}$/i.test(v));
function rawEvidence(doc:RawReviewDoc):MaterialEvidence|null{
  const d=doc.data;
  if(typeof d.materialName!=='string'||!d.materialName.trim()||typeof d.unit!=='string'||!d.unit.trim())return null;
  return {materialName:d.materialName,unit:d.unit,materialId:stableId(d.materialId)?d.materialId:undefined,
    deleted:d.deleted===true,deletedAt:d.deletedAt==null?null:1};
}
const meaningful=(v:WarehouseOrderValues)=>v.quantity!==0||v.kgPerUnit!==null||!!(v.quantityExpression||v.kgPerUnitExpression);
export function buildMaterialOrderReadOnlyReview(projectId:string,orders:readonly RawReviewDoc[],normDocs:readonly RawReviewDoc[],voucherDocs:readonly RawReviewDoc[]){
  const issues:string[]=[];
  const norms:MaterialEvidence[]=[],vouchers:MaterialEvidence[]=[];
  for(const doc of normDocs){const n=rawEvidence(doc);if(n)norms.push(n);else issues.push('INVALID_NORM_EVIDENCE');}
  for(const doc of voucherDocs){if(doc.data.itemKind==='equipment')continue;const n=rawEvidence(doc);if(n)vouchers.push(n);else issues.push('INVALID_VOUCHER_EVIDENCE');}
  const items=new Map<string,WarehouseOrderItem>();
  for(const n of norms){if(n.deleted||n.deletedAt!=null)continue;const key=canonicalKey(n.materialName,n.unit);
    if(!items.has(key))items.set(key,{key,kind:'material',name:n.materialName,unit:normalizeUnit(n.unit)||n.unit.trim(),category:'Vật tư'});
  }
  const draft:Record<string,WarehouseOrderValues>=Object.create(null),sources=new Map<string,{name:string;unit:string;revision:number}>();
  for(const doc of orders){
    const d=doc.data;
    if(d.itemKey==='hnl-warehouse-order-expected-date')continue;
    let tuple:unknown;try{tuple=JSON.parse(String(d.itemKey));}catch{issues.push('INVALID_ORDER_KEY');continue;}
    if(Array.isArray(tuple)&&tuple[0]==='equipment')continue;
    if(!Array.isArray(tuple)||tuple.length!==3||tuple[0]!=='material'||typeof tuple[1]!=='string'||!tuple[1].trim()||typeof tuple[2]!=='string'||!tuple[2].trim()){
      issues.push('INVALID_OR_NON_LEGACY_ORDER_KEY');continue;
    }
    const key=d.itemKey,quantity=d.quantity,kg=d.kgPerUnit,qExpr=d.quantityExpression,wExpr=d.kgPerUnitExpression;
    let id:string;try{id=encodeURIComponent(String(key));}catch{issues.push('INVALID_ORDER_KEY');continue;}
    if(typeof key!=='string'||id!==doc.id||d.projectId!==projectId||sources.has(key)||typeof d.revision!=='number'||!Number.isSafeInteger(d.revision)||d.revision<1||
      typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<0||quantity>1e12||
      kg!==null&&(typeof kg!=='number'||!Number.isFinite(kg)||kg<=0||kg>1e12)||
      typeof qExpr!=='string'||typeof wExpr!=='string'||qExpr.length>160||wExpr.length>160||d.expectedDeliveryDate!==''){
      issues.push('INVALID_ORDER_ROW');continue;
    }
    const check=(v:string,field:'quantity'|'kgPerUnit',n:number|null)=>{
      if(!v)return true;
      const result=evaluateWarehouseOrderInput(v,field);
      return n!==null&&isWarehouseOrderExpression(v)&&result!==null&&Math.abs(result-n)<=1e-8*Math.max(1,Math.abs(n));
    };
    if(!check(qExpr,'quantity',quantity)||!check(wExpr,'kgPerUnit',kg as number|null)){
      issues.push('INVALID_ORDER_FORMULA');continue;
    }
    const values={quantity,kgPerUnit:kg as number|null,quantityExpression:qExpr,kgPerUnitExpression:wExpr};
    sources.set(key,{name:tuple[1],unit:tuple[2],revision:d.revision});
    if(meaningful(values))draft[key]=values;
  }
  // Only raw, explicitly persisted materialId fields are ever passed here.
  const previews=inspectWarehouseOrderIdentity({items:[...items.values()],norms,vouchers,equipment:[],draft,persistedMaterialIdsVerified:true});
  const idsByKey=new Map<string,Set<string>>();
  for(const n of [...norms,...vouchers])if(n.materialId){
    const key=canonicalKey(n.materialName,n.unit),set=idsByKey.get(key)||new Set<string>();
    set.add(n.materialId);idsByKey.set(key,set);
  }
  const rows:MaterialOrderReviewRow[]=Object.keys(draft).map(key=>{
    const source=sources.get(key)!;const preview=previews[key]||{sourceKey:key,status:'no-evidence' as const,active:items.has(key)};
    return {key,...source,values:draft[key],active:items.has(key),preview,candidateIds:[...(idsByKey.get(canonicalKey(source.name,source.unit))||[])].sort()};
  }).sort((a,b)=>Number(a.preview.status==='candidate')-Number(b.preview.status==='candidate')||a.name.localeCompare(b.name,'vi'));
  return {rows,issues,matched:rows.filter(x=>x.preview.status==='candidate').length,retained:rows.filter(x=>!x.active).length};
}
