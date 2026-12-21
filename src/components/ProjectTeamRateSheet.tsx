import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, Search } from 'lucide-react';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../types';
import { getProjectTeamRateItems } from '../utils/teamUtils';
import { collectTeamRateItems, isTeamUnitRate, resolveTeamRateVersions, teamRateVietnamDate,
  type EligibleTeamRateItem, type TeamRateVersion } from '../utils/projectTeamRates';
import { appendProjectTeamRate, readProjectTeamRates } from '../lib/projectTeamRateStore';
import { SettingsFeatureSheet } from './SettingsFeatureSheet';

type Props = {
  projectId: string; uid: string; projectName: string; floorPlans: FloorPlan[];
  rooms: RoomProgressItem[]; workVolumes: WorkVolume[]; onClose: () => void;
};
const money = new Intl.NumberFormat('vi-VN');
const PAGE_SIZE = 25;
const control = 'min-h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-[13px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50';
const primary = 'inline-flex min-h-10 items-center justify-center rounded-lg bg-indigo-600 px-3 text-[13px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';

export function ProjectTeamRateSheet({ projectId, uid, projectName, floorPlans, rooms, workVolumes, onClose }: Props) {
  const [versions, setVersions] = useState<TeamRateVersion[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<EligibleTeamRateItem | null>(null);
  const [value, setValue] = useState('');
  const [date, setDate] = useState(teamRateVietnamDate);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [message, setMessage] = useState<{ text:string; error?:boolean } | null>(null);
  const today = teamRateVietnamDate();
  const [includeFuture, setIncludeFuture] = useState(false);
  const listDate = includeFuture ? '9999-12-30' : today;

  const items = useMemo(() => collectTeamRateItems(getProjectTeamRateItems(rooms,workVolumes,floorPlans)),
    [floorPlans,rooms,workVolumes]);
  const latest = useMemo(() => resolveTeamRateVersions(versions ?? [],listDate), [versions,listDate]);
  const filtered = useMemo(() => {
    const tokens = search.normalize('NFC').toLocaleLowerCase('vi-VN').trim().split(/\s+/u).filter(Boolean);
    return items.filter(i=>tokens.every(token=>`${i.workCategoryName} ${i.name} ${i.unit}`.normalize('NFC').toLocaleLowerCase('vi-VN').includes(token)));
  }, [items,search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visiblePage = Math.min(page,totalPages);

  useEffect(() => {
    let disposed = false;
    setVersions(null); setLoadError(false);
    void readProjectTeamRates(projectId,uid).then(rows=>{ if(!disposed) setVersions(rows); }).catch(()=>{ if(!disposed) setLoadError(true); });
    return ()=>{ disposed = true; };
  },[projectId,uid,reload]);

  const startEdit = (item: EligibleTeamRateItem) => {
    const version = latest.get(item.key);
    const amount = version?.amount;
    const applies = version ? teamRateVietnamDate(version.effectiveAtMs) : today;
    setDate(applies>today?applies:today); setValue(amount == null ? '' : String(amount)); setMessage(null); setEdit(item);
  };
  const submit = async (clear = false) => {
    if (!edit || !versions || writing.current) return;
    const raw = value.trim();
    const amount = clear ? null : /^\d{1,13}$/.test(raw) ? Number(raw) : NaN;
    if (!clear && !isTeamUnitRate(amount)) {
      setMessage({text:'Nhập đơn giá VNĐ bằng số nguyên từ 0 trở lên, không gõ dấu phân cách.', error:true});
      return;
    }
    if (clear && !window.confirm('Ngừng áp giá từ ngày đã chọn? Bản Excel đã tải và các phiên bản cũ vẫn giữ nguyên.')) return;
    writing.current = true; setBusy(true); setMessage(null);
    try {
      await appendProjectTeamRate(projectId,uid,edit,amount,date);
      setEdit(null);
      setMessage({text:'Đã lưu phiên bản đơn giá.'});
      setReload(k=>k+1);
    } catch (error) {
      setMessage({text: error instanceof Error && !('code' in error) ? error.message : 'Chưa lưu được. Kiểm tra kết nối và quyền quản trị dự án.',error:true});
    } finally { writing.current = false; setBusy(false); }
  };

  return (
    <SettingsFeatureSheet open onClose={onClose} beforeClose={()=>!writing.current && (!edit || window.confirm('Đóng và bỏ phần đang nhập?'))}
      sheetKey="project-team-rates" icon={Banknote} title="Đơn giá thi công" description={`${projectName} · Bảng giá chung cho mọi đội`}>
      <p className="text-[13px] leading-5 text-slate-600">Áp giá theo hạng mục chính, hạng mục con và đơn vị. Excel Thanh Toán lấy giá đang áp dụng vào cột F. Hạng mục chưa có giá vẫn để trống.</p>
      {message && <p role={message.error ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-[13px] ${message.error?'bg-rose-50 text-rose-800':'bg-emerald-50 text-emerald-800'}`}>{message.text}</p>}
      {loadError ? (
        <div role="alert" className="space-y-2 text-[13px] text-slate-700">
          <p>Chưa đọc được bảng giá từ máy chủ. Kiểm tra mạng và quyền quản trị dự án.</p>
          <button type="button" className={secondary} onClick={()=>setReload(k=>k+1)}>Thử lại</button>
        </div>
      ) : versions === null ? <p role="status" className="text-[13px] text-slate-600">Đang tải bảng giá…</p> : (
        <>
          {edit && <form className="@container rounded-xl border border-indigo-200 bg-indigo-50 p-3" onSubmit={e=>{e.preventDefault();void submit();}}>
            <p className="mb-2 break-words text-[13px] font-bold text-slate-900">{edit.workCategoryName} / {edit.name} · {edit.unit}</p>
            <div className="grid gap-2 sm:grid-cols-2 @min-[600px]:grid-cols-[minmax(0,1fr)_minmax(150px,0.85fr)_auto] @min-[600px]:items-end">
              <label className="min-w-0 text-[13px] font-medium text-slate-700">Đơn giá (VNĐ)
                <input autoFocus inputMode="numeric" aria-label="Đơn giá (VNĐ)" className={`${control} block`} value={value} onChange={e=>setValue(e.target.value)} maxLength={13} disabled={busy}/>
              </label>
              <label className="min-w-0 text-[13px] font-medium text-slate-700">Áp dụng từ ngày
                <input type="date" aria-label="Áp dụng từ ngày" min={today} required className={`${control} block`} value={date} onChange={e=>setDate(e.target.value)} disabled={busy}/>
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2 @min-[600px]:col-span-1 @min-[600px]:flex-nowrap @min-[600px]:whitespace-nowrap">
                <button disabled={busy} type="submit" className={primary}>{busy?'Đang lưu…':'Lưu đơn giá'}</button>
                {latest.get(edit.key)?.amount != null && <button disabled={busy} type="button" className={secondary} onClick={()=>void submit(true)}>Ngừng áp giá</button>}
                <button disabled={busy} type="button" className={secondary} onClick={()=>{setEdit(null);setMessage(null);}}>Hủy</button>
              </div>
            </div>
          </form>}
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
            <label className="flex min-w-0 items-center gap-2 text-slate-500">
              <Search className="h-4 w-4 shrink-0" aria-hidden="true"/>
              <input className={control} aria-label="Tìm hạng mục hoặc đơn vị" placeholder="Tìm hạng mục hoặc đơn vị" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
            </label>
            <label className="flex items-center gap-2 text-[13px] text-slate-700">
              <input type="checkbox" checked={includeFuture} disabled={Boolean(edit)} onChange={e=>setIncludeFuture(e.target.checked)}/> Xem giá đã lên lịch
            </label>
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
                const rate=latest.get(item.key);
                const rateDate=rate ? teamRateVietnamDate(rate.effectiveAtMs) : undefined;
                return <tr key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center px-1 py-1 sm:table-row">
                  <td className="col-start-1 row-start-1 min-w-0 break-words px-3 pt-1 text-[12px] text-slate-700 sm:py-2 sm:text-[13px]">{item.workCategoryName}</td>
                  <td className="col-start-1 row-start-2 min-w-0 break-words px-3 font-semibold text-slate-900 sm:py-2">{item.name}</td>
                  <td className="col-start-2 row-start-2 max-w-[110px] break-words px-3 text-right text-slate-700 sm:max-w-none sm:py-2 sm:text-left">{item.unit}</td>
                  <td className="col-start-1 row-start-3 min-w-0 break-words px-3 py-2 tabular-nums text-slate-700 sm:text-right">{rate?.amount == null?'—':money.format(rate.amount)}<span className="sm:hidden"> VNĐ</span>
                    {rateDate && <span className="block text-[11px] text-slate-500">Từ {rateDate.split('-').reverse().join('/')}</span>}
                  </td>
                  <td className="col-start-2 row-start-3 px-3 py-2 text-right"><button type="button" disabled={busy||Boolean(edit)} className={secondary}
                    aria-label={`Nhập giá ${item.workCategoryName} / ${item.name} (${item.unit})`} onClick={()=>startEdit(item)}>{rate?.amount==null?'Nhập giá':'Sửa giá'}</button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
          {totalPages>1 && <div className="flex items-center justify-end gap-2 text-[13px] text-slate-700">
            <button type="button" className={secondary} disabled={visiblePage===1} onClick={()=>setPage(visiblePage-1)}>Trước</button>
            <span>Trang {visiblePage}/{totalPages}</span>
            <button type="button" className={secondary} disabled={visiblePage===totalPages} onClick={()=>setPage(visiblePage+1)}>Sau</button>
          </div>}
        </>
      )}
    </SettingsFeatureSheet>
  );
}
