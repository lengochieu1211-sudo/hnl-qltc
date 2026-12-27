import { collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction, serverTimestamp, where, type Transaction, type DocumentSnapshot } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser, onAuthUserChanged } from './firebase';
import {validRateExpression,rateExpressionFields,sameRateValue,type RateExpression} from '../utils/childRateExpression';
import { validateChildCatalogEdit, type ProjectChildCatalogItem, type ProjectChildCatalogRate } from '../utils/projectChildCatalog';
import { normalizeUnit } from '../utils/unitUtils';
import {isValidWeightConfig,MAX_PROGRESS_STAGES,type ParentProgressWeightConfig} from '../utils/projectChildProgressWeights';
import {quickWeightCatalogIdentity} from '../utils/quickChildProgressWeights';
import {getCachedVerifiedProjectRole,getRememberedVerifiedAuthIdentity} from '../utils/offlineAccess';
import {getAsyncItem,removeAsyncItem,setAsyncItem} from '../utils/asyncStorage';
import {childDisplaySnapshotKey,makeChildDisplaySnapshot,resolveOfflineChildDisplay,type ChildDisplayIdentity} from '../utils/projectChildDisplaySnapshot';
import {prepareTeamRateEdits,checkPreparedTeamRateEdits,writePreparedTeamRateEdits,type TeamRateEdit} from './projectTeamRateStore';
const CAT='work_child_catalog', RATE='work_child_catalog_rates', REG='work_child_catalog_registry';
// Parent-scoped serialization point for catalog metadata and progress-weight
// saves. A missing legacy document is version 0; never reset or remove it.
export const childCatalogMembershipRef=(projectId:string,parentId:string)=>doc(db,'projects',projectId,'work_child_catalog_membership',parentId);
export function childCatalogMembershipVersion(snapshot:DocumentSnapshot,parentId:string):number {
  if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)throw Error('Danh mục chưa được máy chủ xác nhận.');
  if(!snapshot.exists())return 0;
  const d=snapshot.data();
  if(d.parentId!==parentId||!Number.isSafeInteger(d.version)||d.version<1||d.version>=Number.MAX_SAFE_INTEGER)throw Error('Phiên bản danh mục không hợp lệ.');
  return d.version;
}
export async function readChildCatalogMembershipVersion(projectId:string,uid:string,parentId:string){
  uidGuard(projectId,uid);
  const version=childCatalogMembershipVersion(await getDocFromServer(childCatalogMembershipRef(projectId,parentId)),parentId);
  uidGuard(projectId,uid);
  return version;
}
export async function checkChildCatalogMembershipVersion(tx:Transaction,projectId:string,parentId:string,expected:number){
  const ref=childCatalogMembershipRef(projectId,parentId);
  if(childCatalogMembershipVersion(await tx.get(ref),parentId)!==expected)throw Error('Danh mục vừa thay đổi. Chưa lưu dữ liệu; hãy tải lại.');
  return ref;
}
function bumpMembership(tx:Transaction,ref:ReturnType<typeof childCatalogMembershipRef>,version:number,uid:string){
  tx.set(ref,{parentId:ref.id,version:version+1,updatedAt:serverTimestamp(),updatedByUid:uid});
}
function uidGuard(projectId:string, uid:string) {
  if (!projectId || projectId.includes('/') || !uid || getCurrentRealFirebaseUser()?.uid!==uid)
    throw Error('Phiên hoặc dự án đã thay đổi. Hãy mở lại danh mục.');
}
async function digest(input:string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))),
    v=>v.toString(16).padStart(2,'0')).join('');
}
const catalogMetadata=(id:string,value:Record<string,unknown>):ProjectChildCatalogItem=>{
 const {parentId,name,originName,unit,archived,revision,legacyDisplayApproved,displayUnit}=value;
 return {id,parentId,name,originName,unit,archived,revision,
   ...(typeof legacyDisplayApproved==='boolean'?{legacyDisplayApproved}:{}),...(typeof displayUnit==='string'?{displayUnit}:{})} as ProjectChildCatalogItem;
};
const cleanKey=(value:string)=>value.trim().normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
const claimKey=(item:ProjectChildCatalogItem,name=item.name)=>digest(JSON.stringify([item.parentId,cleanKey(name),cleanKey(normalizeUnit(item.unit)||item.unit)]));
const displayClaimKey=(item:ProjectChildCatalogItem)=>item.displayUnit?claimKey({...item,unit:item.displayUnit}):Promise.resolve(undefined);
export async function readProjectChildCatalog(projectId:string,uid:string,parentId:string) {
  uidGuard(projectId,uid);
  const rows=await getDocsFromServer(query(collection(db,'projects',projectId,CAT),where('parentId','==',parentId)));
  uidGuard(projectId,uid);
  if(rows.metadata.fromCache||rows.metadata.hasPendingWrites)throw Error('Danh mục hạng mục con chưa được máy chủ xác nhận.');
  return rows.docs.map(row=>catalogMetadata(row.id,row.data()));
}
export async function readProjectChildCatalogRates(projectId:string,uid:string,parentId:string) {
  uidGuard(projectId,uid);
  const rows=await getDocsFromServer(query(collection(db,'projects',projectId,RATE),where('parentId','==',parentId)));
  uidGuard(projectId,uid);
  return rows.docs.map(row=>{
    const {parentId,unit,amount,revision,expression,expressionPreset}=row.data();
    if(!validRateExpression(amount,expression,expressionPreset))throw Error("Đơn giá hạng mục con không hợp lệ.");
    return {childId:row.id,parentId,unit,amount,revision,...rateExpressionFields({expression,expressionPreset})} as ProjectChildCatalogRate;
  });
}
/** Call from scoped project admin. Same-name claim and metadata move atomically. */
export async function writeProjectChildCatalog(projectId:string,uid:string,next:ProjectChildCatalogItem,expected?:ProjectChildCatalogItem) {
  uidGuard(projectId,uid);
  // Read historical aliases too: an older client may have released its origin
  // claim before this version. Transaction reservations also protect concurrent writes.
  const membershipVersion=await readChildCatalogMembershipVersion(projectId,uid,next.parentId);
  const siblings=await readProjectChildCatalog(projectId,uid,next.parentId);
  validateChildCatalogEdit(expected,next,siblings);
  if(expected&&expected.unit!==next.unit)throw Error('Không đổi ĐVT đã lưu.');
  if(expected?.archived)throw Error('Mục đã lưu trữ; hãy tạo mục mới.');
  const after=await claimKey(next);
  const origin=await claimKey(next,next.originName);
  const before=expected?await claimKey(expected):undefined;
  const display=await displayClaimKey(next),beforeDisplay=expected?await displayClaimKey(expected):undefined;
  const keys=[...new Set([after,origin,before,display,beforeDisplay].filter((x):x is string=>!!x))];
  uidGuard(projectId,uid);
  const child=doc(db,'projects',projectId,CAT,next.id);
  await runTransaction(db,async tx=>{
    uidGuard(projectId,uid);
    const membership=await checkChildCatalogMembershipVersion(tx,projectId,next.parentId,membershipVersion);
    const current=await tx.get(child);
    const claims=await Promise.all(keys.map(async key=>{
      const ref=doc(db,'projects',projectId,REG,key);
      return {key,ref,snapshot:await tx.get(ref)};
    }));
    if(current.exists()!==!!expected || current.data()?.revision!==expected?.revision
      || (expected && (current.data()?.parentId!==expected.parentId || current.data()?.name!==expected.name || current.data()?.originName!==expected.originName || current.data()?.unit!==expected.unit || current.data()?.displayUnit!==expected.displayUnit)))
      throw Error('Danh mục vừa được cập nhật. Hãy mở lại.');
    for(const {key,snapshot} of claims)if(!next.archived&&(key===after||key===origin||key===display)&&snapshot.exists()&&snapshot.data()?.childId!==next.id)
      throw Error('Tên hiện hành hoặc tên lịch sử và ĐVT này đã có trong cùng hạng mục chính.');
    for(const {key,ref,snapshot} of claims){
      if(!next.archived&&(key===after||key===origin||key===display)){
        tx.set(ref,{childId:next.id,parentId:next.parentId});
      }else if(snapshot.data()?.childId===next.id){
        tx.delete(ref);
      }
    }
    bumpMembership(tx,membership,membershipVersion,uid);
    tx.set(child,{parentId:next.parentId,name:next.name.trim(),originName:next.originName.trim(),unit:next.unit.trim(),archived:next.archived,
      ...(next.legacyDisplayApproved!==undefined?{legacyDisplayApproved:next.legacyDisplayApproved}:{}),
      ...(next.displayUnit&&display?{displayUnit:next.displayUnit.trim(),displayClaim:display}:{}),
      revision:next.revision,claim:after,originClaim:origin,updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}
export async function writeProjectChildCatalogRate(projectId:string,uid:string,item:ProjectChildCatalogItem,
 amount:number|null,expectedRevision:number,formula?:RateExpression) {
  return writeProjectChildCatalogRateBatch(projectId,uid,[{item,amount,expectedRevision,...formula}]);
}
export async function writeProjectChildCatalogRateBatch(projectId:string,uid:string,edits:readonly
  ({item:ProjectChildCatalogItem;amount:number|null;expectedRevision:number}&RateExpression)[]) {
  uidGuard(projectId,uid);
  if(edits.length<1||edits.length>8||new Set(edits.map(x=>x.item.id)).size!==edits.length)
    throw Error('Mỗi lượt lưu từ 1 đến 8 mục giá không trùng.');
  if(edits.some(x=>!validRateExpression(x.amount,x.expression,x.expressionPreset)))
    throw Error('Đơn giá không hợp lệ.');
  await runTransaction(db,async tx=>{
    uidGuard(projectId,uid);
    const planned=[];
    for(const {item,amount,expectedRevision,...formula} of edits){
      const child=doc(db,'projects',projectId,CAT,item.id),rate=doc(db,'projects',projectId,RATE,item.id);
      const catalog=(await tx.get(child)).data(), previous=(await tx.get(rate)).data();
      if(!catalog||catalog.parentId!==item.parentId||catalog.unit!==item.unit||catalog.archived||catalog.revision!==item.revision
       || (previous?.revision??0)!==expectedRevision) throw Error('Danh mục hoặc giá vừa đổi. Chưa lưu dòng nào; hãy tải lại.');
      planned.push({rate,parentId:item.parentId,unit:item.unit,amount,...rateExpressionFields(formula),revision:expectedRevision+1});
    }
    for(const {rate,...record} of planned)tx.set(rate,{...record,updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}

// Quick-grid edits keep immutable identity and commit metadata + prices together.
export type ChildCatalogQuickEdit={expected?:ProjectChildCatalogItem;next?:ProjectChildCatalogItem;rate?:({amount:number|null;expectedRevision:number}&RateExpression);legacyRate?:TeamRateEdit};
export async function writeProjectChildCatalogQuickBatch(projectId:string,uid:string,edits:readonly ChildCatalogQuickEdit[],weightEdit?:{next:ParentProgressWeightConfig;expectedRevision:number;expectedCatalog?:readonly ProjectChildCatalogItem[]}){
 uidGuard(projectId,uid);
 const metadata=edits.filter(e=>e.next);
 if((!weightEdit&&edits.length<1)||edits.length>8||(metadata.length>0&&edits.length>3))throw Error('Mỗi lượt tối đa 8 dòng giá hoặc 3 dòng khi đổi tên/đăng ký mục.');
 const identities=edits.flatMap(e=>e.next||e.expected?[((e.next??e.expected) as ProjectChildCatalogItem).id]:[]);
 if(new Set(identities).size!==identities.length||edits.some(e=>e.rate&&(!e.expected|| !validRateExpression(e.rate.amount,e.rate.expression,e.rate.expressionPreset))))throw Error('Mục hoặc đơn giá không hợp lệ.');
 const changedParents=new Set(metadata.map(e=>e.next!.parentId));
 const guardParents=new Set([...changedParents,...(weightEdit?[weightEdit.next.parentId]:[])]);
 const membershipVersions=new Map(await Promise.all([...guardParents].map(async parent=>[parent,await readChildCatalogMembershipVersion(projectId,uid,parent)] as const)));
 const siblings=(await readProjectChildCatalogList(projectId,uid));
 const weightSiblings=weightEdit?siblings.filter(row=>row.parentId===weightEdit.next.parentId&&!row.archived):[];
 if(weightEdit&&((weightEdit.expectedCatalog&&quickWeightCatalogIdentity(weightEdit.expectedCatalog)!==quickWeightCatalogIdentity(weightSiblings))||!isValidWeightConfig(weightEdit.next,weightEdit.next.parentId,weightSiblings)||weightSiblings.length>MAX_PROGRESS_STAGES||weightEdit.next.revision!==weightEdit.expectedRevision+1||edits.some(e=>(e.next??e.expected)?.parentId!==weightEdit.next.parentId||!e.expected)))throw Error('Tỷ trọng hoặc danh mục vừa thay đổi. Chưa lưu dữ liệu.');
 // Reject alias swaps too, protecting historical names and existing claims.
 for(const {expected,next} of metadata){
  validateChildCatalogEdit(expected,next!,siblings);
  if(expected?.archived||next!.archived||expected&&next!.unit!==expected.unit)throw Error('Không đổi ĐVT/lưu trữ trong bảng này.');
  validateChildCatalogEdit(expected,next!,metadata.filter(e=>e.next!.id!==next!.id).map(e=>e.next!));
 }
 const prepared=await Promise.all(edits.map(async e=>{
  const item=e.next??e.expected;
  const after=e.next?await claimKey(e.next):undefined;
  const origin=e.next?await claimKey(e.next,e.next.originName):undefined;
  const before=e.next&&e.expected?await claimKey(e.expected):undefined;
  const display=e.next?await displayClaimKey(e.next):undefined,beforeDisplay=e.next&&e.expected?await displayClaimKey(e.expected):undefined;
  const keys=[...new Set([after,origin,before,display,beforeDisplay].filter((x):x is string=>!!x))];
  return {e,item,after,origin,display,keys};
 }));
 const legacy=edits.flatMap(e=>e.legacyRate?[e.legacyRate]:[]);
 const preparedLegacy=legacy.length?await prepareTeamRateEdits(projectId,legacy):[];
 await runTransaction(db,async tx=>{
  uidGuard(projectId,uid);
  const membershipRefs=new Map(await Promise.all([...membershipVersions].map(async ([parent,version])=>[parent,await checkChildCatalogMembershipVersion(tx,projectId,parent,version)] as const)));
  const records=await Promise.all(prepared.map(async p=>{
   const {e,item,keys}=p;
   const child=item?doc(db,'projects',projectId,CAT,item.id):undefined;
   const rate=e.rate&&item?doc(db,'projects',projectId,RATE,item.id):undefined;
   const [current,price,claims]=await Promise.all([child?tx.get(child):Promise.resolve(undefined),rate?tx.get(rate):Promise.resolve(undefined),Promise.all(keys.map(async key=>{const ref=doc(db,'projects',projectId,REG,key);return {key,ref,snapshot:await tx.get(ref)};}))]);
   const expected=e.expected;
   if(child&&(current?.exists()!==!!expected||expected&&(current?.data()?.revision!==expected.revision||current?.data()?.parentId!==expected.parentId||current?.data()?.unit!==expected.unit||current?.data()?.originName!==expected.originName||current?.data()?.name!==expected.name||current?.data()?.displayUnit!==expected.displayUnit||current?.data()?.archived)))throw Error('Danh mục vừa thay đổi. Chưa lưu dòng nào.');
   if(e.rate&&(price?.data()?.revision??0)!==e.rate.expectedRevision)throw Error('Giá vừa thay đổi. Chưa lưu dòng nào.');
   for(const {key,snapshot} of claims)if((key===p.after||key===p.origin||key===p.display)&&snapshot.exists()&&snapshot.data()?.childId!==item?.id)throw Error('Tên hoặc tên lịch sử đã có. Chưa lưu dòng nào.');
   return {...p,child,rate,claims};
  }));
  const weightRef=weightEdit?doc(db,'projects',projectId,'work_child_progress_weights',weightEdit.next.parentId):undefined;
  if(weightRef&&weightEdit){
    const saved=await tx.get(weightRef);
    if((saved.data()?.revision??0)!==weightEdit.expectedRevision)throw Error('Tỷ trọng vừa thay đổi. Chưa lưu dữ liệu.');
    const checks=await Promise.all(weightSiblings.map(row=>tx.get(doc(db,'projects',projectId,CAT,row.id))));
    if(checks.some((snap,i)=>!snap.exists()||snap.data()?.parentId!==weightEdit.next.parentId||snap.data()?.archived||snap.data()?.revision!==weightSiblings[i].revision))throw Error('Danh mục vừa thay đổi. Chưa lưu dữ liệu.');
  }
  await checkPreparedTeamRateEdits(tx,preparedLegacy);
  uidGuard(projectId,uid);
  for(const {e,child,rate,claims,after,origin,display,item} of records){
   if(e.next&&child&&after&&origin){
    for(const {key,ref,snapshot} of claims){
     if(key===after||key===origin||key===display)tx.set(ref,{childId:e.next.id,parentId:e.next.parentId});
     else if(snapshot.data()?.childId===e.next.id)tx.delete(ref);
    }
    const next=e.next;
    tx.set(child,{parentId:next.parentId,name:next.name.trim(),originName:next.originName.trim(),unit:next.unit.trim(),archived:false,...(next.legacyDisplayApproved!==undefined?{legacyDisplayApproved:next.legacyDisplayApproved}:{}),...(next.displayUnit&&display?{displayUnit:next.displayUnit.trim(),displayClaim:display}:{}),revision:next.revision,claim:after,originClaim:origin,updatedAt:serverTimestamp(),updatedByUid:uid});
   }
   if(e.rate&&rate&&item)tx.set(rate,{parentId:item.parentId,unit:item.unit,amount:e.rate.amount,...rateExpressionFields(e.rate),revision:e.rate.expectedRevision+1,updatedAt:serverTimestamp(),updatedByUid:uid});
  }
  for(const parent of changedParents)bumpMembership(tx,membershipRefs.get(parent)!,membershipVersions.get(parent)!,uid);
  writePreparedTeamRateEdits(tx,uid,preparedLegacy);
  if(weightRef&&weightEdit){
    const {next}=weightEdit,childIds=Object.keys(next.basisPoints).sort();
    tx.set(weightRef,{parentId:next.parentId,revision:next.revision,membershipVersion:membershipVersions.get(next.parentId)!+(changedParents.has(next.parentId)?1:0),childIds,basisPoints:childIds.map(id=>next.basisPoints[id]),updatedAt:serverTimestamp(),updatedByUid:uid});
  }
 });
}

export async function readProjectChildCatalogList(projectId:string,uid:string) {
  uidGuard(projectId,uid);
  const items=await getDocsFromServer(collection(db,'projects',projectId,CAT));
  uidGuard(projectId,uid);
  if(items.metadata.fromCache||items.metadata.hasPendingWrites)throw Error('Danh mục hạng mục con chưa được máy chủ xác nhận.');
  return items.docs.map(row=>catalogMetadata(row.id,row.data()));
}

// Public project-member metadata only; never fetch rates or emit unconfirmed writes.
// Use an identity-bound, server-confirmed snapshot only when explicitly offline.
// Never use Firestore's shared-origin fromCache snapshots as an authority for display.
const offline=()=>typeof navigator!=='undefined'&&!navigator.onLine;
function childDisplayIdentity():ChildDisplayIdentity|undefined{
 const user=getCurrentRealFirebaseUser()|| (offline()?getRememberedVerifiedAuthIdentity():null);
 return user?.uid&&user.email?{uid:user.uid,email:user.email}:undefined;
}
export function getProjectChildDisplayUid(projectId:string|undefined):string{
 if(!projectId)return '';
 const identity=childDisplayIdentity();
 if(!identity)return '';
 if(offline()&&!getCachedVerifiedProjectRole(projectId,identity)?.allowed)return '';
 return identity.uid;
}
export function observeProjectChildDisplay(projectId:string,uid:string,onValue:(items:ProjectChildCatalogItem[],source:'server'|'offline')=>void,onError:()=>void,onUnconfirmed?:()=>void){
 const identity=childDisplayIdentity();
 if(!projectId||projectId.includes('/')||!uid||identity?.uid!==uid)throw Error('Phiên hoặc dự án đã thay đổi.');
 const key=childDisplaySnapshotKey(projectId,identity);
 let active=true,epoch=0,unsubscribe:(()=>void)|undefined,expiry:ReturnType<typeof setTimeout>|undefined;
 const scoped=()=>active&&childDisplayIdentity()?.uid===uid&&childDisplayIdentity()?.email.toLowerCase()===identity.email.toLowerCase();
 const refresh=()=>{
  const g=++epoch;
  unsubscribe?.();unsubscribe=undefined;
  if(expiry!==undefined)clearTimeout(expiry);expiry=undefined;
  if(!scoped()){onError();return;}
  if(offline()){
   const lease=getCachedVerifiedProjectRole(projectId,identity);
   if(!lease?.allowed){onError();return;}
   void getAsyncItem<unknown>(key,null).then(raw=>{
    if(!scoped()||epoch!==g||!offline())return;
    const rows=resolveOfflineChildDisplay(raw,projectId,identity,getCachedVerifiedProjectRole(projectId,identity));
    if(rows){
     onValue(rows,'offline');
     const record=raw as {capturedAt:number};
     expiry=setTimeout(refresh,Math.max(1,Math.min(lease.verifiedAt,record.capturedAt)+24*60*60*1000-Date.now()+1));
    }else onError();
   }).catch(()=>{if(scoped()&&epoch===g)onError();});
   return;
  }
  if(getCurrentRealFirebaseUser()?.uid!==uid){onError();return;}
  onError(); // Reconnect: wait for this account's server-confirmed snapshot.
  unsubscribe=onSnapshot(collection(db,'projects',projectId,CAT),{includeMetadataChanges:true},snap=>{
    if(!scoped()||epoch!==g||offline())return;
    if(snap.metadata.fromCache||snap.metadata.hasPendingWrites){onUnconfirmed?.();return;}
    const rows=snap.docs.map(row=>catalogMetadata(row.id,row.data()));
    const record=makeChildDisplaySnapshot(projectId,identity,rows);
    void setAsyncItem(key,record).catch(()=>{}); // Best-effort device cache, not business authority.
    onValue(rows,'server');
  },(error)=>{
    if(!scoped()||epoch!==g)return;
    if(error.code==='permission-denied')void removeAsyncItem(key).catch(()=>{});
    onError();
  });
 };
 refresh();
 const offAuth=onAuthUserChanged(()=>{if(active&&(!scoped()||(!offline()&&!unsubscribe)))refresh();});
 if(typeof window!=='undefined'){window.addEventListener('online',refresh);window.addEventListener('offline',refresh);}
 return ()=>{active=false;epoch++;unsubscribe?.();offAuth();if(expiry!==undefined)clearTimeout(expiry);if(typeof window!=='undefined'){window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh);}};
}

export async function readChildCatalogBackup(projectId:string,uid:string) {
  uidGuard(projectId,uid);
  const [items,rates,weightRows]=await Promise.all([
    getDocsFromServer(collection(db,'projects',projectId,CAT)),
    getDocsFromServer(collection(db,'projects',projectId,RATE)),
    getDocsFromServer(collection(db,'projects',projectId,'work_child_progress_weights')),
  ]);
  uidGuard(projectId,uid);
  if([items,rates,weightRows].some(rows=>rows.metadata.fromCache||rows.metadata.hasPendingWrites))throw Error('Danh mục hoặc đơn giá chưa được máy chủ xác nhận.');
  const {decodeProgressWeightDocument}=await import('./projectChildProgressWeightStore');
  return {
    projectId,
    ...(weightRows.empty?{}:{progressWeights:weightRows.docs.map(row=>decodeProgressWeightDocument(row.id,row.data()))}),
    items:items.docs.map(row=>catalogMetadata(row.id,row.data())),
    rates:rates.docs.map(row=>{
      const {parentId,unit,amount,revision,expression,expressionPreset}=row.data();
      if(!validRateExpression(amount,expression,expressionPreset))throw Error("Đơn giá hạng mục con không hợp lệ.");
      return {childId:row.id,parentId,unit,amount,revision,...rateExpressionFields({expression,expressionPreset})};
    }),
  };
}

/** Explicit same-project JSON recovery, only after the project restore has
 * confirmed its master rows. No rate or catalog document already present is replaced. */
export async function restoreMissingChildCatalog(saved:import('../utils/projectChildCatalog').ChildCatalogBackupProject,projectId:string,uid:string){
  uidGuard(projectId,uid);
  if(saved.projectId!==projectId)throw Error('Không phục hồi danh mục/đơn giá sang ID dự án khác.');
  const {planMissingChildCatalogRestore}=await import('../utils/projectChildCatalog');
  const {isActiveRecord}=await import('../utils/linkageIntegrity');
  const parentSnapshot=await getDocsFromServer(collection(db,'projects',projectId,'work_volumes'));
  if(parentSnapshot.metadata.fromCache||parentSnapshot.metadata.hasPendingWrites)throw Error('Hạng mục chính chưa được máy chủ xác nhận.');
  const parents=new Set(parentSnapshot.docs.filter(row=>isActiveRecord(row.data())).map(row=>String(row.data().workCategoryId||row.id)));
  const live=await readChildCatalogBackup(projectId,uid);
  const plan=planMissingChildCatalogRestore(saved,live,parents);
  const items=[...live.items];let created=0,prices=0;
  for(const item of plan.additions){
    uidGuard(projectId,uid);
    await writeProjectChildCatalog(projectId,uid,item);
    items.push(item);created++;
  }
  const byId=new Map(items.map(x=>[x.id,x]));
  for(const r of plan.rates){
    uidGuard(projectId,uid);
    // CAS expected=0; a concurrent new price (including 0 or null) causes failure, not overwrite.
    await writeProjectChildCatalogRate(projectId,uid,byId.get(r.childId)!,r.amount,0,rateExpressionFields(r));prices++;
  }
  // Restore only missing valid weights, never overwrite a live configuration.
  const {planMissingProgressWeightRestore}=await import('../utils/jsonRestorePreflight');
  const weightPlan=planMissingProgressWeightRestore(saved,live,parents,plan.additions);
  const {saveProjectChildProgressWeights}=await import('./projectChildProgressWeightStore');
  let weightRestored=0,weightSkipped=0;
  const restoredWeights:ParentProgressWeightConfig[]=[];
  for(const row of weightPlan){
    if(!row.config)continue; // current-only config is not part of this backup
    if(row.status!=='add'){weightSkipped++;continue;}
    const cfg=row.config;
    await saveProjectChildProgressWeights(projectId,uid,{...cfg,revision:1},0,items);weightRestored++;restoredWeights.push(cfg);
  }
  const verified=await readChildCatalogBackup(projectId,uid);
  for(const item of plan.additions)if(!verified.items.some(x=>x.id===item.id&&x.parentId===item.parentId&&x.originName===item.originName&&x.unit===item.unit&&x.displayUnit===item.displayUnit))
    throw Error('Chưa xác minh lại được hạng mục con '+item.name);
  for(const r of plan.rates)if(!verified.rates.some(x=>x.childId===r.childId&&x.parentId===r.parentId&&x.unit===r.unit&&sameRateValue(x,r)))
    throw Error('Chưa xác minh lại được đơn giá '+r.childId);
  for(const cfg of restoredWeights){const found=verified.progressWeights?.find(row=>row.parentId===cfg.parentId);if(!found||Object.keys(cfg.basisPoints).length!==Object.keys(found.basisPoints).length||Object.entries(cfg.basisPoints).some(([id,bp])=>found.basisPoints[id]!==bp))throw Error('Chưa xác minh lại được tỷ trọng '+cfg.parentId);}
  return {created,prices,weightRestored,weightSkipped,protected:plan.protected,skipped:plan.skipped.length};
}
