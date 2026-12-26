import { collection, doc, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp, type Unsubscribe } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from './firebaseBase';
import { assertPaymentRestoreTeams, planMissingPaymentRows } from '../utils/jsonRestorePreflight';
import { isAdvancePeriod, isPaymentCellValue, isPersistedPaymentCellValue, type TeamAdvanceDraft, type TeamPaymentCellType } from '../utils/teamPaymentAdvance';
export const PAYMENT_CELLS_COLLECTION='team_payment_cells';
export type PaymentValue=string|number|undefined;
export type PaymentCellEdit={period:string;key:string;type:TeamPaymentCellType;before:PaymentValue;after:PaymentValue};
export type SavedPaymentCell={teamId:string;period:string;key:string;type:TeamPaymentCellType;value:PaymentValue;revision:number};
const safeId=(id:unknown):id is string=>typeof id==='string'&&id.length>0&&id.length<=160&& !id.includes('/');
export function paymentCellType(key:string):TeamPaymentCellType|undefined {
  if(key==='advance')return 'advance';
  try {
    const p=JSON.parse(key);
    if(!Array.isArray(p)||!p.every(x=>typeof x==='string')||JSON.stringify(p)!==key)return;
    if(p.length===3&&p[0]==='item'&&p[1]&&p[2]==='price')return 'money';
    if(p.length===4&&p[0]==='detail'&&p[1]&&p[2])return p[3]==='rate'?'percent':p[3]==='qty'?'qty':undefined;
    if(p.length===3&&p[0]==='extra'&&/^[1-4]$/.test(p[1]))return p[2]==='B'||p[2]==='C'?'text':p[2]==='D'?'qty':p[2]==='F'?'money':p[2]==='H'?'percent':undefined;
  }catch{}
}
export function getDraftValue(draft:TeamAdvanceDraft,period:string,key:string):PaymentValue {
  return key==='advance'?draft.amounts[period]:draft.cells?.[period]?.[key];
}
// Compare exactly the edited period. Selecting another date never writes any data.
export function diffPaymentDraft(before:TeamAdvanceDraft,after:TeamAdvanceDraft):PaymentCellEdit[]{
  const period=after.period;
  if(!isAdvancePeriod(period))throw Error('Kỳ thanh toán không hợp lệ.');
  const keys=new Set(['advance',...Object.keys(before.cells?.[period]??{}),...Object.keys(after.cells?.[period]??{})]);
  const edits:PaymentCellEdit[]=[];
  for(const key of keys){
    const a=getDraftValue(before,period,key),b=getDraftValue(after,period,key);
    if(a===b)continue;
    const type=paymentCellType(key);
    if(!type||key.length>2000||(b!==undefined&&!isPaymentCellValue(b,type)))throw Error('Ô thanh toán không hợp lệ.');
    edits.push({period,key,type,before:a,after:b});
  }
  if(edits.length>200)throw Error('Mỗi lần lưu tối đa 200 ô. Chia nhỏ lần chỉnh sửa.');
  return edits;
}
async function cellId(teamId:string,period:string,key:string){
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([teamId,period,key])));
  return 'cell-'+Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
}
function identity(projectId:string,uid:string){
  if(!safeId(projectId)||!uid||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đăng nhập hoặc dự án đã đổi.');
}
function decode(data:Record<string,unknown>):SavedPaymentCell{
  const {teamId,period,cellKey,kind,value,revision}=data;
  if(!safeId(teamId)||typeof period!=='string'||!isAdvancePeriod(period)||typeof cellKey!=='string'||cellKey.length>2000||
    typeof kind!=='string'||paymentCellType(cellKey)!==kind||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<1||
    (value!==null&&!isPersistedPaymentCellValue(value,kind as TeamPaymentCellType)))throw Error('Dữ liệu thanh toán không hợp lệ; không ghi đè.');
  return {teamId,period,key:cellKey,type:kind as TeamPaymentCellType,value:value===null?undefined:value as string|number,revision};
}
// All server entry points must apply identical document identity checks. A
// schema-valid row at the wrong Firestore ID is not a trusted payment cell.
type PaymentDocument={id:string;data:()=>Record<string,unknown>};
async function verifiedPaymentDocuments(docs:readonly PaymentDocument[]):Promise<SavedPaymentCell[]>{
  const rows=docs.map(d=>decode(d.data()));
  if(new Set(rows.map(row=>JSON.stringify([row.teamId,row.period,row.key]))).size!==rows.length)
    throw Error('Trùng ID ô thanh toán; cần đối chiếu.');
  await Promise.all(rows.map(async(row,i)=>{
    if(docs[i].id!==await cellId(row.teamId,row.period,row.key))throw Error('ID ô thanh toán không khớp.');
  }));
  return rows;
}
// Every snapshot invalidates any preceding async hash validation, including
// metadata-only cache or pending-write snapshots. Fail closed until verified.
export function watchProjectPaymentCells(projectId:string,uid:string,onData:(rows:SavedPaymentCell[])=>void,onError:(error:unknown)=>void,onUnconfirmed:()=>void):Unsubscribe{
  identity(projectId,uid);
  let active=true,generation=0,disposed=false;
  const stop=onSnapshot(collection(db,'projects',projectId,PAYMENT_CELLS_COLLECTION),{includeMetadataChanges:true},async snapshot=>{
    if(!active)return;
    const currentGeneration=++generation;
    const current=()=>active&&generation===currentGeneration;
    try{
      onUnconfirmed();
      if(!current()||snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
      identity(projectId,uid);
      const rows=await verifiedPaymentDocuments(snapshot.docs);
      if(!current())return;
      identity(projectId,uid);
      onData(rows);
    }catch(error){if(current())onError(error);}
  },error=>{
    if(!active)return;
    active=false;generation++;
    onError(error);
  });
  return ()=>{
    if(disposed)return;
    disposed=true;active=false;generation++;
    stop();
  };
}
async function readServerPaymentCells(projectId:string,uid:string,unconfirmedMessage:string):Promise<SavedPaymentCell[]>{
  identity(projectId,uid);
  const snapshot=await getDocsFromServer(collection(db,'projects',projectId,PAYMENT_CELLS_COLLECTION));
  identity(projectId,uid);
  if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)throw Error(unconfirmedMessage);
  const rows=await verifiedPaymentDocuments(snapshot.docs);
  identity(projectId,uid);
  return rows;
}
/** An export must read the server, not rely on a previously confirmed listener. */
export async function readVerifiedProjectPaymentCells(projectId:string,uid:string):Promise<SavedPaymentCell[]>{
  return readServerPaymentCells(projectId,uid,'Thanh toán chưa được máy chủ xác nhận.');
}
export async function persistPaymentCells(projectId:string,uid:string,teamId:string,edits:PaymentCellEdit[]){
  identity(projectId,uid);
  if(!safeId(teamId)||!edits.length||edits.length>200)throw Error('Nhóm ô thanh toán không hợp lệ.');
  const refs=await Promise.all(edits.map(async e=>{
    if(!isAdvancePeriod(e.period)||paymentCellType(e.key)!==e.type||e.key.length>2000||
      (e.after!==undefined&&!isPaymentCellValue(e.after,e.type)))throw Error('Ô thanh toán không hợp lệ.');
    return doc(db,'projects',projectId,PAYMENT_CELLS_COLLECTION,await cellId(teamId,e.period,e.key));
  }));
  if(new Set(refs.map(r=>r.id)).size!==refs.length)throw Error('Ô thanh toán bị trùng.');
  await runTransaction(db,async tx=>{
    identity(projectId,uid);
    const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)));
    const current=snapshots.map(s=>s.exists()?decode(s.data()):undefined);
    for(let i=0;i<edits.length;i++){
      const e=edits[i],row=current[i];
      if((row&&(row.teamId!==teamId||row.period!==e.period||row.key!==e.key||row.type!==e.type))||row?.value!==e.before)
        throw Error('Có ô thanh toán đã đổi trên thiết bị khác. Chưa lưu; kiểm tra lại số mới.');
    }
    identity(projectId,uid);
    for(let i=0;i<edits.length;i++){const e=edits[i];
      tx.set(refs[i],{teamId,period:e.period,cellKey:e.key,kind:e.type,value:e.after??null,
        revision:(current[i]?.revision??0)+1,updatedAt:serverTimestamp(),updatedByUid:uid});
    }
  });
}

/** Same-project JSON checkpoint. Null is an intentional cleared cell, not absence. */
export type PaymentBackupCell=Omit<SavedPaymentCell,'value'>&{value:string|number|null};
export async function readPaymentBackup(projectId:string,uid:string):Promise<PaymentBackupCell[]>{
  const rows=await readServerPaymentCells(projectId,uid,'Thanh toán chưa đồng bộ. Hãy chờ lưu xong.');
  return rows.map(row=>({...row,value:row.value??null}));
}
export function validatePaymentBackup(raw:unknown):PaymentBackupCell[]{
  if(!Array.isArray(raw))throw Error('Danh sách sao lưu thanh toán không hợp lệ.');
  const rows=raw.map(x=>{
    if(!x||typeof x!=='object'||!Object.prototype.hasOwnProperty.call(x,'value'))throw Error('Thiếu giá trị ô thanh toán.');
    const row=decode({...x,cellKey:x.key,kind:x.type});
    return {...row,value:row.value??null};
  });
  if(new Set(rows.map(r=>JSON.stringify([r.teamId,r.period,r.key]))).size!==rows.length)throw Error('Trùng ô thanh toán trong bản sao.');
  return rows;
}
export async function restoreMissingPaymentBackup(projectId:string,uid:string,input:unknown):Promise<number>{
  identity(projectId,uid);
  const rows=validatePaymentBackup(input);
  if(!rows.length)return 0;
  // Validate every needed dependency before the first batch. Never discover an
  // already missing team only after committing the earlier 100 cells.
  const [live,teams]=await Promise.all([
    readPaymentBackup(projectId,uid),
    getDocsFromServer(collection(db,'projects',projectId,'teams')),
  ]);
  identity(projectId,uid);
  if(teams.metadata.fromCache||teams.metadata.hasPendingWrites)throw Error('Danh sách đội chưa đồng bộ.');
  const activeIds=new Set(teams.docs.filter(row=>row.data().deleted!==true&&row.data().deletedAt==null).map(row=>row.id));
  const plan=planMissingPaymentRows(rows,live,activeIds);
  assertPaymentRestoreTeams(plan);
  let created=0;
  // Group by exact team ID to stay below Firestore's rule-access budget even
  // when restoring a project with many different construction teams.
  const byTeam=new Map<string,PaymentBackupCell[]>();
  for(const row of plan.missing){
    const group=byTeam.get(row.teamId)||[];group.push(row);byTeam.set(row.teamId,group);
  }
  for(const [teamId,group] of byTeam){
    for(let offset=0;offset<group.length;offset+=100){
      const page=group.slice(offset,offset+100);
      const refs=await Promise.all(page.map(async r=>doc(db,'projects',projectId,PAYMENT_CELLS_COLLECTION,await cellId(r.teamId,r.period,r.key))));
      created+=await runTransaction(db,async tx=>{
        identity(projectId,uid);
        const [team,...existing]=await Promise.all([
          tx.get(doc(db,'projects',projectId,'teams',teamId)),
          ...refs.map(ref=>tx.get(ref)),
        ]);
        const needsWrite=existing.some(row=>!row.exists());
        if(needsWrite&&(!team.exists()||team.data()?.deleted===true||team.data()?.deletedAt!=null))
          throw Error('Đội '+teamId+' không còn hoạt động. Dừng ghi các ô còn thiếu; các ô đã ghi trước đó được giữ nguyên.');
        let count=0;
        page.forEach((r,i)=>{
          if(existing[i].exists()){
            const current=decode(existing[i].data()!);
            if(current.teamId!==r.teamId||current.period!==r.period||current.key!==r.key||current.type!==r.type)
              throw Error('ID ô thanh toán không còn khớp. Dừng ghi.');
            return;
          }
          tx.set(refs[i],{teamId:r.teamId,period:r.period,cellKey:r.key,kind:r.type,value:r.value,revision:1,updatedAt:serverTimestamp(),updatedByUid:uid});count++;
        });
        return count;
      });
    }
  }
  return created;
}
