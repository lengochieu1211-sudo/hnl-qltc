import { collection, doc, getDocsFromServer, onSnapshot, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from './firebase';
import { validateChildCatalogEdit, type ProjectChildCatalogItem, type ProjectChildCatalogRate } from '../utils/projectChildCatalog';
import { normalizeUnit } from '../utils/unitUtils';
const CAT='work_child_catalog', RATE='work_child_catalog_rates', REG='work_child_catalog_registry';
function uidGuard(projectId:string, uid:string) {
  if (!projectId || projectId.includes('/') || !uid || getCurrentRealFirebaseUser()?.uid!==uid)
    throw Error('Phiên hoặc dự án đã thay đổi. Hãy mở lại danh mục.');
}
async function digest(input:string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))),
    v=>v.toString(16).padStart(2,'0')).join('');
}
const catalogMetadata=(id:string,value:Record<string,unknown>):ProjectChildCatalogItem=>{
 const {parentId,name,originName,unit,archived,revision,legacyDisplayApproved}=value;
 return {id,parentId,name,originName,unit,archived,revision,
   ...(typeof legacyDisplayApproved==='boolean'?{legacyDisplayApproved}:{})} as ProjectChildCatalogItem;
};
const cleanKey=(value:string)=>value.trim().normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
const claimKey=(item:ProjectChildCatalogItem)=>digest(JSON.stringify([item.parentId,cleanKey(item.name),cleanKey(normalizeUnit(item.unit)||item.unit)]));
export async function readProjectChildCatalog(projectId:string,uid:string,parentId:string) {
  uidGuard(projectId,uid);
  const rows=await getDocsFromServer(query(collection(db,'projects',projectId,CAT),where('parentId','==',parentId)));
  uidGuard(projectId,uid);
  return rows.docs.map(row=>catalogMetadata(row.id,row.data()));
}
export async function readProjectChildCatalogRates(projectId:string,uid:string,parentId:string) {
  uidGuard(projectId,uid);
  const rows=await getDocsFromServer(query(collection(db,'projects',projectId,RATE),where('parentId','==',parentId)));
  uidGuard(projectId,uid);
  return rows.docs.map(row=>{
    const {parentId,unit,amount,revision}=row.data();
    return {childId:row.id,parentId,unit,amount,revision} as ProjectChildCatalogRate;
  });
}
/** Call from scoped project admin. Same-name claim and metadata move atomically. */
export async function writeProjectChildCatalog(projectId:string,uid:string,next:ProjectChildCatalogItem,expected?:ProjectChildCatalogItem) {
  uidGuard(projectId,uid);
  validateChildCatalogEdit(expected,next,[]);
  if(expected&&expected.unit!==next.unit)throw Error('Không đổi ĐVT đã lưu.');
  if(expected?.archived)throw Error('Mục đã lưu trữ; hãy tạo mục mới.');
  const after=await claimKey(next);
  const before=expected?await claimKey(expected):undefined;
  uidGuard(projectId,uid);
  const child=doc(db,'projects',projectId,CAT,next.id);
  const newClaim=doc(db,'projects',projectId,REG,after);
  const oldClaim=before&&before!==after?doc(db,'projects',projectId,REG,before):undefined;
  await runTransaction(db,async tx=>{
    uidGuard(projectId,uid);
    const current=await tx.get(child), claimed=await tx.get(newClaim);
    const old=oldClaim?await tx.get(oldClaim):undefined;
    if(current.exists()!==!!expected || current.data()?.revision!==expected?.revision
      || (expected && (current.data()?.parentId!==expected.parentId || current.data()?.name!==expected.name || current.data()?.unit!==expected.unit)))
      throw Error('Danh mục vừa được cập nhật. Hãy mở lại.');
    if(!next.archived && claimed.exists() && claimed.data().childId!==next.id)
      throw Error('Tên và ĐVT này đã có trong cùng hạng mục chính.');
    if(old?.data()?.childId===next.id && oldClaim) tx.delete(oldClaim);
    if(next.archived) {
      if(claimed.data()?.childId===next.id) tx.delete(newClaim);
    } else {
      tx.set(newClaim,{childId:next.id,parentId:next.parentId});
    }
    tx.set(child,{parentId:next.parentId,name:next.name.trim(),originName:next.originName.trim(),unit:next.unit.trim(),archived:next.archived,
      ...(next.legacyDisplayApproved!==undefined?{legacyDisplayApproved:next.legacyDisplayApproved}:{}),
      revision:next.revision,claim:after,updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}
export async function writeProjectChildCatalogRate(projectId:string,uid:string,item:ProjectChildCatalogItem,
 amount:number|null,expectedRevision:number) {
  return writeProjectChildCatalogRateBatch(projectId,uid,[{item,amount,expectedRevision}]);
}
export async function writeProjectChildCatalogRateBatch(projectId:string,uid:string,edits:readonly
  {item:ProjectChildCatalogItem;amount:number|null;expectedRevision:number}[]) {
  uidGuard(projectId,uid);
  if(edits.length<1||edits.length>8||new Set(edits.map(x=>x.item.id)).size!==edits.length)
    throw Error('Mỗi lượt lưu từ 1 đến 8 mục giá không trùng.');
  if(edits.some(x=>x.amount!==null&&(!Number.isSafeInteger(x.amount)||x.amount<0||x.amount>1_000_000_000_000)))
    throw Error('Đơn giá không hợp lệ.');
  await runTransaction(db,async tx=>{
    uidGuard(projectId,uid);
    const planned=[];
    for(const {item,amount,expectedRevision} of edits){
      const child=doc(db,'projects',projectId,CAT,item.id),rate=doc(db,'projects',projectId,RATE,item.id);
      const catalog=(await tx.get(child)).data(), previous=(await tx.get(rate)).data();
      if(!catalog||catalog.parentId!==item.parentId||catalog.unit!==item.unit||catalog.archived||catalog.revision!==item.revision
       || (previous?.revision??0)!==expectedRevision) throw Error('Danh mục hoặc giá vừa đổi. Chưa lưu dòng nào; hãy tải lại.');
      planned.push({rate,parentId:item.parentId,unit:item.unit,amount,revision:expectedRevision+1});
    }
    for(const {rate,...record} of planned)tx.set(rate,{...record,updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}

export async function readProjectChildCatalogList(projectId:string,uid:string) {
  uidGuard(projectId,uid);
  const items=await getDocsFromServer(collection(db,'projects',projectId,CAT));
  uidGuard(projectId,uid);
  return items.docs.map(row=>catalogMetadata(row.id,row.data()));
}

// Public project-member metadata only; never fetch rates or emit unconfirmed writes.
export function observeProjectChildDisplay(projectId:string,uid:string,onValue:(items:ProjectChildCatalogItem[])=>void,onError:()=>void){
 uidGuard(projectId,uid);
 return onSnapshot(collection(db,'projects',projectId,CAT),{includeMetadataChanges:true},snap=>{
  if(getCurrentRealFirebaseUser()?.uid!==uid||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
  onValue(snap.docs.map(row=>catalogMetadata(row.id,row.data())));
 },onError);
}

export async function readChildCatalogBackup(projectId:string,uid:string) {
  uidGuard(projectId,uid);
  const [items,rates]=await Promise.all([
    getDocsFromServer(collection(db,'projects',projectId,CAT)),
    getDocsFromServer(collection(db,'projects',projectId,RATE)),
  ]);
  uidGuard(projectId,uid);
  return {
    projectId,
    items:items.docs.map(row=>catalogMetadata(row.id,row.data())),
    rates:rates.docs.map(row=>{
      const {parentId,unit,amount,revision}=row.data();
      return {childId:row.id,parentId,unit,amount,revision};
    }),
  };
}
