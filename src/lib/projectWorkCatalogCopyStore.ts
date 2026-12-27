import { collection, doc, getDocsFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser, fetchProjectUserRoleFromCloud } from './firebase';
import { readChildCatalogMembershipVersion, checkChildCatalogMembershipVersion, readProjectChildCatalog } from './projectChildCatalogStore';
import { decodeProgressWeightDocument } from './projectChildProgressWeightStore';
import { catalogCurrentUnit, validateChildCatalogEdit, type ProjectChildCatalogItem } from '../utils/projectChildCatalog';
import { isValidWeightConfig, MAX_PROGRESS_STAGES } from '../utils/projectChildProgressWeights';
import { copyWorkVolumeMetadata } from '../utils/crossProjectCatalogCopy';
import { canonicalWorkCategoryId, normalizeLinkText, validateWorkVolumeCatalog } from '../utils/linkageIntegrity';
import { areSameUnit, unitKey } from '../utils/unitUtils';
import { validRateExpression, rateExpressionFields, rateAmountValid } from '../utils/childRateExpression';
import type { WorkVolume } from '../types';

const normalizedName=(name:string)=>normalizeLinkText(name).normalize('NFC');
const identity=(row:WorkVolume)=>JSON.stringify([normalizedName(row.title),unitKey(row.unit)]);
const active=(row:WorkVolume)=>!row.deletedAt && (row as WorkVolume & {deleted?:boolean}).deleted!==true;
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const guard=(uid:string)=>{if(!uid||getCurrentRealFirebaseUser()?.uid!==uid||typeof navigator!=='undefined'&&!navigator.onLine)throw Error('Cần kết nối mạng và phiên hợp lệ.');};
const path=(project:string,collectionName:string,id:string)=>doc(db,'projects',project,collectionName,id);
const rowFrom=(id:string,data:object)=>({...data,id} as WorkVolume);

/** Copy one new parent and its registered active children as a single server transaction.
 * No source entity IDs, quantities, room data, payment history or source audit fields are written.
 * Deterministic new parent ID prevents two imports of the same identity from creating duplicates. */
export async function copyProjectWorkCatalog(sourceProject:string,targetProject:string,selected:WorkVolume,uid:string,copyRates:boolean):Promise<'copied'|'duplicate'>{
 guard(uid);
 if(!sourceProject||!targetProject||sourceProject===targetProject||[sourceProject,targetProject,selected.id].some(id=>!id||id.includes('/')))throw Error('Công trình hoặc hạng mục không hợp lệ.');
 const user=getCurrentRealFirebaseUser()!;
 const roles=await Promise.all([sourceProject,targetProject].map(project=>fetchProjectUserRoleFromCloud(project,user)));
 if(roles.some(role=>role.verification!=='verified'||!role.allowed||role.role!=='ADMIN'))throw Error('Cần quyền ADMIN đã xác minh ở công trình nguồn và nhận.');
 guard(uid);
 const sourceParent=canonicalWorkCategoryId(selected);
 if(!sourceParent||sourceParent.includes('/'))throw Error('Mã hạng mục nguồn không hợp lệ.');
 const sourceMembership=await readChildCatalogMembershipVersion(sourceProject,uid,sourceParent);
 const sourceChildren=(await readProjectChildCatalog(sourceProject,uid,sourceParent)).filter(row=>!row.archived);
 if(sourceChildren.length>MAX_PROGRESS_STAGES)throw Error('Danh mục nguồn có quá 8 hạng mục con; chưa sao chép.');
 const targetRowsSnapshot=await getDocsFromServer(collection(db,'projects',targetProject,'work_volumes'));
 if(targetRowsSnapshot.metadata.fromCache||targetRowsSnapshot.metadata.hasPendingWrites)throw Error('Danh mục nhận chưa được máy chủ xác nhận.');
 const targetRows=targetRowsSnapshot.docs.map(row=>rowFrom(row.id,row.data()));
 if(targetRows.some(row=>active(row)&&identity(row)===identity(selected)))return 'duplicate';
 // New identity is scoped to target by the collection path, never copied from source.
 const parentId='work-template-'+await digest(identity(selected));
 const now=Date.now();
 const nextParent=copyWorkVolumeMetadata(selected,parentId,now);
 const issues=validateWorkVolumeCatalog([...targetRows.filter(active),nextParent]);
 if(issues.length)throw Error(issues[0].message);
 const prepared=await Promise.all(sourceChildren.map(async row=>{
  const name=row.name.trim(),unit=catalogCurrentUnit(row);
  const child:ProjectChildCatalogItem={id:'child-'+await digest(JSON.stringify([parentId,normalizedName(name),unitKey(unit)])),parentId,name,originName:name,unit,archived:false,revision:1};
  const clean=(value:string)=>value.trim().normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
  const claim=await digest(JSON.stringify([parentId,clean(name),clean(unit)]));
  return {source:row,child,claim};
 }));
 for(const item of prepared)validateChildCatalogEdit(undefined,item.child,prepared.map(x=>x.child));
 if(new Set(prepared.map(x=>x.child.id)).size!==prepared.length||new Set(prepared.map(x=>x.claim)).size!==prepared.length)throw Error('Danh mục nguồn trùng tên và ĐVT.');
 const targetParentRef=path(targetProject,'work_volumes',parentId);
 const targetWeightRef=path(targetProject,'work_child_progress_weights',parentId);
 const targetMoneyRef=path(targetProject,'work_volume_financials',parentId);
 return runTransaction(db,async tx=>{
  guard(uid);
  await checkChildCatalogMembershipVersion(tx,sourceProject,sourceParent,sourceMembership);
  const targetMembership=await checkChildCatalogMembershipVersion(tx,targetProject,parentId,0);
  const [sourceSnap,sourceWeight,targetSnap,targetWeight,targetMoney]=await Promise.all([
   tx.get(path(sourceProject,'work_volumes',selected.id)),tx.get(path(sourceProject,'work_child_progress_weights',sourceParent)),
   tx.get(targetParentRef),tx.get(targetWeightRef),tx.get(targetMoneyRef)]);
  if(targetSnap.exists()){
   const row=rowFrom(targetSnap.id,targetSnap.data()!);
   if(active(row)&&identity(row)===identity(selected))return 'duplicate';
   throw Error('Mã hạng mục nhận đã được sử dụng; không ghi đè.');
  }
  if(targetWeight.exists()||targetMoney.exists())throw Error('Hạng mục nhận có dữ liệu cũ; không ghi đè.');
  if(!sourceSnap.exists())throw Error('Hạng mục nguồn đã bị xóa.');
  const fresh=rowFrom(sourceSnap.id,sourceSnap.data()!);
  if(!active(fresh)||identity(fresh)!==identity(selected)||canonicalWorkCategoryId(fresh)!==sourceParent)throw Error('Hạng mục nguồn vừa thay đổi. Hãy chọn lại.');
  const reads=await Promise.all(prepared.map(async item=>{
   const sourceRef=path(sourceProject,'work_child_catalog',item.source.id),childRef=path(targetProject,'work_child_catalog',item.child.id),claimRef=path(targetProject,'work_child_catalog_registry',item.claim),priceRef=path(targetProject,'work_child_catalog_rates',item.child.id);
   const [source,child,claim,existingPrice,price]=await Promise.all([tx.get(sourceRef),tx.get(childRef),tx.get(claimRef),tx.get(priceRef),copyRates?tx.get(path(sourceProject,'work_child_catalog_rates',item.source.id)):Promise.resolve(undefined)]);
   const data=source.data();
   if(!source.exists()||data?.archived||data?.parentId!==sourceParent||data?.revision!==item.source.revision||data?.name!==item.source.name||data?.unit!==item.source.unit||data?.displayUnit!==item.source.displayUnit)throw Error('Danh mục nguồn vừa thay đổi. Hãy chọn lại.');
   if(child.exists()||claim.exists()||existingPrice.exists())throw Error('Danh mục nhận đã có dữ liệu; không ghi đè.');
   const rate=price?.data();
   if(rate&&(!areSameUnit(item.source.unit,item.child.unit)||rate.parentId!==sourceParent||!areSameUnit(rate.unit,item.source.unit)||!validRateExpression(rate.amount,rate.expression,rate.expressionPreset)))throw Error('Đơn giá nguồn không khớp ĐVT hiện hành hoặc công thức không hợp lệ. Bỏ tích Lấy đơn giá hoặc đối chiếu trước.');
   return {...item,childRef,claimRef,priceRef,rate};
  }));
  const sourceMoney=copyRates?await tx.get(path(sourceProject,'work_volume_financials',selected.id)):undefined;
  const money=sourceMoney?.data();
  if(money&&(!rateAmountValid(money.unitPrice)||money.unitPrice===null||money.deleted===true))throw Error('Đơn giá hạng mục chính nguồn không hợp lệ.');
  const config=sourceWeight.exists()?decodeProgressWeightDocument(sourceParent,sourceWeight.data()!):undefined;
  if(config&&!isValidWeightConfig(config,sourceParent,sourceChildren))throw Error('Tỷ trọng nguồn chưa đủ 100% hoặc không khớp danh mục. Hãy đối chiếu trước.');
  guard(uid);
  const parent=copyWorkVolumeMetadata(fresh,parentId,now);
  const {unitPrice:_ignored,...business}=parent;
  tx.set(targetParentRef,{...business,deleted:false,deletedAt:null,updatedByUid:uid});
  if(copyRates&&money)tx.set(targetMoneyRef,{id:parentId,unitPrice:money.unitPrice,deleted:false,updatedAt:parent.updatedAt,updatedByUid:uid});
  if(reads.length)tx.set(targetMembership,{parentId,version:1,updatedAt:serverTimestamp(),updatedByUid:uid});
  for(const row of reads){
   const {id,...child}=row.child;
   tx.set(row.claimRef,{childId:id,parentId});
   tx.set(row.childRef,{...child,claim:row.claim,originClaim:row.claim,updatedAt:serverTimestamp(),updatedByUid:uid});
   if(copyRates&&row.rate&&row.rate.amount!==null)tx.set(row.priceRef,{parentId,unit:child.unit,amount:row.rate.amount,...rateExpressionFields(row.rate),revision:1,updatedAt:serverTimestamp(),updatedByUid:uid});
  }
  if(config){
   const ordered=[...reads].sort((a,b)=>a.child.id.localeCompare(b.child.id));
   tx.set(targetWeightRef,{parentId,revision:1,membershipVersion:1,childIds:ordered.map(row=>row.child.id),basisPoints:ordered.map(row=>config.basisPoints[row.source.id]),updatedAt:serverTimestamp(),updatedByUid:uid});
  }
  return 'copied';
 });
}
