import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildTeamPaymentForm, type TeamPaymentOptions } from '../utils/teamPaymentForm';
import { teamRateVietnamDate } from '../utils/projectTeamRates';
import { Check, Edit3, X } from 'lucide-react';
import { getNumberFormatPreset, useFormatSettings } from '../utils/numberUtils';
import { isAdvancePeriod, parseAdvanceAmount, type TeamAdvanceDraft } from '../utils/teamPaymentAdvance';

type Props = Omit<TeamPaymentOptions, 'exportDate' | 'unitRates'> & {
  loadRates: () => Promise<ReadonlyMap<string, number>>;
  refreshKey?: number;
  advanceDraft: TeamAdvanceDraft;
  onAdvanceDraftChange: (draft: TeamAdvanceDraft) => void;
};
const columns = ['A','B','C','D','E','F','G','H','I'] as const;

export function CrewTeamPaymentPreview({ team, teams, rooms, main, children, projectName, loadRates, refreshKey, advanceDraft, onAdvanceDraftChange }: Props) {
  useFormatSettings();
  const preset=getNumberFormatPreset();
  const locale=preset==='comma_dot'?'en-US':'vi-VN';
  const formatters=useMemo(()=>({
    qty:new Intl.NumberFormat(locale,{maximumFractionDigits:2}),
    money:new Intl.NumberFormat(locale,{maximumFractionDigits:0}),
    percent:new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:2}),
  }),[locale]);
  const cellText=(value:string|number,column:number)=>{
    if(typeof value!=='number')return value;
    if(column===7)return formatters.percent.format(value);
    return (column===0||column>=5?formatters.money:formatters.qty).format(value);
  };
  const [date,setDate] = useState(teamRateVietnamDate);
  const [advanceText,setAdvanceText] = useState('');
  const [editingAdvance,setEditingAdvance] = useState(false);
  const [advanceError,setAdvanceError] = useState(false);
  const advanceAmount=advanceDraft.amounts[advanceDraft.period] ?? 0;
  const saveAdvance = () => {
    if(!editingAdvance)return;
    const raw=advanceText.trim();
    const amount=parseAdvanceAmount(raw,preset);
    if(raw && amount===null){setAdvanceError(true);return;}
    const amounts={...advanceDraft.amounts};
    if(amount===null)delete amounts[advanceDraft.period]; else amounts[advanceDraft.period]=amount;
    onAdvanceDraftChange({...advanceDraft,amounts});setEditingAdvance(false);setAdvanceError(false);
  };
  const [retry,setRetry] = useState(0);
  const [prices,setPrices] = useState<ReadonlyMap<string, number>>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState(false);
  const loadRef = useRef(loadRates);
  loadRef.current = loadRates;
  useEffect(()=>{
    let valid = true;
    setPrices(undefined); setError(false); setLoading(true);
    void loadRef.current().then(data=>{
      if(valid){setPrices(data);setLoading(false);}
    }).catch(()=>{
      if(valid){setPrices(undefined);setError(true);setLoading(false);}
    });
    return ()=>{valid=false;};
  },[date,retry,refreshKey]);

  const report = useMemo(() => {
    try {
      return buildTeamPaymentForm({team,teams,rooms,main,children,projectName,exportDate:date,unitRates:prices,advance:{period:advanceDraft.period,amount:advanceAmount}});
    } catch {
      return null;
    }
  },[team,teams,rooms,main,children,projectName,date,prices,advanceDraft.period,advanceAmount]);
  const formulaValues = useMemo(() => new Map(report?.formulas.map(f=>[f.cell,f.value] as const) ?? []),[report]);
  if(!report) return <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">Có hạng mục thiếu hoặc trùng mã. Kiểm tra dữ liệu trước khi xem hoặc tải bảng Thanh toán.</p>;
  return <section data-hnl-team-payment-preview="true" aria-label="Xem trước bảng Thanh toán" className="min-w-0 space-y-2.5 text-[13px]">
    <div data-hnl-payment-toolbar className="space-y-2.5 lg:flex lg:flex-wrap lg:items-end lg:justify-between lg:gap-x-4 lg:gap-y-2 lg:space-y-0 lg:rounded-xl lg:border lg:border-indigo-100 lg:bg-indigo-50 lg:p-3">
    <div data-hnl-payment-heading className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-slate-800 lg:flex-nowrap lg:items-end lg:gap-3 lg:border-0 lg:bg-transparent lg:p-0">
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-slate-900">Phiếu tạm ứng</h3>
        <p className="mt-0.5">{team.name} · {date.split('-').reverse().join('/')} · Tạm tính</p>
      </div>
      <button type="button" disabled={loading} onClick={()=>{setDate(teamRateVietnamDate());setRetry(n=>n+1);}}
        className="min-h-11 shrink-0 whitespace-nowrap rounded-lg border border-indigo-200 bg-white px-3 text-[12px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50">Tải lại giá</button>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 lg:flex-none lg:gap-x-3 lg:border-0 lg:bg-transparent lg:p-0" data-hnl-payment-advance-editor>
      <label className="block text-[12px] font-semibold text-slate-700">Kỳ thanh toán
        <input data-hnl-payment-period className="mt-1 block min-h-10 min-w-0 max-w-full rounded-lg border border-slate-300 px-2 text-[13px]" type="date" value={advanceDraft.period} disabled={editingAdvance}
          onChange={e=>{if(isAdvancePeriod(e.target.value))onAdvanceDraftChange({...advanceDraft,period:e.target.value});}}/>
      </label>
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-slate-700">Đã ứng kỳ trước (VNĐ)</p>
        <div className="mt-1 flex items-center gap-1">
          {editingAdvance ? <>
            <input autoFocus inputMode="numeric" aria-label="Đã ứng kỳ trước (VNĐ)" aria-invalid={advanceError}
              className={`h-10 min-w-0 w-36 rounded-lg border px-2 text-[13px] font-bold tabular-nums ${advanceError?'border-rose-500':'border-indigo-300'}`} value={advanceText}
              onChange={e=>{setAdvanceText(e.target.value);setAdvanceError(false);}}
              onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();saveAdvance();}if(e.key==='Escape'){e.stopPropagation();setEditingAdvance(false);setAdvanceError(false);}}}/>
            <button type="button" aria-label="Lưu số đã ứng" title="Lưu" onClick={saveAdvance} data-hnl-inline-edit-action="save" className="h-10 w-10"><Check aria-hidden="true"/></button>
            <button type="button" aria-label="Hủy sửa số đã ứng" title="Hủy" onClick={()=>{setEditingAdvance(false);setAdvanceError(false);}} data-hnl-inline-edit-action="cancel" className="h-10 w-10"><X aria-hidden="true"/></button>
          </> : <>
            <span data-hnl-payment-advance-display className="min-w-0 rounded-lg bg-slate-50 px-2 py-2 text-[13px] tabular-nums">{formatters.money.format(advanceAmount)}</span>
            <button type="button" aria-label="Sửa số đã ứng" title="Sửa" onClick={()=>{setAdvanceText(String(advanceAmount));setAdvanceError(false);setEditingAdvance(true);}} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-indigo-700 hover:bg-indigo-50"><Edit3 className="h-3.5 w-3.5" aria-hidden="true"/></button>
          </>}
        </div>
      </div>
      {advanceError&&<p role="alert" className="basis-full text-xs text-rose-700">Nhập số nguyên VNĐ, dùng đúng dấu tách hàng nghìn. Để trống để về 0.</p>}
    </div>
    </div>
    {loading && <p role="status" className="text-[12px] text-slate-600">Đang tải đơn giá hiện hành…</p>}
    {error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">Chưa đọc được đơn giá từ máy chủ. Các ô giá đang để trống. Bấm Tải lại giá để thử lại.</p>}
    <div className="max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white" tabIndex={0} aria-label="Bảng Thanh toán chi tiết, cuộn ngang để xem đủ cột">
      <table className="w-full min-w-[900px] border-collapse text-left text-[12px] sm:text-[13px]" data-hnl-team-payment-preview-table="true">
        <thead className="bg-slate-100 font-bold text-slate-900">
          <tr>{report.rows[report.headerRow-1].slice(0,9).map((value,i)=>
            <th scope="col" key={columns[i]} className={`border-b border-r border-slate-200 px-2.5 py-2 ${i>=3?'min-w-[80px] text-right':i===1?'w-[31%]':'whitespace-nowrap'}`}>{value}</th>)}</tr>
        </thead>
        <tbody className="text-slate-800">
          {report.rows.map((row,i)=>{
            const kind=report.kinds[i];
            if(!['group','item','detail','extra','total','summary','summaryInput','summaryFinal'].includes(kind)) return null;
            const values=columns.map((col,c)=>formulaValues.get(col+(i+1)) ?? row[c] ?? '');
            const rowStyle = kind==='group'?'bg-slate-100 font-bold':kind==='item'?'bg-indigo-50/60 font-semibold':
              kind==='total'||kind==='summaryFinal'?'bg-indigo-100 font-bold':kind==='summary'||kind==='summaryInput'?'bg-slate-50 font-medium':'';
            const summary=kind==='summary'||kind==='summaryInput'||kind==='summaryFinal';
            const cell='border-b border-r border-slate-200 px-2.5 py-2';
            return <tr className={rowStyle} key={i} data-hnl-payment-preview-kind={kind}>
              {values.map((value,c)=>{
                if(summary&&c>=2&&c<=5)return null;
                const isManual = (kind==='summaryInput'&&c===6)||(kind==='item'&&(c===5||c===7))
                  ||(kind==='detail'&&c===3)||(kind==='extra'&&[1,2,3,5,7].includes(c));
                const style=`${cell} ${c>=3?'whitespace-nowrap text-right tabular-nums':''} ${isManual?'bg-amber-50':''} ${kind==='detail'&&c===1?'pl-5 text-slate-700':''}`;
                return c===1 ? <th key={columns[c]} scope="row" colSpan={summary?5:1} className={`${style} text-left ${kind==='detail'||kind==='extra'?'font-normal':'font-semibold'}`}>{value}</th>
                  : <td key={columns[c]} data-hnl-payment-preview-col={columns[c]} className={style}>{cellText(value,c)}</td>;
              })}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <p className="text-[12px] text-slate-600">{formulaValues.get('A'+(report.kinds.lastIndexOf('note')+1))}</p>
  </section>;
}
