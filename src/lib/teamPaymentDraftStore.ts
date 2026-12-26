import { collection, doc, onSnapshot, runTransaction, serverTimestamp, type Unsubscribe } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from './firebaseBase';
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
export function watchProjectPaymentCells(projectId:string,uid:string,onData:(rows:SavedPaymentCell[])=>void,onError:(error:unknown)=>void):Unsubscribe{
  identity(projectId,uid);
  return onSnapshot(collection(db,'projects',projectId,PAYMENT_CELLS_COLLECTION),{includeMetadataChanges:true},snapshot=>{
    if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
    try{
      identity(projectId,uid);
      const rows=snapshot.docs.map(row=>decode(row.data()));
      if(new Set(rows.map(row=>JSON.stringify([row.teamId,row.period,row.key]))).size!==rows.length)throw Error('Trùng ID ô thanh toán; cần đối chiếu.');
      onData(rows);
    }catch(error){onError(error);}
  },onError);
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
