import { collection, doc, onSnapshot, runTransaction, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from './firebaseBase';
import type {MaterialNorm} from '../types';
import {
  cloudOrderRecord, normalizedDraftValue, type CloudOrderEntry, type DraftValue,
} from '../utils/warehouseOrderSyncCore';

import {MATERIAL_ORDER_MODE_KEY,materialOrderModeFromMarker,orderKeyAllowedInMode} from '../utils/materialOrderMode';

const PATH = 'warehouse_order_drafts';
export class WarehouseOrderRevisionConflict extends Error {
  constructor(){ super('Dòng đặt hàng đã được sửa trên thiết bị khác. Đang giữ bản nhập của máy này để đối chiếu.'); this.name='WarehouseOrderRevisionConflict'; }
}
export class WarehouseOrderModeConflict extends Error {
  constructor(){super('Dự án đã thay đổi chế độ đặt vật tư. Giữ bản nháp tại máy để đối chiếu, không tự ghi sang ID khác.');this.name='WarehouseOrderModeConflict';}
}
/** Raw persisted norm fields: never run App's fallback-ID normalization.
 * Only a complete acknowledged server snapshot authorizes an ID-mode view. */
export function subscribePersistedMaterialOrderCatalog(projectId:string,
  onRows:(rows:MaterialNorm[])=>void,onUnverified:()=>void):Unsubscribe{
  if(!projectId){onUnverified();return ()=>{};}
  return onSnapshot(collection(db,'projects',projectId,'material_norms'),{includeMetadataChanges:true},snapshot=>{
    if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){onUnverified();return;}
    const rows:MaterialNorm[]=[];
    let invalid=false;
    snapshot.forEach(item=>{
      const d=item.data();
      if(d.deleted===true||d.deletedAt!=null)return;
      if(d.id!==item.id||typeof d.materialId!=='string'||!d.materialId.trim()||
        typeof d.materialName!=='string'||!d.materialName.trim()||typeof d.unit!=='string'||!d.unit.trim()){
        invalid=true;return;
      }
      rows.push({...d,id:item.id} as MaterialNorm);
    });
    if(invalid){onUnverified();return;}
    onRows(rows);
  },()=>onUnverified());
}

export function subscribeWarehouseOrderCloud(
  projectId:string,
  onRows:(records:Record<string,CloudOrderEntry>,fromCache:boolean,hasPendingWrites:boolean)=>void,
  onError:(error:Error)=>void,
):Unsubscribe {
  if(!projectId){onRows({},true,false);return ()=>{};}
  return onSnapshot(collection(db,'projects',projectId,PATH),{includeMetadataChanges:true},snapshot=>{
    const rows:Record<string,CloudOrderEntry>={};
    let invalid = false;
    snapshot.forEach(item=>{
      const row=cloudOrderRecord(item.data(),item.id,projectId);
      if(!row || rows[row.itemKey]){ invalid=true; return; }
      // Validate the reserved control document before normalization can conceal
      // malformed formulas or a corrupted marker.
      if(item.id===MATERIAL_ORDER_MODE_KEY){
        const raw=item.data();
        if(raw.itemKey!==MATERIAL_ORDER_MODE_KEY||raw.quantity!==0||raw.kgPerUnit!==null||
          raw.quantityExpression!==''||raw.kgPerUnitExpression!==''||raw.expectedDeliveryDate!==''||
          materialOrderModeFromMarker(row)==='unknown'){invalid=true;return;}
      }
      rows[row.itemKey]=row;
    });
    // Fail closed for malformed/duplicate Cloud IDs instead of showing a partial order.
    if(invalid){onError(new Error('Cloud có bản nháp đặt hàng lỗi hoặc trùng mã dòng. Chưa ghi đè bản máy.'));return;}
    onRows(rows,snapshot.metadata.fromCache,snapshot.metadata.hasPendingWrites);
  },onError);
}
/**
 * Server-side optimistic compare-and-swap: never overwrite another editor's row.
 * Firestore transactions require network connectivity and cannot silently commit offline.
 */
export async function saveWarehouseOrderCloudRow(
  projectId:string,itemKey:string,value:DraftValue,baseRevision:number|null,
):Promise<void>{
  const actor=auth.currentUser;
  if(!actor)throw new Error('Cần đăng nhập Firebase để đồng bộ phiếu đặt hàng.');
  if(!projectId||!itemKey||itemKey.length>500||typeof baseRevision!=='number'&&baseRevision!==null)
    throw new Error('Thiếu dự án hoặc mã dòng đặt hàng.');
  const clean=normalizedDraftValue(value);
  if(!clean)throw new Error('Dữ liệu đặt hàng hoặc ngày dự kiến không hợp lệ.');
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new Error('Đang offline; thay đổi vẫn giữ trên máy.');
  const ref=doc(db,'projects',projectId,PATH,encodeURIComponent(itemKey));
  await runTransaction(db,async tx=>{
    // Re-read the current server fence in the SAME transaction. A stale
    // snapshot or queued edit cannot write a different identity after cutover.
    const markerRef=doc(db,'projects',projectId,PATH,MATERIAL_ORDER_MODE_KEY);
    const markerSnapshot=await tx.get(markerRef);
    const marker=markerSnapshot.exists()?cloudOrderRecord(markerSnapshot.data(),markerSnapshot.id,projectId):undefined;
    const mode=markerSnapshot.exists()&&!marker?'unknown':materialOrderModeFromMarker(marker??undefined);
    if(!orderKeyAllowedInMode(mode,itemKey))throw new WarehouseOrderModeConflict();
    const snapshot=await tx.get(ref);
    const revision=snapshot.exists()?Number(snapshot.data().revision):null;
    if(revision!==baseRevision)throw new WarehouseOrderRevisionConflict();
    tx.set(ref,{
      projectId,itemKey,...clean,
      revision:(revision??0)+1,
      updatedAt:Date.now(),updatedByUid:actor.uid,
    });
  },{maxAttempts:3});
}
