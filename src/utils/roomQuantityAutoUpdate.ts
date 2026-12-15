import type { FloorMetricCalibration, FloorPlan, RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem, WorkVolume } from '../types';
import { getValidFloorMetricCalibration, floorMetricSourceKey } from './highlightMetricGeometry';
import { measureBasicRoomQuantitySource } from './roomHighlightBasicMetric';
import { evaluateRoomQuantityFormula, hasLinkedQuantityVariables, type QuantityVariables } from './roomQuantityFormula';
import { normalizeUnit, areSameUnit, isHighlightLengthUnit } from './unitUtils';

const norm = (s:string) => s.trim().toLocaleLowerCase('vi-VN');
const own = (o:object,k:string) => Object.prototype.hasOwnProperty.call(o,k);
function catalogMatches(cat:string, catalog:WorkVolume[], floorId:string) {
  const all=catalog.filter(v=>!v.deletedAt&&(v.id===cat||v.workCategoryId===cat||norm(v.title||'')===norm(cat)));
  const scoped=all.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));
  return scoped.length?scoped:all;
}
/** Use the same floor-scoped identity for formula bindings and saved room/stage IDs. */
export function resolveRoomFormulaCategoryId(cat:string,catalog:WorkVolume[],floorId:string):string|undefined {
  const ids=[...new Set(catalogMatches(cat,catalog,floorId).map(v=>v.workCategoryId||v.id).filter(Boolean))];
  return ids.length===1?ids[0]:undefined;
}
export function roomFormulaCategoryKey(cat:string,catalog:WorkVolume[],floorId:string,fallback:string):string {
  const id=resolveRoomFormulaCategoryId(cat,catalog,floorId);
  return id?'id:'+id:'legacy:'+fallback;
}
/** Explicit room save: never choose an arbitrary same-name row, or rewrite a frozen identity. */
export function roomCategoryIdForSave(cat:string,catalog:WorkVolume[],floorId:string,prior?:{category?:string;id?:string;frozen?:boolean}):string|undefined {
  if(prior?.frozen)return prior.id;
  return resolveRoomFormulaCategoryId(cat,catalog,floorId) ??
    (prior?.category && norm(prior.category)===norm(cat)?prior.id:undefined);
}

/**
 * Recalculate opt-in settings only on an explicit authorized room/floor mutation.
 * No side effects, no network, no migration. A manually changed value, ambiguous
 * identity/unit, invalid calibration, locked room, or finalized stage stays intact.
 */
export function recalculateLinkedRoomQuantities(room:RoomProgressItem,floor:FloorPlan|undefined,catalog:WorkVolume[]):RoomProgressItem {
  if(!room.quantityFormulaSettings || room.deletedAt || room.positionLocked || room.inspectionStatus==='Đạt nghiệm thu' ||
    !floor || floor.deletedAt || room.floorId!==floor.id) return room;
  const settings=room.quantityFormulaSettings;
  const volumes=room.categoryVolumes||{};
  const categories=new Set<string>([...(room.workCategory?[room.workCategory]:[]),...(room.subItems||[]).map(s=>s.category||room.workCategory||''),...Object.keys(volumes)].filter(Boolean));
  // Resolve exact authoritative category and a unique existing storage key. Never create a duplicate alias.
  const resolve=(category:string)=>{
    const matches=catalogMatches(category,catalog,room.floorId);
    const ids=[...new Set(matches.map(v=>v.workCategoryId||v.id).filter(Boolean))];
    const units=[...new Set(matches.map(v=>normalizeUnit(v.unit||'')).filter(Boolean))];
    if(ids.length!==1||units.length!==1)return null;
    const aliases=new Set([category,ids[0],...matches.flatMap(v=>[v.id,v.title])]);
    const keys=Object.keys(volumes).filter(k=>aliases.has(k));
    if(keys.length!==1)return null;
    const key=keys[0],unit=units[0],categoryKey='id:'+ids[0];
    const savedUnit=room.categoryVolumeUnits?.[key]||room.categoryVolumeUnits?.[category];
    if(savedUnit&&!areSameUnit(savedUnit,unit))return null;
    return {key,unit,categoryKey};
  };
  // A conflict in the primary mirror must freeze the implicated group(s), not
  // independent quantities in the same room. Include both title and explicit ID
  // candidates and all their aliases so storage-key iteration cannot bypass it.
  const primary=room.workCategory?resolve(room.workCategory):null;
  const primaryMatches=room.workCategory?catalogMatches(room.workCategory,catalog,room.floorId):[];
  const primaryIdConflict=Boolean(room.workCategory && room.workCategoryId && (!primary ||
    !primaryMatches.some(v=>
      (v.id===room.workCategoryId||v.workCategoryId===room.workCategoryId) &&
      'id:'+(v.workCategoryId||v.id)===primary.categoryKey)));
  const primaryMirrorConflict=Boolean(primary && ((Number.isFinite(room.workVolume) && room.workVolume!==volumes[primary.key]) ||
    (room.volumeUnit && !areSameUnit(room.volumeUnit,primary.unit))));
  const blockedKeys=new Set<string>();
  const blockedAliases=new Set<string>();
  if(primaryIdConflict || primaryMirrorConflict || (room.workCategory && !primary)){
    const explicitMatches=room.workCategoryId?catalogMatches(room.workCategoryId,catalog,room.floorId):[];
    for(const alias of [room.workCategory,room.workCategoryId])if(alias)blockedAliases.add(norm(alias));
    for(const v of [...primaryMatches,...explicitMatches]){
      const id=v.workCategoryId||v.id;
      if(id)blockedKeys.add('id:'+id);
      for(const alias of [v.id,v.workCategoryId,v.title])if(alias)blockedAliases.add(norm(alias));
    }
    if(primary){
      blockedKeys.add(primary.categoryKey);
      blockedAliases.add(norm(primary.key));
    }
  }
  const isBlocked=(category:string,resolved:{key:string;categoryKey:string})=>
    blockedKeys.has(resolved.categoryKey)||blockedAliases.has(norm(category))||blockedAliases.has(norm(resolved.key));
  let nextVolumes=volumes, nextSettings=settings, nextWorkVolume=room.workVolume;
  const failedMain=new Set<string>();
  const evaluate=(setting:RoomQuantityFormulaSetting,actual:number|undefined,unit:string,parent?:number,parentUnit?:string)=>{
    if(!setting || setting.auto!==true || typeof setting.expression!=='string' || setting.expression.length>256 ||
       !Number.isFinite(actual) || actual!==setting.value || !areSameUnit(setting.unit||'',unit))return null;
    const expression=setting.expression.trim().replace(/^=/,'').toUpperCase();
    if(!hasLinkedQuantityVariables(expression))return null;
    if(expression==='S'&&!areSameUnit(unit,'m²') || (expression==='L'||expression==='P')&&!isHighlightLengthUnit(unit) ||
       expression==='KL'&&(!parentUnit||!areSameUnit(unit,parentUnit)))return null;
    const vars:QuantityVariables={};
    const names: string[] = expression.match(/[A-Z]+/g)||[];
    for(const [name,source] of [['S','area'],['P','perimeter'],['L','linear']] as const){
      if(!names.includes(name))continue;
      const c=floor.highlightMetricCalibration;
      if(!c||floor.imageOfflineStale)return null;
      const m=measureBasicRoomQuantitySource({room,floor,source,image:{width:c.sourceWidthPx,height:c.sourceHeightPx}});
      if(!m.valid)return null;
      vars[name]=m.value;
    }
    if(names.includes('KL')){
      if(typeof parent!=='number'||!Number.isFinite(parent)||parent<0)return null;
      vars.KL=parent;
    }
    const result=evaluateRoomQuantityFormula(expression,vars);
    if(!result.valid)return null;
    const value=Math.round(result.value*100)/100;
    return Number.isFinite(value)?value:null;
  };
  const seen=new Set<string>();
  for(const cat of categories){
    const resolved=resolve(cat);if(!resolved||isBlocked(cat,resolved)||seen.has(resolved.categoryKey))continue;
    if(room.workCategoryId && cat===room.workCategory && !catalogMatches(cat,catalog,room.floorId).some(v=>
      (v.id===room.workCategoryId||v.workCategoryId===room.workCategoryId)&&'id:'+(v.workCategoryId||v.id)===resolved.categoryKey))continue;
    seen.add(resolved.categoryKey);
    const id='main:'+resolved.categoryKey,setting=settings[id];
    if(!setting||setting.categoryKey!==resolved.categoryKey||setting.auto!==true)continue;
    const value=evaluate(setting,volumes[resolved.key],resolved.unit);
    if(value===null){failedMain.add(resolved.categoryKey);continue;}
    if(value===volumes[resolved.key])continue;
    nextVolumes={...nextVolumes,[resolved.key]:value};
    nextSettings={...nextSettings,[id]:{...setting,value}};
    if(primary?.categoryKey===resolved.categoryKey)nextWorkVolume=value;
  }
  let subChanged=false;
  const nextSubItems=room.subItems?.map((stage:RoomSubItem)=>{
    if(stage.status==='Đã hoàn thành'||stage.inspectionStatus==='Đạt nghiệm thu')return stage;
    const id='sub:'+stage.id,setting=settings[id];
    if(!setting||setting.auto!==true)return stage;
    const resolved=resolve(stage.category||room.workCategory||'');
    if(!resolved||isBlocked(stage.category||room.workCategory||'',resolved)||setting.categoryKey!==resolved.categoryKey)return stage;
    // Explicit stage identity is authoritative. Never recalculate a different
    // category merely because a legacy display name still matches.
    if(stage.workCategoryId && !catalogMatches(stage.category||room.workCategory||'',catalog,room.floorId).some(v=>
      (v.id===stage.workCategoryId||v.workCategoryId===stage.workCategoryId) &&
      'id:'+(v.workCategoryId||v.id)===resolved.categoryKey)) return stage;
    if((room.subItems||[]).filter(s=>s.id===stage.id).length!==1)return stage;
    if(failedMain.has(resolved.categoryKey)&&/\bKL\b/i.test(setting.expression))return stage;
    const unit=normalizeUnit(stage.volumeUnit||resolved.unit);
    const value=evaluate(setting,stage.workVolume,unit,nextVolumes[resolved.key],resolved.unit);
    if(value===null||value===stage.workVolume)return stage;
    subChanged=true;
    nextSettings={...nextSettings,[id]:{...setting,value}};
    return {...stage,workVolume:value};
  });
  if(nextVolumes===volumes&&!subChanged)return room;
  return {...room,categoryVolumes:nextVolumes,quantityFormulaSettings:nextSettings,
    ...(nextWorkVolume!==undefined?{workVolume:nextWorkVolume}:{}),...(subChanged?{subItems:nextSubItems}: {})};
}

/** A conservative local preflight, NOT an atomic cloud transaction. The current
 * generic autosave can split even smaller plans when unrelated writes coexist. */
export const MAX_CALIBRATION_CHANGED_ROOMS = 399;
export function getCalibrationLocalWriteBlockReason(floorId:string, rooms:RoomProgressItem[], changedRoomCount:number):string | null {
  const counts=new Map<string,number>();
  for(const room of rooms) counts.set(room.id,(counts.get(room.id)||0)+1);
  if(rooms.some(room=>room.floorId===floorId && (!room.id || counts.get(room.id)!==1)))
    return 'Có ID phòng thiếu hoặc trùng. Chưa lưu tỷ lệ; cần kiểm tra dữ liệu phòng.';
  if(!Number.isSafeInteger(changedRoomCount) || changedRoomCount<0 || changedRoomCount>MAX_CALIBRATION_CHANGED_ROOMS)
    return 'Số phòng cần cập nhật vượt giới hạn lưu an toàn hiện tại. Chưa lưu tỷ lệ hay khối lượng.';
  return null;
}

/** Read-only preview shared by the panel and the local mutation. Never a remote CAS. */
export function previewFloorCalibrationQuantities(floor: FloorPlan, calibration: FloorMetricCalibration, rooms: RoomProgressItem[], catalog: WorkVolume[]) {
  const nextFloor = {...floor, highlightMetricCalibration:calibration};
  if (floor.deletedAt || floor.imageOfflineStale || !getValidFloorMetricCalibration(nextFloor,{width:calibration.sourceWidthPx,height:calibration.sourceHeightPx}).valid) return null;
  const changedRooms = new Map<string,RoomProgressItem>();
  const changes: {roomId:string;roomName:string;settingId:string;label:string;unit:string;before:number;after:number;revision:number;updatedAt:number}[] = [];
  for (const room of rooms) {
    if (room.floorId !== floor.id) continue;
    const next = recalculateLinkedRoomQuantities(room,nextFloor,catalog);
    if (next === room) continue;
    changedRooms.set(room.id,next);
    for (const [id, setting] of Object.entries(next.quantityFormulaSettings || {})) {
      const before = room.quantityFormulaSettings?.[id];
      if (!before || before.value === setting.value) continue;
      const stage = id.startsWith('sub:') ? room.subItems?.find(s=>s.id===id.slice(4)) : undefined;
      const category = catalog.find(v=>!v.deletedAt && 'id:'+(v.workCategoryId||v.id)===setting.categoryKey)?.title;
      changes.push({roomId:room.id,roomName:room.roomName,settingId:id,
        label:stage ? (stage.category || category || room.workCategory || '')+' / '+stage.name : category || room.workCategory || setting.categoryKey,
        unit:setting.unit,before:before.value,after:setting.value,revision:Number(room.revision||0),updatedAt:room.updatedAt});
    }
  }
  changes.sort((a,b)=>a.roomId===b.roomId ? (a.settingId<b.settingId?-1:a.settingId>b.settingId?1:0) : a.roomId<b.roomId?-1:1);
  // Include exact changed room snapshots' quantity fields to reject a changed identity/storage alias.
  const rows = [...changedRooms.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([id,row])=>[id,row.workVolume,row.categoryVolumes,row.quantityFormulaSettings,row.subItems]);
  const token = JSON.stringify([floorMetricSourceKey(floor),floor.revision??null,floor.updatedAt??null,floor.highlightMetricCalibration??null,calibration,changes,rows]);
  return {changes,changedRooms,token,blockedReason:getCalibrationLocalWriteBlockReason(floor.id,rooms,changedRooms.size)};
}
