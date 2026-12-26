import {validRateExpression,rateExpressionFields,type RateExpression} from '../utils/childRateExpression';
import { collection, doc, documentId, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, type QueryDocumentSnapshot, type Transaction } from 'firebase/firestore';
import { planTeamRateRestore, rateRestoreFingerprint } from '../utils/projectTeamRateBackup';
import { db, getCurrentRealFirebaseUser } from './firebaseBase';
import { isTeamRateStageRef, MAX_TEAM_RATE_REFS, teamRateKey,
  type TeamRateVersion, type EligibleTeamRateItem } from '../utils/projectTeamRates';

function assertIdentity(projectId: string, uid: string) {
  if (!projectId || !uid || getCurrentRealFirebaseUser()?.uid !== uid) {
    throw new Error('Phiên đăng nhập đã thay đổi. Mở lại bảng giá.');
  }
}

export async function readProjectTeamRates(projectId: string, uid: string): Promise<TeamRateVersion[]> {
  assertIdentity(projectId, uid);
  const ref=collection(db,'projects',projectId,'team_payment_rates');
  const rows:TeamRateVersion[]=[];
  let cursor:QueryDocumentSnapshot|undefined;
  // Read all records, including preserved old data; never silently truncate at 5000.
  do{
    const snapshot=await getDocsFromServer(query(ref,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(300)));
    assertIdentity(projectId,uid);
    if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)throw Error('Đơn giá cũ chưa được máy chủ xác nhận.');
    for(const row of snapshot.docs){
      const data=row.data(),current=data.kind==='current';
      const stamp=current?data.updatedAt:data.createdAt;
      if(typeof data.categoryId!=='string'||typeof data.childName!=='string'||typeof data.unit!=='string'||
        !teamRateKey(data.categoryId,data.childName,data.unit)||!(stamp instanceof Timestamp)||
        !validRateExpression(data.amount,data.expression,data.expressionPreset)||
        (current&&(!/^current-[a-f0-9]{64}$/.test(row.id)||typeof data.originChildName!=='string'||
          !teamRateKey(data.categoryId,data.originChildName,data.unit)||!Array.isArray(data.stageRefs)||data.stageRefs.length===0||
          data.stageRefs.length>MAX_TEAM_RATE_REFS||!data.stageRefs.every(isTeamRateStageRef)||
          !Number.isSafeInteger(data.revision)||data.revision<1))||(!current&&data.kind!==undefined)){
        throw new Error('Bảng giá có bản ghi không hợp lệ, chưa thể áp giá.');
      }
      rows.push({id:row.id,categoryId:data.categoryId,childName:data.childName,unit:data.unit,amount:data.amount,...rateExpressionFields(data),
        createdAtMs:stamp.toMillis(),...(current?{kind:'current' as const,originChildName:data.originChildName,stageRefs:data.stageRefs,revision:data.revision}:{})});
    }
    cursor=snapshot.size===300?snapshot.docs.at(-1):undefined;
  }while(cursor);
  return rows;
}

export type TeamRateEdit=RateExpression & {item:EligibleTeamRateItem;amount:number|null;previous?:TeamRateVersion};
export async function saveProjectTeamRate(projectId:string,uid:string,item:EligibleTeamRateItem,amount:number|null,previous?:TeamRateVersion,formula?:RateExpression){
  return saveProjectTeamRates(projectId,uid,[{item,amount,previous,...formula}]);
}
async function prepareTeamRateEdit(projectId:string,edit:TeamRateEdit){
  const {item,amount,previous}=edit;
  if(!teamRateKey(item.workCategoryId,item.name,item.unit)||!item.stageRefs.length||!item.stageRefs.every(isTeamRateStageRef)||
    !validRateExpression(amount,edit.expression,edit.expressionPreset)) throw new Error('Hạng mục thiếu ID hoặc đơn giá không hợp lệ.');
  const current=previous?.kind==='current'?previous:undefined;
  const stageRefs=[...new Set([...(current?.stageRefs??[]),...item.stageRefs])].sort();
  if(stageRefs.length>MAX_TEAM_RATE_REFS||new TextEncoder().encode(JSON.stringify(stageRefs)).length>650000)
    throw new Error('Hạng mục có quá nhiều ID liên kết. Chưa lưu để tránh thiếu liên kết.');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([item.key,stageRefs[0]])));
  const id=current?.id??'current-'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const ref=doc(db,'projects',projectId,'team_payment_rates',id);
  return {ref,current,item,amount,stageRefs,...rateExpressionFields(edit)};
}

export async function prepareTeamRateEdits(projectId:string,edits:readonly TeamRateEdit[]){
  if(!edits.length||edits.length>20)throw new Error('Mỗi lần lưu tối đa 20 dòng đơn giá.');
  const prepared=await Promise.all(edits.map(edit=>prepareTeamRateEdit(projectId,edit)));
  if(new Set(prepared.map(row=>row.ref.id)).size!==prepared.length)throw new Error('Các dòng đang dùng trùng một mã đơn giá.');
  if(new TextEncoder().encode(JSON.stringify(prepared.map(x=>x.stageRefs))).length>2_000_000)
    throw new Error('Nhóm giá quá lớn. Chia ra từng lượt nhỏ hơn.');
  return prepared;
}
type PreparedTeamRateEdits=Awaited<ReturnType<typeof prepareTeamRateEdits>>;
export async function checkPreparedTeamRateEdits(tx:Transaction,prepared:PreparedTeamRateEdits){
  const snapshots=await Promise.all(prepared.map(row=>tx.get(row.ref)));
  prepared.forEach(({current},index)=>{
    const existing=snapshots[index];
    if(current){
      if(!existing.exists()||existing.data().kind!=='current'||existing.data().revision!==current.revision)
        throw new Error('Có đơn giá đã thay đổi trên thiết bị khác. Chưa lưu dòng nào.');
    }else if(existing.exists())throw new Error('Có mã giá đã tồn tại. Chưa lưu dòng nào.');
  });
}
export function writePreparedTeamRateEdits(tx:Transaction,uid:string,prepared:PreparedTeamRateEdits){
  for(const {ref,current,item,amount,stageRefs,...formula} of prepared)
    tx.set(ref,{kind:'current',categoryId:item.workCategoryId,childName:item.name,
      originChildName:current?.originChildName??item.name,unit:current?.unit??item.unit.trim(),amount,...rateExpressionFields(formula),stageRefs,
      revision:(current?.revision??0)+1,updatedAt:serverTimestamp(),updatedByUid:uid});
}

/** All changes commit together, or none do when a revision no longer matches. */
export async function saveProjectTeamRates(projectId:string,uid:string,edits:readonly TeamRateEdit[]){
  assertIdentity(projectId,uid);
  const prepared=await prepareTeamRateEdits(projectId,edits);
  await runTransaction(db,async tx=>{
    assertIdentity(projectId,uid);
    await checkPreparedTeamRateEdits(tx,prepared);
    assertIdentity(projectId,uid);
    writePreparedTeamRateEdits(tx,uid,prepared);
  });
}

// Explicit, create-only JSON restore. Existing rates, including zero and disabled, are never updated.
export async function restoreMissingProjectTeamRate(projectId:string,uid:string,items:readonly EligibleTeamRateItem[],
  backup:readonly TeamRateVersion[],approved:string,recordId:string){
  assertIdentity(projectId,uid);
  const live=await readProjectTeamRates(projectId,uid);
  const row=planTeamRateRestore(backup,live,items).find(r=>r.record.id===recordId);
  if(!row || row.status!=='missing' || !row.item || rateRestoreFingerprint(row)!==approved)
    throw new Error('Bảng giá đã thay đổi hoặc ID không còn an toàn. Kiểm tra lại bản đối chiếu.');
  const item=row.item, record=row.record, stageRefs=record.stageRefs!;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([item.key,[...item.stageRefs].sort()[0]])));
  const canonicalId='current-'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const ref=doc(db,'projects',projectId,'team_payment_rates',record.id);
  const canonical=doc(db,'projects',projectId,'team_payment_rates',canonicalId);
  await runTransaction(db,async tx=>{
    assertIdentity(projectId,uid);
    const existing=await tx.get(ref);
    const other=canonicalId===record.id?existing:await tx.get(canonical);
    if(existing.exists() || other.exists()) throw new Error('Mã giá đã tồn tại. Không ghi đè.');
    assertIdentity(projectId,uid);
    tx.set(ref,{kind:'current',categoryId:item.workCategoryId,childName:item.name,
      originChildName:record.originChildName!,unit:record.unit,amount:record.amount,...rateExpressionFields(record),stageRefs,
      revision:1,updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}
