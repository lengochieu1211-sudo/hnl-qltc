import type {RoomProgressItem,RoomSubItem,WorkVolume} from '../types';
import {resolveAuthoritativeWorkVolumeRef,canonicalWorkCategoryId,normalizeLinkText,workVolumeAppliesToFloor} from './linkageIntegrity';
import {isInheritedChildUnit,unitKey} from './unitUtils';
const inherited=(unit?:string)=>!String(unit||'').trim()||isInheritedChildUnit(unit);
/** Blank and the explicit selector “Theo chính” are the same source-unit
 * choice. A different display unit is NOT a new or converted source unit. */
export function sameRoomChildExcelUnit(a?:string,b?:string):boolean {
  return inherited(a)&&inherited(b)||unitKey(a)===unitKey(b);
}
export function resolveRoomLinkedChildParent(room:RoomProgressItem,stage:RoomSubItem,workVolumes:WorkVolume[]):string|undefined{
  const inherits=!String(stage.category||'').trim()||normalizeLinkText(stage.category)===normalizeLinkText(room.workCategory);
  const result=resolveAuthoritativeWorkVolumeRef({workVolumes,workCategoryId:stage.workCategoryId||(inherits?room.workCategoryId:undefined),
    workCategoryName:stage.category||room.workCategory,floorId:room.floorId,floorName:room.floorName});
  return result.state==='resolved'&&(!result.scopeMismatch||result.matches?.some(item=>workVolumeAppliesToFloor(item,room.floorId,room.floorName)))?canonicalWorkCategoryId(result.work):undefined;
}
export function assertLinkedRoomChildExcelIdentity(params:{
  room:RoomProgressItem;stage:RoomSubItem;workVolumes:WorkVolume[];requestedParentId?:string;
  requestedCategory?:string;requestedName:string;rawUnit?:string;legacyWeight?:number;weightProvided:boolean;
}){
  const {room,stage,workVolumes,requestedParentId,requestedName,requestedCategory,rawUnit,legacyWeight,weightProvided}=params;
  if(!stage.childCatalogId)return;
  const parent=resolveRoomLinkedChildParent(room,stage,workVolumes);
  // An unchanged inherited legacy name can lack a raw stage category ID in
  // older exports; verify parent resolution, retain the stored stage fields.
  const categoryUnchanged=normalizeLinkText(requestedCategory||stage.category||room.workCategory)===normalizeLinkText(stage.category||room.workCategory);
  if(!parent||(requestedParentId?requestedParentId!==parent:!categoryUnchanged)||requestedName!==stage.name.trim()||
    (!!rawUnit&&!sameRoomChildExcelUnit(rawUnit,stage.volumeUnit))||
    (weightProvided&&legacyWeight!==stage.progressWeight))
    throw Error('Hạng mục con đã liên kết danh mục: giữ nguyên ID, tên gốc, ĐVT và trọng số cũ. Sửa danh mục trong Khối lượng.');
}
export function assertRoomLinkedChildParentsUnchanged(before:RoomProgressItem,after:RoomProgressItem,workVolumes:WorkVolume[]){
  for(const stage of before.subItems||[]){
    if(!stage.childCatalogId)continue;
    const next=after.subItems?.find(row=>row.id===stage.id);
    const parent=resolveRoomLinkedChildParent(before,stage,workVolumes);
    if(!next||!parent||resolveRoomLinkedChildParent(after,next,workVolumes)!==parent||next.childCatalogId!==stage.childCatalogId||
       next.name!==stage.name||!sameRoomChildExcelUnit(next.volumeUnit,stage.volumeUnit)||next.progressWeight!==stage.progressWeight)
      throw Error('Không đổi hoặc tách liên kết hạng mục con đã lưu bằng Excel; hãy kiểm tra danh mục.');
  }
}
