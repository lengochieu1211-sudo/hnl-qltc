import {resolveStoredPresetCatalogLink} from './roomPresetCatalog';
import { childCatalogPaymentRateKey, type ProjectChildCatalogItem } from './projectChildCatalog.ts';
import { createProjectChildIdentityResolver } from './projectChildDisplay.ts';
import type { RoomProgressItem, TeamInfo, TeamRoomDetail } from '../types';
import type { TeamSubItemDetail } from './teamUtils';
import { teamRateKey } from './projectTeamRates.ts';
import { compareFloorValues, naturalCompare } from './sortUtils.ts';
import {unitKey,isInheritedChildUnit,resolveEffectiveChildUnit} from './unitUtils.ts';

export type PaymentBasis = 'inspected' | 'constructed' | 'assigned' | 'started';
export type PaymentDetail = { draftKey:string; label:string; quantity:number|null; notStarted:boolean };
export type PaymentItem = { draftKey:string; name:string; unit:string; currentCatalogUnit?:string; details:PaymentDetail[]; rateKey?:string; catalogRateKey?: string; catalogRateKeys?:string[]; catalogRateConflict?: boolean };
export type PaymentGroup = { name:string; parentUnit:string; items:PaymentItem[] };
type Inputs = {
  team:TeamInfo; teams:TeamInfo[]; rooms:RoomProgressItem[];
  main:TeamRoomDetail[]; children:TeamSubItemDetail[]; basis:PaymentBasis; catalogItems?:readonly ProjectChildCatalogItem[];
};
const clean=(x:unknown)=>String(x??'').normalize('NFC').trim();
const nameKey=(x:unknown)=>clean(x).normalize('NFKC').toLocaleLowerCase('vi-VN');
const safeQty=(x:unknown):number|null=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;

function ownerIsUnique(room:RoomProgressItem,team:TeamInfo,teams:TeamInfo[]) {
  if(room.teamId) return room.teamId===team.id;
  const name=nameKey(room.assignedTeam);
  if(!name)return false;
  const candidates=teams.filter(t=>!t.deletedAt&&(nameKey(t.name)===name||nameKey(t.leader)===name));
  return candidates.length===1&&candidates[0].id===team.id;
}
function matchesCategory(d:TeamRoomDetail,room:RoomProgressItem) {
  // If a stage's identity is incomplete, conservatively suppress parent billing;
  // never fall back to a weighted main allocation that may include that stage.
  return (room.subItems||[]).some(s=>{
    if(d.workCategoryId&&s.workCategoryId)return d.workCategoryId===s.workCategoryId;
    const stageName=clean(s.category||room.workCategory);
    if(!stageName)return true;
    return nameKey(stageName)===nameKey(d.workCategoryName);
  });
}
/** Build only payment leaves; do not reuse parent progress weights as physical child quantities. */
export function buildTeamPaymentGroups(input:Inputs):PaymentGroup[] {
  const {team,teams,basis}=input;
  const resolveDisplay=createProjectChildIdentityResolver(input.catalogItems??[]);
  const rooms=new Map(input.rooms.filter(r=>!r.deletedAt).map(r=>[r.id,r]));
  const groups=new Map<string,{group:PaymentGroup;items:Map<string,PaymentItem>}>();
  type RoomOrder={floorId?:string;floorName:string;roomName:string;notStarted:boolean};
  const roomOrder=new WeakMap<PaymentDetail,RoomOrder>();
  const displayConflicts=new WeakSet<PaymentItem>();
  const catalogDisplaySeen=new WeakSet<PaymentItem>();
  const add=(d:{workCategoryId?:string;workCategoryName:string;floorId?:string;floorName:string;roomName:string},parentUnit:string,itemName:string,unit:string,itemKind:string,detailKey:string,quantity:number|null,isUnstarted:boolean, catalogKey?:string,displayName?:string,displayUnit?:string,draftUnit=unit,draftParentUnit=parentUnit)=>{
    // Parent ID + unit, and child label + unit, not name alone.
    const parentKey=JSON.stringify([d.workCategoryId||nameKey(d.workCategoryName),nameKey(draftParentUnit)]);
    let groupEntry=groups.get(parentKey);
    if(!groupEntry){
      groupEntry={group:{name:clean(d.workCategoryName)||'Hạng mục chưa rõ tên',parentUnit,items:[]},items:new Map()};
      groups.set(parentKey,groupEntry);
    } else if(unitKey(groupEntry.group.parentUnit)!==unitKey(parentUnit)) { throw new Error('ĐVT hạng mục chính kế thừa chưa thống nhất; cần đối chiếu trước khi xuất Thanh Toán.'); }
    // One item per category/name/unit. Progress and payment eligibility are
    // tracked per room, not by duplicating item rows.
    const rateKey=itemKind==='child'?teamRateKey(d.workCategoryId,itemName,unit):undefined;
    const draftRateKey=itemKind==='child'?teamRateKey(d.workCategoryId,itemName,draftUnit):undefined;
    const key=JSON.stringify([itemKind,draftRateKey??[nameKey(itemName),nameKey(draftUnit)]]);
    let item=groupEntry.items.get(key);
    const present=clean(displayName||itemName)||'Hạng mục chưa rõ tên';
    if(!item){item={draftKey:JSON.stringify([parentKey,key]),name:present,unit,details:[],rateKey,catalogRateKeys:[],...(displayUnit&&unitKey(displayUnit)!==unitKey(unit)?{currentCatalogUnit:displayUnit}:{})};groupEntry.items.set(key,item);groupEntry.group.items.push(item);}
    else if(unitKey(item.unit)!==unitKey(unit))throw new Error('ĐVT hạng mục con kế thừa chưa thống nhất; cần đối chiếu trước khi xuất Thanh Toán.');
    else if(!displayConflicts.has(item)&&(catalogDisplaySeen.has(item)||displayName!==undefined)&&nameKey(item.name)!==nameKey(present)){
      // The persisted group key is immutable. If linked and old rows disagree,
      // keep the historical label and never silently select a different price.
      displayConflicts.add(item);item.name=clean(itemName)||'Hạng mục chưa rõ tên';item.catalogRateConflict=true;
    }
    if(item.details.length>0&&unitKey(item.currentCatalogUnit||unit)!==unitKey(displayUnit||unit))delete item.currentCatalogUnit;
    if(displayConflicts.has(item))delete item.currentCatalogUnit;
    if(displayName!==undefined)catalogDisplaySeen.add(item);
    if(catalogKey&&!item.catalogRateKeys!.includes(catalogKey))item.catalogRateKeys!.push(catalogKey);
    if(item.details.length===0)item.catalogRateKey=catalogKey;
    else if(item.catalogRateKey!==catalogKey)item.catalogRateConflict=true;
    const roomLabel=[clean(d.floorName),clean(d.roomName)].filter(Boolean).join(' / ')||'Phòng / Khu vực';
    // Display order applies in every export mode. The 0% override still applies
    // only in the started basis, as before.
    const notStarted=basis==='started'&&isUnstarted;
    const detail={draftKey:detailKey,label:roomLabel+(notStarted?' (Chưa thi công)':''),quantity:unit?quantity:null,notStarted};
    roomOrder.set(detail,{floorId:d.floorId,floorName:clean(d.floorName),roomName:clean(d.roomName),notStarted:isUnstarted});
    item.details.push(detail);
  };
  const childKeys=new Set<string>();
  const childScope=new Set<string>();
  const keyFor=(d:{roomId:string;workCategoryId?:string;workCategoryName:string})=>JSON.stringify([d.roomId,d.workCategoryId||nameKey(d.workCategoryName)]);
  for(const d of input.children){
    if(d.teamId!==team.id||!rooms.has(d.roomId))continue;
    const rowKey=JSON.stringify([d.roomId,d.subItemId]);
    if(!d.subItemId||childKeys.has(rowKey))throw new Error('Chi tiết hạng mục con bị trùng/mất ID; cần đối chiếu trước khi xuất Thanh Toán.');
    childKeys.add(rowKey);childScope.add(keyFor(d));
    const isUnstarted=d.status!=='Đang làm'&&d.status!=='Đã hoàn thành';
    const eligible=basis==='assigned'||basis==='started'||(d.status==='Đã hoàn thành'&&(basis==='constructed'||d.inspectionStatus==='Đạt nghiệm thu'));
    const stage=rooms.get(d.roomId)?.subItems?.find(item=>item.id===d.subItemId);
    const draftUnit=isInheritedChildUnit(d.legacyPaymentUnit)?clean(d.legacyPaymentUnit):clean(d.unit);
    const draftParentUnit=isInheritedChildUnit(d.legacyPaymentParentUnit)?clean(d.legacyPaymentParentUnit):clean(d.parentUnit);
    const inherited=isInheritedChildUnit(draftUnit);
    const physicalUnit=inherited?resolveEffectiveChildUnit('',d.parentUnit):clean(d.unit);
    // First preset can remain legacy-safe until the user next saves that room.
    // An explicitly approved unique alias may supply its current rate without
    // rewriting the room or changing historical draft keys.
    const presetLink=stage&&d.workCategoryId?resolveStoredPresetCatalogLink(stage,d.workCategoryId,input.catalogItems??[],d.parentUnit):undefined;
    const catalogId=stage?.childCatalogId||presetLink?.childCatalogId;
    const catalogKey=d.workCategoryId&&catalogId&&physicalUnit
      ? childCatalogPaymentRateKey(d.workCategoryId,catalogId,physicalUnit) : undefined;
    const displayStage=stage&&inherited&&(isInheritedChildUnit(stage.volumeUnit)||!stage.volumeUnit)?{...stage,volumeUnit:physicalUnit}:stage;
    const presentation=displayStage&&d.workCategoryId?resolveDisplay(displayStage,d.workCategoryId):undefined;
    add(d,clean(d.parentUnit),d.name,physicalUnit,'child',rowKey,eligible?safeQty(d.quantity):0,isUnstarted,catalogKey,presentation?.catalogId?presentation.name:undefined,presentation?.catalogId?presentation.unit:undefined,draftUnit,draftParentUnit);
  }
  const mainKeys=new Set<string>();
  for(const d of input.main){
    const room=rooms.get(d.roomId);
    if(d.teamId!==team.id||!room||!ownerIsUnique(room,team,teams)||childScope.has(keyFor(d))||matchesCategory(d,room))continue;
    const key=keyFor(d);
    if(mainKeys.has(key))throw new Error('Chi tiết hạng mục chính bị trùng; cần đối chiếu trước khi xuất Thanh Toán.');
    mainKeys.add(key);
    // For direct work, never borrow progress from another category in the room.
    const title=nameKey(d.workCategoryName);
    const started=(status:unknown)=>status==='Đang làm'||status==='Đã hoàn thành';
    const primary=d.workCategoryId&&room.workCategoryId?d.workCategoryId===room.workCategoryId:nameKey(room.workCategory)===title;
    const isStarted=d.constructedVolume>0||d.inspectedVolume>0||
      (primary&&(title.includes('khung')||title.includes('xương')?started(d.frameStatus):
                 title.includes('tấm')||title.includes('bắn')?started(d.boardStatus):
                 started(d.frameStatus)||started(d.boardStatus)));
    const raw=basis==='assigned'||basis==='started'?d.assignedVolume:basis==='constructed'?d.constructedVolume:d.inspectedVolume;
    add(d,clean(d.unit),'Khối lượng hạng mục chính',clean(d.unit),'main',key,safeQty(raw),!isStarted);
  }
  return [...groups.values()].map(({group})=>{
    for(const item of group.items)item.details.sort((a,b)=>{
      const x=roomOrder.get(a),y=roomOrder.get(b);
      if(!x||!y)return 0;
      return Number(x.notStarted)-Number(y.notStarted) ||
        compareFloorValues(x,y) || naturalCompare(x.roomName,y.roomName);
    });
    return group;
  });
}
