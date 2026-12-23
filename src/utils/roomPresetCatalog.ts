import type {RoomSubItem} from '../types';
import {linkStageToCatalog,type ProjectChildCatalogItem} from './projectChildCatalog';
import {normalizeUnit,unitKey} from './unitUtils';
import {isInheritedChildUnit,type CurrentProjectChildRow} from './projectChildCatalogInventory';
const nameKey=(s:string)=>s.trim().normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
export const isNewRoomPreset=(stage:RoomSubItem,stored:readonly RoomSubItem[])=>/^sub-(?:preset|init)-/.test(stage.id)&&!stored.some(x=>x.id===stage.id)&&!stage.childCatalogId;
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
