import type { FloorPlan, RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem, WorkVolume } from '../types';
import { evaluateRoomQuantityFormula, hasLinkedQuantityVariables, type QuantityVariables } from './roomQuantityFormula';
import { measureBasicRoomQuantitySource } from './roomHighlightBasicMetric';
import { normalizeMathExpression } from './numberUtils';
import { normalizeUnit, areSameUnit, isHighlightLengthUnit, resolveEffectiveChildUnit, isInheritedChildUnit } from './unitUtils';
import { recalculateLinkedRoomQuantities } from './roomQuantityAutoUpdate';
import { inspectRoomFormula } from './roomFormulaRetention';
const norm=(s?:string)=>String(s||'').trim().toLocaleLowerCase('vi-VN');
export type RoomQuantityGroup={category:string;categoryKey:string;key:string;unit:string;value:number|undefined;primary:boolean;writable:boolean;reason:string;workCategoryId?:string;aliases:string[]};
export function resolveRoomQuantityGroup(room:RoomProgressItem,category:string,catalog:WorkVolume[],stage?:RoomSubItem):RoomQuantityGroup {
  const all=catalog.filter(v=>!v.deletedAt && (v.id===category||v.workCategoryId===category||norm(v.title)===norm(category)));
  const scoped=all.filter(v=>v.floorId===room.floorId||v.floorIds?.includes(room.floorId));
  const matches=scoped.length?scoped:all;
  const ids=[...new Set(matches.map(v=>v.workCategoryId||v.id).filter(Boolean))];
  const units=[...new Set(matches.map(v=>normalizeUnit(v.unit)).filter(Boolean))];
  const id=ids.length===1?ids[0]:undefined;
  const names=[...new Set([category,...matches.flatMap(v=>[v.id,v.title,v.workCategoryId||v.id])].filter(Boolean))];
  const keys=Object.keys(room.categoryVolumes||{}).filter(k=>names.some(n=>norm(n)===norm(k)));
  const primary=Boolean(room.workCategory && names.some(n=>norm(n)===norm(room.workCategory)));
  const key=keys[0]||category;
  const value=keys.length?room.categoryVolumes?.[key]:primary?room.workVolume:undefined;
  const savedUnit=room.categoryVolumeUnits?.[key]||room.categoryVolumeUnits?.[category]||(primary?room.volumeUnit:'');
  const unit=normalizeUnit(units[0]||savedUnit);
  const categoryKey=id?'id:'+id:'legacy:'+key;
  const reasons:string[]=[];
  if(!category||!id||units.length!==1)reasons.push('Hạng mục hoặc đơn vị chưa xác định duy nhất.');
  if(keys.length>1)reasons.push('Có nhiều khóa khối lượng trùng hạng mục.');
  if(['__proto__','prototype','constructor'].includes(key))reasons.push('Khóa hạng mục không hợp lệ.');
  if(savedUnit&&unit&&!areSameUnit(savedUnit,unit))reasons.push('Đơn vị lưu khác danh mục.');
  if(primary&&room.volumeUnit&&unit&&!areSameUnit(room.volumeUnit,unit))reasons.push('Đơn vị chính và dữ liệu cũ không khớp.');
  if(primary&&room.workCategoryId&&id&&room.workCategoryId!==id&&!matches.some(v=>v.id===room.workCategoryId))reasons.push('ID hạng mục chính không khớp.');
  if(stage?.workCategoryId&&id&&stage.workCategoryId!==id&&!matches.some(v=>v.id===stage.workCategoryId))reasons.push('ID hạng mục con không khớp.');
  if(primary&&keys.length===1&&room.workVolume!==undefined&&room.workVolume!==value)reasons.push('Khối lượng chính và dữ liệu cũ không khớp.');
  return {category,categoryKey,key,unit,value,primary,writable:!reasons.length,reason:reasons.join(' '),workCategoryId:id,aliases:names};
}
export function readRoomQuantityFormula(room:RoomProgressItem,group:RoomQuantityGroup,stage?:RoomSubItem) {
  return inspectRoomFormula(room.quantityFormulaSettings?.[stage?'sub:'+stage.id:'main:'+group.categoryKey],
    group.categoryKey,stage?resolveEffectiveChildUnit(stage.volumeUnit,group.unit):group.unit,stage?stage.workVolume:group.value);
}
export function readRoomQuantityRaw(room:RoomProgressItem,group:RoomQuantityGroup,stage?:RoomSubItem):string|number {
  const value=stage?stage.workVolume:group.value;
  return readRoomQuantityFormula(room,group,stage)?.expression ?? value ?? '';
}
export function evaluateGridRoomQuantity(raw:unknown,unit:string,vars:QuantityVariables,parentUnit?:string,allowParent=false) {
  const fail=(reason:string)=>({valid:false as const,reason});
  if(typeof raw==='number')return Number.isFinite(raw)&&raw>=0?{valid:true as const,value:raw}:fail('Khối lượng không hợp lệ.');
  const text=String(raw??'').trim().replace(/^=/,'');
  if(!text||text.length>256)return fail('Nhập số hoặc công thức (tối đa 256 ký tự).');
  const upper=text.toUpperCase(),linked=hasLinkedQuantityVariables(text);
  if(/\bKL\b/.test(upper)&&!allowParent)return fail('KL chỉ dùng cho hạng mục con.');
  if((upper==='S'&&!areSameUnit(unit,'m²'))||((upper==='L'||upper==='P')&&!isHighlightLengthUnit(unit))||(upper==='KL'&&(!parentUnit||!areSameUnit(unit,parentUnit))))return fail('Nguồn đo và đơn vị không khớp.');
  const expression=linked?text:normalizeMathExpression(text);
  if(!expression)return fail('Công thức không hợp lệ.');
  const result=evaluateRoomQuantityFormula(expression,vars);
  if(!result.valid)return result;
  const value=linked?Math.round(result.value*100)/100:result.value;
  return Number.isFinite(value)?{valid:true as const,value}:fail('Kết quả vượt giới hạn.');
}
export function roomGridMetricVariables(room:RoomProgressItem,floor:FloorPlan|undefined):QuantityVariables {
  const vars:QuantityVariables={};
  const c=floor?.highlightMetricCalibration;
  if(!floor||!c||floor.deletedAt||floor.imageOfflineStale)return vars;
  for(const [name,source] of [['S','area'],['P','perimeter'],['L','linear']] as const){
    const result=measureBasicRoomQuantitySource({room,floor,source,image:{width:c.sourceWidthPx,height:c.sourceHeightPx}});
    if(result.valid)vars[name]=result.value;
  }
  return vars;
}
export function isRoomQuantityLocked(room:RoomProgressItem,stage?:RoomSubItem) {
  return !!(room.deletedAt||room.positionLocked||room.inspectionStatus==='Đạt nghiệm thu'||stage?.inspectionStatus==='Đạt nghiệm thu');
}
export function childGridUnit(value:unknown,mainUnit:string) {
  const raw=String(value??'').trim();
  return {stored:!raw||isInheritedChildUnit(raw)?'':normalizeUnit(raw),effective:resolveEffectiveChildUnit(raw,mainUnit)};
}
function writeSetting(settings:Record<string,RoomQuantityFormulaSetting>,id:string,group:RoomQuantityGroup,unit:string,raw:unknown,value:number) {
  const expression=String(raw).trim().replace(/^=/,'');
  // Numeric tombstone is explicit: merge writes cannot resurrect a previously linked formula.
  if(settings[id]||/[A-Za-z+*/()\-×÷:]/.test(expression))settings[id]={expression,auto:hasLinkedQuantityVariables(expression),categoryKey:group.categoryKey,unit,value};
}
export type GridQuantityEdit={category:string;stageId?:string;raw?:unknown;unit?:unknown;volumeDirty:boolean;unitDirty?:boolean};
export function applyRoomGridQuantities(room:RoomProgressItem,floor:FloorPlan|undefined,catalog:WorkVolume[],edits:GridQuantityEdit[]):RoomProgressItem {
  if(!edits.length)return room;
  if(isRoomQuantityLocked(room))throw Error('Phòng đã khóa hoặc đã nghiệm thu.');
  let next={...room,categoryVolumes:{...(room.categoryVolumes||{})},categoryVolumeUnits:{...(room.categoryVolumeUnits||{})},subItems:(room.subItems||[]).map(s=>({...s})),quantityFormulaSettings:{...(room.quantityFormulaSettings||{})}};
  const vars=roomGridMetricVariables(room,floor);
  const visited=new Set<string>();
  for(const edit of [...edits].sort((a,b)=>Number(!!a.stageId)-Number(!!b.stageId))){
    const matches=edit.stageId?next.subItems.filter(s=>s.id===edit.stageId):[];
    if(edit.stageId&&matches.length!==1)throw Error('Không xác định duy nhất ID hạng mục con.');
    const stage=matches[0];
    if(stage&&norm(stage.category||room.workCategory)!==norm(edit.category)){
      const original=resolveRoomQuantityGroup(next,stage.category||room.workCategory||'',catalog,stage);
      const requested=resolveRoomQuantityGroup(next,edit.category,catalog,stage);
      if(!original.writable||original.categoryKey!==requested.categoryKey)throw Error('Hạng mục con đã đổi nhóm.');
    }
    if(isRoomQuantityLocked(room,stage))throw Error('Khối lượng đã khóa hoặc đã chốt.');
    if(stage?.status==='Đã hoàn thành'&&edit.unitDirty)throw Error('Không đổi ĐVT hạng mục đã hoàn thành.');
    const group=resolveRoomQuantityGroup(next,edit.category,catalog,stage);
    if(!group.writable)throw Error(group.reason);
    const id=stage?'sub:'+stage.id:'main:'+group.categoryKey;
    if(visited.has(id))throw Error('Trùng thay đổi khối lượng '+id);
    visited.add(id);
    if(!stage){
      if(!edit.volumeDirty||edit.unitDirty)throw Error('Đơn vị chính lấy từ danh mục hạng mục.');
      const result=evaluateGridRoomQuantity(edit.raw,group.unit,vars);
      if(result.valid===false)throw Error(result.reason);
      next.categoryVolumes[group.key]=result.value;
      next.categoryVolumeUnits[group.key]=group.unit;
      if(group.primary){next.workVolume=result.value;next.volumeUnit=group.unit;}
      writeSetting(next.quantityFormulaSettings,id,group,group.unit,edit.raw,result.value);
      continue;
    }
    const previous=resolveEffectiveChildUnit(stage.volumeUnit,group.unit);
    const unit=edit.unitDirty?childGridUnit(edit.unit,group.unit):{stored:stage.volumeUnit||'',effective:previous};
    if(!unit.effective||unit.stored.length>24)throw Error('Đơn vị con phải có 1–24 ký tự hoặc Theo chính.');
    if(edit.unitDirty)stage.volumeUnit=unit.stored;
    const unitChanged=!areSameUnit(previous,unit.effective);
    if(edit.volumeDirty){
      const result=evaluateGridRoomQuantity(edit.raw,unit.effective,{...vars,KL:group.value},group.unit,true);
      if(result.valid===false)throw Error(result.reason);
      stage.workVolume=result.value;
      writeSetting(next.quantityFormulaSettings,id,group,unit.effective,edit.raw,result.value);
    }else if(unitChanged&&Number.isFinite(stage.workVolume)){
      writeSetting(next.quantityFormulaSettings,id,group,unit.effective,stage.workVolume,stage.workVolume!);
    }else if(unitChanged&&next.quantityFormulaSettings[id]){
      throw Error('Công thức cũ thiếu giá trị; cần nhập lại khối lượng trước khi đổi đơn vị.');
    }
    if(edit.volumeDirty||unitChanged){stage.highlightVolumeMode='manual';stage.highlightCountMode='manual';}
  }
  // Existing opt-in auto settings recalculate only after all explicit main/sub edits.
  return recalculateLinkedRoomQuantities(next,floor,catalog);
}
