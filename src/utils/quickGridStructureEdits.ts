import type {FloorPlan} from '../types';
import {normalizeStructureGroupConfig,resolveFloorStructureGroupId,type ProjectStructureConfig} from './structureGroupUtils';
const norm=(s:unknown)=>String(s??'').trim().toLocaleLowerCase('vi-VN');
export const quickStructureToken=(config:ProjectStructureConfig)=>JSON.stringify(normalizeStructureGroupConfig(config));
export type QuickGroupRenameRequest={groupId:string;name:string;expected:ProjectStructureConfig};
export function planQuickGroupRename(current:ProjectStructureConfig,request:QuickGroupRenameRequest):ProjectStructureConfig{
 const config=normalizeStructureGroupConfig(current),name=request.name.trim();
 if(quickStructureToken(config)!==quickStructureToken(request.expected))throw Error('Cấu trúc Khu/Khối đã thay đổi. Mở lại bảng.');
 if(!config.enabled||!config.groups.some(g=>g.id===request.groupId))throw Error('Khu/Khối không còn hoạt động.');
 if(!name||name.length>80)throw Error('Tên Khu/Khối phải từ 1 đến 80 ký tự.');
 if(config.groups.some(g=>g.id!==request.groupId&&norm(g.name)===norm(name)))throw Error('Tên Khu/Khối đã tồn tại.');
 return {...config,groups:config.groups.map(g=>g.id===request.groupId?{...g,name}:g)};
}
export type QuickFloorEdit={floorName:string;structureGroupId:string};
export function validateQuickFloorEdits(floors:FloorPlan[],config:ProjectStructureConfig,edits:ReadonlyMap<string,QuickFloorEdit>){
 const alive=floors.filter(f=>f.deletedAt==null&&!(f as FloorPlan&{deleted?:boolean}).deleted);
 for(const [id,edit] of edits){
  if(!alive.some(f=>f.id===id)||!edit.floorName.trim())throw Error('Tầng không còn hoạt động hoặc tên tầng trống.');
  if(config.enabled&&!config.groups.some(g=>g.id===edit.structureGroupId))throw Error('Khu/Khối đích không tồn tại.');
  const group=config.enabled?edit.structureGroupId:'';
  if(alive.some(o=>o.id!==id&&(config.enabled?resolveFloorStructureGroupId(o,config):'')===group&&norm(o.floorName)===norm(edit.floorName)))throw Error('Tên tầng “'+edit.floorName+'” đã tồn tại trong Khu/Khối đích.');
  if([...edits].some(([oid,e])=>oid!==id&&(config.enabled?e.structureGroupId:'')===group&&norm(e.floorName)===norm(edit.floorName)))throw Error('Nhiều tầng có cùng tên trong Khu/Khối đích.');
 }
}
