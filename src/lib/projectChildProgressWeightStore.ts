import {collection,doc,getDocFromServer, runTransaction,serverTimestamp,onSnapshot} from 'firebase/firestore';
import {db,getCurrentRealFirebaseUser,onAuthUserChanged} from './firebase';
import {readProjectChildCatalog,getProjectChildDisplayUid,observeProjectChildDisplay,readChildCatalogMembershipVersion,checkChildCatalogMembershipVersion} from './projectChildCatalogStore';
import type {ProjectChildCatalogItem} from '../utils/projectChildCatalog';
import {isValidWeightConfig,MAX_PROGRESS_STAGES,type ParentProgressWeightConfig} from '../utils/projectChildProgressWeights';
const PATH='work_child_progress_weights';
export {MAX_PROGRESS_STAGES};
function uidGuard(projectId:string,uid:string) {
  if(!projectId||projectId.includes('/')||!uid||getCurrentRealFirebaseUser()?.uid!==uid||typeof navigator!=='undefined'&&!navigator.onLine)throw Error('Cần kết nối mạng và phiên hợp lệ để lưu tỷ trọng.');
}
export function decodeProgressWeightDocument(parentId:string,data:Record<string,unknown>):ParentProgressWeightConfig {
  const {childIds,basisPoints,revision}=data;
  if(data.parentId!==parentId||!Array.isArray(childIds)||!Array.isArray(basisPoints)||childIds.length!==basisPoints.length||childIds.length>MAX_PROGRESS_STAGES||new Set(childIds).size!==childIds.length||!Number.isSafeInteger(revision)||Number(revision)<1||childIds.some(id=>typeof id!=='string'||!id||id.length>160||id.includes('/')||['__proto__','constructor','prototype'].includes(id))||basisPoints.some(bp=>!Number.isSafeInteger(bp)||bp<=0||bp>10000)||basisPoints.reduce((sum,bp)=>sum+bp,0)!==10000) throw Error('Cấu hình tỷ trọng không hợp lệ.');
  return {parentId,revision:Number(revision),basisPoints:Object.fromEntries(childIds.map((id,index)=>[id,basisPoints[index]]))};
}
export async function readProjectChildProgressWeights(projectId:string,uid:string,parentId:string){
  uidGuard(projectId,uid);
  const snap=await getDocFromServer(doc(db,'projects',projectId,PATH,parentId));
  uidGuard(projectId,uid);
  return snap.exists()?decodeProgressWeightDocument(parentId,snap.data()):undefined;
}
export async function saveProjectChildProgressWeights(projectId:string,uid:string,next:ParentProgressWeightConfig,expectedRevision:number,siblings:readonly ProjectChildCatalogItem[]){
  uidGuard(projectId,uid);
  if(next.revision!==expectedRevision+1||!isValidWeightConfig(next,next.parentId,siblings)||Object.keys(next.basisPoints).length>MAX_PROGRESS_STAGES)throw Error('Nhập đủ tỷ trọng của từng hạng mục con và tổng 100%.');
  const membershipVersion=await readChildCatalogMembershipVersion(projectId,uid,next.parentId);
  const live=await readProjectChildCatalog(projectId,uid,next.parentId);
  if(!isValidWeightConfig(next,next.parentId,live))throw Error('Danh mục vừa thay đổi, hãy tải lại.');
  const active=live.filter(row=>!row.archived);
  const expectedIds=Object.keys(next.basisPoints).sort();
  const ref=doc(db,'projects',projectId,PATH,next.parentId);
  await runTransaction(db,async tx=>{
    uidGuard(projectId,uid);
    await checkChildCatalogMembershipVersion(tx,projectId,next.parentId,membershipVersion);
    const saved=await tx.get(ref);
    if((saved.data()?.revision??0)!==expectedRevision)throw Error('Tỷ trọng vừa thay đổi, hãy tải lại.');
    const checks=await Promise.all(active.map(row=>tx.get(doc(db,'projects',projectId,'work_child_catalog',row.id))));
    if(checks.some((snap,i)=>!snap.exists()||snap.data()?.parentId!==next.parentId||snap.data()?.archived||snap.data()?.revision!==active[i].revision))throw Error('Danh mục vừa thay đổi, hãy tải lại.');
    tx.set(ref,{parentId:next.parentId,revision:next.revision,membershipVersion,childIds:expectedIds,basisPoints:expectedIds.map(id=>next.basisPoints[id]),updatedAt:serverTimestamp(),updatedByUid:uid});
  });
}
export function observeProjectProgressWeights(projectId:string,uid:string,onValue:(payload:{catalog:ProjectChildCatalogItem[];configs:Map<string,ParentProgressWeightConfig>})=>void,onUnavailable:()=>void){
 const scoped=()=>getProjectChildDisplayUid(projectId)===uid&&getCurrentRealFirebaseUser()?.uid===uid&&typeof navigator!=='undefined'&&navigator.onLine;
 let active=true,epoch=0,catalog:ProjectChildCatalogItem[]|undefined,configs:Map<string,ParentProgressWeightConfig>|undefined;
 const emit=()=>{if(active&&scoped()&&catalog&&configs)onValue({catalog,configs});};
 const unavailable=()=>{if(active){catalog=undefined;configs=undefined;onUnavailable();}};
 let offWeights:(()=>void)|undefined,offCatalog:(()=>void)|undefined;
 const refresh=()=>{
  const generation=++epoch;offWeights?.();offCatalog?.();unavailable();
  if(!scoped())return;
  // Each listener can lose server confirmation independently. Invalidate
  // only the affected input so its next confirmed snapshot can recover.
  const invalidateCatalog=()=>{if(active&&epoch===generation){catalog=undefined;onUnavailable();}};
  const invalidateWeights=()=>{if(active&&epoch===generation){configs=undefined;onUnavailable();}};
  offCatalog=observeProjectChildDisplay(projectId,uid,(rows,source)=>{
    if(!active||epoch!==generation)return;
    if(source==='server'){catalog=rows;emit();}else invalidateCatalog();
  },invalidateCatalog,invalidateCatalog);
  offWeights=onSnapshot(collection(db,'projects',projectId,PATH),{includeMetadataChanges:true},snap=>{
   if(!active||epoch!==generation||!scoped())return;
   if(snap.metadata.fromCache||snap.metadata.hasPendingWrites){invalidateWeights();return;}
   try{configs=new Map(snap.docs.map(row=>[row.id,decodeProgressWeightDocument(row.id,row.data())]));emit();}catch{invalidateWeights();}
  },invalidateWeights);
 };
 refresh();
 const offAuth=onAuthUserChanged(()=>{if(active)refresh();});
 window.addEventListener('online',refresh);window.addEventListener('offline',refresh);
 return()=>{active=false;offWeights?.();offCatalog?.();offAuth();window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh);};
}
