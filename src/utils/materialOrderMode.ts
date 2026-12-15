import {materialOrderStorageKey} from './materialOrderIdStage.ts';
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
