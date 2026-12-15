import type {RoomProgressItem,RoomQuantityFormulaSetting} from '../types';

/** Fresh room identities require fresh child IDs and remapped formula keys.
 * A destination fence is server-local, not transferable template data. */
export function cloneRoomQuantityLinks(room:RoomProgressItem,newChildId:()=>string){
  const mapping=new Map<string,string>();
  const used=new Set<string>();
  const oldIds=new Set((room.subItems||[]).map(item=>item.id));
  if(oldIds.size!==(room.subItems||[]).length)throw Error('Hạng mục con có ID trùng; chưa nhân bản.');
  const subItems=room.subItems?.map(item=>{
    if(!item.id)throw Error('Hạng mục con thiếu ID; chưa nhân bản.');
    const id=newChildId();
    if(!id||oldIds.has(id)||used.has(id))throw Error('ID hạng mục con mới không hợp lệ.');
    mapping.set(item.id,id);used.add(id);
    return {...item,id};
  });
  let quantityFormulaSettings:Record<string,RoomQuantityFormulaSetting>|undefined;
  if(room.quantityFormulaSettings){
    const entries=Object.entries(room.quantityFormulaSettings).map(([key,setting])=>{
      if(key.startsWith('sub:')){
        const id=mapping.get(key.slice(4));
        if(!id)throw Error('Công thức con không còn hạng mục tương ứng; chưa nhân bản.');
        return ['sub:'+id,{...setting}] as const;
      }
      if(!key.startsWith('main:'))throw Error('Khóa công thức không được hỗ trợ; chưa nhân bản.');
      return [key,{...setting}] as const;
    });
    quantityFormulaSettings=Object.fromEntries(entries);
  }
  return {subItems,quantityFormulaSettings};
}
