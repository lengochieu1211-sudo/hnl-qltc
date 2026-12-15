import React,{useEffect,useRef,useState} from 'react';
import {collection,getDocsFromServer,limit,query} from 'firebase/firestore';
import {onAuthStateChanged} from 'firebase/auth';
import {auth,db} from '../lib/firebaseBase';
import {buildMaterialOrderReadOnlyReview,type RawReviewDoc} from '../utils/materialOrderReadOnlyReview';
import {orderIdentityLabels} from '../utils/warehouseOrderIdentityPreview';
import type {WarehouseOrderValues} from '../utils/warehouseCatalogOrder';
// Review is not a rounded report: preserve all significant digits visible on mobile.
const exactDecimal=(n:number)=>String(n).replace('.',',');

type Review=ReturnType<typeof buildMaterialOrderReadOnlyReview>;
type RetainedRow={key:string;name:string;unit:string;values:WarehouseOrderValues};
const sameValues=(a:WarehouseOrderValues,b:WarehouseOrderValues)=>
  a.quantity===b.quantity&&a.kgPerUnit===b.kgPerUnit&&
  (a.quantityExpression||'')===(b.quantityExpression||'')&&
  (a.kgPerUnitExpression||'')===(b.kgPerUnitExpression||'');
/** One table. Default to the existing retained rows (including local-only
 * values); Cloud evidence never replaces a pending or different local value. */
export function MaterialOrderReviewTable({review,retainedRows}:{review?:Review;retainedRows?:readonly RetainedRow[]}){
  const [showAll,setShowAll]=useState(false);
  useEffect(()=>{setShowAll(false);},[review]);
  const cloudRows=review?.rows||[];
  const byKey=new Map(cloudRows.map(row=>[row.key,row]));
  const rows=retainedRows!==undefined&&!showAll
    ? retainedRows.map(row=>{
      const cloud=byKey.get(row.key);
      const matched=cloud&&sameValues(row.values,cloud.values);
      return {...row,active:false,preview:matched?cloud.preview:undefined,candidateIds:matched?cloud.candidateIds:[],
        localStatus:review?(cloud?'Dữ liệu máy khác Cloud – cần đồng bộ':'Chưa có dòng Cloud tương ứng'):'Chưa đối chiếu'};
    })
    : (showAll?cloudRows:cloudRows.filter(row=>row.preview.status!=='candidate')).map(row=>({...row,localStatus:''}));
  return <div className="space-y-2" data-hnl-material-id-review="readonly">
    {review&&<div className="space-y-1">
      <p className="font-semibold text-slate-800">Cloud: {review.rows.length} dòng · {review.rows.length-review.matched} cần đối chiếu.</p>
      {review.issues.length>0&&<p role="alert" className="text-rose-700 font-semibold">Có {review.issues.length} bản ghi chưa kiểm tra được. Không được dùng kết quả này để chuyển dữ liệu.</p>}
      <label className="flex min-h-10 items-center gap-2 text-slate-700"><input type="checkbox" checked={showAll} onChange={e=>setShowAll(e.target.checked)}/>{retainedRows!==undefined?'Xem tất cả dòng trên Cloud':'Hiển thị cả dòng có ID ứng viên'}</label>
      {retainedRows!==undefined&&showAll&&<p className="text-slate-600">Đang xem bản Cloud; bỏ chọn để quay về dữ liệu giữ lại tại máy.</p>}
    </div>}
    <div className="max-h-[42vh] overflow-auto rounded-lg border border-slate-200">
      <table className="w-max min-w-full border-collapse text-xs" data-hnl-material-id-review-table="true">
        <thead className="sticky top-0 bg-slate-100 text-slate-800"><tr>{['Vật tư cũ / ĐVT','SL đặt','Kg/ĐVT','Công thức gốc','Trạng thái / ID ứng viên'].map(label=><th scope="col" key={label} className="px-2 py-2 text-left whitespace-nowrap">{label}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.key} className="border-t border-slate-200">
          <td className="min-w-[155px] max-w-[240px] break-words px-2 py-2"><b>{row.name}</b><span className="block text-slate-500">{row.unit}{row.active?'':' · Ngoài danh mục'}</span></td>
          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{exactDecimal(row.values.quantity)}</td>
          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{row.values.kgPerUnit===null?'—':exactDecimal(row.values.kgPerUnit)}</td>
          <td className="min-w-[110px] max-w-[220px] break-words px-2 py-2">{[row.values.quantityExpression,row.values.kgPerUnitExpression].filter(Boolean).join(' · ')||'—'}</td>
          <td className="min-w-[200px] max-w-[300px] break-words px-2 py-2"><span className="font-semibold">{row.preview?orderIdentityLabels[row.preview.status]:row.localStatus}</span>
          {row.preview?.candidate&&<span className="block text-slate-600">{row.preview.candidate.name} · {row.preview.candidate.unit}</span>}
          {row.candidateIds.length>0&&<details className="mt-1"><summary className="cursor-pointer text-[10px] text-slate-600">Xem ID ({row.candidateIds.length})</summary>{row.candidateIds.map(id=><span key={id} className="block break-all font-mono text-[10px] text-slate-600">{id}</span>)}</details>}
          </td>
        </tr>)}
        {rows.length===0&&<tr><td colSpan={5} className="p-3 text-center text-slate-500">Không có dòng trong bộ lọc.</td></tr>}</tbody>
      </table>
    </div>
  </div>;
}
export function MaterialOrderReadOnlyReview({projectId,canEdit,retainedRows}:{projectId:string;canEdit:boolean;retainedRows:readonly RetainedRow[]}){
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
  const currentReview=canEdit&&result?.scope===scope&&auth.currentUser?.uid===actor?result.review:undefined;
  return <section className="space-y-2 text-xs">
    {canEdit&&projectId&&actor&&<div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={()=>void inspect()} disabled={busy} className="min-h-10 rounded-lg border border-indigo-300 bg-white px-3 font-bold text-indigo-700 disabled:opacity-50">
        {busy?'Đang đối chiếu…':'Đối chiếu ID'}
      </button>
      <span className="text-slate-600">Chỉ xem, không thay đổi dữ liệu.</span>
    </div>}
    {canEdit&&error&&<p role="alert" className="text-rose-700">{error}</p>}
    <MaterialOrderReviewTable review={currentReview} retainedRows={retainedRows}/>
  </section>;
}
