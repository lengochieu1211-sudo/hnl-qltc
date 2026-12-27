import { collection,doc,getDocFromServer,getDocsFromServer } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db,fetchProjectFromCloud,fetchProjectUserRoleFromCloud,getCloudPayload,getCurrentRealFirebaseUser } from './firebase';
import {readChildCatalogBackup} from './projectChildCatalogStore';
import {readPaymentBackup} from './teamPaymentDraftStore';
import {readAuxiliaryBackup,prepareAuxiliaryRestore} from './projectAuxiliaryBackup';
import {readChildCatalogBackupProject,type ChildCatalogBackupProject} from '../utils/projectChildCatalog';
import {assertPaymentRestoreTeams,describeChildRateRestore,planMissingPaymentRows,projectedActiveRestoreRows} from '../utils/jsonRestorePreflight';
import {normalizeImportedData,smartMergeProjectData,type ProjectImportCandidate} from '../utils/dataNormalizer';

export type JsonRestoreAction='CREATE_PRESERVE_ID'|'KEEP_LOCAL'|'OVERWRITE_FILE'|'SMART_MERGE'|'IMPORT_AS_NEW_COPY'|'SKIP';
export type JsonRestoreJournalEntry={uid:string;targetId:string;action:JsonRestoreAction;phase:'primary-writing'|'primary-confirmed'|'done'};
type Selection={candidate:ProjectImportCandidate;action:JsonRestoreAction};
const identity=(actor:User)=>{if(getCurrentRealFirebaseUser()?.uid!==actor.uid)throw Error('Phiên đăng nhập đã đổi.');};

export function linkedChildCatalogRefs(data:any):Array<{id:string;parentId?:string;requireActive?:boolean}>{
 const refs:Array<{id:string;parentId?:string;requireActive?:boolean}>=[];
 for(const room of Array.isArray(data?.roomProgressList)?data.roomProgressList:[])
  for(const stage of Array.isArray(room.subItems)?room.subItems:[])
   if(typeof stage.childCatalogId==='string'&&stage.childCatalogId)refs.push({id:stage.childCatalogId,parentId:stage.workCategoryId||undefined});
 for(const norm of Array.isArray(data?.materialNorms)?data.materialNorms:[]){
  const map=norm.workCategoryChildCatalogIdsById;
  if(map==null)continue;
  if(typeof map!=='object'||Array.isArray(map))throw Error('JSON có bản đồ định mức hạng mục con không hợp lệ.');
  for(const [parentId,ids] of Object.entries(map)){
   if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id))throw Error('JSON có liên kết định mức hạng mục con không hợp lệ.');
   for(const id of ids)refs.push({id,parentId,requireActive:norm.deletedAt==null});
  }
 }
 return refs;
}

const businessCollections=['materialNorms','inventory','workVolumes','floorPlans','defects','roomProgressList','checklist','crewRecords','teams'];
async function serverRows(projectId:string,name:string){
 const query=await getDocsFromServer(collection(db,'projects',projectId,name));
 if(query.metadata.fromCache||query.metadata.hasPendingWrites)throw Error('Dữ liệu '+name+' chưa được máy chủ xác nhận.');
 return query.docs.map(row=>({...row.data(),id:row.id}));
}

/** No writes. Resolve the exact Cloud ID and every selected project's dependencies
 * before the first project restore, never infer Cloud existence from the local list. */
export async function prepareJsonRestoreProject(selection:Selection,raw:any,actor:User,resume?:JsonRestoreJournalEntry){
 const {candidate,action}=selection;
 identity(actor);
 if(resume&&resume.uid!==actor.uid)throw Error('Phiên đăng nhập đã đổi. Không tiếp tục phiên phục hồi của tài khoản khác.');
 if(resume&&resume.action!==action)throw Error('Không thể đổi hành động sau khi đã bắt đầu phục hồi.');
 if(resume?.phase==='primary-writing')throw Error('Chưa xác minh xong dữ liệu chính. Không tự ghi đè lại.');
 let payload:any=candidate.normalizedData||{};
 let displayName=payload.projectName||candidate.name||'Dự án nhập';
 let savedChildCatalog=readChildCatalogBackupProject(raw,candidate.id);
 let auxBackup=readAuxiliaryBackup(raw,candidate.id);
 const linkedRefs=linkedChildCatalogRefs(payload);
 if(action==='IMPORT_AS_NEW_COPY'){
  if(auxBackup&&(auxBackup.payment.length||auxBackup.orders.length||auxBackup.equipment.length))throw Error('Bản sao có dữ liệu thanh toán/kho theo ID dự án. Chỉ phục hồi đúng ID.');
  if(linkedRefs.length||savedChildCatalog?.items.length||savedChildCatalog?.rates.length||savedChildCatalog?.progressWeights?.length)
   throw Error('Dự án có ID danh mục/đơn giá hạng mục con. Hãy phục hồi đúng ID dự án.');
  displayName=displayName+' (Bản sao nhập)';
  payload={...payload,projectName:displayName};
  return {payload,displayName,savedChildCatalog:undefined,auxBackup:undefined,review:undefined};
 }
 const projectId=resume?.targetId||candidate.id;
 const root=await getDocFromServer(doc(db,'projects',projectId));
 if(root.metadata.fromCache||root.metadata.hasPendingWrites)throw Error('Dự án chưa được máy chủ xác nhận.');
 if(root.exists()){
  if(root.data().deleted===true)throw Error('Dự án đang trong thùng rác. Không tự khôi phục ID này.');
  // The create action is not consent to merge with an existing Cloud project,
  // even if the selected user has ADMIN rights. A confirmed primary phase is
  // different: the same restore already created the root and only resumes auxiliaries.
  if(action==='CREATE_PRESERVE_ID'&&!resume)throw Error('ID dự án đã tồn tại trên Cloud. Làm mới danh sách và chọn Hợp nhất hoặc Ghi đè nếu muốn phục hồi dự án này.');
  const role=await fetchProjectUserRoleFromCloud(projectId,actor);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN')throw Error('Cần quyền ADMIN đã xác minh của đúng dự án.');
 }else if(action==='OVERWRITE_FILE'||action==='SMART_MERGE'||resume){
  throw Error('Không tìm thấy dự án trên máy chủ. Chọn lại hành động phục hồi đúng ID.');
 }
 if(action==='SMART_MERGE'){
  const existingCloud=await fetchProjectFromCloud(projectId,{serverOnly:true});
  const existingPayload=existingCloud&&getCloudPayload(existingCloud);
  if(!existingPayload)throw Error('Chưa đọc được dữ liệu Cloud để hợp nhất. Không tiếp tục bằng dữ liệu rỗng.');
  payload=smartMergeProjectData(existingPayload,payload);
  displayName=payload.projectName||displayName;
 }else payload={...payload,projectName:displayName};
 const effectivePayload=normalizeImportedData(payload,projectId);
 const authoritative=action==='OVERWRITE_FILE'&&!resume;
 if(authoritative){
  for(const key of businessCollections){
   const rows=effectivePayload[key];
   if(!Array.isArray(rows))throw Error('Bản sao lưu thiếu '+key+' để ghi đè hoàn toàn.');
   if(rows.some(row=>!row||typeof row.id!=='string'||!row.id.trim())||new Set(rows.map(row=>row.id)).size!==rows.length)
    throw Error('Bản sao có ID sai/trùng trong '+key+'.');
  }
 }
 const finalLinks=linkedChildCatalogRefs(effectivePayload);
 let rates:ReturnType<typeof describeChildRateRestore>|undefined;
 let payment: {addCount:number;protectedCount:number;teamIds:string[]} | undefined;
 let auxiliary:Awaited<ReturnType<typeof prepareAuxiliaryRestore>>['review']|undefined;
 if(savedChildCatalog||finalLinks.length){
  const empty:ChildCatalogBackupProject={projectId,items:[],rates:[]};
  const [parentRows,live]=root.exists()?await Promise.all([serverRows(projectId,'work_volumes'),readChildCatalogBackup(projectId,actor.uid)]):[[],empty] as const;
  const finalParents=projectedActiveRestoreRows(parentRows,resume?[]:effectivePayload.workVolumes,authoritative);
  const parentIds=new Set(finalParents.map(row=>String(row.workCategoryId||row.id)));
  const parentNames=new Map(finalParents.map(row=>[String(row.workCategoryId||row.id),String(row.title||row.name||row.id)]));
  if(savedChildCatalog)rates=describeChildRateRestore(savedChildCatalog,live,parentIds,parentNames);
  // Archived live IDs can preserve historic Room references but cannot
  // justify a new active material allocation. Do not revive or delete them.
  const known=new Map(live.items.map(child=>[child.id,child]));
  for(const child of savedChildCatalog?.items||[])if(!known.has(child.id)&&!child.archived)known.set(child.id,child);
  if(finalLinks.some(ref=>{const item=known.get(ref.id);return !item||(ref.parentId&&item.parentId!==ref.parentId)||(ref.requireActive&&item.archived);}))
   throw Error('JSON thiếu danh mục hạng mục con, sai liên kết hoặc định mức đang dùng mục đã lưu trữ.');
 }
 if(auxBackup?.payment.length){
  const [teamRows,currentPayment]=root.exists()?await Promise.all([serverRows(projectId,'teams'),readPaymentBackup(projectId,actor.uid)]):[[],[]] as const;
  const teams=projectedActiveRestoreRows(teamRows,resume?[]:effectivePayload.teams,authoritative);
  const plan=planMissingPaymentRows(auxBackup.payment,currentPayment,new Set(teams.map(team=>team.id)));
  assertPaymentRestoreTeams(plan);
  payment={addCount:plan.missing.length,protectedCount:plan.protectedCount,teamIds:[...new Set(plan.missing.map(row=>row.teamId))].sort()};
 }
 if(auxBackup&&(auxBackup.orders.length||auxBackup.equipment.length))auxiliary=(await prepareAuxiliaryRestore(auxBackup,projectId,actor.uid,root.exists(),resume?[]:effectivePayload.inventory)).review;
 identity(actor);
 if(root.exists()){
  const role=await fetchProjectUserRoleFromCloud(projectId,actor);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN')throw Error('Cần xác minh lại quyền ADMIN.');
 }
 identity(actor);
 const review=(rates||payment||auxiliary)?{projectId,candidateName:displayName,action,rates,payment,auxiliary}:undefined;
 return {payload,displayName,savedChildCatalog,auxBackup,review};
}
export type JsonRestoreReview=NonNullable<Awaited<ReturnType<typeof prepareJsonRestoreProject>>['review']>;
