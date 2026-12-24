import type {FloorPlan,RoomProgressItem,RoomSubItem,WorkVolume} from '../types';
import {isActiveRecord} from './linkageIntegrity';
import {getProjectTeamRateItems} from './teamUtils';
import {collectTeamRateItems,makeTeamRateStageRef,teamRateKey,type EligibleTeamRateItem} from './projectTeamRates';
import {normalizeUnit,unitKey,isInheritedChildUnit as isInheritedUnitMarker} from './unitUtils';
import {catalogCurrentUnit,type ProjectChildCatalogItem} from './projectChildCatalog';

export type CurrentProjectChildRow={
  key:string; name:string; unit:string; displayUnit?:string; catalog?:ProjectChildCatalogItem; legacyItem?:EligibleTeamRateItem;
  roomRefs:Set<string>; stageRefs:Set<string>; unlinked:number; unlinkedRoomRefs:Set<string>;
  issue?:'missing-unit'|'ambiguous'|'stale-link';
  billingKey?:string;
};

type StageSource={room:RoomProgressItem;stage:RoomSubItem;ref?:string;effectiveUnit:string};
export const isInheritedChildUnit=(unit?:string)=>!String(unit??"").trim()||isInheritedUnitMarker(unit);
export function prepareCurrentProjectChildSources(rooms:RoomProgressItem[],volumes:WorkVolume[],floors:FloorPlan[]){
 const activeRooms=rooms.filter(isActiveRecord);
 const rawRates=getProjectTeamRateItems(activeRooms,volumes,floors);
 const parentsByStage=new Map<string,Set<string>>();
 const unitsByStage=new Map<string,Set<string>>();
 const knownParents=new Set<string>();
 const volumeIds=new Map<string,Set<string>>();
 for(const item of volumes.filter(isActiveRecord)){
   const stable=item.workCategoryId||item.id;knownParents.add(stable);
   const ids=volumeIds.get(item.id)??new Set<string>();ids.add(stable);volumeIds.set(item.id,ids);
 }
 for(const x of rawRates){
   if(!x.stageRef||!x.workCategoryId||x.workCategoryId.startsWith('legacy-'))continue;
   const ids=parentsByStage.get(x.stageRef)??new Set<string>();
   ids.add(x.workCategoryId);parentsByStage.set(x.stageRef,ids);
   const k=JSON.stringify([x.stageRef,x.workCategoryId]);
   const units=unitsByStage.get(k)??new Set<string>();
   if(x.unit&&!isInheritedChildUnit(x.unit))units.add(normalizeUnit(x.unit));
   unitsByStage.set(k,units);
 }
 const byParent=new Map<string,StageSource[]>();
 for(const room of activeRooms)for(const stage of room.subItems??[]){
   if('deletedAt' in stage && stage.deletedAt!=null)continue;
   const explicit=stage.workCategoryId,ref=makeTeamRateStageRef(room.id,stage.id);
   const referenced=explicit?volumeIds.get(explicit):ref?parentsByStage.get(ref):undefined;
   const parent=explicit&&(knownParents.has(explicit)||!referenced)?explicit:referenced?.size===1?[...referenced][0]:undefined;
   if(!parent)continue;
   const units=ref?unitsByStage.get(JSON.stringify([ref,parent])):undefined;
   const inherited=isInheritedChildUnit(stage.volumeUnit);
   const effectiveUnit=inherited ? (units?.size===1?[...units][0]:'') : normalizeUnit(stage.volumeUnit);
   const list=byParent.get(parent)??[];list.push({room,stage,ref,effectiveUnit});byParent.set(parent,list);
 }
 const ratesByParent=new Map<string,EligibleTeamRateItem[]>();
 for(const item of collectTeamRateItems(rawRates)){
   const list=ratesByParent.get(item.workCategoryId)??[];
   list.push(item);ratesByParent.set(item.workCategoryId,list);
 }
 return {byParent,ratesByParent};
}

/** Existing room/stage identity stays unchanged; this is a current-source projection. */
export function getCurrentProjectChildInventory(parentId:string,catalog:readonly ProjectChildCatalogItem[],
  rooms:RoomProgressItem[],volumes:WorkVolume[],floors:FloorPlan[],sources=prepareCurrentProjectChildSources(rooms,volumes,floors)):{rows:CurrentProjectChildRow[];rateItems:EligibleTeamRateItem[]}{
  const sameParent=catalog.filter(x=>!x.archived&&x.parentId===parentId);
  const eligible=sources.ratesByParent.get(parentId)??[];
  const existingPrices=new Map(eligible.map(x=>[x.key,x]));
  const byCatalog=new Map<string,CurrentProjectChildRow>();
  const byLegacy=new Map<string,CurrentProjectChildRow>();
  const byAlias=new Map<string,Set<ProjectChildCatalogItem>>();
  for(const item of sameParent){
    const billingKey=teamRateKey(parentId,item.originName,item.unit);
    const row={key:'id:'+item.id,catalog:item,name:item.name,unit:item.unit,displayUnit:catalogCurrentUnit(item),roomRefs:new Set<string>(),stageRefs:new Set<string>(),unlinked:0,unlinkedRoomRefs:new Set<string>(),billingKey,legacyItem:billingKey?existingPrices.get(billingKey):undefined};
    byCatalog.set(item.id,row);
    for(const k of new Set([billingKey,teamRateKey(parentId,item.name,item.unit),teamRateKey(parentId,item.name,catalogCurrentUnit(item))])){
      if(!k)continue;
      const list=byAlias.get(k)??new Set<ProjectChildCatalogItem>();
      list.add(item);byAlias.set(k,list);
    }
  }
  for(const {room,stage,ref,effectiveUnit:unit} of sources.byParent.get(parentId)??[]){
      const name=String(stage.name??'').trim().normalize('NFC').replace(/\s+/g,' ');
      if(!name)continue;
      const billingKey=teamRateKey(parentId,name,unit);
      const aliasCandidates=billingKey?byAlias.get(billingKey):undefined;
      const linked=stage.childCatalogId?byCatalog.get(stage.childCatalogId):undefined;
      let target:CurrentProjectChildRow|undefined;
      let issue:CurrentProjectChildRow['issue'];
      if(stage.childCatalogId){
        if(linked&&unit&&unitKey(linked.unit)===unitKey(unit))target=linked;
        else issue='stale-link';
      }else if(!unit)issue='missing-unit';
      else if(aliasCandidates?.size===1){
        const x=[...aliasCandidates][0];
        if(teamRateKey(parentId,x.originName,x.unit)===billingKey)target=byCatalog.get(x.id);
        else issue='ambiguous';
      }else if((aliasCandidates?.size??0)>1)issue='ambiguous';
      if(!target){
        const legacyKey='legacy:'+JSON.stringify([parentId,billingKey??name.toLocaleLowerCase('vi-VN'),unitKey(unit),issue??'',stage.childCatalogId??'']);
        target=byLegacy.get(legacyKey);
        if(!target){
          target={key:legacyKey,name,unit,issue,roomRefs:new Set<string>(),stageRefs:new Set<string>(),unlinked:0,unlinkedRoomRefs:new Set<string>(),
            billingKey,legacyItem:billingKey?existingPrices.get(billingKey):undefined};
          byLegacy.set(legacyKey,target);
        }
      }
      target.roomRefs.add(room.id);
      // Map defensively even if optional explicit old stage IDs are missing.
      const stageKey=ref??JSON.stringify([room.id,name,unit,stage.category??'']);
      if(!target.stageRefs.has(stageKey)){
        target.stageRefs.add(stageKey);
        if(!stage.childCatalogId){target.unlinked+=1;target.unlinkedRoomRefs.add(room.id);}
      }
  }
  return {rows:[...byCatalog.values(),...byLegacy.values()].sort((a,b)=>a.name.localeCompare(b.name,'vi-VN',{numeric:true})||a.unit.localeCompare(b.unit,'vi-VN')),rateItems:eligible};
}
