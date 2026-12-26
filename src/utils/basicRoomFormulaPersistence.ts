import type { RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem, WorkVolume } from '../types';
import { areSameUnit, normalizeUnit, resolveEffectiveChildUnit } from './unitUtils.ts';
import { hasLinkedQuantityVariables } from './roomQuantityFormula.ts';
const norm=(s:string)=>s.trim().toLocaleLowerCase('vi-VN');
export function basicFormulaIdentity(cat:string,catalog:WorkVolume[],floorId:string,stage?:RoomSubItem){
 const all=catalog.filter(v=>!v.deletedAt&&(v.id===cat||v.workCategoryId===cat||norm(v.title||'')===norm(cat)));
 const scoped=all.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));const rows=scoped.length?scoped:all;
 const ids=[...new Set(rows.map(v=>v.workCategoryId||v.id).filter(Boolean))],units=[...new Set(rows.map(v=>normalizeUnit(v.unit||'')).filter(Boolean))];
 if(ids.length!==1||units.length!==1||(stage?.workCategoryId&&stage.workCategoryId!==ids[0]))return null;
 const categoryKey='id:'+ids[0],unit=resolveEffectiveChildUnit(stage?.volumeUnit,units[0]);
 return {id:stage?'sub:'+stage.id:'main:'+categoryKey,categoryKey,unit};
}
export function readBasicFormula(room:RoomProgressItem|null|undefined,identity:ReturnType<typeof basicFormulaIdentity>,value:number|undefined){
 if(!identity||!Number.isFinite(value))return undefined;
 const s=room?.quantityFormulaSettings?.[identity.id];
 return s&&s.categoryKey===identity.categoryKey&&areSameUnit(s.unit,identity.unit)&&s.value===value&&typeof s.expression==='string'&&s.expression.length<=256&&/[A-Za-z+*/()\-×÷:]/.test(s.expression)?s:undefined;
}
/** Explicit numeric tombstone disables an old linked formula even with Firestore merge writes. */
export function writeBasicFormula(settings:Record<string,RoomQuantityFormulaSetting>,identity:NonNullable<ReturnType<typeof basicFormulaIdentity>>,raw:string,value:number){
 if(!Number.isFinite(value)||value<0||raw.length>256)throw Error('Công thức/KL không hợp lệ.');
 const expression=raw.trim();
 if(!/[A-Za-z+*/()\-×÷:]/.test(expression)&&!settings[identity.id])return;
 settings[identity.id]={expression:/[A-Za-z+*/()\-×÷:]/.test(expression)?expression:String(value),auto:hasLinkedQuantityVariables(expression),categoryKey:identity.categoryKey,unit:identity.unit,value};
}
