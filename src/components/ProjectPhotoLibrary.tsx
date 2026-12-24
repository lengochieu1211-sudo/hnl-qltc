import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Search, Download, ChevronDown, Trash2, RotateCcw } from 'lucide-react';
import { collection, doc, getDocFromServer, getDocsFromServer, query as firestoreQuery, where } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from '../lib/firebase';
import { downloadPhotoBlobFromCloud } from '../lib/photoCloudSync';
import { downloadFloorPlanBlobFromCloud, isFloorPlanCloudBinaryReady } from '../lib/floorPlanImageSync';
import type { FloorPlan } from '../types';
import { isPhotoSharedCloudReady, type PhotoAttachment } from '../utils/photoStorage';
import { mutateLibraryPhoto } from '../lib/projectPhotoLibraryLifecycle';
import { formatDate, formatDateTime } from '../utils/dateFormatter';
import { confirmAsync } from '../utils/confirmAsync';
import type { UserRole } from '../utils/securityUtils';
import { canMutateLibraryRow, photoTrashExpiry, type LibraryMutation } from '../utils/projectPhotoLibrary';
import { QuickSortBar } from './QuickSortBar';
import { QuickViewBar, QuickViewSortToolbar } from './QuickViewSortToolbar';
import { useViewPreferences } from '../hooks/useViewPreferences';
import { saveBlobToDownloads } from '../utils/fileExport';
import { collectLibraryRows, libraryFilterValues, searchLibraryRows, librarySourceLabel, safeLibraryFileName, imageFileExtension, makePhotoLibraryZip, libraryCsv, LIBRARY_BATCH_LIMIT, LIBRARY_BYTES_LIMIT, type LibraryParents, type LibraryRow, libraryPage, libraryViewLabels, sortLibraryRows, type LibraryViewMode, type LibraryPageSize, type LibrarySort, librarySelectionInFilter, libraryFileName, formatLibraryBytes, libraryRowDate } from '../utils/projectPhotoLibrary';

export type PhotoTrashPurgeRequest = {projectId:string;accessUid:string;token:number;targets:readonly LibraryRow[]};
interface Props extends LibraryParents {
  projectId:string; accessUid:string; projectName:string; userRole?:UserRole;
  scope?:'active'|'trash'; refreshToken?:number; externalBusy?:boolean;
  retentionDays?:number; purgeRequest?:PhotoTrashPurgeRequest|null;
  onTrashState?:(projectId:string,accessUid:string,targets:readonly LibraryRow[],ready:boolean,mutating:boolean)=>void;
}
// v2 resets the old implicit large-icon preference once; later user choices persist.
const VIEW_PREF='hnl:photo-library:view-mode:v2';
// The library intentionally offers view and sorting even for one image.
const LIBRARY_VIEW_MIN_ITEMS=0;
const navButton='min-h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-slate-700 disabled:opacity-40 focus-visible:outline-offset-[-2px] sm:focus-visible:outline-offset-2';
const actionButton='inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50';
// Use the actual panel width (not the window breakpoint) so card actions always fit.
const iconGrid: Record<'extra-large'|'large'|'medium'|'small',string> = {'extra-large':'grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))]',large:'grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))]',medium:'grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))]',small:'grid-cols-[repeat(auto-fill,minmax(min(100%,132px),1fr))]'};
const lifecycleButton=(restore:boolean)=>restore?'border-emerald-200 text-emerald-700 hover:bg-emerald-50':'border-rose-200 text-rose-700 hover:bg-rose-50';
const safeMime = (mime:string) => ['image/jpeg','image/png','image/webp','image/gif','image/bmp','image/avif','image/heic'].includes(mime);
const isCurrentUser = (uid:string) => Boolean(uid && getCurrentRealFirebaseUser()?.uid===uid && navigator.onLine);
const THUMB_MAX_BYTES=25*1024*1024, THUMB_MAX_SIDE=384, THUMB_CACHE_LIMIT=48;
// In-memory previews only. The existing authorized binary reader remains the sole read path.
async function makeLibraryThumbnail(blob:Blob,active:()=>boolean):Promise<Blob>{
  if(!active()||blob.size>THUMB_MAX_BYTES)throw Error('Preview unavailable');
  const source=URL.createObjectURL(blob);
  try{
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('Unsupported image'));image.src=source;});
    if(!active()||!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40_000_000)throw Error('Preview unavailable');
    const scale=Math.min(1,THUMB_MAX_SIDE/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Preview unavailable');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Preview unavailable')),'image/jpeg',0.78));
  }finally{URL.revokeObjectURL(source);}
}
class LibraryThumbnailPool{
  private running=0;
  private queue:Array<()=>void>=[];
  private cache=new Map<string,Blob>();
  clear(){this.cache.clear();}
  private pump(){while(this.running<2&&this.queue.length)this.queue.shift()?.();}
  request(key:string,load:(active:()=>boolean)=>Promise<Blob>,allowed:()=>boolean,done:(blob:Blob|null)=>void){
    let cancelled=false;
    const active=()=>!cancelled&&allowed();
    const start=()=>{
      if(!active())return;
      const existing=this.cache.get(key);
      if(existing){this.cache.delete(key);this.cache.set(key,existing);done(existing);return;}
      this.running++;
      void (async()=>{
        try{const thumb=await load(active);if(!active())return;
          this.cache.set(key,thumb);while(this.cache.size>THUMB_CACHE_LIMIT){const oldest=this.cache.keys().next().value;if(oldest===undefined)break;this.cache.delete(oldest);}
          done(thumb);
        }catch{if(active())done(null);}
        finally{this.running--;this.pump();}
      })();
    };
    this.queue.push(start);this.pump();
    return()=>{cancelled=true;const i=this.queue.indexOf(start);if(i>=0)this.queue.splice(i,1);};
  }
}
function LibraryThumbnail({rowKey,pool,load,allowed,fallback}:{rowKey:string;pool:LibraryThumbnailPool;load:(active:()=>boolean)=>Promise<Blob>;allowed:()=>boolean;fallback:React.ReactNode}){
  const target=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false),[url,setUrl]=useState(''),[failed,setFailed]=useState(false);
  const latest=useRef({load,allowed});latest.current={load,allowed};
  useEffect(()=>{
    if(!target.current||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>setVisible(entries.some(e=>e.isIntersecting)),{threshold:0});
    observer.observe(target.current);return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    setUrl('');setFailed(false);if(!visible)return;
    let objectUrl='';
    const cancel=pool.request(rowKey,active=>latest.current.load(active),()=>latest.current.allowed(),blob=>{
      if(!blob){setFailed(true);return;}
      objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
    });
    return()=>{cancel();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[pool,rowKey,visible]);
  return <div ref={target} className="absolute inset-0 flex items-center justify-center" data-hnl-library-thumbnail={rowKey}>
    {visible&&url&&!failed?<img src={url} alt="" decoding="async" data-hnl-library-thumbnail-image="true" onError={()=>setFailed(true)} className="h-full w-full object-contain"/>:fallback}
  </div>;
}
function assertPhotoScope(photo:PhotoAttachment, row:LibraryRow, projectId:string) {
  if(photo.id!==row.photo.id || photo.projectId!==projectId || photo.entityId!==row.photo.entityId || photo.entityType!==row.source || photo.category!==row.photo.category || photo.deleted || photo.deletedAt || photo.binaryUploadState==='deleted' || !isPhotoSharedCloudReady(photo)) throw Error('Ảnh không còn thuộc phạm vi được xem.');
}
export const ProjectPhotoLibrary: React.FC<Props> = ({projectId,accessUid,projectName,userRole='VIEWER',crewRecords,defects,inventory,floorPlans,scope='active',refreshToken=0,externalBusy=false,retentionDays=7,purgeRequest,onTrashState}) => {
  const showDeleted=scope==='trash';
  const mutation:LibraryMutation=showDeleted?'restore':'delete';
  const roleRef=useRef(userRole);roleRef.current=userRole;
  const mutationLock=useRef(false);
  const [mutating,setMutating]=useState(false);
  const [photos,setPhotos]=useState<PhotoAttachment[]>([]);
  const [listVerified,setListVerified]=useState(false);
  const [source,setSource]=useState<string[]>([]),[query,setQuery]=useState(''),[floor,setFloor]=useState<string[]>([]),[team,setTeam]=useState<string[]>([]);
  const [openFilter,setOpenFilter]=useState<'source'|'floor'|'team'|null>(null);
  const filterRoot=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!openFilter)return;
    const dismissOutside=(event:PointerEvent|FocusEvent)=>{
      const activeFilter=filterRoot.current?.querySelector('[data-hnl-library-filter="'+openFilter+'"]');
      if(event.target instanceof Node&&!activeFilter?.contains(event.target))setOpenFilter(null);
    };
    const dismissEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpenFilter(null);filterRoot.current?.querySelector<HTMLButtonElement>('[data-hnl-library-filter="'+openFilter+'"] button[aria-expanded]')?.focus({preventScroll:true});}};
    document.addEventListener('pointerdown',dismissOutside,true);
    document.addEventListener('focusin',dismissOutside,true);
    document.addEventListener('keydown',dismissEscape,true);
    return()=>{document.removeEventListener('pointerdown',dismissOutside,true);document.removeEventListener('focusin',dismissOutside,true);document.removeEventListener('keydown',dismissEscape,true);};
  },[openFilter]);
  const [page,setPage]=useState(1),[selectedIds,setSelected]=useState<string[]>([]);
  const [pageSize,setPageSize]=useState<LibraryPageSize>(30),[sort,setSort]=useState<LibrarySort>('date'),[descending,setDescending]=useState(true);
  const [preferredMode,setMode]=useViewPreferences<LibraryViewMode>(VIEW_PREF,libraryViewLabels,'list');
  const mode=showDeleted?'list':preferredMode;
  const [loading,setLoading]=useState(true),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false);
  const [view,setView]=useState<{id:string;url:string}|null>(null),[viewLoading,setViewLoading]=useState(false);
  const [online,setOnline]=useState(()=>navigator.onLine);
  const alive=useRef(false),generation=useRef(0),viewGeneration=useRef(0),downloadGeneration=useRef(0),viewUrl=useRef(''),busyRef=useRef(false);
  const rows=useMemo(()=>collectLibraryRows(projectId,photos,{crewRecords,defects,inventory,floorPlans},listVerified ? floorPlans.filter(isFloorPlanCloudBinaryReady) : [],showDeleted),[projectId,photos,crewRecords,defects,inventory,floorPlans,listVerified,showDeleted]);
  const rowRef=useRef(rows);rowRef.current=rows;
  const thumbnailPool=useMemo(()=>new LibraryThumbnailPool(),[projectId,accessUid,refresh,showDeleted]);
  const thumbnailScope=JSON.stringify([projectId,accessUid,refresh,showDeleted]);
  const thumbnailScopeRef=useRef(thumbnailScope);thumbnailScopeRef.current=thumbnailScope;
  const thumbnailKey=(r:LibraryRow)=>JSON.stringify([r.key,r.photo.entityId,r.photo.updatedAt,r.photo.revision,r.source==='floorPlan'?floorPlans.find(f=>f.id===r.photo.id)?.imageRevision:null]);
  const activeThumbnailKeys=useRef(new Set<string>());activeThumbnailKeys.current=new Set(rows.map(thumbnailKey));
  const allowed=()=>alive.current && isCurrentUser(accessUid) && (!showDeleted || roleRef.current==='ADMIN');
  const ensure=()=>{if(!allowed())throw Error('Phiên truy cập dự án đã thay đổi hoặc mất mạng.');};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;viewGeneration.current++;downloadGeneration.current++;if(viewUrl.current)URL.revokeObjectURL(viewUrl.current);};},[projectId,accessUid]);
  useEffect(()=>{
    const token=++generation.current;setLoading(true);setListVerified(false);setPhotos([]);setSelected([]);setView(null);setViewLoading(false);viewGeneration.current++;downloadGeneration.current++;busyRef.current=false;setBusy(false);if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}setMessage('');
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
    finally{if(alive.current&&token===generation.current)setLoading(false);}})();
    return()=>{generation.current++;};
  },[projectId,accessUid,refresh,refreshToken,showDeleted,userRole]);
  useEffect(()=>{
    const hide=()=>{
      // Invalidate unfinished reads even if the network returns before they resolve.
      generation.current++;viewGeneration.current++;downloadGeneration.current++;
      busyRef.current=false;setBusy(false);setViewLoading(false);setOnline(false);
      setOpenFilter(null);setLoading(false);setListVerified(false);setPhotos([]);setSelected([]);setView(null);
      if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}
      setMessage('Mất mạng: đóng thư viện hoặc tải lại khi kết nối.');
    };
    const reconnect=()=>setOnline(true); // Require a fresh, authorized list via Tải lại.
    window.addEventListener('offline',hide);window.addEventListener('online',reconnect);
    return()=>{window.removeEventListener('offline',hide);window.removeEventListener('online',reconnect);};
  },[]);
  useEffect(()=>{
    if(showDeleted)onTrashState?.(projectId,accessUid,online&&listVerified?rows:[],online&&listVerified&&userRole==='ADMIN',mutating);
  },[showDeleted,projectId,accessUid,rows,online,listVerified,userRole,mutating,onTrashState]);
  const filtered=useMemo(()=>sortLibraryRows(searchLibraryRows(rows,source,query,floor,team),sort,descending),[rows,source,query,floor,team,sort,descending]);
  const selected=useMemo(()=>librarySelectionInFilter(selectedIds,filtered),[selectedIds,filtered]);
  // Derived selection is safe immediately, before the effect prunes hidden IDs.
  useEffect(()=>{setSelected(old=>{const next=librarySelectionInFilter(old,filtered);return next.length===old.length&&next.every((id,i)=>id===old[i])?old:next;});},[filtered]);
  const pagination=useMemo(()=>libraryPage(filtered,page,pageSize),[filtered,page,pageSize]);
  const {page:actualPage,count:pageCount,start,end,visible}=pagination;
  useEffect(()=>{setPage(1);},[source,query,floor,team,sort,descending,pageSize]);
  useEffect(()=>{if(page!==actualPage)setPage(actualPage);},[page,actualPage]);
  useEffect(()=>{if(view&&!rows.some(r=>r.key===view.id)){setView(null);viewGeneration.current++;if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}}},[rows,view]);
  async function readPhoto(row:LibraryRow,active:()=>boolean=()=>true):Promise<Blob>{
    const verify=()=>{ensure();if(!active())throw Error('Preview cancelled');};
    verify();
    if(row.source==='floorPlan'){
      const latest=await getDocFromServer(doc(db,'projects',projectId,'floor_plans',row.photo.entityId));verify();
      if(!latest.exists()||latest.metadata.hasPendingWrites)throw Error('Mặt bằng không còn sẵn sàng.');
      const data=latest.data();const plan={...data,id:latest.id} as FloorPlan;
      if((data.id && data.id!==latest.id)||data.deleted||plan.deletedAt!=null||!isFloorPlanCloudBinaryReady(plan)||!rowRef.current.some(r=>r.key===row.key))throw Error('Mặt bằng không còn hiệu lực hoặc chưa đồng bộ ảnh.');
      // Existing cloud binary reader, no remote URL, local/stale cache or image transformation.
      const result=await downloadFloorPlanBlobFromCloud(projectId,plan);verify();
      if(!rowRef.current.some(r=>r.key===row.key)||!result?.blob.size||!safeMime(result.blob.type))throw Error('Không tải được ảnh mặt bằng.');
      return result.blob;
    }
    const latest=await getDocFromServer(doc(db,'projects',projectId,'photos',row.photo.id));verify();
    if(!latest.exists()||latest.metadata.hasPendingWrites)throw Error('Ảnh không còn sẵn sàng.');
    const data=latest.data();
    if(data.id && data.id!==latest.id)throw Error('ID ảnh không khớp với bản ghi đã xác minh.');
    const meta={...data,id:latest.id} as PhotoAttachment;
    assertPhotoScope(meta,row,projectId);
    if(!rowRef.current.some(r=>r.key===row.key && r.photo.entityId===row.photo.entityId))throw Error('Bản ghi gốc không còn hiệu lực.');
    const parentCollection = {crewRecord:'crew_records',defect:'defects',inventory:'inventory'}[row.source];
    const parent = await getDocFromServer(doc(db,'projects',projectId,parentCollection,meta.entityId));verify();
    if(!parent.exists() || parent.metadata.hasPendingWrites || parent.data().deleted || parent.data().deletedAt != null)throw Error('Bản ghi gốc không còn hiệu lực.');
    const blob=await downloadPhotoBlobFromCloud(projectId,meta.id,meta.mimeType);
    verify();if(!rowRef.current.some(r=>r.key===row.key && r.photo.entityId===row.photo.entityId))throw Error('Bản ghi gốc đã thay đổi.');
    if(!blob?.size || !safeMime(blob.type))throw Error('Ảnh không tải được hoặc định dạng chưa hỗ trợ.');
    return blob;
  }
  const mayPreview=(key:string)=>!showDeleted && thumbnailScopeRef.current===thumbnailScope && allowed() && activeThumbnailKeys.current.has(key);
  async function readThumbnail(row:LibraryRow,key:string,active:()=>boolean){
    const token=generation.current;
    const valid=()=>active()&&token===generation.current&&mayPreview(key);
    if(!valid()||(row.photo.fileSize||0)>THUMB_MAX_BYTES)throw Error('Preview unavailable');
    const blob=await readPhoto(row,valid);
    return makeLibraryThumbnail(blob,valid);
  }
  const previewRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(view)previewRef.current?.scrollIntoView({block:'nearest'});},[view]);
  async function openPhoto(row:LibraryRow){
    const token=++viewGeneration.current;setView(null);setViewLoading(true);if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}
    const active=()=>allowed()&&token===viewGeneration.current;
    try{const b=await readPhoto(row,active);if(!active())return;const url=URL.createObjectURL(b);viewUrl.current=url;setView({id:row.key,url});}
    catch{if(allowed()&&token===viewGeneration.current)setMessage('Không tải được bản ảnh đầy đủ.');}
    finally{if(alive.current&&token===viewGeneration.current)setViewLoading(false);}
  }
  const viewed=rows.find(r=>r.key===view?.id);
  const displayDate=(r:LibraryRow)=>formatDate(libraryRowDate(r))||'—';
  function toggle(id:string){setSelected(old=>{const current=librarySelectionInFilter(old,filtered);return current.includes(id)?current.filter(v=>v!==id):librarySelectionInFilter([...current,id],filtered);});}
  async function download(ids:string[]){
    if(mutationLock.current||busyRef.current||!ids.length||ids.length>LIBRARY_BATCH_LIMIT)return;
    const token=++downloadGeneration.current;
    const active=()=>allowed()&&token===downloadGeneration.current;
    const check=()=>{if(!active())throw Error('Phiên tải ảnh đã thay đổi hoặc mất mạng.');};
    busyRef.current=true;setBusy(true);setMessage('');const chosen=ids.map(id=>rowRef.current.find(r=>r.key===id)).filter((r):r is LibraryRow=>Boolean(r));
    try{
      check();if(chosen.length!==ids.length)throw Error('Danh sách ảnh đã thay đổi, hãy chọn lại.');
      const items:{name:string;blob:Blob}[]=[],manifest:{row:LibraryRow;name:string}[]=[];let total=0;
      for(const [index,row] of chosen.entries()){
        check();setMessage('Đang tải '+(index+1)+'/'+chosen.length+' ảnh...');
        const blob=await readPhoto(row,active);check();total+=blob.size;if(total>LIBRARY_BYTES_LIMIT)throw Error('Vượt 100 MB, hãy tải ít ảnh hơn.');
        const name=safeLibraryFileName(String(index+1).padStart(2,'0')+'-'+librarySourceLabel[row.source]+'-'+row.photo.id.slice(0,50))+'.'+imageFileExtension(blob.type);
        items.push({name,blob});manifest.push({row,name});
      }
      check();
      if(items.length===1)await saveBlobToDownloads(items[0].blob,items[0].name,items[0].blob.type);
      else{const zip=await makePhotoLibraryZip([...items,{name:'Danh-sach-va-ghi-chu.csv',blob:libraryCsv(manifest)}]);check();await saveBlobToDownloads(zip,safeLibraryFileName(projectName)+'-anh-'+Date.now()+'.zip','application/zip');}
      if(active())setMessage('Đã xử lý tải '+items.length+' ảnh.');
    }catch(e){if(active())setMessage(e instanceof Error?e.message:'Tải ảnh thất bại.');}
    finally{if(token===downloadGeneration.current){busyRef.current=false;if(alive.current)setBusy(false);}}
  }
  const floors=libraryFilterValues(rows,'floor');
  const teams=libraryFilterValues(rows,'team');
  const canChange=(row:LibraryRow)=>listVerified && canMutateLibraryRow(userRole,row,mutation);
  const selectedRows=selected.map(id=>filtered.find(r=>r.key===id));
  const selectedCanChange=selectedRows.length>0 && selectedRows.every(r=>r && canChange(r));
  async function changePhotos(ids:string[],action:LibraryMutation=mutation,confirmedTargets?:readonly LibraryRow[]){
    if((externalBusy&&!confirmedTargets)||mutationLock.current||busyRef.current||viewLoading||!listVerified||!ids.length||(!confirmedTargets&&ids.length>LIBRARY_BATCH_LIMIT&&action!=='purge'))return;
    const chosen=confirmedTargets?[...confirmedTargets]:ids.map(id=>rowRef.current.find(r=>r.key===id));
    if(!chosen.every((r):r is LibraryRow=>Boolean(r && listVerified && canMutateLibraryRow(userRole,r,action))))return;
    const role=userRole, token=generation.current;
    const active=()=>allowed() && token===generation.current && roleRef.current===role;
    const verb=action==='delete'?'Xóa':action==='purge'?'Xóa vĩnh viễn':'Khôi phục';
    mutationLock.current=true;setMutating(true);
    try{
      const confirmed=confirmedTargets || await confirmAsync(action==='purge' ? 'Xóa vĩnh viễn '+chosen.length+' ảnh khỏi Thùng rác? Không thể khôi phục từ ứng dụng. Tệp Cloud được giữ để tránh mất ảnh dùng chung.' : action==='delete'
        ? 'Xóa '+chosen.length+' ảnh khỏi thư viện và bản ghi gốc? Nếu bật Thùng rác, ADMIN có thể khôi phục tại Cài đặt → Thùng rác. Không xóa bản ghi gốc.'
        : 'Khôi phục '+chosen.length+' ảnh về đúng bản ghi gốc?',{title:verb+' ảnh',confirmLabel:verb+' '+chosen.length+' ảnh',cancelLabel:'Hủy'});
      if(!confirmed||!active())return;
      let done=0;const failures:string[]=[];
      for(const row of chosen){
        if(!active())break;
        try{
          const result=await mutateLibraryPhoto(projectId,accessUid,row,action,active);
          done++;
          if(active())setPhotos(old=>old.map(p=>p.id===result.id?result:p));
        }catch(e){failures.push(row.photo.id+': '+(e instanceof Error?e.message:'Không thực hiện được.'));}
      }
      if(active()){
        setSelected([]);setMessage(verb+' thành công '+done+'/'+chosen.length+' ảnh.'+(failures.length?' '+failures.length+' ảnh chưa xử lý: '+failures.join('; '):''));
      }
    }finally{mutationLock.current=false;if(alive.current)setMutating(false);}
  }
  const seenPurgeToken=useRef(0);
  useEffect(()=>{
    if(!showDeleted||!purgeRequest||purgeRequest.projectId!==projectId||purgeRequest.accessUid!==accessUid||purgeRequest.token===seenPurgeToken.current)return;
    seenPurgeToken.current=purgeRequest.token;
    void changePhotos(purgeRequest.targets.map(r=>r.key),'purge',purgeRequest.targets);
  },[showDeleted,purgeRequest,projectId,accessUid]);
  const renderFilter=(kind:'source'|'floor'|'team',label:string,allLabel:string,options:readonly {value:string;label:string}[],values:string[],setValues:React.Dispatch<React.SetStateAction<string[]>>)=>{
    const selectedLabels=options.filter(o=>values.includes(o.value)).map(o=>o.label);
    const summary=values.length===0?allLabel:values.length===1?(selectedLabels[0]||values[0]):values.length+' '+(kind==='source'?'nguồn':kind==='floor'?'tầng':'đội');
    return <div className="relative min-w-0" data-hnl-library-filter={kind} aria-label={label}>
      <button type="button" aria-label={label} aria-expanded={openFilter===kind} onClick={()=>setOpenFilter(v=>v===kind?null:kind)} className="flex min-h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700">
        <span className="truncate">{summary}</span><ChevronDown data-open={openFilter===kind} className="hnl-disclosure-chevron h-4 w-4 shrink-0 text-slate-500" aria-hidden="true"/>
      </button>
      {openFilter===kind&&<div role="group" aria-label={'Chọn '+label.toLocaleLowerCase('vi')} data-hnl-library-filter-menu={kind} className="absolute inset-x-0 top-full z-40 mt-1 max-h-52 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-bold hover:bg-slate-50"><input type="checkbox" checked={values.length===0} onChange={()=>setValues([])}/>{allLabel}</label>
        {options.map(o=><label key={o.value} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50"><input type="checkbox" checked={values.includes(o.value)} onChange={()=>setValues(old=>old.includes(o.value)?old.filter(v=>v!==o.value):[...old,o.value])}/><span className="min-w-0 break-words">{o.label}</span></label>)}
      </div>}
    </div>;
  };
  function renderNavigation(position:'top'|'bottom'){
    return <nav aria-label={'Phân trang ảnh '+(position==='top'?'phía trên':'phía dưới')} data-hnl-library-pagination={position} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs">
      <span className="font-medium text-slate-600" aria-live="polite">{filtered.length?start+1:0}–{end} / {filtered.length} ảnh{position==='top'&&<> · Đã chọn {selected.length}/{LIBRARY_BATCH_LIMIT}{selected.some(id=>!visible.some(r=>r.key===id))&&<> · {selected.filter(id=>!visible.some(r=>r.key===id)).length} ở trang khác</>}{filtered.length!==rows.length&&<> · Tổng {rows.length} ảnh</>}</>}</span>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
        {position==='top' && <label className="flex shrink-0 items-center gap-1 text-slate-600"><span className="sm:hidden">Ảnh/tr</span><span className="hidden sm:inline">Ảnh/trang</span><select aria-label="Số ảnh mỗi trang" value={pageSize} onChange={e=>{const v=e.target.value;if(v==='all')setPageSize('all');else if(v==='30'||v==='50'||v==='100')setPageSize(Number(v) as LibraryPageSize);}} className="min-h-9 rounded-lg border border-slate-200 bg-white px-2"><option value="30">30</option><option value="50">50</option><option value="100">100</option><option value="all">Tất cả</option></select></label>}
        <div data-hnl-library-page-buttons="true" className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
        <button type="button" disabled={actualPage===1} onClick={()=>setPage(1)} className={navButton}>Đầu</button>
        <button type="button" disabled={actualPage===1} onClick={()=>setPage(actualPage-1)} className={navButton}>Trước</button>
        <span data-hnl-library-page="true" className="shrink-0 px-1 font-bold tabular-nums">{actualPage}/{pageCount}</span>
        <button type="button" disabled={actualPage===pageCount} onClick={()=>setPage(actualPage+1)} className={navButton}>Sau</button>
        <button type="button" disabled={actualPage===pageCount} onClick={()=>setPage(pageCount)} className={navButton}>Cuối</button>
        </div>
      </div>
      {position==='top'&&<div data-hnl-library-selection-actions="true" className="flex min-w-0 flex-wrap items-center gap-1">
      <button disabled={busy||mutating||!visible.length} onClick={()=>setSelected(old=>librarySelectionInFilter([...old,...visible.map(r=>r.key)],filtered))} className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{pageSize==='all'||new Set([...selected,...visible.map(r=>r.key)]).size>LIBRARY_BATCH_LIMIT?'Chọn tối đa 30 ảnh':'Chọn trang này'}</button>
      <button disabled={busy||mutating} onClick={()=>setSelected([])} className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Bỏ chọn</button>
      {!showDeleted&&<button disabled={busy||mutating||!selected.length} onClick={()=>void download(selected)} className="min-h-9 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50">Tải ảnh đã chọn</button>}
      {(userRole==='ADMIN'||userRole==='EDITOR')&&<button type="button" disabled={externalBusy||busy||mutating||viewLoading||!selectedCanChange} onClick={()=>void changePhotos(selected)} className={"min-h-9 rounded-xl border bg-white px-3 py-2 text-xs font-bold disabled:opacity-50 "+lifecycleButton(showDeleted)}>{showDeleted?'Khôi phục ảnh đã chọn':'Xóa ảnh đã chọn'}</button>}
      {!showDeleted&&selectedRows.some(r=>r?.source==='floorPlan')&&userRole!=='VIEWER'&&<span className="text-[11px] text-slate-500">Bỏ chọn mặt bằng để xóa ảnh.</span>}
      </div>}
    </nav>;
  }
  const checkbox=(r:LibraryRow)=><input aria-label={'Chọn '+r.label} className="h-4 w-4 shrink-0 accent-indigo-600" type="checkbox" checked={selected.includes(r.key)} disabled={busy||mutating||(!selected.includes(r.key)&&selected.length>=LIBRARY_BATCH_LIMIT)} onChange={()=>toggle(r.key)}/>;
  const viewButton=(r:LibraryRow)=>showDeleted?null:<button type="button" disabled={viewLoading||mutating} onClick={()=>void openPhoto(r)} aria-label={'Xem '+r.label} className={actionButton}><ImageIcon className="h-4 w-4" aria-hidden="true"/>Xem</button>;
  const downloadButton=(r:LibraryRow)=>showDeleted?null:<button type="button" disabled={busy||mutating} onClick={()=>void download([r.key])} aria-label="Tải ảnh" className={actionButton}><Download className="h-4 w-4" aria-hidden="true"/>Tải ảnh</button>;
  const mutationButton=(r:LibraryRow)=>canChange(r)?<button type="button" disabled={externalBusy||busy||mutating||viewLoading} onClick={()=>void changePhotos([r.key])} aria-label={(showDeleted?'Khôi phục ':'Xóa ')+r.label} className={"inline-flex min-h-9 max-w-full items-center gap-1 rounded-lg border bg-white px-2 text-xs font-semibold disabled:opacity-50 "+lifecycleButton(showDeleted)}>{showDeleted?<RotateCcw className="h-4 w-4"/>:<Trash2 className="h-4 w-4"/>}{showDeleted?'Khôi phục':'Xóa'}</button>:null;
  if(showDeleted&&userRole!=='ADMIN')return null;
  if(!online||!isCurrentUser(accessUid))return <p>{showDeleted?'Ảnh đã xóa cần kết nối và quyền ADMIN đã xác minh.':'Thư viện ảnh cần kết nối và quyền dự án đã xác minh.'}</p>;
  if(showDeleted){
    const sorted=sortLibraryRows(rows,'date',true);
    const overdue=sorted.filter(r=>{const expires=photoTrashExpiry(r.photo,retentionDays);return expires>0&&expires<=Date.now();});
    const disabled=externalBusy||mutating||loading||!listVerified;
    return <div data-hnl-project-photo-library="true" data-hnl-photo-scope="trash" className="min-w-0 space-y-2">
      {message&&<p role="status" className="break-words text-[11px] text-slate-600">{message}</p>}
      {loading?<p className="text-[10px] text-slate-500">Đang đọc ảnh đã xóa...</p>:!listVerified?<p className="text-[10px] text-slate-500">Chưa xác minh được danh sách ảnh.</p>:!sorted.length?<p className="text-[10px] text-slate-500">Không có ảnh đã xóa.</p>:<>
      {overdue.length>0&&<button type="button" disabled={disabled} onClick={()=>void changePhotos(overdue.map(r=>r.key),'purge')} className="min-h-10 rounded-lg border border-rose-200 bg-rose-50 px-3 text-[11px] font-bold text-rose-700 disabled:opacity-50">Dọn {overdue.length} ảnh quá hạn</button>}
      {sorted.map(r=>{
        const expiry=photoTrashExpiry(r.photo,retentionDays), past=expiry>0&&expiry<=Date.now();
        const days=expiry?Math.max(0,Math.ceil((expiry-Date.now())/86400000)):0;
        return <article key={r.key} data-hnl-library-row={r.key} data-hnl-trash-row="photo" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div data-hnl-trash-info="true" className="min-w-0 flex-1 break-words">
              <div className="text-[11px] font-bold leading-4 text-slate-800 break-words">{r.label}</div>
              <div className="text-[10px] text-slate-500 break-words">{librarySourceLabel[r.source]}{r.floor?' · '+r.floor:''}{r.team?' · '+r.team:''} · {r.photo.fileName||r.photo.id}</div>
              <div className="text-[10px] leading-4 text-slate-500 mt-0.5">{r.photo.deletedAt?formatDateTime(r.photo.deletedAt):'Chưa rõ ngày xóa'}{expiry?<> · <span className={past?'text-amber-700 font-semibold':''}>{past?'Quá hạn':'còn '+days+' ngày'}</span> · Hết hạn {formatDateTime(expiry)}</>:null}</div>
              {r.photo.updatedByEmail&&<div className="text-[10px] text-slate-500 break-all">Xóa bởi: {r.photo.updatedByEmail}</div>}
            </div>
            <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-2 py-1 rounded-md shrink-0">{formatLibraryBytes(r.photo.fileSize)}</span>
          </div>
          <div data-hnl-pc-v35-actions="trash-record" data-hnl-trash-actions="true" className="grid min-w-0 grid-cols-2 gap-2">
            <button type="button" aria-label={'Khôi phục '+r.label} disabled={disabled} onClick={()=>void changePhotos([r.key],'restore')} className="min-w-0 min-h-10 px-2 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1 text-center leading-4 disabled:opacity-50"><RotateCcw className="w-3.5 h-3.5 shrink-0"/>Khôi phục</button>
            <button type="button" aria-label={'Xóa vĩnh viễn '+r.label} disabled={disabled} onClick={()=>void changePhotos([r.key],'purge')} className="min-w-0 min-h-10 px-2 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold flex items-center justify-center gap-1 text-center leading-4 disabled:opacity-50"><Trash2 className="w-3.5 h-3.5 shrink-0"/>Xóa vĩnh viễn</button>
          </div>
        </article>;
      })}
      </>}
    </div>;
  }
  return <div data-hnl-project-photo-library="true" data-hnl-photo-scope={scope} className="min-w-0 space-y-3 text-xs text-slate-700">
    {<><p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-5 text-slate-600">Ảnh đã đồng bộ từ Mặt bằng, Quân số, Defect và Kho vật tư. Danh sách và Chi tiết hiển thị thông tin ảnh. Các kiểu biểu tượng tự tải ảnh thu nhỏ khi cuộn đến; nhấn Xem hoặc Tải ảnh để lấy ảnh gốc.</p>
      {userRole!=='VIEWER'&&<p className="text-[11px] text-slate-600">Khôi phục ảnh đã xóa tại Cài đặt → Thùng rác → Ảnh đã xóa. Ảnh mặt bằng quản lý tại mục Mặt bằng để bảo toàn liên kết.</p>}</>}
    <div data-hnl-library-filters="true" className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div ref={filterRoot} data-hnl-library-filter-row="true" className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        {renderFilter('source','Nguồn ảnh','Tất cả nguồn',Object.entries(librarySourceLabel).filter(([value])=>!showDeleted||value!=='floorPlan').map(([value,label])=>({value,label})),source,setSource)}
        {renderFilter('floor','Lọc tầng','Tất cả tầng',floors.map(value=>({value,label:value})),floor,setFloor)}
        {renderFilter('team','Lọc đội','Tất cả đội',teams.map(value=>({value,label:value})),team,setTeam)}
        <button type="button" disabled={externalBusy||busy||mutating||loading} onClick={()=>{setOpenFilter(null);setRefresh(n=>n+1);}} className="min-h-10 rounded-xl border border-slate-200 bg-white whitespace-nowrap px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Tải lại</button>
      </div>
      {(source.length>0||floor.length>0||team.length>0||query)&&<button type="button" onClick={()=>{setSource([]);setFloor([]);setTeam([]);setQuery('');setOpenFilter(null);}} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-indigo-700">Đặt lại bộ lọc</button>}
      <div className="relative min-w-0"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input type="search" aria-label="Tìm ảnh" placeholder="Tìm tên, ghi chú, ID..." value={query} onChange={e=>setQuery(e.target.value)} className="w-full min-h-10 rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"/></div>
    </div>
    <QuickViewSortToolbar itemCount={filtered.length} minItems={LIBRARY_VIEW_MIN_ITEMS}
      view={showDeleted?null:<QuickViewBar labels={libraryViewLabels} value={mode} onChange={setMode} ariaLabel="Kiểu hiển thị ảnh"/>}
      sort={<QuickSortBar<LibrarySort> minItems={LIBRARY_VIEW_MIN_ITEMS} itemCount={filtered.length}
      options={[{key:'date',label:showDeleted?'Ngày xóa':'Ngày',kind:'date',defaultOrder:'desc'},{key:'name',label:'Tên ảnh',kind:'alpha',defaultOrder:'asc'},{key:'source',label:'Nguồn ảnh',kind:'alpha',defaultOrder:'asc'},{key:'floor',label:'Tầng',kind:'floor',defaultOrder:'asc'},{key:'size',label:'Dung lượng',kind:'number',defaultOrder:'desc'}]}
      activeKey={sort} order={descending?'desc':'asc'} onChange={(key,order)=>{setSort(key);setDescending(order==='desc');}} onToggleOrder={()=>setDescending(v=>!v)} onReset={()=>{setSort('date');setDescending(true);}} />}/>
    {renderNavigation('top')}
    {message&&<p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-5 text-slate-700 break-words">{message}</p>}
    {viewLoading&&<p>Đang tải ảnh đầy đủ...</p>}
    {view&&viewed&&<div ref={previewRef} className="min-w-0 space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-hnl-library-full-preview="true">
      <div className="flex justify-between gap-2"><b className="text-[11px] leading-4 text-slate-600 break-words">{viewed.label}</b><button onClick={()=>{viewGeneration.current++;setView(null);if(viewUrl.current){URL.revokeObjectURL(viewUrl.current);viewUrl.current='';}}} className="min-h-10 shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Đóng ảnh</button></div>
      <p data-hnl-library-filename="true" className="[overflow-wrap:anywhere] text-[11px] text-slate-500">{libraryFileName(viewed)} · {displayDate(viewed)} · {formatLibraryBytes(viewed.photo.fileSize)}</p>
      <img src={view.url} alt="Ảnh đầy đủ" className="w-full max-h-[55dvh] object-contain rounded-xl bg-slate-50"/>
      {viewed.photo.caption&&<p>Ghi chú ảnh: {viewed.photo.caption}</p>}{viewed.parentNote&&<p>Ghi chú bản ghi: {viewed.parentNote}</p>}<details className="text-[11px] text-slate-500"><summary className="cursor-pointer font-medium">Thông tin bản ghi</summary><p className="break-all">ID bản ghi: {viewed.photo.entityId}</p></details>
      <div data-hnl-library-preview-actions="true" className="flex min-w-0 flex-wrap items-center gap-2">
        <button type="button" disabled={busy||mutating} onClick={()=>void download([view.id])} className={actionButton}><Download className="h-4 w-4" aria-hidden="true"/>Tải bản ảnh đầy đủ</button>
        {mutationButton(viewed)}
      </div>
    </div>}
    {loading?<p>Đang đọc danh sách ảnh...</p>:!filtered.length?<p>{!listVerified?'Chưa xác minh được danh sách ảnh.':showDeleted&&!rows.length?'Không có ảnh đã xóa có bản ghi gốc còn hiệu lực.':'Không có ảnh phù hợp.'}</p>:mode==='details'?
      <div data-hnl-library-table-shell="true" className="min-w-0 rounded-xl border border-slate-200 bg-white p-1">
        <div role="region" aria-label="Cuộn bảng chi tiết ảnh" tabIndex={0} className="max-h-[55dvh] min-w-0 overflow-auto overscroll-contain focus-visible:outline-2 focus-visible:outline-indigo-500">
          <table data-hnl-library-details="true" className="w-max min-w-full table-auto whitespace-nowrap text-[11px] leading-4">
            <thead className="sticky top-0 z-10 bg-slate-50 font-bold text-slate-600"><tr className="h-8">{['Chọn','STT','Nguồn ảnh','Nội dung','Tầng','Đội','Ngày','Dung lượng','Ghi chú','Thao tác'].map(c=><th key={c} scope="col" className="px-2 py-1 text-left">{c}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{visible.map((r,i)=><tr key={r.key} data-hnl-library-row={r.key} className={selected.includes(r.key)?'bg-indigo-50':'hover:bg-slate-50/60'}>
              <td className="px-2 py-1">{checkbox(r)}</td><td className="px-2 py-1 tabular-nums">{start+i+1}</td><td className="px-2 py-1">{librarySourceLabel[r.source]}</td><td className="max-w-[280px] whitespace-normal break-words px-2 py-1 font-bold text-slate-800">{r.label}<span data-hnl-library-filename="true" className="block text-[10px] font-normal text-slate-500 [overflow-wrap:anywhere]">{libraryFileName(r)}</span></td><td className="px-2 py-1">{r.floor||'—'}</td><td className="px-2 py-1">{r.team||'—'}</td><td className="px-2 py-1">{displayDate(r)}</td><td className="px-2 py-1">{formatLibraryBytes(r.photo.fileSize)}</td><td data-hnl-library-note="true" className="max-w-[240px] whitespace-normal break-words px-2 py-1">{r.photo.caption&&<p><span className="font-semibold">Ảnh: </span>{r.photo.caption}</p>}{r.parentNote&&<p><span className="font-semibold">Bản ghi: </span>{r.parentNote}</p>}{!r.photo.caption&&!r.parentNote?'—':null}</td><td className="px-2 py-1"><div className="flex gap-1">{viewButton(r)}{downloadButton(r)}{mutationButton(r)}</div></td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>:mode==='list'?
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">{visible.map((r,i)=><article key={r.key} data-hnl-library-row={r.key} className={'grid min-w-0 grid-cols-[auto_auto_auto_minmax(0,1fr)] items-center gap-2 px-3 py-2 lg:grid-cols-[auto_auto_auto_minmax(0,1fr)_auto] '+(selected.includes(r.key)?'bg-indigo-50':'hover:bg-slate-50/60')}>{checkbox(r)}<span className="text-slate-500 tabular-nums">{start+i+1}</span><ImageIcon className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden="true"/><div className="min-w-0"><p className="[overflow-wrap:anywhere] font-bold text-slate-800">{r.label}</p><p className="[overflow-wrap:anywhere] text-[11px] text-slate-600">{librarySourceLabel[r.source]} · {r.floor||'—'}{r.team?' · '+r.team:''} · {displayDate(r)}</p><p data-hnl-library-filename="true" className="[overflow-wrap:anywhere] text-[10px] text-slate-500">{libraryFileName(r)} · {formatLibraryBytes(r.photo.fileSize)}</p></div><div className="col-span-full flex min-w-0 flex-wrap justify-end gap-1 lg:col-span-1">{viewButton(r)}{downloadButton(r)}{mutationButton(r)}</div></article>)}</div>:
      <div data-hnl-library-icon-grid={mode} className={'grid min-w-0 gap-2.5 '+iconGrid[mode]}>
      {visible.map(r=><article key={thumbnailScope+thumbnailKey(r)} data-hnl-library-row={r.key} className={'flex min-w-0 flex-col gap-2 rounded-xl border bg-white p-2.5 shadow-sm transition-colors '+(selected.includes(r.key)?'border-indigo-300 ring-1 ring-indigo-200':'border-slate-200')}>
        <button type="button" data-hnl-library-manual-view={r.key} disabled={viewLoading||mutating||showDeleted} onClick={()=>void openPhoto(r)} aria-label={'Xem '+r.label} className={'relative flex w-full items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50 '+(mode==='extra-large'?'aspect-[4/3]':mode==='large'?'aspect-square':mode==='medium'?'aspect-square':'aspect-square')}>
          <LibraryThumbnail rowKey={thumbnailKey(r)} pool={thumbnailPool} allowed={()=>!showDeleted&&mayPreview(thumbnailKey(r))} load={active=>readThumbnail(r,thumbnailKey(r),active)} fallback={<div className="flex flex-col items-center gap-1 p-2 text-center"><ImageIcon className={mode==='extra-large'?'h-12 w-12':mode==='large'?'h-8 w-8':mode==='medium'?'h-6 w-6':'h-4 w-4'} aria-hidden="true"/><span className="text-[10px]">{showDeleted?'Ảnh đã xóa':'Nhấn để xem'}</span></div>}/>
        </button>
        <label className="flex min-h-7 items-center gap-2 text-[11px] font-semibold text-slate-700">{checkbox(r)}Chọn ảnh</label>
        <p className="[overflow-wrap:anywhere] font-bold text-slate-800">{librarySourceLabel[r.source]} · {r.label}</p>
        {mode!=='small'&&<p className="break-words text-[11px] text-slate-600">{r.floor||'—'}{r.team?' · '+r.team:''} · {displayDate(r)}</p>}
        {mode!=='small'&&<p data-hnl-library-filename="true" className="[overflow-wrap:anywhere] text-[10px] text-slate-500">{libraryFileName(r)} · {formatLibraryBytes(r.photo.fileSize)}</p>}
        {(mode==='large'||mode==='extra-large')&&<>{r.photo.caption&&<p className="break-words text-[11px] text-slate-600">{r.photo.caption}</p>}{r.parentNote&&<p className="break-words text-[11px] text-slate-600">{r.parentNote}</p>}</>}
        <div className="mt-auto flex min-w-0 flex-wrap gap-1">{downloadButton(r)}{mutationButton(r)}</div>
      </article>)}
    </div>}
    {pageCount>1&&renderNavigation('bottom')}
  </div>;
};
