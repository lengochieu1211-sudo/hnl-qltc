import type { RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem, WorkVolume } from '../types';
import { areSameUnit } from './unitUtils.ts';

/** Only known, unambiguous catalog record aliases may be normalized. Never guess an orphan ID. */
export function prepareRoomCategoryRebind(args:{
  sourceKey:string; targetKey:string; catalog:WorkVolume[]; floorId:string;
  stages:RoomSubItem[]; affected:RoomSubItem[]; opened?:RoomProgressItem|null;
  settings:Record<string,RoomQuantityFormulaSetting>; sourceVolume:number|undefined; sourceUnit:string;
}):Record<string,RoomQuantityFormulaSetting>{
  const {sourceKey,targetKey,catalog,floorId,stages,affected,opened,settings,sourceVolume,sourceUnit}=args;
  if(!sourceKey.startsWith('id:')||!targetKey.startsWith('id:')||sourceKey===targetKey)throw Error('Không xác định được hai ID hạng mục riêng biệt.');
  const canonical=sourceKey.slice(3);
  const active=catalog.filter(v=>!v.deletedAt && !(v as WorkVolume & {deleted?:boolean}).deleted);
  const eligible=active.filter(v=>(v.workCategoryId||v.id)===canonical);
  const scoped=eligible.filter(v=>v.floorId===floorId||v.floorIds?.includes(floorId));
  const rows=scoped.length?scoped:eligible.filter(v=>!v.floorId&&!v.floorIds?.length);
  if(!rows.length)throw Error('ID hạng mục nguồn không thuộc tầng hiện tại.');
  const aliases=new Set([canonical,...rows.map(v=>v.id)]);
  for(const alias of aliases){
    if(active.some(v=>(v.id===alias||v.workCategoryId===alias)&&(v.workCategoryId||v.id)!==canonical))throw Error('ID danh mục nguồn bị trùng: '+alias);
  }
  if(new Set(stages.map(s=>s.id)).size!==stages.length||stages.some(s=>!s.id))throw Error('Có công đoạn thiếu hoặc trùng ID. Chưa đổi hạng mục.');
  const next={...settings};
  const normalize=(key:string,value:RoomQuantityFormulaSetting,actual:number|undefined,unit:string)=>{
    if(!value.categoryKey.startsWith('id:')||!aliases.has(value.categoryKey.slice(3)))throw Error('Công thức '+key+' liên kết ID khác hạng mục nguồn.');
    if(value.categoryKey!==sourceKey){
      if(!Number.isFinite(actual)||value.value!==actual||!areSameUnit(value.unit,unit))throw Error('Công thức '+key+' dùng ID cũ nhưng KL/ĐVT không khớp.');
      return {...value,categoryKey:sourceKey};
    }
    return value;
  };
  const mainKeys=Object.keys(settings).filter(k=>k.startsWith('main:id:')&&aliases.has(k.slice(8)));
  if(mainKeys.length>1)throw Error('Hạng mục nguồn có nhiều khóa công thức. Chưa đổi.');
  if(mainKeys.length){
    const key=mainKeys[0]; const value=normalize(key,settings[key],sourceVolume,sourceUnit);
    const canonicalKey='main:'+sourceKey;
    if(key!==canonicalKey){
      if(!Number.isFinite(sourceVolume)||value.value!==sourceVolume||!areSameUnit(value.unit,sourceUnit))throw Error('Công thức chính dùng ID cũ nhưng KL/ĐVT không khớp.');
      delete next[key];
    }
    next[canonicalKey]=value;
  }
  for(const stage of affected){
    const old=opened?.subItems?.find(s=>s.id===stage.id);
    if(stage.inspectionStatus==='Đạt nghiệm thu'||old?.inspectionStatus==='Đạt nghiệm thu')throw Error('Công đoạn “'+stage.name+'” đã nghiệm thu đạt. Không đổi liên kết.');
    if(stage.workCategoryId&&!aliases.has(stage.workCategoryId))throw Error('Công đoạn “'+stage.name+'” có ID hạng mục không khớp danh mục nguồn.');
    if(old?.status==='Đã hoàn thành'&&(old.workVolume!==stage.workVolume||old.volumeUnit!==stage.volumeUnit||old.status!==stage.status||old.inspectionStatus!==stage.inspectionStatus))throw Error('Công đoạn “'+stage.name+'” đã hoàn thành: phải giữ nguyên KL, ĐVT và trạng thái khi đổi hạng mục.');
    const key='sub:'+stage.id;
    if(settings[key])next[key]=normalize(key,settings[key],stage.workVolume,stage.volumeUnit||sourceUnit);
  }
  return next;
}
