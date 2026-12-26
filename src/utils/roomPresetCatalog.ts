import type {RoomSubItem} from '../types';
import {createProjectChildIdentityResolver} from './projectChildDisplay';
import {linkStageToCatalog,type ProjectChildCatalogItem} from './projectChildCatalog';
import {normalizeUnit,unitKey} from './unitUtils';
import {isInheritedChildUnit,type CurrentProjectChildRow} from './projectChildCatalogInventory';
const nameKey=(s:string)=>s.trim().normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
export const isNewRoomPreset=(stage:RoomSubItem,stored:readonly RoomSubItem[])=>/^sub-(?:preset|init)-/.test(stage.id)&&!stored.some(x=>x.id===stage.id)&&!stage.childCatalogId;
/** Recover only a stored default preset with an explicitly approved, unique
 * historical alias. No mutation of its raw unit/name/quantity or payment key. */
export function resolveStoredPresetCatalogLink(stage:RoomSubItem,parentId:string,rows:readonly ProjectChildCatalogItem[],parentUnit?:string){
 if(stage.childCatalogId||!/^sub-(?:preset|init)-/.test(stage.id)||stage.workCategoryId!==parentId)return undefined;
 const physical=isInheritedChildUnit(stage.volumeUnit)?normalizeUnit(parentUnit||''):normalizeUnit(stage.volumeUnit);
 if(!physical)return undefined;
 const resolved=createProjectChildIdentityResolver(rows)({...stage,volumeUnit:physical},parentId);
 if(!resolved.catalogId)return undefined;
 const item=rows.find(row=>row.id===resolved.catalogId&&row.parentId===parentId&&!row.archived&&row.legacyDisplayApproved===true);
 if(!item)return undefined;
 return linkStageToCatalog(stage,parentId,item,true,parentUnit);
}
export function roomPresetChoices(rows:readonly CurrentProjectChildRow[], defaults:readonly string[],unit:string){
 if(rows.some(x=>x.issue))throw Error('Danh mục con có mục cần đối chiếu. Kiểm tra trong Khối lượng trước khi thêm vào phòng.');
 if(rows.length)return rows.map(row=>({name:row.catalog?.originName||row.name,unit:row.unit,childCatalogId:row.catalog?.id}));
 if(!normalizeUnit(unit))throw Error('Chưa xác định được ĐVT hạng mục chính.');
 return defaults.map(name=>({name,unit:normalizeUnit(unit),childCatalogId:undefined}));
}
export function planRoomPresetCatalogRegistration(parentId:string,stages:readonly RoomSubItem[],catalog:readonly ProjectChildCatalogItem[],unit:string,newId:()=>string,legacyRows:readonly CurrentProjectChildRow[]=[]){
 const available=catalog.filter(x=>x.parentId===parentId&&!x.archived);
 const additions:ProjectChildCatalogItem[]=[];
 const linked=stages.map(stage=>{
   if(stage.childCatalogId)return stage;
   const sourceUnit=isInheritedChildUnit(stage.volumeUnit)?normalizeUnit(unit):normalizeUnit(stage.volumeUnit);
   if(!sourceUnit||!stage.name.trim())throw Error('Hạng mục con chưa có tên hoặc ĐVT.');
   const matches=[...available,...additions].filter(x=>nameKey(x.originName)===nameKey(stage.name)&&unitKey(x.unit)===unitKey(sourceUnit));
   if(matches.length>1)throw Error('Tên hạng mục con trùng; kiểm tra danh mục.');
   let item=matches[0];
   if(!item){
     const legacy=legacyRows.some(x=>!x.catalog&&!x.issue&&nameKey(x.name)===nameKey(stage.name)&&unitKey(x.unit)===unitKey(sourceUnit));
     const partialSeed=available.every(x=>stages.some(s=>nameKey(x.originName)===nameKey(s.name)&&unitKey(x.unit)===unitKey(isInheritedChildUnit(s.volumeUnit)?unit:s.volumeUnit)));
     if(available.length&&!legacy&&!partialSeed)throw Error('Danh mục hạng mục con đã thay đổi. Chọn lại từ danh mục trước khi lưu.');
     item={id:newId(),parentId,name:stage.name.trim(),originName:stage.name.trim(),unit:sourceUnit,archived:false,revision:1,legacyDisplayApproved:true};
     additions.push(item);
   }
   // This helper handles only new room rows, never an existing payment row.
   return linkStageToCatalog({...stage,volumeUnit:sourceUnit},parentId,item,true);
 });
 return {additions,linked};
}


/** Existing PROD room saving is optimistic. No catalog side effect before exact
 * server acknowledgement. A failed registration does not replay a saved room. */
export async function persistCatalogAfterRoomAcknowledgement<T>(
  options:{saveRoom:()=>Promise<void>|void;readConfirmedRoom:()=>Promise<boolean>;register:()=>Promise<T>;stillScoped:()=>boolean},
  retry:{attempts:number;wait:()=>Promise<void>}={attempts:12,wait:()=>new Promise(resolve=>setTimeout(resolve,1000))}
):Promise<{acknowledged:boolean;registered:boolean;result?:T;error?:unknown}>{
  await options.saveRoom();
  for(let attempt=0;attempt<retry.attempts;attempt++){
    if(!options.stillScoped())return {acknowledged:false,registered:false};
    let confirmed=false;
    try{confirmed=await options.readConfirmedRoom();}catch{/* wait for authoritative sync, never infer success */}
    if(confirmed&&options.stillScoped()){
      try{const result=await options.register();return {acknowledged:true,registered:true,result};}
      catch(error){return {acknowledged:true,registered:false,error};}
    }
    if(attempt+1<retry.attempts)await retry.wait();
  }
  return {acknowledged:false,registered:false};
}
