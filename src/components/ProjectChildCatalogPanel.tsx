import "../styles/childCatalogCompact.css";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { readProjectChildCatalog, readProjectChildCatalogRates, writeProjectChildCatalog, writeProjectChildCatalogRate } from '../lib/projectChildCatalogStore';
import { currentChildCatalogRate, type ProjectChildCatalogItem, type ProjectChildCatalogRate } from '../utils/projectChildCatalog';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../types';
import { getCurrentRealFirebaseUser } from '../lib/firebase';
import { evaluateMathExpression, formatDecimal } from '../utils/numberUtils';
import { readProjectTeamRates, saveProjectTeamRate } from '../lib/projectTeamRateStore';
import { resolveTeamRateItems, teamRateKey, type EligibleTeamRateItem, type TeamRateVersion } from '../utils/projectTeamRates';
import { Banknote } from 'lucide-react';
import { getCurrentProjectChildInventory, type CurrentProjectChildRow } from '../utils/projectChildCatalogInventory';
import { SettingsFeatureSheet } from './SettingsFeatureSheet';
import { rateControlClass } from './projectRateControlClasses';
import { WorkVolumeFormActionButton, workVolumeInlineActionClass } from './WorkVolumeFormActionButton';
export function ProjectChildCatalogPanel({ projectId,parentId,title,canEdit,rooms,workVolumes,floorPlans,onRatesChanged,onOpenLegacyRates,onClose,returnFocusRef }:{
  projectId:string;parentId:string;title:string;canEdit:boolean;rooms:RoomProgressItem[];workVolumes:WorkVolume[];floorPlans:FloorPlan[];onRatesChanged?:()=>void;onOpenLegacyRates?:()=>void;onClose:()=>void;returnFocusRef?:React.RefObject<HTMLElement|null>;
}){
 const uid=getCurrentRealFirebaseUser()?.uid||'';
 const scope=JSON.stringify([projectId,parentId,uid,canEdit]);
 const scopeRef=useRef(scope);scopeRef.current=scope;
 const saving=useRef(false);
 const [rows,setRows]=useState<ProjectChildCatalogItem[]>([]);
 const [rates,setRates]=useState<ProjectChildCatalogRate[]>([]);
 const [legacyRates,setLegacyRates]=useState<TeamRateVersion[]>([]);
 const [draft,setDraft]=useState<{name:string;unit:string;amount:string}>();
 const [editing,setEditing]=useState<ProjectChildCatalogItem>();
 const [legacyEdit,setLegacyEdit]=useState<{item:EligibleTeamRateItem;previous?:TeamRateVersion}>();
 const [registration,setRegistration]=useState<CurrentProjectChildRow>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [generation,reload]=useState(0);
 const [loadedScope,setLoadedScope]=useState<string>();
 const ready=loadedScope===scope;
 useEffect(()=>{
  let current=true;setBusy(true);setLoadedScope(undefined);setError('');setRows([]);setRates([]);setLegacyRates([]);
  Promise.all([readProjectChildCatalog(projectId,uid,parentId),canEdit?readProjectChildCatalogRates(projectId,uid,parentId):Promise.resolve([]),canEdit?readProjectTeamRates(projectId,uid):Promise.resolve([])])
    .then(([metadata,prices,legacy])=>{if(current){setRows(metadata);setRates(prices);setLegacyRates(legacy.filter(row=>row.categoryId===parentId));setLoadedScope(scope);}})
    .catch(e=>{if(current)setError(e instanceof Error?e.message:'Không tải được danh mục.');})
    .finally(()=>{if(current)setBusy(false);});
  return()=>{current=false;};
 },[projectId,uid,parentId,canEdit,generation]);
 const inventory=useMemo(()=>getCurrentProjectChildInventory(parentId,rows,rooms,workVolumes,floorPlans),[parentId,rows,rooms,workVolumes,floorPlans]);
 const legacy=useMemo(()=>resolveTeamRateItems(legacyRates,inventory.rateItems),[legacyRates,inventory.rateItems]);
 const resetDraft=()=>{setDraft(undefined);setEditing(undefined);setLegacyEdit(undefined);setRegistration(undefined);};
 const begin=(row?:ProjectChildCatalogItem)=>{
  resetDraft();setEditing(row);setError('');
  const price=row?currentChildCatalogRate(row,rates):undefined;
  setDraft({name:row?.name||'',unit:row?.unit||'',amount:price?.amount==null?'':String(price.amount)});
 };
 const beginRegistration=(row:CurrentProjectChildRow)=>{
  resetDraft();setRegistration(row);setError('');
  setDraft({name:row.name,unit:row.unit,amount:''});
 };
 const beginLegacy=(row:CurrentProjectChildRow)=>{
  if(!row.legacyItem?.stageRefs.length||!row.billingKey)return;
  const match=legacy.rows.get(row.billingKey);
  if(match?.conflict||match?.shared)return;
  resetDraft();setError('');setLegacyEdit({item:row.legacyItem,previous:match?.rate});
  setDraft({name:row.name,unit:row.unit,amount:match?.rate?.amount==null?'':String(match.rate.amount)});
 };
 const rateIdentity=(row?:TeamRateVersion)=>row?JSON.stringify([row.id,row.revision,row.amount,[...(row.stageRefs??[])].sort()]):'';
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(!draft||!canEdit||!ready||busy||saving.current||scopeRef.current!==scope)return;
  const raw=draft.amount.trim(),amount=raw===''?null:evaluateMathExpression(raw);
  if(raw!==''&&(amount===null||!Number.isSafeInteger(amount)||amount<0||amount>1_000_000_000_000)){setError('Nhập số hoặc công thức cho kết quả đơn giá VNĐ nguyên, không âm.');return;}
  if(legacyEdit&&amount===null&&legacyEdit.previous?.amount==null){setError('Nhập đơn giá trước khi lưu.');return;}
  if(legacyEdit&&amount===null&&!window.confirm('Ngừng áp giá hiện hành? Không đổi các kỳ thanh toán đã lưu.'))return;
  saving.current=true;setBusy(true);setError('');
  if(legacyEdit){
   try{
    const item=inventory.rateItems.find(row=>row.key===legacyEdit.item.key);
    if(!item||JSON.stringify([...item.stageRefs].sort())!==JSON.stringify([...legacyEdit.item.stageRefs].sort()))
     throw Error('Danh sách hạng mục đã thay đổi. Mở lại để đối chiếu.');
    const latest=await readProjectTeamRates(projectId,uid);
    const next=resolveTeamRateItems(latest,inventory.rateItems);
    const match=next.rows.get(item.key);
    if(scopeRef.current!==scope||match?.shared||match?.conflict||rateIdentity(match?.rate)!==rateIdentity(legacyEdit.previous)
       ||next.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===item.key)))
     throw Error('Đơn giá đã thay đổi hoặc chưa xác định duy nhất. Kiểm tra lại trước khi lưu.');
    await saveProjectTeamRate(projectId,uid,item,amount,match?.rate);
    onRatesChanged?.();resetDraft();reload(x=>x+1);
   }catch(e){setError(e instanceof Error?e.message:'Không lưu được đơn giá.');}
   finally{saving.current=false;setBusy(false);}
   return;
  }
  if(registration&&!inventory.rows.some(x=>x.key===registration.key&&!x.catalog&&!x.issue)){
   saving.current=false;setBusy(false);setError('Mục đã thay đổi hoặc đã có danh mục. Mở lại và đối chiếu.');return;
  }
  const row:ProjectChildCatalogItem={id:editing?.id||crypto.randomUUID(),parentId,name:draft.name.trim(),originName:editing?.originName||draft.name.trim(),
   unit:editing?.unit||draft.unit.trim(),archived:false,revision:(editing?.revision||0)+1};
  let metadataSaved=false;
  try{
   const changed=!editing||editing.name!==row.name;
   if(changed){await writeProjectChildCatalog(projectId,uid,row,editing);metadataSaved=true;}
   if(scopeRef.current!==scope)throw Error('Dự án hoặc phiên đăng nhập đã đổi.');
   const old=rates.find(x=>x.childId===row.id);
   if(amount!==(old?.amount??null)){
    await writeProjectChildCatalogRate(projectId,uid,changed?row:editing!,amount,old?.revision||0);
    onRatesChanged?.();
   }
   resetDraft();reload(x=>x+1);
  }catch(e){
   if(metadataSaved){setEditing(row);setRows(old=>[...old.filter(x=>x.id!==row.id),row]);}
   setError((metadataSaved?'Đã lưu tên/ĐVT, nhưng chưa lưu giá. ':'')+(e instanceof Error?e.message:'Không lưu được.'));
  }finally{saving.current=false;setBusy(false);}
 };
 const billingKey=draft?teamRateKey(parentId,editing?.originName||draft.name,editing?.unit||draft.unit):undefined;
 const legacyMatch=billingKey?legacy.rows.get(billingKey):undefined;
 const legacyAmount=!legacyMatch?.shared&&!legacyMatch?.conflict?legacyMatch?.rate?.amount:undefined;
 const currentAmount=editing?currentChildCatalogRate(editing,rates)?.amount:undefined;
 const fieldClass=rateControlClass+' mt-[4px] block font-medium disabled:bg-slate-50 disabled:text-slate-500';
 return <SettingsFeatureSheet open sheetKey="project-child-catalog" icon={Banknote}
   title="Danh mục hạng mục con" description={title}
   bodyClassName="space-y-3 text-[13px] leading-5" manageBrowserHistory={false} returnFocusRef={returnFocusRef}
   beforeClose={()=>!busy&&(!draft||window.confirm('Đóng và bỏ phần đang nhập?'))} onClose={onClose}>
   {error&&<p role="alert" className="break-words text-[12px] leading-5 text-rose-700">{error}</p>}
   {busy&&<p role="status">Đang xử lý…</p>}
   <div role="table" aria-label="Hạng mục con hiện hành" className="overflow-hidden rounded-xl border border-slate-200 text-[13px] leading-5">
    <div role="row" className={`hidden gap-2 bg-slate-50 px-3 py-2 font-semibold text-slate-700 sm:grid ${canEdit?'sm:grid-cols-[minmax(0,2fr)_minmax(0,.55fr)_minmax(0,1fr)_minmax(0,1.5fr)_10rem]':'sm:grid-cols-[minmax(0,2fr)_minmax(0,.55fr)_minmax(0,1.5fr)]'}`}>
     <span role="columnheader">Tên hạng mục con</span><span role="columnheader">ĐVT</span>
     {canEdit&&<span role="columnheader">Đơn giá hiện hành</span>}<span role="columnheader">Trạng thái</span>
     {canEdit&&<span role="columnheader">Thao tác</span>}
    </div>
    {inventory.rows.map(row=>{
     const match=row.billingKey?legacy.rows.get(row.billingKey):undefined;
     const unresolved=row.billingKey&&legacy.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===row.billingKey));
     const legacyBlocked=Boolean(match?.conflict||match?.shared||unresolved);
     const rate=row.catalog?currentChildCatalogRate(row.catalog,rates):undefined;
     const legacyAmount=!legacyBlocked?match?.rate?.amount:undefined;
     const effective=rate?.amount??legacyAmount;
     const editableLegacy=canEdit&&!row.issue&&!legacyBlocked&&Boolean(row.legacyItem?.stageRefs.length);
     const status=row.issue==='missing-unit'?'Chưa rõ ĐVT':row.issue==='ambiguous'?'Tên trùng, cần đối chiếu':row.issue==='stale-link'?'Liên kết cần kiểm tra':row.catalog?(row.unlinked?'Có danh mục · Chưa liên kết hết':'Đã có trong danh mục'):'Từ nghiệm thu căn · Chưa liên kết';
     return <div role="row" key={row.key} data-hnl-current-child={row.catalog?'catalog':'room'} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-t border-slate-100 px-3 py-2 ${canEdit?'sm:grid-cols-[minmax(0,2fr)_minmax(0,.55fr)_minmax(0,1fr)_minmax(0,1.5fr)_10rem]':'sm:grid-cols-[minmax(0,2fr)_minmax(0,.55fr)_minmax(0,1.5fr)]'}`}>
      <span role="cell" className="min-w-0 break-words font-semibold text-slate-800">{row.name}</span>
      <span role="cell" className="text-slate-600">{row.unit||'—'}</span>
      {canEdit&&<span role="cell" className="min-w-0 break-words tabular-nums text-slate-800">
        {!ready?(busy?'Đang tải…':'Chưa xác minh'):effective!=null?formatDecimal(effective)+' đ':legacyBlocked?'Cần đối chiếu':'Chưa có'}
        {effective!=null&&rate?.amount==null&&legacyAmount!=null&&<small className="block text-[11px] text-slate-500">Giá đang dùng ở căn</small>}
        {rate?.amount!=null&&legacyAmount!=null&&row.unlinked>0&&legacyAmount!==rate.amount&&<small className="block text-[11px] text-slate-500">Căn chưa nối: {formatDecimal(legacyAmount)} đ</small>}
      </span>}
      <span role="cell" className={`break-words text-[12px] ${row.issue?'text-amber-800':'text-slate-600'}`}>{status}{row.roomRefs.size>0?' · '+row.roomRefs.size+' căn':''}</span>
      {canEdit&&<span role="cell" className="col-span-2 flex flex-wrap gap-1.5 sm:col-auto">
       {row.catalog?<button type="button" disabled={!ready||busy||Boolean(draft)} className={workVolumeInlineActionClass+' disabled:opacity-50'} aria-label={`Sửa ${row.name}`} onClick={()=>begin(row.catalog)}>Sửa</button>:null}
       {!row.catalog&&editableLegacy?<button type="button" disabled={!ready||busy||Boolean(draft)} className={workVolumeInlineActionClass+' disabled:opacity-50'} aria-label={`Sửa giá ${row.name}`} onClick={()=>beginLegacy(row)}>Sửa giá</button>:null}
       {!row.catalog&&!row.issue&&!legacyBlocked&&row.billingKey?<button type="button" disabled={!ready||busy||Boolean(draft)} className={workVolumeInlineActionClass+' disabled:opacity-50'} aria-label={`Đăng ký ${row.name}`} onClick={()=>beginRegistration(row)}>Đăng ký</button>:null}
      </span>}
     </div>;
    })}
   </div>
   {!busy&&!error&&!draft&&!inventory.rows.length&&<p className="text-[13px] text-slate-600">Chưa có hạng mục con trong các căn hoặc trong danh mục.</p>}
   {canEdit&&!draft&&<div data-hnl-pc-v35-actions="volume-save" className="flex flex-wrap items-center gap-3 text-xs">
    <WorkVolumeFormActionButton type="button" disabled={busy||!ready} className="min-h-[38px] px-4" onClick={()=>begin()}>Thêm hạng mục con</WorkVolumeFormActionButton>
    {onOpenLegacyRates&&<WorkVolumeFormActionButton type="button" tone="secondary" disabled={busy} onClick={onOpenLegacyRates}
      className="px-4">Đơn giá cũ chưa chuyển danh mục</WorkVolumeFormActionButton>}
   </div>}
   {!canEdit&&!busy&&!error&&<p className="text-[12px] leading-5 text-slate-600">Chỉ xem. Cần quyền quản lý đã xác minh của công trình để sửa danh mục và đơn giá.</p>}
   {canEdit&&draft&&<form onSubmit={save} className="grid gap-2">
    <div data-hnl-child-catalog-fields="true" className="grid min-w-0 gap-2">
    <label className="min-w-0 text-[13px] font-semibold">Tên <input className={fieldClass} value={draft.name} maxLength={200} required disabled={!!legacyEdit||!!registration} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label className="min-w-0 text-[13px] font-semibold">ĐVT <input className={fieldClass} value={draft.unit} maxLength={50} required disabled={!!editing||!!legacyEdit||!!registration} onChange={e=>setDraft({...draft,unit:e.target.value})}/></label>
    <label className="min-w-0 text-[13px] font-semibold">Đơn giá hiện hành (đ) <input placeholder="VD: 12000*2" className={fieldClass} value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
    </div>
    {!legacyEdit&&(legacyMatch?.conflict||legacyMatch?.shared)&&<p role="status" className="text-xs text-amber-800">Có nhiều giá lịch sử trùng tên/ĐVT. Không tự nhập giá.</p>}
    {!legacyEdit&&legacyAmount!=null&&<div className="text-xs">Giá cũ: {formatDecimal(legacyAmount)} đ
      {currentAmount==null&&<button type="button" disabled={busy} className={workVolumeInlineActionClass+' ml-2 inline-flex disabled:opacity-50'}
        onClick={()=>setDraft({...draft,amount:String(legacyAmount)})}>Dùng giá cũ</button>}
    </div>}
    <div data-hnl-child-catalog-form-actions="standard" data-hnl-pc-v35-actions="volume-save" className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-white pt-3 text-xs">
      <WorkVolumeFormActionButton type="button" tone="secondary" disabled={busy} onClick={resetDraft}>Hủy</WorkVolumeFormActionButton>
      <WorkVolumeFormActionButton type="submit" disabled={busy||!ready}>Lưu</WorkVolumeFormActionButton>
    </div>
    {registration&&<p className="text-[12px] text-slate-600">Đăng ký danh mục không tự liên kết các căn cũ hoặc đổi đơn giá đã lưu.</p>}
   </form>}
   <p className="text-xs text-slate-600">Không đổi ĐVT của mục đã tạo; thêm mục mới nếu khác ĐVT. Đổi tên danh mục không đổi tên cũ trong căn hoặc khóa của các kỳ thanh toán đã lưu.</p>
 </SettingsFeatureSheet>;
}
