import {materialOrderStorageKey,inspectMaterialOrderIdCatalog} from './materialOrderIdStage.ts';
import {warehouseOrderKey,type WarehouseOrderItem} from './warehouseCatalogOrder.ts';
import {consistentCatalogMass} from './warehouseOrderCatalogMass.ts';
import type {MaterialNorm} from '../types';
import {ORDER_DATE_KEY,type CloudOrderEntry,type PendingOrderChange} from './warehouseOrderSyncCore.ts';

export const MATERIAL_ORDER_MODE_KEY='hnl-warehouse-order-material-id-mode';
export type MaterialOrderMode='unknown'|'legacy'|'frozen'|'id';
type OrderKeyKind='material'|'material-id'|'equipment'|'date'|'marker'|'invalid';
export function materialOrderKeyKind(key:string):OrderKeyKind{
  if(key===ORDER_DATE_KEY)return 'date';
  if(key===MATERIAL_ORDER_MODE_KEY)return 'marker';
  try{
    const t:unknown=JSON.parse(key);
    if(!Array.isArray(t))return 'invalid';
    if(t.length===2&&t[0]==='material-id'&&typeof t[1]==='string'&&materialOrderStorageKey(t[1])===key)return 'material-id';
    if(t.length===3&&(t[0]==='material'||t[0]==='equipment')&&typeof t[1]==='string'&&t[1].trim()&&typeof t[2]==='string'&&t[2].trim())return t[0];
  }catch{/* malformed keys remain local for review */}
  return 'invalid';
}
export function materialOrderModeFromMarker(marker:CloudOrderEntry|undefined):MaterialOrderMode{
  if(!marker)return 'legacy';
  if(marker.itemKey!==MATERIAL_ORDER_MODE_KEY||marker.quantity!==0||marker.kgPerUnit!==null||
    marker.quantityExpression!==''||marker.kgPerUnitExpression!==''||marker.expectedDeliveryDate!=='')return 'unknown';
  return marker.revision===1?'frozen':marker.revision===2?'id':'unknown';
}
export function orderKeyAllowedInMode(mode:MaterialOrderMode,key:string):boolean{
  const kind=materialOrderKeyKind(key);
  return kind==='equipment'||kind==='date'||(kind==='material'&&mode==='legacy')||(kind==='material-id'&&mode==='id');
}
export function heldOrderChanges(mode:MaterialOrderMode,pending:Readonly<Record<string,PendingOrderChange>>){
  return Object.entries(pending).filter(([key])=>!orderKeyAllowedInMode(mode,key)).map(([key,change])=>({key,change}));
}
export function loadMaterialOrderMode(projectId:string):MaterialOrderMode{
  if(!projectId||typeof localStorage==='undefined')return 'unknown';
  try{const m=localStorage.getItem('hnl-qltc-order-material-mode-v1:'+projectId);
    return m==='legacy'||m==='frozen'||m==='id'?m:'unknown';
  }catch{return 'unknown';}
}
export function saveMaterialOrderMode(projectId:string,mode:MaterialOrderMode):void{
  if(!projectId||typeof localStorage==='undefined')return;
  try{localStorage.setItem('hnl-qltc-order-material-mode-v1:'+projectId,mode);}catch{/* authoritative mode remains in memory */}
}

/** Build only the order view. Inventory and stock continue using their existing identity. */
export function buildMaterialOrderItemsById(norms:readonly (MaterialNorm & {deleted?:boolean})[], persistedIdsVerified=false){
  const inspected=inspectMaterialOrderIdCatalog(norms,persistedIdsVerified);
  const sameName=new Map<string,number>();
  for(const row of inspected.rows){const key=warehouseOrderKey('material',row.name,row.unit);sameName.set(key,(sameName.get(key)||0)+1);}
  const items:WarehouseOrderItem[]=inspected.rows.map(row=>{
    const matches=norms.filter(n=>n.materialId===row.materialId&&n.deletedAt==null&&n.deleted!==true);
    const duplicate=(sameName.get(warehouseOrderKey('material',row.name,row.unit))||0)>1;
    return {key:row.key,kind:'material',name:duplicate?row.name+' ['+row.materialId+']':row.name,unit:row.unit,
      category:matches[0]?.category||'Vật tư',kgPerUnit:consistentCatalogMass(matches.map(n=>n.kgPerUnit))};
  });
  return {items,issues:inspected.issues};
}
