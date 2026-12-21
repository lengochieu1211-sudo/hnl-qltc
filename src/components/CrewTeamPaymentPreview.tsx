import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildTeamPaymentForm, type TeamPaymentOptions } from '../utils/teamPaymentForm';
import { teamRateVietnamDate } from '../utils/projectTeamRates';

type Props = Omit<TeamPaymentOptions, 'exportDate' | 'unitRates'> & {
  loadRates: () => Promise<ReadonlyMap<string, number>>;
  refreshKey?: number;
};
const qty = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('vi-VN', { style:'percent', maximumFractionDigits: 2 });
const columns = ['A','B','C','D','E','F','G','H','I'] as const;
const cellText = (value: string|number, column: number) => {
  if (typeof value!=='number') return value;
  if (column===7) return percent.format(value);
  return (column===0 || (column>=5 && column!==7) ? money : qty).format(value);
};

export function CrewTeamPaymentPreview({ team, teams, rooms, main, children, projectName, loadRates, refreshKey }: Props) {
  const [date,setDate] = useState(teamRateVietnamDate);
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
      return buildTeamPaymentForm({team,teams,rooms,main,children,projectName,exportDate:date,unitRates:prices});
    } catch {
      return null;
    }
  },[team,teams,rooms,main,children,projectName,date,prices]);
  const formulaValues = useMemo(() => new Map(report?.formulas.map(f=>[f.cell,f.value] as const) ?? []),[report]);
  if(!report) return <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">Có hạng mục thiếu hoặc trùng mã. Kiểm tra dữ liệu trước khi xem hoặc tải bảng Thanh toán.</p>;
  return <section data-hnl-team-payment-preview="true" aria-label="Xem trước bảng Thanh toán" className="min-w-0 space-y-2.5 text-[13px]">
    <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-slate-800">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Phiếu xác định giá trị tạm ứng</h3>
        <p className="mt-0.5">{team.name} · {date.split('-').reverse().join('/')} · Chỉ xem</p>
        <p className="mt-1 text-[12px] text-slate-600">Khối lượng được giao; căn chưa thi công tính 0%. Đây là bảng tạm tính, không phải khối lượng nghiệm thu. Ô vàng chỉnh trong Excel.</p>
      </div>
      <button type="button" disabled={loading} onClick={()=>{setDate(teamRateVietnamDate());setRetry(n=>n+1);}}
        className="min-h-11 rounded-lg border border-indigo-200 bg-white px-3 text-[12px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50">Tải lại giá</button>
    </div>
    {loading && <p role="status" className="text-[12px] text-slate-600">Đang tải đơn giá hiện hành…</p>}
    {error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">Chưa đọc được đơn giá từ máy chủ. Các ô giá đang để trống. Bấm Tải lại giá để thử lại.</p>}
    <p className="text-[12px] text-slate-600 lg:hidden">Vuốt ngang bảng để xem đơn giá và thành tiền.</p>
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
