import type {FloorMetricCalibration,FloorPlan,RoomProgressItem,WorkVolume} from '../types';
import {floorMetricSourceKey,getValidFloorMetricCalibration} from './highlightMetricGeometry';
import {getRoomHighlightPoints} from './roomHighlightGeometry';
import {recalculateLinkedRoomQuantities,roomAcceptanceFreezesAll} from './roomQuantityAutoUpdate';

export type RoomGeometry=Pick<RoomProgressItem,'x'|'y'|'width'|'height'|'isPolyline'|'points'>;
export type GeometryEdit={roomId:string;expectedRevision:number|null;expectedUpdatedAt:number;geometry:RoomGeometry};
export type QuantityAdjustmentInput=
  |{kind:'geometry';floorId:string;edits:GeometryEdit[];acceptedRoomIds:string[]}
  |{kind:'calibration';floorId:string;calibration:FloorMetricCalibration;acceptedRoomIds:string[]};
export type QuantityAdjustmentRequest=QuantityAdjustmentInput&{token:string;projectId:string};
export type QuantityChange={roomId:string;roomName:string;settingId:string;label:string;unit:string;before:number;after:number;accepted:boolean};
export type QuantityAdjustmentPlan={input:QuantityAdjustmentInput;token:string;changes:QuantityChange[];acceptedCandidates:QuantityChange[];changedRooms:Map<string,RoomProgressItem>;acceptedGeometryIds:string[];unresolved:string[];blockedAcceptedRoomIds:string[]};
const accepted=(x?:string)=>x==='Đạt nghiệm thu';
export const roomHasAcceptedQuantity=(r:RoomProgressItem)=>accepted(r.inspectionStatus)||accepted(r.frameInspectionStatus)||accepted(r.boardInspectionStatus)||!!r.subItems?.some(s=>accepted(s.inspectionStatus));
const canon=(x:unknown):unknown=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canon(v)])):x;
export const quantityAdjustmentCanonical=(x:unknown)=>JSON.stringify(canon(x));
const geom=(r:RoomGeometry)=>({x:r.x,y:r.y,width:r.width,height:r.height,points:r.points||[],isPolyline:!!r.isPolyline});
export const geometryChanged=(a:RoomGeometry,b:RoomGeometry)=>quantityAdjustmentCanonical(geom(a))!==quantityAdjustmentCanonical(geom(b));
const near=(a:number,b:number)=>Math.abs(a-b)<1e-6;
/** Translation, including polygon translation, cannot alter S/P/L. */
export function isPureHighlightTranslation(a:RoomGeometry,b:RoomGeometry){
 if(!!a.isPolyline!==!!b.isPolyline||!near(a.width,b.width)||!near(a.height,b.height))return false;
 const pa=getRoomHighlightPoints(a),pb=getRoomHighlightPoints(b);
 if(pa.length!==pb.length)return false;
 const dx=b.x-a.x,dy=b.y-a.y;
 return pa.every((p,i)=>near(pb[i].x-p.x,dx)&&near(pb[i].y-p.y,dy));
}
export function geometryEditFromRoom(r:RoomProgressItem):GeometryEdit{
 return {roomId:r.id,expectedRevision:r.revision??null,expectedUpdatedAt:r.updatedAt,geometry:geom(r)};
}
function validGeometry(g:RoomGeometry){
 const a=[g.x,g.y,g.width,g.height];
 if(!a.every(Number.isFinite)||g.x<0||g.y<0||g.width<0||g.height<0||(!g.isPolyline&&(g.width<=0||g.height<=0))||g.x+g.width>100.000001||g.y+g.height>100.000001)return false;
 const pts=g.points||[];
 if(pts.length>5000||pts.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.y<0||p.x>100||p.y>100))return false;
 if(g.isPolyline)return pts.length>=2&&pts.some(p=>!near(p.x,pts[0].x)||!near(p.y,pts[0].y));
 return !pts.length||pts.length>=3;
}
const labelFor=(room:RoomProgressItem,id:string,categoryKey:string,catalog:WorkVolume[])=>{
 const stage=id.startsWith('sub:')?room.subItems?.find(s=>s.id===id.slice(4)):undefined;
 const category=catalog.find(v=>!v.deletedAt&&'id:'+(v.workCategoryId||v.id)===categoryKey)?.title;
 return stage?(stage.category||category||room.workCategory||'')+' / '+stage.name:category||room.workCategory||categoryKey;
};
function changedRows(before:RoomProgressItem,after:RoomProgressItem,catalog:WorkVolume[]):QuantityChange[]{
 return Object.entries(after.quantityFormulaSettings||{}).flatMap(([id,setting])=>{
  const prior=before.quantityFormulaSettings?.[id];
  if(!prior||prior.value===setting.value)return [];
  const stage=id.startsWith('sub:')?before.subItems?.find(s=>s.id===id.slice(4)):undefined;
  return [{roomId:before.id,roomName:before.roomName,settingId:id,label:labelFor(before,id,setting.categoryKey,catalog),unit:setting.unit,before:prior.value,after:setting.value,accepted:roomAcceptanceFreezesAll(before)||!!stage&&accepted(stage.inspectionStatus)}];
 }).sort((a,b)=>a.settingId.localeCompare(b.settingId));
}
function acceptedRows(before:RoomProgressItem,normal:RoomProgressItem,review:RoomProgressItem,catalog:WorkVolume[]){
 const proposed=changedRows(before,review,catalog);
 // If the room is accepted as a whole, every formula is part of the accepted snapshot.
 // With mixed acceptance, compare normal versus explicit calculation for the staged entries.
 return proposed.filter(row=>row.accepted&&normal.quantityFormulaSettings?.[row.settingId]?.value!==row.after);
}
const snapshot=(r:RoomProgressItem)=>[r.id,r.floorId,r.roomName,r.revision??null,r.updatedAt,r.positionLocked===true,r.deletedAt??null,
 r.inspectionStatus,r.frameInspectionStatus,r.boardInspectionStatus,r.workCategory,r.workCategoryId,r.workVolume,r.volumeUnit,
 geom(r),r.categoryVolumes,r.categoryVolumeUnits,r.quantityFormulaSettings,(r.subItems||[]).map(s=>[s.id,s.name,s.category,s.workCategoryId,s.childCatalogId,s.status,s.inspectionStatus,s.workVolume,s.volumeUnit])];
const sortById=<T extends{id:string}>(v:T[])=>[...v].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const catSnapshot=(catalog:WorkVolume[])=>sortById(catalog.filter(v=>!v.deletedAt)).map(v=>[v.id,v.workCategoryId,v.title,v.unit,v.floorId,[...(v.floorIds||[])].sort()]);
/** Pure plan, only acceptedRoomIds explicitly authorize accepted values. */
export function planRoomQuantityAdjustment(input:QuantityAdjustmentInput,floor:FloorPlan,rooms:RoomProgressItem[],catalog:WorkVolume[]):QuantityAdjustmentPlan{
 if(!floor||floor.id!==input.floorId||floor.deletedAt||floor.imageOfflineStale)throw Error('Mặt bằng không còn hợp lệ.');
 catalog=catalog.filter(v=>!v.deletedAt&&!(v as {deleted?:boolean}).deleted);
 const scoped=sortById(rooms.filter(r=>r.floorId===floor.id&&!r.deletedAt&&!(r as any).deleted));
 if(new Set(scoped.map(r=>r.id)).size!==scoped.length)throw Error('Trùng ID phòng.');
 const selected=new Set(input.acceptedRoomIds);
 if(selected.size!==input.acceptedRoomIds.length)throw Error('Trùng phòng được xác nhận.');
 const nextFloor=input.kind==='calibration'?{...floor,highlightMetricCalibration:input.calibration}:floor;
 if(input.kind==='calibration'&&!getValidFloorMetricCalibration(nextFloor,{width:input.calibration.sourceWidthPx,height:input.calibration.sourceHeightPx}).valid)throw Error('Tỷ lệ không hợp lệ hoặc ảnh đã đổi.');
 const edits=input.kind==='geometry'?new Map(input.edits.map(e=>[e.roomId,e])):null;
 if(input.kind==='geometry'&&edits&&(!edits.size||edits.size!==input.edits.length||edits.size>400))throw Error('Chọn tối đa 400 Highlight có ID khác nhau.');
 const targets=edits?scoped.filter(r=>edits.has(r.id)):scoped;
 if(edits&&targets.length!==edits.size)throw Error('Phòng đã đổi tầng hoặc không còn tồn tại.');
 const changes:QuantityChange[]=[], acceptedCandidates:QuantityChange[]=[], acceptedGeometryIds:string[]=[];
 const changedRooms=new Map<string,RoomProgressItem>();
 const unresolved:string[]=[],blockedAcceptedRoomIds:string[]=[];
 for(const room of targets){
  let candidate=room,translation=false;
  if(edits){
   const edit=edits.get(room.id)!;
   if(room.positionLocked||edit.expectedUpdatedAt!==room.updatedAt||edit.expectedRevision!==(room.revision??null)||!validGeometry(edit.geometry))throw Error('Highlight đã khóa, thay đổi hoặc không hợp lệ: '+room.roomName);
   if(!geometryChanged(room,edit.geometry))continue;
   candidate={...room,...geom(edit.geometry)};
   translation=isPureHighlightTranslation(room,candidate);
   if(roomHasAcceptedQuantity(room))acceptedGeometryIds.push(room.id);
  }
  if(room.positionLocked)continue;
  const normal=translation?candidate:recalculateLinkedRoomQuantities(candidate,nextFloor,catalog);
  // Read-only calculation on a copy. Status remains unchanged; accepted quantities
  // are only returned for a user-approved room in the actual commit plan.
  const evaluated=new Set<string>();
  const review=translation?candidate:recalculateLinkedRoomQuantities(candidate,nextFloor,catalog,{reviewAccepted:true,evaluated});
  if(!translation){
   const skipped=Object.entries(room.quantityFormulaSettings||{}).filter(([id,s])=>s.auto===true&&!evaluated.has(id));
   if(skipped.length){
    if(roomHasAcceptedQuantity(room))blockedAcceptedRoomIds.push(room.id);
    unresolved.push(...skipped.map(([id,s])=>room.roomName+' · '+labelFor(room,id,s.categoryKey,catalog)));
    if(edits||selected.has(room.id))throw Error('Có công thức chưa thể tính an toàn: '+unresolved.slice(0,3).join('; ')+'. Kiểm tra tỷ lệ, ID, ĐVT hoặc chuyển công thức cần giữ thành nhập tay.');
   }
  }
  const deferred=acceptedRows(room,normal,review,catalog);
  acceptedCandidates.push(...deferred);
  const next=selected.has(room.id)?review:normal;
  if(next!==room){changedRooms.set(room.id,next);changes.push(...changedRows(room,next,catalog));}
 }
 const eligible=new Set([...acceptedCandidates.map(c=>c.roomId),...acceptedGeometryIds]);
 if([...selected].some(id=>!eligible.has(id)))throw Error('Danh sách phòng đã nghiệm thu đã thay đổi. Chọn lại.');
 const token=quantityAdjustmentCanonical([input.kind,floorMetricSourceKey(floor),floor.revision??null,floor.updatedAt??null,
 floor.highlightMetricCalibration??null,input,targets.map(snapshot),catSnapshot(catalog),changes,acceptedCandidates,acceptedGeometryIds,unresolved,blockedAcceptedRoomIds,[...changedRooms].map(([id,r])=>[id,geom(r),r.workVolume,r.categoryVolumes,r.quantityFormulaSettings,(r.subItems||[]).map(s=>[s.id,s.workVolume])])]);
 return {input,token,changes,acceptedCandidates,changedRooms,acceptedGeometryIds,unresolved,blockedAcceptedRoomIds};
}
export function assertQuantityAdjustmentApproved(plan:QuantityAdjustmentPlan,token:string){
 if(plan.token!==token)throw Error('Mặt bằng, hạng mục hoặc KL đã thay đổi. Chưa lưu, xem lại.');
 if(plan.input.kind==='geometry'&&plan.acceptedGeometryIds.some(id=>!plan.input.acceptedRoomIds.includes(id)))throw Error('Cần xác nhận điều chỉnh Highlight đã nghiệm thu.');
 if(plan.input.acceptedRoomIds.length&&plan.changedRooms.size>100)throw Error('Thay đổi vượt 100 phòng một lần. Chưa lưu dữ liệu.');
}
