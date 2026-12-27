import {collection,getDocsFromServer,doc,runTransaction,query,limit} from 'firebase/firestore';
import {db,getCurrentRealFirebaseUser,fetchProjectUserRoleFromCloud} from './firebase';
import {readPaymentBackup,restoreMissingPaymentBackup,validatePaymentBackup,type PaymentBackupCell} from './teamPaymentDraftStore';
import {cloudOrderRecord,loadPendingOrderChanges,type CloudOrderEntry} from '../utils/warehouseOrderSyncCore';
import {equipmentCatalogId,saveEquipmentCatalogBatch,type EquipmentCatalogRecord} from './equipmentCatalog';
import {planEquipmentRestore} from '../utils/equipmentRestorePreflight';

export const AUX_BACKUP_KEY='projectAuxiliaryBackup';
export type AuxiliaryBackup={projectId:string;payment:PaymentBackupCell[];orders:CloudOrderEntry[];equipment:EquipmentCatalogRecord[]};
async function assertAdmin(projectId:string,uid:string){
  const actor=getCurrentRealFirebaseUser();
  if(!actor||actor.uid!==uid)throw Error('Phiên đăng nhập đã đổi.');
  const role=await fetchProjectUserRoleFromCloud(projectId,actor);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN')throw Error('Cần ADMIN đúng dự án.');
}
/** Non-destructive cross-project preflight. Only check existence, not contents. */
export async function readAuxiliaryPresence(projectId:string,uid:string):Promise<string[]>{
  await assertAdmin(projectId,uid);
  const sections=[['team_payment_cells','Thanh toán'],['warehouse_order_drafts','Đặt hàng'],['equipment_catalog','Thiết bị']] as const;
  const rows=await Promise.all(sections.map(([name])=>getDocsFromServer(query(collection(db,'projects',projectId,name),limit(1)))));
  await assertAdmin(projectId,uid);
  if(rows.some(row=>row.metadata.hasPendingWrites)||Object.keys(loadPendingOrderChanges(projectId,uid)).length)throw Error('Dữ liệu bổ sung chưa đồng bộ. Đồng bộ trước khi hợp nhất.');
  return sections.filter((_,i)=>!rows[i].empty).map(([,label])=>label);
}
function checkedEquipment(raw:unknown,projectId:string):EquipmentCatalogRecord[]{
  if(!Array.isArray(raw))throw Error('Danh mục thiết bị trong JSON không hợp lệ.');
  const seen=new Set<string>();
  return raw.map(r=>{
    if(!r||r.projectId!==projectId||typeof r.name!=='string'||r.id!==equipmentCatalogId(r.name)||seen.has(r.id)
      ||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.unit!=='string'||!r.unit
      ||['category','brand','model','specifications','notes'].some(k=>typeof r[k]!=='string')
      ||(r.displayName!==undefined&&(typeof r.displayName!=='string'||!r.displayName.trim()))
      ||(r.kgPerUnit!=null&&(typeof r.kgPerUnit!=='number'||!Number.isFinite(r.kgPerUnit)||r.kgPerUnit<=0||r.kgPerUnit>1e12))
      ||(r.order!==undefined&&(!Number.isSafeInteger(r.order)||r.order<1)))throw Error('Bản sao chứa thiết bị không hợp lệ hoặc trùng ID.');
    seen.add(r.id);return r as EquipmentCatalogRecord;
  });
}
function checkedOrders(raw:unknown,projectId:string):CloudOrderEntry[]{
  if(!Array.isArray(raw))throw Error('Bản nháp đặt hàng trong JSON không hợp lệ.');
  const seen=new Set<string>();
  return raw.map(r=>{
    const row=r&&cloudOrderRecord(r,encodeURIComponent(r.itemKey),projectId);
    if(!row||seen.has(row.itemKey)||row.quantityExpression!==r.quantityExpression||row.kgPerUnitExpression!==r.kgPerUnitExpression)throw Error('Bản nháp đặt hàng không hợp lệ hoặc trùng ID.');
    seen.add(row.itemKey);return row;
  });
}
export function readAuxiliaryBackup(raw:any,projectId:string):AuxiliaryBackup|undefined{
  if(raw?.[AUX_BACKUP_KEY]===undefined)return undefined;
  const section=raw[AUX_BACKUP_KEY];
  if(!section||section.schemaVersion!==1||!Array.isArray(section.projects)||new Set(section.projects.map((p:any)=>p?.projectId)).size!==section.projects.length)throw Error('Phiên bản sao lưu dữ liệu bổ sung không hợp lệ.');
  const record=section.projects.find((p:any)=>p?.projectId===projectId);
  if(!record)return undefined;
  return {projectId,payment:validatePaymentBackup(record.payment),orders:checkedOrders(record.orders,projectId),equipment:checkedEquipment(record.equipment,projectId)};
}
export async function exportAuxiliaryBackup(projectId:string,uid:string):Promise<AuxiliaryBackup>{
  await assertAdmin(projectId,uid);
  if(Object.keys(loadPendingOrderChanges(projectId,uid)).length)throw Error('Bản nháp đặt hàng còn dữ liệu chưa đồng bộ trên máy. Đồng bộ trước khi sao lưu.');
  const [payment,orders,equipment]=await Promise.all([
    readPaymentBackup(projectId,uid),
    getDocsFromServer(collection(db,'projects',projectId,'warehouse_order_drafts')),
    getDocsFromServer(collection(db,'projects',projectId,'equipment_catalog')),
  ]);
  if(orders.metadata.fromCache||equipment.metadata.fromCache||orders.metadata.hasPendingWrites||equipment.metadata.hasPendingWrites)throw Error('Dữ liệu kho chưa đồng bộ.');
  await assertAdmin(projectId,uid);
  return {projectId,payment,orders:checkedOrders(orders.docs.map(row=>{
    const rec=cloudOrderRecord(row.data(),row.id,projectId);if(!rec)throw Error('ID dòng đặt hàng không hợp lệ.');return rec;
  }),projectId),equipment:checkedEquipment(equipment.docs.map(row=>({...row.data(),id:row.id})),projectId)};
}
/** Read-only preflight before restoring any selected project's primary data.
 * Re-run just before auxiliary writes to catch changes since the review. */
export async function prepareAuxiliaryRestore(backup:AuxiliaryBackup,projectId:string,uid:string,rootExists:boolean,incomingInventory:unknown=[]){
 if(backup.projectId!==projectId||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên hoặc ID dự án đã đổi.');
 if(rootExists)await assertAdmin(projectId,uid);
 if(backup.orders.length&&Object.keys(loadPendingOrderChanges(projectId,uid)).length)throw Error('Bản nháp đặt hàng còn thay đổi chưa đồng bộ. Đồng bộ trước khi phục hồi.');
 const read=async(name:string)=>{
  if(!rootExists)return [];
  const q=await getDocsFromServer(collection(db,'projects',projectId,name));
  if(q.metadata.fromCache||q.metadata.hasPendingWrites)throw Error('Dữ liệu '+name+' chưa được máy chủ xác nhận.');
  return q.docs.map(row=>({...row.data(),id:row.id}));
 };
 const [equipment,ledger,balances,orders]=await Promise.all([
  backup.equipment.length?read('equipment_catalog'):Promise.resolve([]),
  backup.equipment.length?read('inventory'):Promise.resolve([]),
  backup.equipment.length?read('inventory_balances'):Promise.resolve([]),
  backup.orders.length?read('warehouse_order_drafts'):Promise.resolve([]),
 ]);
 const plan=planEquipmentRestore(backup.equipment,equipment as EquipmentCatalogRecord[],
  [...ledger,...(Array.isArray(incomingInventory)?incomingInventory:[])],balances);
 const orderIds=new Set(orders.map(row=>row.id));
 const missingOrders=backup.orders.filter(row=>!orderIds.has(encodeURIComponent(row.itemKey)));
 if(rootExists)await assertAdmin(projectId,uid);
 if(getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đăng nhập đã đổi.');
 // Include exact IDs/ranks in the review signature, not just totals.
 return {plan,review:{equipmentAdd:plan.missing.map(row=>({id:row.id,name:row.displayName||row.name,unit:row.unit,order:row.restoreOrder})),
  equipmentProtected:plan.protectedCount,equipmentArchived:plan.skippedArchived,
  orderAdd:missingOrders.map(row=>row.itemKey).sort(),orderProtected:backup.orders.length-missingOrders.length}};
}
export async function restoreAuxiliaryBackup(backup:AuxiliaryBackup,projectId:string,uid:string){
  if(backup.projectId!==projectId)throw Error('Không phục hồi dữ liệu thanh toán/đặt hàng sang dự án khác.');
  await assertAdmin(projectId,uid);
  const preflight=await prepareAuxiliaryRestore(backup,projectId,uid,true);
  const payment=await restoreMissingPaymentBackup(projectId,uid,backup.payment);
  let orders=0;
  for(let offset=0;offset<backup.orders.length;offset+=100){
    await assertAdmin(projectId,uid);
    const page=backup.orders.slice(offset,offset+100);
    orders+=await runTransaction(db,async tx=>{
      if(getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đăng nhập đã đổi.');
      const refs=page.map(r=>doc(db,'projects',projectId,'warehouse_order_drafts',encodeURIComponent(r.itemKey)));
      const current=await Promise.all(refs.map(ref=>tx.get(ref)));
      let count=0;
      page.forEach((r,i)=>{if(current[i].exists())return;tx.set(refs[i],{...r,revision:1,updatedAt:Date.now(),updatedByUid:uid});count++;});
      return count;
    });
  }
  const {missing:plan,skippedArchived}=preflight.plan;
  for(let i=0;i<plan.length;i+=50){
    await assertAdmin(projectId,uid);
    await saveEquipmentCatalogBatch(projectId,plan.slice(i,i+50).map(({revision:_revision,order:_order,...r})=>r));
  }

  return {payment,orders,equipment:plan.length,skippedArchived};
}
