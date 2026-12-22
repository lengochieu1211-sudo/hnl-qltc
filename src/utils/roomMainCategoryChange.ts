import type { RoomProgressItem, RoomQuantityFormulaSetting, WorkVolume } from '../types';
import { areSameUnit, normalizeUnit } from './unitUtils';
import { resolveRoomQuantityGroup } from './roomQuickQuantity';

const norm=(value:unknown)=>String(value??'').trim().toLocaleLowerCase('vi-VN');
const unsafe=(value:string)=>['__proto__','constructor','prototype'].includes(value);
const active=(v:WorkVolume)=>v.deletedAt==null && !(v as WorkVolume & {deleted?:boolean}).deleted;
const onFloor=(v:WorkVolume,floorId:string)=>v.floorId===floorId||v.floorIds?.includes(floorId);
const globalRow=(v:WorkVolume)=>!v.floorId&&!v.floorIds?.length;
/** Explicit assignment prefers the current floor; never selects another floor. */
export function resolveQuickCategoryRecord(catalog:WorkVolume[],floorId:string,title:string):WorkVolume|undefined {
  const matches=catalog.filter(v=>active(v)&&norm(v.title)===norm(title));
  const scoped=matches.filter(v=>onFloor(v,floorId));
  const eligible=scoped.length?scoped:matches.filter(globalRow);
  return eligible.length===1?eligible[0]:undefined;
}
export type RoomMainCategoryChangeRequest={
  roomId:string; floorId:string; sourceCatalogId:string; targetCatalogId:string;
  expectedRevision:number; expectedUpdatedAt:number; sourceTitle:string; targetTitle:string;
  sourceCatalogVersion:string; targetCatalogVersion:string;
};
const version=(v:WorkVolume)=>JSON.stringify([v.id,v.workCategoryId??null,v.title,v.unit,v.floorId??null,v.floorIds??null,v.revision??null,v.updatedAt??null]);

/** First release deliberately excludes multi-category rooms and any started or
 * accepted work. Historical records are not migrated by a category correction. */
export function canChangeRoomMainCategory(room:RoomProgressItem):boolean {
  return Boolean(room.workCategory&&room.id&&room.floorId&&room.deletedAt==null&&
    !(room as RoomProgressItem & {deleted?:boolean}).deleted&&!room.positionLocked&&
    Number.isSafeInteger(room.revision)&&Number(room.revision)>0&&Number.isSafeInteger(room.updatedAt)&&room.updatedAt>0&&
    room.frameStatus==='Chưa làm'&&room.boardStatus==='Chưa làm'&&room.inspectionStatus==='Chưa nghiệm thu'&&
    (!room.frameInspectionStatus||room.frameInspectionStatus==='Chưa nghiệm thu')&&
    (!room.boardInspectionStatus||room.boardInspectionStatus==='Chưa nghiệm thu')&&
    (room.subItems||[]).every(s=>s.status==='Chưa làm'&&(!s.inspectionStatus||s.inspectionStatus==='Chưa nghiệm thu')));
}
export function planRoomMainCategoryChange(room:RoomProgressItem,catalog:WorkVolume[],targetTitle:string){
  const fail=(reason:string):never=>{throw Error('Căn '+room.roomName+': '+reason)};
  if(!canChangeRoomMainCategory(room))fail('Chỉ đổi phòng chưa thi công, chưa nghiệm thu, không khóa và đã có phiên bản Cloud.');
  const rows=catalog.filter(active);
  const source=resolveQuickCategoryRecord(rows,room.floorId,room.workCategory||'');
  const target=resolveQuickCategoryRecord(rows,room.floorId,targetTitle);
  if(!source||!target)throw Error('Căn '+room.roomName+': Hạng mục nguồn/đích không xác định duy nhất tại tầng này.');
  const sid=source.workCategoryId||source.id,tid=target.workCategoryId||target.id;
  if(!sid||!tid||sid===tid||[sid,tid,source.title,target.title].some(unsafe))fail('ID hoặc tên hạng mục đích không hợp lệ.');
  const aliases=new Set([source.id,sid,source.title].map(norm));
  const targetAliases=new Set([target.id,tid,target.title].map(norm));
  // Same title on another floor is legitimate. Explicit ID collisions are not.
  const aliasConflict=(selected:WorkVolume,other:WorkVolume)=>{
    if(other===selected)return false;
    const selectedIds=[selected.id,selected.workCategoryId].filter(Boolean).map(norm);
    const otherIds=[other.id,other.workCategoryId].filter(Boolean).map(norm);
    if(selectedIds.some(id=>otherIds.includes(id)||id===norm(other.title))||otherIds.includes(norm(selected.title)))return true;
    return norm(other.title)===norm(selected.title)&&(onFloor(other,room.floorId)||globalRow(other)&&!onFloor(selected,room.floorId));
  };
  if([...aliases].some(a=>targetAliases.has(a))||rows.some(v=>aliasConflict(source,v)||aliasConflict(target,v)))fail('Danh mục có khóa trùng hoặc alias mơ hồ.');
  if(room.workCategoryId&&![source.id,sid].includes(room.workCategoryId))fail('ID hạng mục hiện tại không khớp tên.');
  if((target.floorId||target.floorIds?.length)&&target.floorId!==room.floorId&&!target.floorIds?.includes(room.floorId))fail('Hạng mục đích không thuộc tầng này.');
  const group=resolveRoomQuantityGroup(room,source.title,catalog);
  const unit=normalizeUnit(source.unit);
  if(!group.writable||!unit||!areSameUnit(unit,target.unit))fail('Chỉ đổi khi đơn vị chính giống nhau và khối lượng hiện tại nhất quán. '+group.reason);
  const isOld=(key:unknown)=>aliases.has(norm(key));
  const remap=<T,>(map:Record<string,T>|undefined):Record<string,T>|undefined=>{
    if(!map)return undefined;
    const keys=Object.keys(map);
    if(keys.length>1||keys.some(k=>!isOld(k)||unsafe(k)))fail('Có dữ liệu nhiều nhóm hoặc khóa không rõ; chưa đổi.');
    return keys.length?{[target.title]:map[keys[0]]}:{};
  };
  const volumeMap=remap(room.categoryVolumes);
  const unitMap=remap(room.categoryVolumeUnits);
  if(unitMap&&Object.values(unitMap).some(v=>!areSameUnit(v,unit)))fail('Đơn vị lưu không khớp.');
  const stages=room.subItems||[];
  if(stages.some(s=>s.childCatalogId))fail('Căn còn liên kết hạng mục con với hạng mục chính cũ. Cần đối chiếu và chuyển liên kết trước khi đổi hạng mục chính.');
  const stageIds=new Set(stages.map(s=>s.id));
  if(stageIds.size!==stages.length||stages.some(s=>!s.id||!isOld(s.category||room.workCategory)||s.workCategoryId&&![source.id,sid].includes(s.workCategoryId)))fail('Hạng mục con có ID trùng hoặc nhóm khác.');
  const quantityFormulaSettings:Record<string,RoomQuantityFormulaSetting>={};
  for(const [key,setting] of Object.entries(room.quantityFormulaSettings||{})){
    const stage=key.startsWith('sub:')?stages.find(s=>s.id===key.slice(4)):undefined;
    const main=key==='main:id:'+sid;
    if((!main&&!stage)||setting.categoryKey!=='id:'+sid||!areSameUnit(setting.unit,stage?.volumeUnit||unit)||
      !Number.isFinite(main?group.value:stage?.workVolume)||setting.value!==(main?group.value:stage?.workVolume))fail('Công thức lưu chưa nhất quán; đối chiếu trước khi đổi.');
    quantityFormulaSettings[main?'main:id:'+tid:key]={...setting,categoryKey:'id:'+tid};
  }
  const patch:Partial<RoomProgressItem>={
    workCategory:target.title,workCategoryId:tid,
    ...(room.categoryVolumes?{categoryVolumes:volumeMap}:{}),
    ...(room.categoryVolumeUnits?{categoryVolumeUnits:unitMap}:{}),
    ...(room.categoryHighlightRegions?{categoryHighlightRegions:remap(room.categoryHighlightRegions)}:{}),
    ...(room.categoryHighlightTotalVolumes?{categoryHighlightTotalVolumes:remap(room.categoryHighlightTotalVolumes)}:{}),
    ...(room.categoryHighlightTotalShapes?{categoryHighlightTotalShapes:remap(room.categoryHighlightTotalShapes)}:{}),
    ...(room.categoryHighlightShapes?{categoryHighlightShapes:remap(room.categoryHighlightShapes)}:{}),
    ...(room.categoryHighlightAutoMode?{categoryHighlightAutoMode:remap(room.categoryHighlightAutoMode)}:{}),
    ...(room.subItems?{subItems:stages.map(s=>({...s,category:target.title,workCategoryId:tid}))}:{}),
    ...(room.quantityFormulaSettings?{quantityFormulaSettings}:{}),
  };
  const request:RoomMainCategoryChangeRequest={roomId:room.id,floorId:room.floorId,sourceCatalogId:source.id,targetCatalogId:target.id,
    expectedRevision:Number(room.revision),expectedUpdatedAt:room.updatedAt,sourceTitle:source.title,targetTitle:target.title,
    sourceCatalogVersion:version(source),targetCatalogVersion:version(target)};
  return {request,patch};
}
export function validateRoomMainCategoryChange(room:RoomProgressItem,catalog:WorkVolume[],request:RoomMainCategoryChangeRequest){
  const plan=planRoomMainCategoryChange(room,catalog,request.targetTitle);
  if(JSON.stringify(plan.request)!==JSON.stringify(request))throw Error('Phòng hoặc danh mục đã thay đổi. Mở lại bảng để kiểm tra.');
  return plan;
}
