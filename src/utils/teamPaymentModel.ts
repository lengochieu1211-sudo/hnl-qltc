import type { RoomProgressItem, TeamInfo, TeamRoomDetail } from '../types';
import type { TeamSubItemDetail } from './teamUtils';

export type PaymentBasis = 'inspected' | 'constructed' | 'assigned' | 'started';
export type PaymentDetail = { label:string; quantity:number|null };
export type PaymentItem = { name:string; unit:string; details:PaymentDetail[]; defaultRate:number };
export type PaymentGroup = { name:string; parentUnit:string; items:PaymentItem[] };
type Inputs = {
  team:TeamInfo; teams:TeamInfo[]; rooms:RoomProgressItem[];
  main:TeamRoomDetail[]; children:TeamSubItemDetail[]; basis:PaymentBasis;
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
  const rooms=new Map(input.rooms.filter(r=>!r.deletedAt).map(r=>[r.id,r]));
  const groups=new Map<string,{group:PaymentGroup;items:Map<string,PaymentItem>}>();
  const add=(d:{workCategoryId?:string;workCategoryName:string;floorName:string;roomName:string},parentUnit:string,itemName:string,unit:string,itemKind:string,quantity:number|null,notStarted=false)=>{
    // Parent ID + unit, and child label + unit, not name alone.
    const parentKey=JSON.stringify([d.workCategoryId||nameKey(d.workCategoryName),nameKey(parentUnit)]);
    let groupEntry=groups.get(parentKey);
    if(!groupEntry){
      groupEntry={group:{name:clean(d.workCategoryName)||'Hạng mục chưa rõ tên',parentUnit,items:[]},items:new Map()};
      groups.set(parentKey,groupEntry);
    }
    // Keep work that has not started separate, even when the category, label
    // and unit match: a shared payment rate would charge the wrong rooms.
    const key=JSON.stringify([itemKind,nameKey(itemName),nameKey(unit),notStarted]);
    let item=groupEntry.items.get(key);
    if(!item){item={name:(clean(itemName)||'Hạng mục chưa rõ tên')+(notStarted?' (Chưa thi công)':''),unit,details:[],defaultRate:notStarted?0:0.9};groupEntry.items.set(key,item);groupEntry.group.items.push(item);}
    item.details.push({label:[clean(d.floorName),clean(d.roomName)].filter(Boolean).join(' / ')||'Phòng / Khu vực',quantity:unit?quantity:null});
  };
  const childKeys=new Set<string>();
  const childScope=new Set<string>();
  const keyFor=(d:{roomId:string;workCategoryId?:string;workCategoryName:string})=>JSON.stringify([d.roomId,d.workCategoryId||nameKey(d.workCategoryName)]);
  for(const d of input.children){
    if(d.teamId!==team.id||!rooms.has(d.roomId))continue;
    const rowKey=JSON.stringify([d.roomId,d.subItemId]);
    if(!d.subItemId||childKeys.has(rowKey))throw new Error('Chi tiết hạng mục con bị trùng/mất ID; cần đối chiếu trước khi xuất Thanh Toán.');
    childKeys.add(rowKey);childScope.add(keyFor(d));
    const notStarted=basis==='started'&&d.status!=='Đang làm'&&d.status!=='Đã hoàn thành';
    const eligible=basis==='assigned'||basis==='started'||(d.status==='Đã hoàn thành'&&(basis==='constructed'||d.inspectionStatus==='Đạt nghiệm thu'));
    add(d,clean(d.parentUnit),d.name,clean(d.unit),'child',eligible?safeQty(d.quantity):0,notStarted);
  }
  const mainKeys=new Set<string>();
  for(const d of input.main){
    const room=rooms.get(d.roomId);
    if(d.teamId!==team.id||!room||!ownerIsUnique(room,team,teams)||childScope.has(keyFor(d))||matchesCategory(d,room))continue;
    const key=keyFor(d);
    if(mainKeys.has(key))throw new Error('Chi tiết hạng mục chính bị trùng; cần đối chiếu trước khi xuất Thanh Toán.');
    mainKeys.add(key);
    let notStarted=false;
    if(basis==='started'){
      // No independent stage: use the status for the relevant direct category.
      // Do not borrow unrelated progress from another main category in the room.
      const title=nameKey(d.workCategoryName);
      const started=(status:unknown)=>status==='Đang làm'||status==='Đã hoàn thành';
      const primary=d.workCategoryId&&room.workCategoryId?d.workCategoryId===room.workCategoryId:nameKey(room.workCategory)===title;
      const isStarted=d.constructedVolume>0||d.inspectedVolume>0||
        (primary&&(title.includes('khung')||title.includes('xương')?started(d.frameStatus):
                   title.includes('tấm')||title.includes('bắn')?started(d.boardStatus):
                   started(d.frameStatus)||started(d.boardStatus)));
      notStarted=!isStarted;
    }
    const raw=basis==='assigned'||basis==='started'?d.assignedVolume:basis==='constructed'?d.constructedVolume:d.inspectedVolume;
    add(d,clean(d.unit),'Khối lượng hạng mục chính',clean(d.unit),'main',safeQty(raw),notStarted);
  }
  return [...groups.values()].map(x=>x.group);
}
