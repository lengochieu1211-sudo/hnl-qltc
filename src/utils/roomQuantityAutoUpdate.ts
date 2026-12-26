import type { FloorMetricCalibration, FloorPlan, RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem, WorkVolume } from '../types';
import { getValidFloorMetricCalibration, floorMetricSourceKey } from './floorMetricCalibration.ts';
import { measureBasicRoomQuantity, evaluateBasicMeasuredFormula } from './basicRoomMetric.ts';
import { hasLinkedQuantityVariables } from './roomQuantityFormula.ts';
import { normalizeUnit, areSameUnit, resolveEffectiveChildUnit } from './unitUtils.ts';

const norm = (s:string) => s.trim().toLocaleLowerCase('vi-VN');
const own = (o:object,k:string) => Object.prototype.hasOwnProperty.call(o,k);
function catalogMatches(cat:string, catalog:WorkVolume[], floorId:string) {
  const all=catalog.filter(v=>!v.deletedAt&&(v.id===cat||v.workCategoryId===cat||norm(v.title||'')===norm(cat)));
  const scoped=all.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));
  return scoped.length?scoped:all;
}
export function roomFormulaCategoryKey(cat:string,catalog:WorkVolume[],floorId:string,fallback:string):string {
  const ids=[...new Set(catalogMatches(cat,catalog,floorId).map(v=>v.workCategoryId||v.id).filter(Boolean))];
  return ids.length===1?'id:'+ids[0]:'legacy:'+fallback;
}

export function roomAcceptanceFreezesAll(room:RoomProgressItem){
 return room.inspectionStatus==='Đạt nghiệm thu'||((room.frameInspectionStatus==='Đạt nghiệm thu'||room.boardInspectionStatus==='Đạt nghiệm thu')&&!room.subItems?.some(s=>s.inspectionStatus==='Đạt nghiệm thu'));
}
/**
 * Calculate opt-in settings in a read-only preview. Never writes to cloud.
 * No side effects, no network, no migration. A manually changed value, ambiguous
 * identity/unit, invalid calibration, locked room, or finalized stage stays intact.
 */
export function recalculateLinkedRoomQuantities(room:RoomProgressItem,floor:FloorPlan|undefined,catalog:WorkVolume[], options:{reviewAccepted?:boolean;evaluated?:Set<string>}={}):RoomProgressItem {
  if(!room.quantityFormulaSettings || room.deletedAt || room.positionLocked || (roomAcceptanceFreezesAll(room)&&!options.reviewAccepted) ||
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
  // The legacy primary mirror and explicit ID must agree before any automatic
  // update. Iterating a storage-key alias must not bypass a conflicting title/ID.
  const primary=room.workCategory?resolve(room.workCategory):null;
  if(room.workCategory && room.workCategoryId && (!primary ||
    !catalogMatches(room.workCategory,catalog,room.floorId).some(v=>
      (v.id===room.workCategoryId||v.workCategoryId===room.workCategoryId) &&
      'id:'+(v.workCategoryId||v.id)===primary.categoryKey))) return room;
  if(primary && ((Number.isFinite(room.workVolume) && room.workVolume!==volumes[primary.key]) ||
    (room.volumeUnit && !areSameUnit(room.volumeUnit,primary.unit)))) return room;
  let nextVolumes=volumes, nextSettings=settings, nextWorkVolume=room.workVolume;
  const failedMain=new Set<string>();
  const evaluate=(setting:RoomQuantityFormulaSetting,actual:number|undefined,unit:string,parent?:number,parentUnit?:string)=>{
    if(!setting || setting.auto!==true || typeof setting.expression!=='string' || setting.expression.length>256 ||
       !Number.isFinite(actual) || actual!==setting.value || !areSameUnit(setting.unit||'',unit))return null;
    const expression=setting.expression.trim().replace(/^=/,'').toUpperCase();
    if(!hasLinkedQuantityVariables(expression))return null;
    if(/\bKL\b/i.test(expression)&&(!parentUnit||!areSameUnit(unit,parentUnit)))return null;
    const result=evaluateBasicMeasuredFormula(expression,unit,source=>{
      const c=floor.highlightMetricCalibration;
      if(!c||floor.imageOfflineStale)return {valid:false,reason:'Tỷ lệ chưa hợp lệ.'};
      return measureBasicRoomQuantity(floor,options.reviewAccepted&&room.inspectionStatus==='Đạt nghiệm thu'?{...room,inspectionStatus:'Chưa nghiệm thu'}:room,{width:c.sourceWidthPx,height:c.sourceHeightPx},source);
    },parent);
    return result.valid?result.value:null;
  };
  const seen=new Set<string>();
  for(const cat of categories){
    const resolved=resolve(cat);if(!resolved||seen.has(resolved.categoryKey))continue;
    if(room.workCategoryId && cat===room.workCategory && !catalogMatches(cat,catalog,room.floorId).some(v=>
      (v.id===room.workCategoryId||v.workCategoryId===room.workCategoryId)&&'id:'+(v.workCategoryId||v.id)===resolved.categoryKey))continue;
    seen.add(resolved.categoryKey);
    const id='main:'+resolved.categoryKey,setting=settings[id];
    if(!setting||setting.categoryKey!==resolved.categoryKey||setting.auto!==true)continue;
    const value=evaluate(setting,volumes[resolved.key],resolved.unit);
    if(value===null){failedMain.add(resolved.categoryKey);continue;}
    options.evaluated?.add(id);
    if(value===volumes[resolved.key])continue;
    nextVolumes={...nextVolumes,[resolved.key]:value};
    nextSettings={...nextSettings,[id]:{...setting,value}};
    if(primary?.categoryKey===resolved.categoryKey)nextWorkVolume=value;
  }
  let subChanged=false;
  const nextSubItems=room.subItems?.map((stage:RoomSubItem)=>{
    if(stage.inspectionStatus==='Đạt nghiệm thu'&&!options.reviewAccepted)return stage;
    const id='sub:'+stage.id,setting=settings[id];
    if(!setting||setting.auto!==true)return stage;
    const resolved=resolve(stage.category||room.workCategory||'');
    if(!resolved||setting.categoryKey!==resolved.categoryKey)return stage;
    // Explicit stage identity is authoritative. Never recalculate a different
    // category merely because a legacy display name still matches.
    if(stage.workCategoryId && !catalogMatches(stage.category||room.workCategory||'',catalog,room.floorId).some(v=>
      (v.id===stage.workCategoryId||v.workCategoryId===stage.workCategoryId) &&
      'id:'+(v.workCategoryId||v.id)===resolved.categoryKey)) return stage;
    if((room.subItems||[]).filter(s=>s.id===stage.id).length!==1)return stage;
    if(failedMain.has(resolved.categoryKey)&&/\bKL\b/i.test(setting.expression))return stage;
    const unit=resolveEffectiveChildUnit(stage.volumeUnit,resolved.unit);
    const value=evaluate(setting,stage.workVolume,unit,nextVolumes[resolved.key],resolved.unit);
    if(value===null)return stage;
    options.evaluated?.add(id);
    if(value===stage.workVolume)return stage;
    subChanged=true;
    nextSettings={...nextSettings,[id]:{...setting,value}};
    return {...stage,workVolume:value};
  });
  if(nextVolumes===volumes&&!subChanged)return room;
  return {...room,categoryVolumes:nextVolumes,quantityFormulaSettings:nextSettings,
    ...(nextWorkVolume!==undefined?{workVolume:nextWorkVolume}:{}),...(subChanged?{subItems:nextSubItems}: {})};
}

/** Geometry-only auto update. Do not trigger recalculation for unrelated room edits. */
export function recalculateRoomAfterHighlightChange(previous: RoomProgressItem, candidate: RoomProgressItem,
  floor: FloorPlan | undefined, catalog: WorkVolume[]): RoomProgressItem {
  if (previous.deletedAt || previous.positionLocked || previous.inspectionStatus === 'Đạt nghiệm thu') return candidate;
  if (previous.id !== candidate.id || previous.floorId !== candidate.floorId) return candidate;
  const changed = previous.x !== candidate.x || previous.y !== candidate.y ||
    previous.width !== candidate.width || previous.height !== candidate.height ||
    !!previous.isPolyline !== !!candidate.isPolyline ||
    JSON.stringify(previous.points || []) !== JSON.stringify(candidate.points || []);
  return changed ? recalculateLinkedRoomQuantities(candidate, floor, catalog) : candidate;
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
  return {changes,changedRooms,token};
}
