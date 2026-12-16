import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { collection, doc, getDocFromServer, getDocsFromServer, query as firestoreQuery, where } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from '../lib/firebase';
import { downloadPhotoBlobFromCloud } from '../lib/photoCloudSync';
import { downloadFloorPlanBlobFromCloud, isFloorPlanCloudBinaryReady } from '../lib/floorPlanImageSync';
import type { FloorPlan } from '../types';
import { isPhotoSharedCloudReady, type PhotoAttachment } from '../utils/photoStorage';
import { saveBlobToDownloads } from '../utils/fileExport';
import { collectLibraryRows, searchLibraryRows, librarySourceLabel, safeLibraryFileName, imageFileExtension, makePhotoLibraryZip, libraryCsv, LIBRARY_BATCH_LIMIT, LIBRARY_BYTES_LIMIT, type LibraryParents, type LibraryRow } from '../utils/projectPhotoLibrary';

interface Props extends LibraryParents { projectId:string; accessUid:string; projectName:string; }
const PAGE_SIZE=12;
const safeMime = (mime:string) => ['image/jpeg','image/png','image/webp','image/gif','image/bmp','image/avif','image/heic'].includes(mime);
const isCurrentUser = (uid:string) => Boolean(uid && getCurrentRealFirebaseUser()?.uid===uid && navigator.onLine);
function assertPhotoScope(photo:PhotoAttachment, row:LibraryRow, projectId:string) {
  if(photo.id!==row.photo.id || photo.projectId!==projectId || photo.entityId!==row.photo.entityId || photo.entityType!==row.source || photo.category!==row.photo.category || photo.deleted || photo.deletedAt || photo.binaryUploadState==='deleted' || !isPhotoSharedCloudReady(photo)) throw Error('Ảnh không còn thuộc phạm vi được xem.');
}
export const ProjectPhotoLibrary: React.FC<Props> = ({projectId,accessUid,projectName,crewRecords,defects,inventory,floorPlans}) => {
  const [photos,setPhotos]=useState<PhotoAttachment[]>([]);
  const [listVerified,setListVerified]=useState(false);
  const [source,setSource]=useState('all'),[query,setQuery]=useState(''),[floor,setFloor]=useState(''),[team,setTeam]=useState('');
  const [page,setPage]=useState(0),[selected,setSelected]=useState<string[]>([]);
  const [loading,setLoading]=useState(true),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false);
  const [view,setView]=useState<{id:string;url:string}|null>(null),[viewLoading,setViewLoading]=useState(false);
  const alive=useRef(false),generation=useRef(0),viewGeneration=useRef(0),viewUrl=useRef(''),busyRef=useRef(false);
  const rows=useMemo(()=>collectLibraryRows(projectId,photos,{crewRecords,defects,inventory,floorPlans},listVerified ? floorPlans.filter(isFloorPlanCloudBinaryReady) : []),[projectId,photos,crewRecords,defects,inventory,floorPlans,listVerified]);
  const rowRef=useRef(rows);rowRef.current=rows;
  const allowed=()=>alive.current && isCurrentUser(accessUid);
  const ensure=()=>{if(!allowed())throw Error('Phiên truy cập dự án đã thay đổi hoặc mất mạng.');};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;viewGeneration.current++;if(viewUrl.current)URL.revokeObjectURL(viewUrl.current);};},[projectId,accessUid]);
  useEffect(()=>{
    const token=++generation.current;setLoading(true);setListVerified(false);setPhotos([]);setSelected([]);setView(null);setViewLoading(false);viewGeneration.current++;if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}setMessage('');
    (async()=>{try{
      ensure();
      const snap=await getDocsFromServer(firestoreQuery(collection(db,'projects',projectId,'photos'),where('entityType','in',['crewRecord','defect','inventory'])));
      ensure();if(token!==generation.current)return;
      const items=snap.docs.flatMap(d=>{
        const data=d.data() as PhotoAttachment;
        if(d.metadata.hasPendingWrites || (data.id && data.id!==d.id) || data.projectId!==projectId || !isPhotoSharedCloudReady(data))return [];
        return [{...data,id:d.id}];
      });
      setPhotos(items);setListVerified(true);
    }catch(e){if(allowed()&&token===generation.current)setMessage('Không đọc được danh sách ảnh đã xác minh. Hãy thử tải lại.');}
    finally{if(allowed()&&token===generation.current)setLoading(false);}})();
    return()=>{generation.current++;};
  },[projectId,accessUid,refresh]);
  useEffect(()=>{const hide=()=>{generation.current++;setLoading(false);setListVerified(false);setPhotos([]);setSelected([]);setView(null);viewGeneration.current++;if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}setMessage('Mất mạng: đóng thư viện hoặc tải lại khi kết nối.');};window.addEventListener('offline',hide);return()=>window.removeEventListener('offline',hide);},[]);
  const filtered=useMemo(()=>searchLibraryRows(rows,source,query,floor,team),[rows,source,query,floor,team]);
  const pageCount=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)),actualPage=Math.min(page,pageCount-1);
  const visible=useMemo(()=>filtered.slice(actualPage*PAGE_SIZE,(actualPage+1)*PAGE_SIZE),[filtered,actualPage]);
  useEffect(()=>{setPage(0);},[source,query,floor,team]);
  useEffect(()=>{setSelected(old=>old.filter(id=>rows.some(r=>r.key===id)));if(view&&!rows.some(r=>r.key===view.id)){setView(null);viewGeneration.current++;if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}}},[rows,view]);
  // Image bytes are read only on explicit view/download actions, never on page/filter changes.
  async function readPhoto(row:LibraryRow):Promise<Blob>{
    ensure();
    if(row.source==='floorPlan'){
      const latest=await getDocFromServer(doc(db,'projects',projectId,'floor_plans',row.photo.entityId));ensure();
      if(!latest.exists()||latest.metadata.hasPendingWrites)throw Error('Mặt bằng không còn sẵn sàng.');
      const data=latest.data();const plan={...data,id:latest.id} as FloorPlan;
      if((data.id && data.id!==latest.id)||data.deleted||plan.deletedAt!=null||!isFloorPlanCloudBinaryReady(plan)||!rowRef.current.some(r=>r.key===row.key))throw Error('Mặt bằng không còn hiệu lực hoặc chưa đồng bộ ảnh.');
      // Existing cloud binary reader, no remote URL, local/stale cache or image transformation.
      const result=await downloadFloorPlanBlobFromCloud(projectId,plan);ensure();
      if(!rowRef.current.some(r=>r.key===row.key)||!result?.blob.size||!safeMime(result.blob.type))throw Error('Không tải được ảnh mặt bằng.');
      return result.blob;
    }
    const latest=await getDocFromServer(doc(db,'projects',projectId,'photos',row.photo.id));ensure();
    if(!latest.exists()||latest.metadata.hasPendingWrites)throw Error('Ảnh không còn sẵn sàng.');
    const meta={...latest.data(),id:latest.id} as PhotoAttachment;
    assertPhotoScope(meta,row,projectId);
    if(!rowRef.current.some(r=>r.key===row.key && r.photo.entityId===row.photo.entityId))throw Error('Bản ghi gốc không còn hiệu lực.');
    const parentCollection = {crewRecord:'crew_records',defect:'defects',inventory:'inventory'}[row.source];
    const parent = await getDocFromServer(doc(db,'projects',projectId,parentCollection,meta.entityId));ensure();
    if(!parent.exists() || parent.metadata.hasPendingWrites || parent.data().deleted || parent.data().deletedAt != null)throw Error('Bản ghi gốc không còn hiệu lực.');
    const blob=await downloadPhotoBlobFromCloud(projectId,meta.id,meta.mimeType);
    ensure();if(!rowRef.current.some(r=>r.key===row.key && r.photo.entityId===row.photo.entityId))throw Error('Bản ghi gốc đã thay đổi.');
    if(!blob?.size || !safeMime(blob.type))throw Error('Ảnh không tải được hoặc định dạng chưa hỗ trợ.');
    return blob;
  }
  const previewRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(view)previewRef.current?.scrollIntoView({block:'nearest'});},[view]);
  async function openPhoto(row:LibraryRow){
    const token=++viewGeneration.current;setView(null);setViewLoading(true);if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}
    try{const b=await readPhoto(row);if(!allowed()||token!==viewGeneration.current)return;const url=URL.createObjectURL(b);viewUrl.current=url;setView({id:row.key,url});}
    catch{if(allowed()&&token===viewGeneration.current)setMessage('Không tải được bản ảnh đầy đủ.');}
    finally{if(allowed()&&token===viewGeneration.current)setViewLoading(false);}
  }
  const viewed=rows.find(r=>r.key===view?.id);
  function toggle(id:string){setSelected(old=>old.includes(id)?old.filter(v=>v!==id):old.length>=LIBRARY_BATCH_LIMIT?old:[...old,id]);}
  async function download(ids:string[]){
    if(busyRef.current||!ids.length||ids.length>LIBRARY_BATCH_LIMIT)return;
    busyRef.current=true;setBusy(true);setMessage('');const chosen=ids.map(id=>rowRef.current.find(r=>r.key===id)).filter((r):r is LibraryRow=>Boolean(r));
    try{
      ensure();if(chosen.length!==ids.length)throw Error('Danh sách ảnh đã thay đổi, hãy chọn lại.');
      const items:{name:string;blob:Blob}[]=[],manifest:{row:LibraryRow;name:string}[]=[];let total=0;
      for(const [index,row] of chosen.entries()){
        ensure();setMessage('Đang tải '+(index+1)+'/'+chosen.length+' ảnh...');
        const blob=await readPhoto(row);total+=blob.size;if(total>LIBRARY_BYTES_LIMIT)throw Error('Vượt 100 MB, hãy tải ít ảnh hơn.');
        const name=safeLibraryFileName(String(index+1).padStart(2,'0')+'-'+librarySourceLabel[row.source]+'-'+row.photo.id.slice(0,50))+'.'+imageFileExtension(blob.type);
        items.push({name,blob});manifest.push({row,name});
      }
      ensure();
      if(items.length===1)await saveBlobToDownloads(items[0].blob,items[0].name,items[0].blob.type);
      else{const zip=await makePhotoLibraryZip([...items,{name:'Danh-sach-va-ghi-chu.csv',blob:libraryCsv(manifest)}]);ensure();await saveBlobToDownloads(zip,safeLibraryFileName(projectName)+'-anh-'+Date.now()+'.zip','application/zip');}
      if(allowed())setMessage('Đã xử lý tải '+items.length+' ảnh.');
    }catch(e){if(allowed())setMessage(e instanceof Error?e.message:'Tải ảnh thất bại.');}
    finally{busyRef.current=false;if(allowed())setBusy(false);}
  }
  const floors=Array.from(new Set<string>(rows.map(r=>r.floor).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'vi'));
  const teams=Array.from(new Set<string>(rows.map(r=>r.team).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'vi'));
  if(!isCurrentUser(accessUid))return <p>Thư viện ảnh cần kết nối và quyền dự án đã xác minh.</p>;
  return <div data-hnl-project-photo-library="true" className="min-w-0 space-y-3 text-xs text-slate-700">
    <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-5 text-slate-600">Hiển thị thông tin ảnh Mặt bằng, Quân số, Defect và phiếu kho đã đồng bộ, còn bản ghi gốc. Nhấn Xem ảnh hoặc Tải ảnh mới tải dữ liệu ảnh. Chưa gồm tin nhắn, ảnh chờ đồng bộ hoặc ảnh cũ chỉ có đường dẫn.</p>
    <div className="grid min-w-0 grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
      <input aria-label="Tìm ảnh" placeholder="Tìm tên, ghi chú, ID..." value={query} onChange={e=>setQuery(e.target.value)} className="col-span-2 min-w-0 min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"/>
      <select aria-label="Nguồn ảnh" value={source} onChange={e=>setSource(e.target.value)} className="min-w-0 min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"><option value="all">Tất cả nguồn</option>{Object.entries(librarySourceLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <button disabled={busy||loading} onClick={()=>setRefresh(n=>n+1)} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Tải lại</button>
      <select aria-label="Lọc tầng" value={floor} onChange={e=>setFloor(e.target.value)} className="min-w-0 min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"><option value="">Tất cả tầng</option>{floors.map(v=><option key={v}>{v}</option>)}</select>
      <select aria-label="Lọc đội" value={team} onChange={e=>setTeam(e.target.value)} className="min-w-0 min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"><option value="">Tất cả đội</option>{teams.map(v=><option key={v}>{v}</option>)}</select>
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
      <b className="mr-auto text-[11px] text-slate-700">{filtered.length}/{rows.length} ảnh · Đã chọn {selected.length}/{LIBRARY_BATCH_LIMIT}</b>
      <button disabled={busy||!visible.length} onClick={()=>setSelected(old=>Array.from(new Set([...old,...visible.map(r=>r.key)])).slice(0,LIBRARY_BATCH_LIMIT))} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Chọn trang này</button>
      <button disabled={busy} onClick={()=>setSelected([])} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Bỏ chọn</button>
      <button disabled={busy||!selected.length} onClick={()=>void download(selected)} className="min-h-10 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50">Tải ảnh đã chọn</button>
    </div>
    {message&&<p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-5 text-slate-700 break-words">{message}</p>}
    {viewLoading&&<p>Đang tải ảnh đầy đủ...</p>}
    {view&&viewed&&<div ref={previewRef} className="min-w-0 space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-hnl-library-full-preview="true">
      <div className="flex justify-between gap-2"><b className="text-[11px] leading-4 text-slate-600 break-words">{viewed.label}</b><button onClick={()=>{viewGeneration.current++;setView(null);if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}}} className="min-h-10 shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Đóng ảnh</button></div>
      <img src={view.url} alt="Ảnh đầy đủ" className="w-full max-h-[55dvh] object-contain rounded-xl bg-slate-50"/>
      <p>Ghi chú ảnh: {viewed.photo.caption || 'Chưa có'}</p><p>Ghi chú bản ghi: {viewed.parentNote || 'Chưa có'}</p>
      <button disabled={busy} onClick={()=>void download([view.id])} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Tải bản ảnh đầy đủ</button>
    </div>}
    {loading?<p>Đang đọc danh sách ảnh...</p>:!filtered.length?<p>Không có ảnh phù hợp.</p>:<div className="grid min-w-0 grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
      {visible.map(r=><article key={r.key} className={`flex min-w-0 flex-col gap-2 rounded-2xl border bg-white p-2.5 shadow-sm transition-colors ${selected.includes(r.key) ? 'border-indigo-300 ring-1 ring-indigo-200' : 'border-slate-200'}`}>
        <button disabled={viewLoading} onClick={()=>void openPhoto(r)} aria-label={'Xem '+r.label} className="flex min-h-20 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50"><ImageIcon className="h-6 w-6" aria-hidden="true"/><span>Xem ảnh</span><span className="font-normal text-slate-500">Nhấn để tải</span></button>
        <label className="flex min-h-8 items-center gap-2 text-[11px] font-semibold text-slate-700"><input className="h-4 w-4 shrink-0 accent-indigo-600" type="checkbox" checked={selected.includes(r.key)} disabled={busy||(!selected.includes(r.key)&&selected.length>=LIBRARY_BATCH_LIMIT)} onChange={()=>toggle(r.key)}/>Chọn ảnh</label>
        <p className="text-xs font-bold leading-5 text-slate-800 break-words">{librarySourceLabel[r.source]} · {r.label}</p>
        <p className="text-[11px] leading-4 text-slate-600 break-words">{r.floor||'Chưa rõ tầng'}{r.source!=='floorPlan'?' · '+(r.team||'Chưa rõ đội'):''}</p>
        <p className="text-[11px] leading-4 text-slate-600 break-words">{r.source==='floorPlan'?'Ngày tải bản vẽ':'Ngày bản ghi'}: {r.date||'Chưa rõ'}</p>
        {r.source==='floorPlan' && <p className="text-[11px] text-slate-600">Dung lượng: {r.photo.fileSize ? (r.photo.fileSize/1048576).toFixed(2)+' MB' : 'Chưa rõ'}</p>}
        <p className="text-[11px] leading-4 text-slate-600 break-words">Ghi chú ảnh: {r.photo.caption||'Chưa có'}</p>
        <p className="text-[11px] leading-4 text-slate-600 break-words">Ghi chú bản ghi: {r.parentNote||'Chưa có'}</p>
        <p className="break-all text-[10px] leading-4 text-slate-500">ID bản ghi: {r.photo.entityId}</p>
        <button disabled={busy} onClick={()=>void download([r.key])} className="mt-auto min-h-10 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50">Tải ảnh</button>
      </article>)}
    </div>}
    <div className="flex items-center justify-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2"><button disabled={actualPage===0} onClick={()=>setPage(actualPage-1)} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Trước</button><span>{actualPage+1}/{pageCount}</span><button disabled={actualPage+1>=pageCount} onClick={()=>setPage(actualPage+1)} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Sau</button></div>
  </div>;
};
