import { collection, doc, documentId, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from './firebaseBase';
import { isTeamUnitRate, isTeamRateStageRef, MAX_TEAM_RATE_REFS, teamRateKey,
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
    for(const row of snapshot.docs){
      const data=row.data(),current=data.kind==='current';
      const stamp=current?data.updatedAt:data.createdAt;
      if(typeof data.categoryId!=='string'||typeof data.childName!=='string'||typeof data.unit!=='string'||
        !teamRateKey(data.categoryId,data.childName,data.unit)||!(stamp instanceof Timestamp)||
        (data.amount!==null&&!isTeamUnitRate(data.amount))||
        (current&&(!/^current-[a-f0-9]{64}$/.test(row.id)||typeof data.originChildName!=='string'||
          !teamRateKey(data.categoryId,data.originChildName,data.unit)||!Array.isArray(data.stageRefs)||data.stageRefs.length===0||
          data.stageRefs.length>MAX_TEAM_RATE_REFS||!data.stageRefs.every(isTeamRateStageRef)||
          !Number.isSafeInteger(data.revision)||data.revision<1))||(!current&&data.kind!==undefined)){
        throw new Error('Bảng giá có bản ghi không hợp lệ, chưa thể áp giá.');
      }
      rows.push({id:row.id,categoryId:data.categoryId,childName:data.childName,unit:data.unit,amount:data.amount,
        createdAtMs:stamp.toMillis(),...(current?{kind:'current' as const,originChildName:data.originChildName,stageRefs:data.stageRefs,revision:data.revision}:{})});
    }
    cursor=snapshot.size===300?snapshot.docs.at(-1):undefined;
  }while(cursor);
  return rows;
}

export async function saveProjectTeamRate(projectId:string,uid:string,item:EligibleTeamRateItem,amount:number|null,previous?:TeamRateVersion){
  assertIdentity(projectId,uid);
  if(!teamRateKey(item.workCategoryId,item.name,item.unit)||!item.stageRefs.length||!item.stageRefs.every(isTeamRateStageRef)||
    (amount!==null&&!isTeamUnitRate(amount))) throw new Error('Hạng mục thiếu ID hoặc đơn giá không hợp lệ.');
  const current=previous?.kind==='current'?previous:undefined;
  const stageRefs=[...new Set([...(current?.stageRefs??[]),...item.stageRefs])].sort();
  if(stageRefs.length>MAX_TEAM_RATE_REFS||new TextEncoder().encode(JSON.stringify(stageRefs)).length>650000)
    throw new Error('Hạng mục có quá nhiều ID liên kết. Chưa lưu để tránh thiếu liên kết.');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([item.key,stageRefs[0]])));
  const id=current?.id??'current-'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const ref=doc(db,'projects',projectId,'team_payment_rates',id);
  // Atomic compare-and-set: stale concurrent edit and offline save fail closed.
  await runTransaction(db,async tx=>{
    assertIdentity(projectId,uid);
    const existing=await tx.get(ref);
    if(current){
      if(!existing.exists()||existing.data().kind!=='current'||existing.data().revision!==current.revision)
        throw new Error('Đơn giá đã thay đổi trên thiết bị khác. Đóng và mở lại bảng giá.');
    }else if(existing.exists()){
      throw new Error('Mã giá đã tồn tại. Đóng và mở lại bảng giá trước khi lưu.');
    }
    assertIdentity(projectId,uid);
    tx.set(ref,{kind:'current',categoryId:item.workCategoryId,childName:item.name,
      originChildName:current?.originChildName??item.name,unit:current?.unit??item.unit.trim(),amount,stageRefs,
      revision:(current?.revision??0)+1,updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}
