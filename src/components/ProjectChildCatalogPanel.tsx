import React, { useEffect, useState } from 'react';
import { readProjectChildCatalog, readProjectChildCatalogRates, writeProjectChildCatalog, writeProjectChildCatalogRate } from '../lib/projectChildCatalogStore';
import { resolveCatalogStage, type ProjectChildCatalogItem, type ProjectChildCatalogRate } from '../utils/projectChildCatalog';
import type { RoomProgressItem } from '../types';
import { getCurrentRealFirebaseUser } from '../lib/firebase';
import { evaluateMathExpression, formatDecimal } from '../utils/numberUtils';
import { readProjectTeamRates } from '../lib/projectTeamRateStore';
import { teamRateKey, type TeamRateVersion } from '../utils/projectTeamRates';
import { Banknote, Check, Edit3, X } from 'lucide-react';
import { SettingsFeatureSheet } from './SettingsFeatureSheet';
import { rateControlClass, rateSecondaryClass, rateEditIconClass } from './projectRateControlClasses';
export function ProjectChildCatalogPanel({ projectId,parentId,title,canEdit,rooms,onRatesChanged,onOpenLegacyRates,onClose,returnFocusRef }:{
  projectId:string;parentId:string;title:string;canEdit:boolean;rooms:RoomProgressItem[];onRatesChanged?:()=>void;onOpenLegacyRates?:()=>void;onClose:()=>void;returnFocusRef?:React.RefObject<HTMLElement|null>;
}){
 const uid=getCurrentRealFirebaseUser()?.uid||'';
 const [rows,setRows]=useState<ProjectChildCatalogItem[]>([]);
 const [rates,setRates]=useState<ProjectChildCatalogRate[]>([]);
 const [legacyRates,setLegacyRates]=useState<TeamRateVersion[]>([]);
 const [draft,setDraft]=useState<{name:string;unit:string;amount:string}>();
 const [editing,setEditing]=useState<ProjectChildCatalogItem>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [generation,reload]=useState(0);
 useEffect(()=>{
  let current=true;setBusy(true);setError('');setRows([]);setRates([]);setLegacyRates([]);
  Promise.all([readProjectChildCatalog(projectId,uid,parentId),canEdit?readProjectChildCatalogRates(projectId,uid,parentId):Promise.resolve([]),canEdit?readProjectTeamRates(projectId,uid):Promise.resolve([])])
    .then(([metadata,prices,legacy])=>{if(current){setRows(metadata);setRates(prices);setLegacyRates(legacy.filter(row=>row.categoryId===parentId));}})
    .catch(e=>{if(current)setError(e instanceof Error?e.message:'Không tải được danh mục.');})
    .finally(()=>{if(current)setBusy(false);});
  return()=>{current=false;};
 },[projectId,uid,parentId,canEdit,generation]);
 const preview=rooms.flatMap(room=>room.deletedAt?[]:(room.subItems||[]).flatMap(stage=>{
   if(stage.childCatalogId||stage.workCategoryId!==parentId)return [];
   return [{stage,room,result:resolveCatalogStage(stage,parentId,rows)}];
 }));
 const begin=(row?:ProjectChildCatalogItem)=>{
  setEditing(row);const price=rates.find(x=>x.childId===row?.id);
  setDraft({name:row?.name||'',unit:row?.unit||'',amount:price?.amount==null?'':String(price.amount)});
 };
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(!draft||!canEdit||busy)return;
  const raw=draft.amount.trim(),amount=raw===''?null:evaluateMathExpression(raw);
  if(raw!==''&&(amount===null||!Number.isSafeInteger(amount)||amount<0||amount>1_000_000_000_000)){setError('Nhập số hoặc công thức cho kết quả đơn giá VNĐ nguyên, không âm.');return;}
  setBusy(true);setError('');
  const row:ProjectChildCatalogItem={id:editing?.id||crypto.randomUUID(),parentId,name:draft.name.trim(),originName:editing?.originName||draft.name.trim(),
   unit:editing?.unit||draft.unit.trim(),archived:false,revision:(editing?.revision||0)+1};
  let metadataSaved=false;
  try{
   const changed=!editing||editing.name!==row.name;
   if(changed){await writeProjectChildCatalog(projectId,uid,row,editing);metadataSaved=true;}
   const old=rates.find(x=>x.childId===row.id);
   if(amount!==(old?.amount??null)){
    await writeProjectChildCatalogRate(projectId,uid,changed?row:editing!,amount,old?.revision||0);
    onRatesChanged?.();
   }
   setDraft(undefined);setEditing(undefined);reload(x=>x+1);
  }catch(e){
   if(metadataSaved){setEditing(row);setRows(old=>[...old.filter(x=>x.id!==row.id),row]);}
   setError((metadataSaved?'Đã lưu tên/ĐVT, nhưng chưa lưu giá. ':'')+(e instanceof Error?e.message:'Không lưu được.'));
  }finally{setBusy(false);}
 };
 const billingKey=draft?teamRateKey(parentId,editing?.originName||draft.name,editing?.unit||draft.unit):undefined;
 const exactLegacy=billingKey?legacyRates.filter(row=>row.kind==='current'
   && teamRateKey(row.categoryId,row.originChildName||row.childName,row.unit)===billingKey):[];
 const legacyAmount=exactLegacy.length===1?exactLegacy[0].amount:undefined;
 const currentAmount=editing?rates.find(row=>row.childId===editing.id)?.amount:undefined;
 const fieldClass=rateControlClass+' mt-[4px] block font-medium disabled:bg-slate-50 disabled:text-slate-500';
 return <SettingsFeatureSheet open sheetKey="project-child-catalog" icon={Banknote}
   title="Danh mục hạng mục con" description={title}
   bodyClassName="space-y-3 text-[13px] leading-5" manageBrowserHistory={false} returnFocusRef={returnFocusRef}
   beforeClose={()=>!busy&&(!draft||window.confirm('Đóng và bỏ phần đang nhập?'))} onClose={onClose}>
   {error&&<p role="alert" className="break-words text-[12px] leading-5 text-rose-700">{error}</p>}
   {busy&&<p role="status">Đang xử lý…</p>}
   <div className="space-y-2">{rows.filter(row=>!row.archived).map(row=>{
    const price=canEdit?rates.find(x=>x.childId===row.id):undefined;
    return <div key={row.id} className="flex items-center justify-between gap-2 border-b py-1">
     <span className="min-w-0 break-words text-[13px] leading-5">{row.name} · {row.unit}{canEdit&&price?.amount!=null?` · ${formatDecimal(price.amount)} đ`:''}</span>
     {canEdit&&<button type="button" disabled={busy} aria-label={`Sửa ${row.name}`} className={rateEditIconClass} onClick={()=>begin(row)}><Edit3 className="h-4 w-4" aria-hidden="true" /></button>}
    </div>;
   })}</div>
   {!busy&&!error&&!draft&&rows.every(row=>row.archived)&&<p className="text-[13px] text-slate-600">Hạng mục chính này chưa có mục con trong danh mục.</p>}
   {canEdit&&!draft&&<div className="flex flex-wrap items-center gap-3">
    <button type="button" disabled={busy} className={rateSecondaryClass} onClick={()=>begin()}>Thêm hạng mục con</button>
    {onOpenLegacyRates&&<button type="button" disabled={busy} onClick={onOpenLegacyRates}
      className={rateSecondaryClass}>Đơn giá cũ chưa chuyển danh mục</button>}
   </div>}
   {!canEdit&&!busy&&!error&&<p className="text-[12px] leading-5 text-slate-600">Chỉ xem. Cần quyền quản lý đã xác minh của công trình để sửa danh mục và đơn giá.</p>}
   {canEdit&&draft&&<form onSubmit={save} className="grid gap-2">
    <label className="min-w-0 text-[13px] font-semibold">Tên <input className={fieldClass} value={draft.name} maxLength={200} required onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label className="min-w-0 text-[13px] font-semibold">ĐVT <input className={fieldClass} value={draft.unit} maxLength={50} required disabled={!!editing} onChange={e=>setDraft({...draft,unit:e.target.value})}/></label>
    <label className="min-w-0 text-[13px] font-semibold">Đơn giá hiện hành (đ) <input placeholder="VD: 12000*2" className={fieldClass} value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
    {exactLegacy.length>1&&<p role="status" className="text-xs text-amber-800">Có nhiều giá lịch sử trùng tên/ĐVT. Không tự nhập giá.</p>}
    {exactLegacy.length===1&&legacyAmount!=null&&<div className="text-xs">Giá cũ: {formatDecimal(legacyAmount)} đ
      {currentAmount==null&&<button type="button" disabled={busy} className="ml-2 rounded border px-2 py-1"
        onClick={()=>setDraft({...draft,amount:String(legacyAmount)})}>Dùng giá cũ</button>}
    </div>}
    <div className="flex gap-3"><button disabled={busy} aria-label="Lưu danh mục" title="Lưu danh mục"
      data-hnl-inline-edit-action="save" className="disabled:opacity-50"><Check aria-hidden="true" /></button>
      <button type="button" disabled={busy} aria-label="Hủy sửa danh mục" data-hnl-inline-edit-action="cancel" className="disabled:opacity-50" onClick={()=>setDraft(undefined)}><X aria-hidden="true" /></button></div>
   </form>}
   {canEdit&&preview.length>0&&<details className="rounded border border-slate-200 p-2">
    <summary>Xem trước liên kết cũ ({preview.length})</summary>
    <p className="text-xs text-slate-600">Chỉ xem, không tự gán vào phòng, không di chuyển đơn giá hay kỳ thanh toán đã lưu.</p>
    <ul className="max-h-52 overflow-auto text-xs">{preview.map(({stage,room,result})=><li key={room.id+':'+stage.id}>
     {room.roomName} · {stage.name}: {result.state==='suggestion-only'?`Có thể chọn ${result.item.name} · ${result.item.unit}`:result.state==='ambiguous'?'Trùng tên/ĐVT; cần kiểm tra':result.state==='needs-unit'?'Thiếu ĐVT':'Chưa khớp danh mục'}
    </li>)}</ul>
   </details>}
   <p className="text-xs text-slate-600">Không đổi ĐVT của mục đã tạo; thêm mục mới nếu khác ĐVT. Đổi tên danh mục không đổi tên cũ trong căn hoặc khóa của các kỳ thanh toán đã lưu.</p>
 </SettingsFeatureSheet>;
}
