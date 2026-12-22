import { QuickEditGridModal, type QuickGridRow, type QuickGridColumn } from './QuickEditGridModal';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, Check, Edit3, Search, X } from 'lucide-react';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../types';
import { getProjectTeamRateItems } from '../utils/teamUtils';
import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import { collectTeamRateItems, isTeamUnitRate, resolveTeamRateItems,
  type EligibleTeamRateItem, type TeamRateVersion } from '../utils/projectTeamRates';
import { planTeamRateRestore, rateRestoreFingerprint, readTeamRateBackup } from '../utils/projectTeamRateBackup';
import { decryptBackupData, isEncryptedBackup } from '../utils/cryptoUtils';
import { restoreMissingProjectTeamRate, saveProjectTeamRate, saveProjectTeamRates, readProjectTeamRates } from '../lib/projectTeamRateStore';
import { SettingsFeatureSheet } from './SettingsFeatureSheet';
import { getNumberFormatPreset, useFormatSettings } from '../utils/numberUtils';
import { parseAdvanceAmount } from '../utils/teamPaymentAdvance';

type Props = {
  projectId: string; uid: string; projectName: string; floorPlans: FloorPlan[];
  rooms: RoomProgressItem[]; workVolumes: WorkVolume[]; onClose: () => void; restoreInline?: boolean;
  quickEdit?: Pick<React.ComponentProps<typeof QuickEditGridModal>,'tabs'|'activeTab'|'onTabChange'>;
  canAccess?: ()=>boolean;
  onRatesChanged?: ()=>void;
  parentFilterId?: string;
};
const PAGE_SIZE = 25;
const control = 'min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';
const secondary = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-[13px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-600 px-3 text-[13px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const editIcon = 'inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-indigo-700 transition-colors hover:bg-indigo-50 hover:text-indigo-800 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-indigo-600 sm:min-h-8 sm:min-w-8';


export function ProjectTeamRateSheet({ projectId, uid, projectName, floorPlans, rooms, workVolumes, onClose, restoreInline = false, quickEdit, canAccess, onRatesChanged, parentFilterId }: Props) {
  useFormatSettings();
  const preset=getNumberFormatPreset();
  const money=useMemo(()=>new Intl.NumberFormat(preset==='comma_dot'?'en-US':'vi-VN'),[preset]);
  const [versions, setVersions] = useState<TeamRateVersion[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const quickOpen=Boolean(quickEdit);
  const [edit, setEdit] = useState<EligibleTeamRateItem | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [message, setMessage] = useState<{ text:string; error?:boolean } | null>(null);

  const [backup, setBackup] = useState<TeamRateVersion[] | null>(null);
  const [encrypted, setEncrypted] = useState<Parameters<typeof decryptBackupData>[0] | null>(null);
  const [password, setPassword] = useState('');
  const [backupPage, setBackupPage] = useState(1);
  useEffect(()=>{setBackup(null);setEncrypted(null);setPassword('');setBackupPage(1);},[projectId,uid]);
  const identity=useRef({projectId,uid});
  identity.current={projectId,uid};
  const isSameIdentity=()=>identity.current.projectId===projectId && identity.current.uid===uid && (!canAccess||canAccess());

  const items = useMemo(() => collectTeamRateItems(getProjectTeamRateItems(rooms,workVolumes,floorPlans)),
    [floorPlans,rooms,workVolumes]);
  const resolved = useMemo(() => resolveTeamRateItems(versions ?? [],items), [versions,items]);
  const latest = resolved.rows;
  const filtered = useMemo(() => {
    const tokens = displaySearchTokens(search);
    return items.filter(item=>(!parentFilterId||item.workCategoryId===parentFilterId)&&matchesDisplaySearch(tokens,item.workCategoryName,item.name,item.unit));
  }, [items,search,parentFilterId]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visiblePage = Math.min(page,totalPages);

  useEffect(() => {
    let disposed = false;
    setVersions(null); setLoadError(false);
    void readProjectTeamRates(projectId,uid).then(rows=>{ if(!disposed) setVersions(rows); }).catch(()=>{ if(!disposed) setLoadError(true); });
    return ()=>{ disposed = true; };
  },[projectId,uid,reload]);

  const preview=useMemo(()=>backup && versions ? planTeamRateRestore(backup,versions,items) : [],[backup,versions,items]);
  const compareBackup=async (raw:unknown) => {
    const records=readTeamRateBackup(raw,projectId);
    const fresh=await readProjectTeamRates(projectId,uid);
    if(!isSameIdentity()) throw new Error('Dự án hoặc tài khoản đã thay đổi.');
    setVersions(fresh);setBackup(records);setBackupPage(1);
  };
  const loadBackup=async(file?:File)=>{
    if(!file || writing.current || edit) return;
    writing.current=true;setBusy(true);setMessage(null);setBackup(null);setEncrypted(null);setPassword('');
    try{
      const raw:unknown=JSON.parse(await file.text());
      if(!isSameIdentity()) return;
      if(isEncryptedBackup(raw)){setEncrypted(raw);return;}
      await compareBackup(raw);
    }catch(error){setMessage({text:error instanceof Error?error.message:'Không đọc được JSON.',error:true});}
    finally{writing.current=false;setBusy(false);}
  };
  const unlockBackup=async()=>{
    if(!encrypted||!password||writing.current||edit) return;
    writing.current=true;setBusy(true);setMessage(null);
    try{await compareBackup(await decryptBackupData(encrypted,password));setEncrypted(null);}
    catch(error){setMessage({text:error instanceof Error?error.message:'Không giải mã được JSON.',error:true});}
    finally{setPassword('');writing.current=false;setBusy(false);}
  };
  const restorePrice=async (row:typeof preview[number])=>{
    if(!backup||row.status!=='missing'||writing.current||edit) return;
    if(!window.confirm('Khôi phục đúng giá thiếu này? Không ghi đè đơn giá đã có.')) return;
    writing.current=true;setBusy(true);setMessage(null);
    try{
      await restoreMissingProjectTeamRate(projectId,uid,items,backup,rateRestoreFingerprint(row),row.record.id);
      setMessage({text:'Đã khôi phục giá thiếu; các giá hiện hành giữ nguyên.'});
    }catch(error){setMessage({text:error instanceof Error && !('code' in error)?error.message:'Chưa khôi phục được. Kiểm tra quyền và kết nối.',error:true});}
    finally{setReload(k=>k+1);writing.current=false;setBusy(false);}
  };
  const priceLabel=(r?:TeamRateVersion)=>!r?'Chưa có':r.amount===null?'Ngừng áp giá':money.format(r.amount)+' VNĐ';
  const statusLabel={missing:'Thiếu giá – có thể khôi phục',same:'Trùng giá – giữ nguyên',keep:'Khác giá – giữ hiện tại',unsafe:'Chưa xác định duy nhất ID – kiểm tra thủ công'};

  const startEdit = (item: EligibleTeamRateItem) => {
    const version = latest.get(item.key)?.rate;
    const amount = version?.amount;
    setValue(amount == null ? '' : String(amount)); setMessage(null); setEdit(item);
  };
  const submit = async (clear = false) => {
    if (!edit || !versions || writing.current) return;
    const liveItem=items.find(i=>i.key===edit.key);
    const match=latest.get(edit.key);
    if (!liveItem || !liveItem.stageRefs.length || match?.conflict || JSON.stringify([...liveItem.stageRefs].sort())!==JSON.stringify([...edit.stageRefs].sort())) {
      setMessage({text:'ID hạng mục đã thay đổi hoặc bị trùng. Hủy và kiểm tra lại trước khi lưu.',error:true});return;
    }
    const raw = value.trim();
    const amount = clear ? null : parseAdvanceAmount(raw,preset);
    if (!clear && !isTeamUnitRate(amount)) {
      setMessage({text:'Nhập số hoặc phép tính cho kết quả là số nguyên VNĐ từ 0 trở lên.', error:true});
      return;
    }
    if (clear && !window.confirm('Ngừng áp giá ngay? Các Excel đã tải trước đây không đổi.')) return;
    if(match?.shared && !window.confirm('Mã này đang dùng chung cho các hạng mục giữ cùng ID công việc. Áp dụng thay đổi cho tất cả?')) return;
    writing.current = true; setBusy(true); setMessage(null);
    try {
      await saveProjectTeamRate(projectId,uid,liveItem,amount,match?.rate);
      setEdit(null);
      setMessage({text:'Đã lưu đơn giá hiện hành.'});
      setReload(k=>k+1);
    } catch (error) {
      setMessage({text: error instanceof Error && !('code' in error) ? error.message : 'Chưa lưu được. Kiểm tra kết nối và quyền quản trị dự án.',error:true});
    } finally { writing.current = false; setBusy(false); }
  };

  const quickRows=useMemo<QuickGridRow[]>(()=>quickOpen?items.map(item=>{
    const match=latest.get(item.key);
    return {__rowKey:encodeURIComponent(item.key),category:item.workCategoryName,child:item.name,unit:item.unit,
      price:match?.rate?.amount??'',status:match?.conflict?'Trùng ID':match?.shared?'Dùng chung mã':priceLabel(match?.rate),
      canChange:Boolean(item.stageRefs.length&&!match?.conflict&&!match?.shared),sourceItem:item,sourceVersion:match?.rate};
  }):[],[items,latest,quickOpen,preset]);
  const quickColumns:QuickGridColumn[]=[
    {key:'category',label:'Hạng mục chính',width:165,editable:false},
    {key:'child',label:'Hạng mục con',width:190,editable:false},
    {key:'unit',label:'ĐVT',width:72,editable:false},
    {key:'price',label:'Đơn giá (VNĐ)',width:130,type:'text',inputMode:'text',editable:row=>Boolean(row.canChange),
      validate:(v,row)=>!row.canChange||String(v??'').trim()===''||isTeamUnitRate(parseAdvanceAmount(String(v),preset))?null:'Nhập số hoặc phép tính cho kết quả là số nguyên VNĐ.'},
    {key:'status',label:'Hiện hành',width:145,editable:false},
  ];
  const saveQuickRates=async(rows:QuickGridRow[],dirty:Set<string>)=>{
    if(!versions||!isSameIdentity()||writing.current)return false;
    const changed=rows.filter(row=>dirty.has(row.__rowKey+'::price')).map(row=>{
      const snapshot=row.sourceItem as EligibleTeamRateItem;
      const item=items.find(i=>i.key===snapshot.key);
      const match=latest.get(snapshot.key);
      const previous=row.sourceVersion as TeamRateVersion|undefined;
      const amount=parseAdvanceAmount(String(row.price??''),preset);
      if(!item||!row.canChange||match?.conflict||match?.shared||
        match?.rate?.id!==previous?.id||match?.rate?.revision!==previous?.revision||
        JSON.stringify(item.stageRefs)!==JSON.stringify(snapshot.stageRefs))throw Error('Mã hoặc giá hạng mục đã đổi. Chưa lưu dòng nào.');
      if(!isTeamUnitRate(amount))throw Error('Để ngừng áp giá, dùng mục Ngừng áp giá. Bảng chỉnh nhanh chỉ lưu số từ 0 trở lên.');
      return {item,amount,previous};
    });
    if(changed.length!==dirty.size||changed.length>20)throw Error('Chỉ sửa tối đa 20 dòng hợp lệ mỗi lần.');
    if(!window.confirm('Lưu '+changed.length+' đơn giá dùng chung cho tất cả đội trong dự án?'))return false;
    writing.current=true;setBusy(true);setMessage(null);
    try{
      await saveProjectTeamRates(projectId,uid,changed);
      setReload(k=>k+1);onRatesChanged?.();
      setMessage({text:'Đã lưu '+changed.length+' đơn giá chung.'});
      return true;
    }finally{writing.current=false;setBusy(false);}
  };

  const contents = (
    <>
      {!restoreInline && <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] leading-5 text-slate-600">Mỗi hạng mục dùng đơn giá mới nhất.</p>
      </div>}
      {message && <p role={message.error ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-[13px] ${message.error?'bg-rose-50 text-rose-800':'bg-emerald-50 text-emerald-800'}`}>{message.text}</p>}
      {loadError ? (
        <div role="alert" className="space-y-2 text-[13px] text-slate-700">
          <p>Chưa đọc được bảng giá từ máy chủ. Kiểm tra mạng và quyền quản trị dự án.</p>
          <button type="button" className={secondary} onClick={()=>setReload(k=>k+1)}>Thử lại</button>
        </div>
      ) : versions === null ? <p role="status" className="text-[13px] text-slate-600">Đang tải bảng giá…</p> : (
        <>
          {restoreInline ? <section className="space-y-2 rounded-xl border border-slate-200 p-3 text-[13px]" data-hnl-rate-backup-panel>
              <p className="text-slate-600">Chọn bản sao JSON của dự án này. Chỉ khôi phục giá còn thiếu, không ghi đè giá hiện tại.</p>
              <label className="block text-slate-700 font-medium">Tệp sao lưu JSON
                <input aria-label="Tệp sao lưu JSON" type="file" accept=".json,application/json" disabled={busy||Boolean(edit)} className="mt-1 block w-full min-w-0 text-[13px]" onChange={e=>{const f=e.target.files?.[0];e.target.value='';void loadBackup(f);}}/>
              </label>
              {encrypted && <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();void unlockBackup();}}>
                <label className="min-w-0 flex-1">Mật khẩu tệp<input aria-label="Mật khẩu tệp" type="password" className={control} value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label>
                <button className={secondary} disabled={busy||!password} type="submit">Giải mã để đối chiếu</button>
              </form>}
              {backup && <>
                <p role="status" className="break-words text-slate-700" data-hnl-rate-backup-count>{preview.length} giá trong tệp · {preview.filter(r=>r.status==='missing').length} thiếu · {preview.filter(r=>r.status==='same'||r.status==='keep').length} giữ nguyên · {preview.filter(r=>r.status==='unsafe').length} cần kiểm tra</p>
                <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200" data-hnl-rate-backup-preview>
                  {preview.slice((backupPage-1)*PAGE_SIZE,backupPage*PAGE_SIZE).map(row=><li key={row.record.id} className="grid min-w-0 gap-1 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center" data-hnl-rate-backup-status={row.status}>
                    <div className="min-w-0 break-words"><span className="font-semibold">{row.item?.workCategoryName??row.record.categoryId} / {row.item?.name??row.record.childName}</span> · {row.record.unit}</div>
                    <div className="min-w-0 break-words"><p>Trong tệp: {priceLabel(row.record)}</p><p>Hiện tại: {row.status==='unsafe'&&!row.existing?'Chưa xác định':priceLabel(row.existing)}</p><p className={row.status==='unsafe'?'text-amber-800':'text-slate-600'}>{statusLabel[row.status]}</p></div>
                    {row.status==='missing'&&<button type="button" className={primary} disabled={busy||Boolean(edit)} onClick={()=>void restorePrice(row)}>Khôi phục giá thiếu</button>}
                  </li>)}
                </ul>
                {preview.length>PAGE_SIZE&&<div className="flex items-center justify-end gap-2">
                  <button type="button" className={secondary} disabled={backupPage===1} onClick={()=>setBackupPage(p=>p-1)}>Trước</button>
                  <span>Trang {backupPage}/{Math.ceil(preview.length/PAGE_SIZE)}</span>
                  <button type="button" className={secondary} disabled={backupPage*PAGE_SIZE>=preview.length} onClick={()=>setBackupPage(p=>p+1)}>Sau</button>
                </div>}
              </>}
          </section> : <>
          {resolved.unmatched.length>0 && <details className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
            <summary className="cursor-pointer font-medium">{resolved.unmatched.length} giá cũ chưa xác định được hạng mục hiện tại</summary>
            <ul className="mt-2 space-y-1 break-words">{resolved.unmatched.map(r=><li key={r.id}>{r.categoryId} / {r.childName} · {r.unit}: {r.amount===null?'Ngừng áp giá':money.format(r.amount)+' VNĐ'}</li>)}</ul>
            <p className="mt-2">Kiểm tra ID và hạng mục trước khi nhập lại. Không tự gán giá theo tên đã đổi.</p>
          </details>}
          {edit && <form data-hnl-rate-editor className="@container rounded-xl border border-indigo-200 bg-indigo-50 p-3" onSubmit={e=>{e.preventDefault();void submit();}}>
            <p className="mb-2 break-words text-[13px] font-bold text-slate-900">{edit.workCategoryName} / {edit.name} · {edit.unit}</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex w-full min-w-0 items-end gap-1 @min-[540px]:w-[272px]">
                <label className="min-w-0 flex-1 text-[13px] font-medium text-slate-700">
                  <span data-hnl-rate-amount-label className="block">Đơn giá (VNĐ)</span>
                  <input autoFocus inputMode="text" aria-label="Đơn giá (VNĐ)" data-hnl-rate-amount className={`${control} mt-[4px] block font-bold`} value={value} onChange={e=>setValue(e.target.value)} maxLength={160} disabled={busy}/>
                </label>
                <button disabled={busy} type="submit" aria-label="Lưu đơn giá" title="Lưu đơn giá" aria-busy={busy}
                  data-hnl-inline-edit-action="save" data-hnl-rate-edit-commit className="disabled:opacity-50"><Check aria-hidden="true"/></button>
                <button disabled={busy} type="button" aria-label="Hủy" title="Hủy" data-hnl-inline-edit-action="cancel" data-hnl-rate-edit-cancel className="disabled:opacity-50"
                  onClick={()=>{setEdit(null);setMessage(null);}}><X aria-hidden="true"/></button>
              </div>
              {latest.get(edit.key)?.rate?.amount != null && <button disabled={busy} type="button" data-hnl-rate-edit-stop className={secondary} onClick={()=>void submit(true)}>Ngừng áp giá</button>}
            </div>
          </form>}
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true"/>
            <input type="search" className="min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-[13px] text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              aria-label="Tìm hạng mục hoặc đơn vị" placeholder="Tìm hạng mục hoặc đơn vị" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
          </div>
          {filtered.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-[13px] text-slate-600">
            {items.length?'Không tìm thấy hạng mục phù hợp.':'Chưa có hạng mục con xác định được hạng mục chính và đơn vị.'}
          </p> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-[13px]" data-hnl-project-team-rate-table="true">
              <thead className="hidden bg-slate-100 text-slate-700 sm:table-header-group"><tr>
                <th scope="col" className="px-3 py-2">Hạng mục chính</th><th scope="col" className="px-3 py-2">Hạng mục con</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2">ĐVT</th><th scope="col" className="whitespace-nowrap px-3 py-2 text-right">Đơn giá (VNĐ)</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">Thao tác</span></th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">{filtered.slice((visiblePage-1)*PAGE_SIZE,visiblePage*PAGE_SIZE).map(item=>{
                const match=latest.get(item.key);
                const rate=match?.rate;
                return <tr key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center px-1 py-0.5 sm:table-row">
                  <td className="col-start-1 row-start-1 min-w-0 break-words px-3 pt-1 text-[12px] text-slate-700 sm:py-1 sm:text-[13px]">{item.workCategoryName}</td>
                  <td className="col-start-1 row-start-2 min-w-0 break-words px-3 font-semibold text-slate-900 sm:py-1">{item.name}</td>
                  <td className="col-start-2 row-start-2 max-w-[110px] break-words px-3 text-right text-slate-700 sm:max-w-none sm:py-1 sm:text-left">{item.unit}</td>
                  <td className="col-start-1 row-start-3 min-w-0 break-words px-3 py-1 tabular-nums text-slate-700 sm:text-right">{rate?.amount == null?'—':money.format(rate.amount)}<span className="sm:hidden"> VNĐ</span>
                    {match?.conflict ? <span className="block text-[12px] text-rose-700">Trùng mã giá – chưa áp dụng</span> :
                      !item.stageRefs.length ? <span className="block text-[12px] text-amber-700">Thiếu ID công việc</span> :
                      rate && rate.kind!=='current' ? <span className="block text-[12px] text-amber-700">Giá cũ</span> :
                      match?.shared ? <span className="block text-[12px] text-slate-600">Dùng chung mã giá</span> : null}
                  </td>
                  <td className="col-start-2 row-start-3 px-3 py-0.5 text-right"><button type="button" disabled={busy||Boolean(edit)||!item.stageRefs.length||Boolean(match?.conflict)} className={editIcon}
                    aria-label={`Nhập giá ${item.workCategoryName} / ${item.name} (${item.unit})`}
                    title={rate && rate.kind!=='current'?'Cập nhật giá cũ':rate?.amount==null?'Nhập giá':'Sửa giá'} data-hnl-rate-edit-action
                    onClick={()=>startEdit(item)}><Edit3 className="h-3.5 w-3.5" aria-hidden="true"/></button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
          {totalPages>1 && <div className="flex items-center justify-end gap-2 text-[13px] text-slate-700">
            <button type="button" className={secondary} disabled={visiblePage===1} onClick={()=>setPage(visiblePage-1)}>Trước</button>
            <span>Trang {visiblePage}/{totalPages}</span>
            <button type="button" className={secondary} disabled={visiblePage===totalPages} onClick={()=>setPage(visiblePage+1)}>Sau</button>
          </div>}
          </>}
        </>
      )}
    </>
  );

  if (quickEdit) return <QuickEditGridModal open title="Bảng chỉnh nhanh" subtitle="Đơn giá thi công · Giá chung toàn dự án · Tối đa 20 dòng mỗi lượt"
      rows={versions?quickRows:[]} columns={quickColumns} canEdit={Boolean(versions)&&!loadError} canAddRows={false} canDeleteRows={false}
      requireCanonicalRows mobileKeyboardFriendly {...quickEdit} onClose={onClose} onSave={saveQuickRates} saveLabel="Lưu giá chung"
      emptyText={loadError?'Không đọc được giá. Đóng và mở lại để thử.':versions?'Chưa có hạng mục con hợp lệ.':'Đang tải đơn giá…'}/>;
  if (restoreInline) return contents;
  return (
    <SettingsFeatureSheet open onClose={onClose} beforeClose={()=>!writing.current && (!edit || window.confirm('Đóng và bỏ phần đang nhập?'))}
      sheetKey="project-team-rates" icon={Banknote} title={parentFilterId?"Đơn giá cũ chưa chuyển danh mục":"Đơn giá thi công"} description={`${projectName} · Bảng giá chung cho mọi đội`}>
      {contents}
    </SettingsFeatureSheet>
  );
}
