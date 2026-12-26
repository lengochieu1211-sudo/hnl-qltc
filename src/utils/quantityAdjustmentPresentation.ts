import type {RoomProgressItem} from '../types';
import type {ProjectChildCatalogItem} from './projectChildCatalog';
import {createProjectChildIdentityResolver} from './projectChildDisplay';
import type {QuantityChange} from './roomQuantityAdjustment';
import {unitKey,resolveEffectiveChildUnit} from './unitUtils';

export type PresentedQuantityChange=QuantityChange&{formulaUnit?:string};
/** Labels only. The immutable approval token, numerical plan and audit receipt stay canonical. */
export function presentQuantityAdjustmentRows(rows:readonly QuantityChange[],rooms:readonly RoomProgressItem[],catalog:readonly ProjectChildCatalogItem[]):PresentedQuantityChange[]{
 const resolve=createProjectChildIdentityResolver(catalog);
 return rows.map(row=>{
  if(!row.settingId.startsWith('sub:'))return row;
  const matches=rooms.filter(room=>room.id===row.roomId&&!room.deletedAt);
  if(matches.length!==1)return row;
  const room=matches[0],id=row.settingId.slice(4);
  const stages=room.subItems?.filter(stage=>stage.id===id)??[];
  if(stages.length!==1)return row;
  const stage=stages[0],setting=room.quantityFormulaSettings?.[row.settingId];
  const parent=setting?.categoryKey?.startsWith('id:')?setting.categoryKey.slice(3):undefined;
  if(!parent)return row;
  const presentation=resolve({...stage,volumeUnit:resolveEffectiveChildUnit(stage.volumeUnit,row.unit)},parent);
  if(!presentation.catalogId)return row;
  const suffix=' / '+stage.name;
  const label=row.label.endsWith(suffix)?row.label.slice(0,-suffix.length)+' / '+presentation.name:row.label;
  return {...row,label,unit:presentation.unit,...(unitKey(presentation.unit)!==unitKey(row.unit)?{formulaUnit:row.unit}:{})};
 });
}
