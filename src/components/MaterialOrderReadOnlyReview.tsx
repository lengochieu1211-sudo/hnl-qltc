import React,{useEffect,useRef,useState} from 'react';
import {collection,getDocsFromServer,limit,query} from 'firebase/firestore';
import {onAuthStateChanged} from 'firebase/auth';
import {auth,db} from '../lib/firebaseBase';
import {buildMaterialOrderReadOnlyReview,type RawReviewDoc} from '../utils/materialOrderReadOnlyReview';
import {orderIdentityLabels} from '../utils/warehouseOrderIdentityPreview';
// Review is not a rounded report: preserve all significant digits visible on mobile.
const exactDecimal=(n:number)=>String(n).replace('.',',');

type Review=ReturnType<typeof buildMaterialOrderReadOnlyReview>;
/** Table only, no write actions; also used by the disposable browser fixture. */
export function MaterialOrderReviewTable({review}:{review:Review}){
  const [showAll,setShowAll]=useState(false);
  const rows=showAll?review.rows:review.rows.filter(row=>row.preview.status!=='candidate');
  return <div className="space-y-2" data-hnl-material-id-review="readonly">
    <p className="font-semibold text-slate-800">{review.rows.length} dòng đặt vật tư · {review.matched} dòng có ID ứng viên · {review.rows.length-review.matched} dòng cần đối chiếu · {review.retained} dòng ngoài danh mục.</p>
    <p className="text-slate-600">Kết quả chỉ đọc từ Cloud, không phải xác nhận chuyển đổi. Các bản nháp, đơn đặt hàng và công thức giữ nguyên.</p>
    {review.issues.length>0&&<p role="alert" className="text-rose-700 font-semibold">Có {review.issues.length} bản ghi chưa kiểm tra được. Không được dùng kết quả này để chuyển dữ liệu.</p>}
    <label className="flex min-h-10 items-center gap-2 text-slate-700"><input type="checkbox" checked={showAll} onChange={e=>setShowAll(e.target.checked)}/>Hiển thị cả dòng có ID ứng viên</label>
    <div className="max-h-[42vh] overflow-auto rounded-lg border border-slate-200">
      <table className="w-max min-w-full border-collapse text-xs" data-hnl-material-id-review-table="true">
        <thead className="sticky top-0 bg-slate-100 text-slate-800"><tr>{['Vật tư cũ / ĐVT','SL đặt','Kg/ĐVT','Công thức gốc','Trạng thái / ID ứng viên'].map(label=><th scope="col" key={label} className="px-2 py-2 text-left whitespace-nowrap">{label}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.key} className="border-t border-slate-200">
          <td className="min-w-[155px] max-w-[240px] break-words px-2 py-2"><b>{row.name}</b><span className="block text-slate-500">{row.unit}{row.active?'':' · Ngoài danh mục'}</span></td>
          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{exactDecimal(row.values.quantity)}</td>
          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{row.values.kgPerUnit===null?'—':exactDecimal(row.values.kgPerUnit)}</td>
          <td className="min-w-[110px] max-w-[220px] break-words px-2 py-2">{[row.values.quantityExpression,row.values.kgPerUnitExpression].filter(Boolean).join(' · ')||'—'}</td>
          <td className="min-w-[200px] max-w-[300px] break-words px-2 py-2"><span className="font-semibold">{orderIdentityLabels[row.preview.status]}</span>
          {row.preview.candidate&&<span className="block text-slate-600">{row.preview.candidate.name} · {row.preview.candidate.unit}</span>}
          {row.candidateIds.map(id=><span key={id} className="block break-all font-mono text-[10px] text-slate-600">{id}</span>)}
          </td>
        </tr>)}
        {rows.length===0&&<tr><td colSpan={5} className="p-3 text-center text-slate-500">Không có dòng trong bộ lọc.</td></tr>}</tbody>
      </table>
    </div>
  </div>;
}
export function MaterialOrderReadOnlyReview({projectId,canEdit}:{projectId:string;canEdit:boolean}){
  const [actor,setActor]=useState(auth.currentUser?.uid||'');
  const [result,setResult]=useState<{scope:string;review:Review}|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const generation=useRef(0);
  const scope=JSON.stringify([projectId,actor]);
  useEffect(()=>onAuthStateChanged(auth,user=>{
    generation.current++;setActor(user?.uid||'');setResult(null);setBusy(false);setError('');
  }),[]);
  useEffect(()=>{generation.current++;setResult(null);setError('');setBusy(false);return ()=>{generation.current++;};},[scope,canEdit]);
  const inspect=async()=>{
    if(!canEdit||!projectId||projectId.includes('/')||!actor||auth.currentUser?.uid!==actor)return;
    const request=++generation.current;setBusy(true);setError('');setResult(null);
    try{
      const paths=['warehouse_order_drafts','material_norms','inventory'];
      const snapshots=await Promise.all(paths.map(path=>getDocsFromServer(query(collection(db,'projects',projectId,path),limit(5001)))));
      if(generation.current!==request||auth.currentUser?.uid!==actor)return;
      if(snapshots.some(s=>s.metadata.fromCache||s.metadata.hasPendingWrites||s.size>5000))throw Error('UNVERIFIED');
      const docs=snapshots.map(s=>s.docs.map(d=>({id:d.id,data:d.data()} as RawReviewDoc)));
      const review=buildMaterialOrderReadOnlyReview(projectId,docs[0],docs[1],docs[2]);
      setResult({scope,review});
    }catch{
      if(generation.current===request)setError('Chưa đọc được đủ dữ liệu Cloud để đối chiếu. Hãy kiểm tra kết nối và quyền dự án. Bản đặt hàng không bị thay đổi.');
    }finally{if(generation.current===request)setBusy(false);}
  };
  if(!canEdit||!projectId||!actor)return null;
  return <section className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={()=>void inspect()} disabled={busy} className="min-h-10 rounded-lg border border-indigo-300 bg-white px-3 font-bold text-indigo-700 disabled:opacity-50">
        {busy?'Đang đối chiếu…':'Đối chiếu ID vật tư (chỉ đọc)'}
      </button>
      <span className="text-slate-600">Không lưu hoặc chuyển đổi dữ liệu.</span>
    </div>
    {error&&<p role="alert" className="text-rose-700">{error}</p>}
    {result?.scope===scope&&auth.currentUser?.uid===actor&&<MaterialOrderReviewTable review={result.review}/>}
  </section>;
}
