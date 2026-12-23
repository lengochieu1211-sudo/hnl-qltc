import type {FloorPlan, RoomProgressItem, RoomSubItem, TeamInfo} from '../types';
import {isActiveRecord} from './linkageIntegrity';
import {createProjectChildIdentityResolver} from './projectChildDisplay';
import type {ProjectChildCatalogItem} from './projectChildCatalog';
import type {CurrentProjectChildRow,prepareCurrentProjectChildSources} from './projectChildCatalogInventory';
import {getFloorStructureGroupName,normalizeStructureGroupConfig,type ProjectStructureConfig} from './structureGroupUtils';
import {unitKey} from './unitUtils';
import {makeTeamRateStageRef} from './projectTeamRates';
import {naturalCompare} from './sortUtils';

export type ChildQuantityLine={ref:string;roomId:string;floorId:string;group:string;floor:string;room:string;team:string;status:string;inspection:string;quantity:number;linked:boolean};
export type ChildQuantityProgress={assigned:number;completed:number;accepted:number;inProgress:number;excluded:number;unlinked:number;lines:ChildQuantityLine[]};
const clean=(v?:string)=>String(v??'').trim().normalize('NFC').replace(/\s+/g,' ');
const key=(v?:string)=>clean(v).toLocaleLowerCase('vi-VN');
const isValidQty=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const active=(row:{deletedAt?:number|null;deleted?:boolean})=>isActiveRecord(row)&&!row.deleted;
export function buildProjectChildQuantityProgress(parentId:string,inventory:readonly CurrentProjectChildRow[],catalog:readonly ProjectChildCatalogItem[],sources:ReturnType<typeof prepareCurrentProjectChildSources>,floors:FloorPlan[],teams:TeamInfo[]=[],structure?:ProjectStructureConfig){
 const result=new Map<string,ChildQuantityProgress>();
 const config=normalizeStructureGroupConfig(structure);
 const resolver=createProjectChildIdentityResolver(catalog);
 const floorById=new Map(floors.map(f=>[f.id,f]));
 const activeTeams=teams.filter(active);
 const readTeam=(room:RoomProgressItem,stage:RoomSubItem)=>{
  const id=stage.teamId||(!stage.assignedTeam?room.teamId:undefined);
  const label=stage.assignedTeam||room.assignedTeam;
  if(id){const matches=activeTeams.filter(t=>t.id===id);return matches.length===1?matches[0].name:'Đội chưa xác minh';}
  if(!label)return 'Chưa phân đội';
  const matches=activeTeams.filter(t=>key(t.name)===key(label)||key(t.leader)===key(label));
  return matches.length===1?matches[0].name:matches.length>1?label+' (trùng tên)':label+' (chưa xác minh)';
 };
 const index=new Map<string,Array<{room:RoomProgressItem;stage:RoomSubItem;effectiveUnit:string}>>();
 for(const {room,stage,ref,effectiveUnit} of sources.byParent.get(parentId)??[]){
  const id=ref??makeTeamRateStageRef(room.id,stage.id);
  if(!id||!active(room)||!active(stage as RoomSubItem&{deletedAt?:number|null;deleted?:boolean}))continue;
  const list=index.get(id)??[];list.push({room,stage,effectiveUnit});index.set(id,list);
 }
 const membership=new Map<string,number>();
 for(const row of inventory)for(const ref of row.stageRefs)membership.set(ref,(membership.get(ref)??0)+1);
 for(const row of inventory){
  const summary:ChildQuantityProgress={assigned:0,completed:0,accepted:0,inProgress:0,excluded:0,unlinked:0,lines:[]};
  for(const ref of row.stageRefs){
   const entries=index.get(ref)??[];
   const first=entries[0];
   const fingerprint=({room,stage,effectiveUnit}:typeof first)=>JSON.stringify([room.id,room.floorId,room.roomName,room.teamId,room.assignedTeam,stage.id,stage.childCatalogId,stage.name,stage.volumeUnit,effectiveUnit,stage.status,stage.inspectionStatus,stage.workVolume,stage.teamId,stage.assignedTeam,stage.workCategoryId]);
   if(!first||membership.get(ref)!==1||entries.some(v=>fingerprint(v)!==fingerprint(first))||row.issue){summary.excluded++;continue;}
   const {room,stage,effectiveUnit}=first;
   const floor=floorById.get(room.floorId);
   if(!floor||!active(floor)||!row.unit||!effectiveUnit||unitKey(row.unit)!==unitKey(effectiveUnit)||!isValidQty(stage.workVolume)){summary.excluded++;continue;}
   const identity=resolver({...stage,volumeUnit:effectiveUnit},parentId);
   if(row.catalog&&(identity.catalogId!==row.catalog.id&&(stage.childCatalogId||key(row.catalog.name)!==key(row.catalog.originName)||key(stage.name)!==key(row.catalog.originName)))){summary.excluded++;continue;}
   if(!row.catalog&&stage.childCatalogId){summary.excluded++;continue;}
   const status=stage.status||'Chưa làm',inspection=stage.inspectionStatus||'Chưa nghiệm thu';
   if(inspection==='Đạt nghiệm thu'&&status!=='Đã hoàn thành'){summary.excluded++;continue;}
   const qty=stage.workVolume;
   summary.assigned+=qty;
   if(status==='Đã hoàn thành'){summary.completed+=qty;if(inspection==='Đạt nghiệm thu')summary.accepted+=qty;}
   if(status==='Đang làm')summary.inProgress+=qty;
   const linked=Boolean(stage.childCatalogId);
   if(!linked)summary.unlinked++;
   summary.lines.push({ref,roomId:room.id,floorId:floor.id,group:config.enabled?getFloorStructureGroupName(floor,config):'Toàn công trình',floor:floor.floorName||room.floorName||'Chưa rõ tầng',room:room.roomName,team:readTeam(room,stage),status,inspection,quantity:qty,linked});
  }
  summary.lines.sort((a,b)=>naturalCompare(a.group,b.group)||naturalCompare(a.floor,b.floor)||naturalCompare(a.room,b.room)||naturalCompare(a.team,b.team));
  result.set(row.key,summary);
 }
 return result;
}
