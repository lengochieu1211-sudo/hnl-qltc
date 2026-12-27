import { QuickEditGridModal, type QuickGridColumn, type QuickGridRow } from './QuickEditGridModal';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildTeamPaymentForm, type TeamPaymentOptions, type TeamPaymentRateSnapshot } from '../utils/teamPaymentForm';
import { teamRateVietnamDate } from '../utils/projectTeamRates';
import { getNumberFormatPreset, useFormatSettings } from '../utils/numberUtils';
import { isAdvancePeriod, commitPaymentCell, commitPaymentCells, parsePaymentCell, type TeamPaymentCell, type TeamAdvanceDraft } from '../utils/teamPaymentAdvance';

type Props = Omit<TeamPaymentOptions, 'exportDate' | 'unitRates'> & {
  loadRates: () => Promise<TeamPaymentRateSnapshot>;
  refreshKey?: number;
  onEditingChange?: (editing:boolean)=>void;
  compactCellEditing?: boolean;
  quickEdit?: Pick<React.ComponentProps<typeof QuickEditGridModal>, 'tabs'|'activeTab'|'onTabChange'|'renderScopeControls'|'onClose'>;
  advanceDraft: TeamAdvanceDraft;
  onAdvanceDraftChange: (draft: TeamAdvanceDraft,expected:TeamAdvanceDraft) => Promise<boolean>;
  draftReady:boolean; draftSaving:boolean; draftError:string;
};
const columns = ['A','B','C','D','E','F','G','H','I'] as const;

export function CrewTeamPaymentPreview({ team, teams, rooms, main, children, projectName, loadRates, refreshKey, onEditingChange, compactCellEditing, quickEdit, advanceDraft, onAdvanceDraftChange, draftReady,draftSaving,draftError }: Props) {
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
  const quickOpen=Boolean(quickEdit);
  const [entryNotice,setEntryNotice]=useState(false);
  const [cellEdit,setCellEdit]=useState<{cell:TeamPaymentCell;raw:string;error:boolean;expected:TeamAdvanceDraft}|null>(null);
  const cellSaveRef=useRef(false);
  const paymentSectionRef=useRef<HTMLElement|null>(null);
  const returnFocusRef=useRef<{key:string;period:string;teamId:string}|null>(null);
  const keyboardFocusEpoch=useRef(0);
  const quickBaselineRef=useRef<TeamAdvanceDraft|null>(null);
  if(quickOpen&&draftReady&&!quickBaselineRef.current)quickBaselineRef.current=advanceDraft;
  const cellEditing=Boolean(cellEdit);
  // The parent history guard must track the editor before the next keypress.
  React.useLayoutEffect(()=>{
    onEditingChange?.(cellEditing);
    return ()=>onEditingChange?.(false);
  },[cellEditing,onEditingChange]);
  const activePeriod=advanceDraft.period;
  const cellValues=advanceDraft.cells?.[activePeriod];
  const beginCell=(cell:TeamPaymentCell,value:string|number)=>{
    returnFocusRef.current=null;
    setEntryNotice(false);
    const raw=typeof value==='number'&&(cell.type==='qty'||cell.type==='percent')
      ? new Intl.NumberFormat(locale,{maximumFractionDigits:2,useGrouping:false}).format(cell.type==='percent'?value*100:value)
      : String(value);
    if(draftReady&&!draftSaving)setCellEdit({cell,raw,error:false,expected:advanceDraft});
  };
  const saveCell=async(blur=false)=>{
    if(!cellEdit||cellSaveRef.current||draftSaving||!draftReady)return;
    const {cell,raw}=cellEdit;
    const result=parsePaymentCell(raw,cell.type,preset);
    if(!result.ok){
      if(blur){setCellEdit(null);setEntryNotice(true);}
      else setCellEdit({...cellEdit,error:true});
      return;
    }
    const restoreKeyboardFocus=!blur&&document.activeElement?.hasAttribute('data-hnl-payment-edit-input');
    const focusEpoch=keyboardFocusEpoch.current;
    cellSaveRef.current=true;
    try{
      const ok=await onAdvanceDraftChange(commitPaymentCell(cellEdit.expected,cell,result.value),cellEdit.expected);
      if(ok){
        const active=document.activeElement;
        if(restoreKeyboardFocus&&keyboardFocusEpoch.current===focusEpoch&&(!active||active===document.body||active.hasAttribute('data-hnl-payment-edit-input')))
          returnFocusRef.current={key:cell.key,period:cellEdit.expected.period,teamId:team.id};
        setCellEdit(null);
      }
    }
    finally{cellSaveRef.current=false;}
  };
  const advanceAmount=advanceDraft.amounts[activePeriod]??0;
  // The authoritative observer may briefly replace the table with its
  // unconfirmed status. Restore keyboard focus to the same confirmed cell,
  // not a stale DOM node, without taking focus from another user action.
  React.useLayoutEffect(()=>{
    const pending=returnFocusRef.current;
    if(!pending)return;
    if(pending.period!==activePeriod||pending.teamId!==team.id){returnFocusRef.current=null;return;}
    if(!draftReady||draftSaving||cellEdit||quickOpen)return;
    const button=Array.from((paymentSectionRef.current as HTMLElement|null)?.querySelectorAll<HTMLButtonElement>('button[data-hnl-payment-cell-key]')??[])
      .find(node=>node.dataset.hnlPaymentCellKey===pending.key&&!node.disabled);
    if(!button)return;
    const active=document.activeElement;
    if(active&&active!==document.body&&active!==button&&!active.hasAttribute('data-hnl-payment-edit-input')){
      returnFocusRef.current=null;return;
    }
    if(active!==button)button.focus({preventScroll:true});
  }); // Every commit: rate refreshes or reordered rows can also remount the focused cell.
  useEffect(()=>{
    const clear=()=>{keyboardFocusEpoch.current++;returnFocusRef.current=null;};
    const pointer=()=>clear();
    const key=(event:KeyboardEvent)=>{if(event.key==='Tab'||event.key==='Escape')clear();};
    const focused=(event:FocusEvent)=>{
      const target=event.target;
      // Removing/replacing a focused DOM node may send focus to body without
      // any user intent to leave the payment cell. Do not cancel on that event.
      if(!(target instanceof HTMLElement)||target===document.body||target===document.documentElement)return;
      if(target.hasAttribute('data-hnl-payment-edit-input'))return;
      const button=target.closest<HTMLButtonElement>('button[data-hnl-payment-cell-key]');
      if(button&&paymentSectionRef.current?.contains(button)&&!button.disabled){
        const cellKey=button.dataset.hnlPaymentCellKey;
        if(cellKey)returnFocusRef.current={key:cellKey,period:activePeriod,teamId:team.id};
      }else clear();
    };
    document.addEventListener('pointerdown',pointer,true);
    document.addEventListener('keydown',key,true);
    document.addEventListener('focusin',focused,true);
    return ()=>{document.removeEventListener('pointerdown',pointer,true);document.removeEventListener('keydown',key,true);document.removeEventListener('focusin',focused,true);};
  },[activePeriod,team.id]);
  const [retry,setRetry] = useState(0);
  const [prices,setPrices] = useState<TeamPaymentRateSnapshot>();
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
      return buildTeamPaymentForm({team,teams,rooms,main,children,projectName,exportDate:date,unitRates:prices,advance:{period:advanceDraft.period,amount:advanceAmount},cellValues});
    } catch {
      return null;
    }
  },[team,teams,rooms,main,children,projectName,date,prices,advanceDraft.period,advanceAmount,cellValues]);
  const formulaValues = useMemo(() => new Map(report?.formulas.map(f=>[f.cell,f.value] as const) ?? []),[report]);
  const quickRows=useMemo<QuickGridRow[]>(()=>{
    if(!report||!quickOpen)return [];
    const cache=new Map(report.formulas.map(f=>[f.cell,f.value]));
    let itemName='';
    return report.rows.flatMap((row,index)=>{
      const kind=report.kinds[index];
      if(kind==='item')itemName=String(row[1])+(report.currentCatalogUnits.has(index+1)?' · ĐVT hiện hành: '+report.currentCatalogUnits.get(index+1):'');
      if(!['item','detail','extra','summaryInput'].includes(kind))return [];
      const rowRef=index+1;
      const label=kind==='detail'?itemName+' · '+row[1]:kind==='extra'?'Phát sinh '+row[0]:String(row[1]);
      const rowKey=report.editable.get('H'+rowRef)?.key??report.editable.get('F'+rowRef)?.key??report.editable.get('G'+rowRef)?.key;
      const cells:Record<string,TeamPaymentCell>={};
      const values:QuickGridRow={__rowKey:encodeURIComponent(rowKey??String(rowRef)),label,unit:row[2]};
      for(const [col,ix] of [['B',1],['C',2],['D',3],['E',4],['F',5],['G',6],['H',7],['I',8]] as const){
        const address=col+rowRef, rule=report.editable.get(address), value=col==='B'&&kind!=='extra'?'':cache.get(address)??row[ix]??'';
        if(rule)cells[col]=rule;
        values[col]=typeof value==='number'&&col==='H'
          ? new Intl.NumberFormat(locale,{maximumFractionDigits:2,useGrouping:false}).format(value*100)
          : typeof value==='number'&&col==='D'
            ? new Intl.NumberFormat(locale,{maximumFractionDigits:2,useGrouping:false}).format(value)
            : value;
      }
      return [{...values,cells}];
    });
  },[report,quickOpen,locale]);
  const quickColumns:QuickGridColumn[]=[
    {key:'label',label:'Dòng thanh toán',width:210,editable:false,wrapReadOnly:true},
    ...([['B','Mô tả phát sinh',160],['C','ĐVT',68],['D','KL kỳ này',100],['E','KL lũy kế',105],['F','Đơn giá (đ)',115],['H','% căn',80],['G','Thành tiền / Đã ứng',128],['I','Thanh toán (đ)',128]] as const)
      .map(([key,label,width]):QuickGridColumn=>({key,label,width,type:'text',inputMode:'text',editable:r=>Boolean((r.cells as Record<string,TeamPaymentCell>)[key]),
        validate:(value,row)=>{
          const rule=(row.cells as Record<string,TeamPaymentCell>)[key];
          return !rule||parsePaymentCell(String(value??''),rule.type,preset).ok?null:'Giá trị không hợp lệ.';
        }})),
  ];
  const saveQuick=async(rows:QuickGridRow[],dirty:Set<string>)=>{
    if(!draftReady||draftSaving||!quickBaselineRef.current)return false;
    const live=new Map<string,QuickGridRow>(quickRows.map(row=>[row.__rowKey,row] as const));
    const changes=rows.flatMap(row=>Object.entries(row.cells as Record<string,TeamPaymentCell>).flatMap(([col,cell])=>{
      if(!dirty.has(row.__rowKey+'::'+col))return [];
      const current=live.get(row.__rowKey)?.cells as Record<string,TeamPaymentCell>|undefined;
      if(current?.[col]?.key!==cell.key)throw new Error('Bảng đã thay đổi. Mở lại để đối chiếu.');
      const result=parsePaymentCell(String(row[col]??''),cell.type,preset);
      if(!result.ok)throw new Error('Có ô nhập chưa hợp lệ.');
      return [{cell,value:result.value}];
    }));
    if(changes.length!==dirty.size)throw new Error('Có dữ liệu không còn khớp. Chưa lưu.');
    const expected=quickBaselineRef.current;
    const next=commitPaymentCells(expected,changes);
    const ok=await onAdvanceDraftChange(next,expected);
    if(ok)quickBaselineRef.current=next;
    return ok;
  };
  if(quickEdit)return <QuickEditGridModal open title="Bảng chỉnh nhanh" subtitle={team.name+' · '+activePeriod.split('-').reverse().join('/')+(draftReady?' · Chỉ lưu bản nháp':' · Chưa đồng bộ')}
    rows={loading||!draftReady||!report?[]:quickRows} columns={quickColumns} canEdit={!loading&&draftReady&&!draftSaving&&Boolean(report)} canAddRows={false} canDeleteRows={false}
    requireCanonicalRows mobileKeyboardFriendly {...quickEdit}
    emptyText={draftError||(!draftReady||loading?'Đang đồng bộ bảng Thanh toán…':'Không có dòng hợp lệ để chỉnh.')}
    onSave={saveQuick} saveLabel="Lưu bản nháp"/>;
  if(!draftReady)return <p role={draftError?'alert':'status'} className="text-[13px] text-slate-600">{draftError||'Đang đồng bộ Thanh toán…'}</p>;
  if(!report) return <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">Có hạng mục thiếu hoặc trùng mã. Kiểm tra dữ liệu trước khi xem hoặc tải bảng Thanh toán.</p>;
  return <section ref={paymentSectionRef} data-hnl-team-payment-preview="true" aria-label="Xem trước bảng Thanh toán" className="min-w-0 space-y-2.5 text-[13px]">
    <div data-hnl-payment-toolbar style={compactCellEditing?{display:'none'}:undefined} className="space-y-2.5 lg:flex lg:flex-nowrap lg:items-center lg:justify-between lg:gap-x-4 lg:gap-y-2 lg:space-y-0 lg:rounded-xl lg:border lg:border-indigo-100 lg:bg-indigo-50 lg:p-3">
    <div data-hnl-payment-heading className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-slate-800 lg:flex-1 lg:flex-nowrap lg:items-center lg:gap-4 lg:border-0 lg:bg-transparent lg:p-0">
      <div className="min-w-0 lg:flex lg:items-center lg:gap-2.5">
        <h3 className="text-sm font-bold text-slate-900 lg:shrink-0 lg:whitespace-nowrap">Phiếu tạm ứng</h3>
        <p className="mt-0.5 lg:mt-0 lg:truncate" title={team.name+' · Tạm tính'}>{team.name} · Tạm tính</p>
      </div>
      <div className="flex flex-wrap items-end justify-end gap-1.5 lg:shrink-0 lg:flex-nowrap lg:items-center">
      <button type="button" disabled={loading} onClick={()=>{setDate(teamRateVietnamDate());setRetry(n=>n+1);}}
        className="min-h-11 shrink-0 whitespace-nowrap rounded-lg border border-indigo-200 bg-white px-3 text-[12px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50">Tải lại giá</button>
      </div>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 lg:flex-none lg:gap-x-3 lg:border-0 lg:bg-transparent lg:p-0" data-hnl-payment-advance-editor>
      <label className="block text-[12px] font-semibold text-slate-700 lg:flex lg:items-center lg:gap-2 lg:whitespace-nowrap"><span>Kỳ thanh toán</span>
        <input data-hnl-payment-period className="mt-1 block min-h-10 min-w-0 max-w-full rounded-lg border border-slate-300 px-2 text-[13px] lg:mt-0 lg:min-h-11" type="date" value={advanceDraft.period} disabled={Boolean(cellEdit)||draftSaving}
          onChange={e=>{if(isAdvancePeriod(e.target.value))void onAdvanceDraftChange({...advanceDraft,period:e.target.value},advanceDraft);}}/>
      </label>
    </div>
    </div>
    {loading && <p role="status" className="text-[12px] text-slate-600">Đang tải đơn giá hiện hành…</p>}
    {error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">Chưa đọc được đơn giá từ máy chủ. Các ô giá đang để trống. Bấm Tải lại giá để thử lại.</p>}
    {draftSaving&&<p role="status" className="text-[12px] text-slate-600">Đang lưu thanh toán…</p>}
    {report.invalidSavedMoney&&<p role="alert" className="text-[12px] text-amber-800">Có đơn giá đã lưu vượt giới hạn; kiểm tra và sửa ô giá để tính lại thành tiền.</p>}
    {entryNotice&&!cellEdit&&<p role="alert" className="text-[12px] text-rose-700">Giá trị không hợp lệ, đã giữ số cũ.</p>}
    {cellEdit?.error && <p role="alert" className="text-[12px] text-rose-700">{cellEdit.cell.type==='percent'?'Nhập tỷ lệ từ 0 đến 100%.':cellEdit.cell.type==='text'?'Nhập tối đa 240 ký tự.':'Số không hợp lệ. Kiểm tra dấu phân cách và giá trị.'}</p>}
    <div data-hnl-payment-scroll className="max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white" tabIndex={0} aria-label="Bảng Thanh toán chi tiết, cuộn ngang để xem đủ cột">
      <table className="w-full min-w-[900px] border-collapse text-left text-[12px] sm:text-[13px]" data-hnl-team-payment-preview-table="true">
        <thead className="bg-slate-100 font-bold text-slate-900">
          <tr>{report.rows[report.headerRow-1].slice(0,9).map((value,i)=>
            <th scope="col" key={columns[i]} className={`border-b border-r border-slate-200 px-2.5 py-2 text-center align-middle ${i>=3?'min-w-[80px]':i===1?'w-[31%]':'whitespace-nowrap'}`}>{value}</th>)}</tr>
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

                const editable=report.editable.get(columns[c]+(i+1));
                const isEditing=Boolean(editable&&cellEdit?.cell.key===editable.key);
                const style=`${cell} ${isEditing?'lg:relative':''} ${c===0?'text-center align-middle tabular-nums':c>=3?'whitespace-nowrap text-right tabular-nums':''} ${editable?'bg-amber-50':''} ${kind==='detail'&&c===1?'pl-5 text-slate-700':''}`;
                const title=kind==='summaryInput'?'Đã ứng kỳ trước (VNĐ)':String(report.rows[report.headerRow-1][c]);
                const displayValue=value===''?'\u00a0':cellText(value,c);
                const content=editable&&isEditing&&cellEdit ? <>
                  <span aria-hidden="true" className="invisible hidden min-h-7 w-full min-w-7 content-center px-0.5 lg:block">{displayValue}</span>
                  <div className={`flex min-w-[110px] items-center lg:absolute lg:inset-y-0 lg:right-2.5 lg:min-w-0 ${kind==='detail'&&c===1?'lg:left-5':'lg:left-2.5'}`}>
                  <input autoFocus data-hnl-payment-edit-input aria-label={'Sửa '+title} aria-invalid={cellEdit.error}
                    className={`h-9 min-w-0 w-full rounded-lg border px-2 text-base lg:[font-size:inherit] lg:[line-height:inherit] lg:[font-weight:inherit] ${compactCellEditing?'':'sm:text-[13px]'} ${cellEdit.error?'border-rose-500':'border-indigo-300'}`}
                    enterKeyHint="done" readOnly={draftSaving}
                    inputMode="text"
                    maxLength={editable.type==='text'?240:160} value={cellEdit.raw}
                    onChange={e=>setCellEdit({...cellEdit,raw:e.target.value,error:false})}
                    onBlur={()=>saveCell(true)}
                    onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter'){e.preventDefault();saveCell();} if(e.key==='Escape'){e.stopPropagation();setCellEdit(null);}}}/>
                </div></> : editable ? <button type="button" data-hnl-payment-cell={columns[c]+(i+1)} data-hnl-payment-cell-key={editable.key} disabled={Boolean(cellEdit)||draftSaving}
                  aria-label={title+': '+(value===''?'Trống':cellText(value,c))}
                  title="Nhấp đúp để sửa" onDoubleClick={()=>beginCell(editable,value)}
                  onClick={e=>{if(e.detail===0||(e.nativeEvent as PointerEvent).pointerType==='touch')beginCell(editable,value);}}
                  className="min-h-7 w-full min-w-7 rounded px-0.5 text-inherit [text-align:inherit] hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
                  {displayValue}
                </button> : c===1?value:cellText(value,c);
                return c===1 ? <th key={columns[c]} scope="row" colSpan={summary?5:1} className={`${style} text-left ${kind==='detail'||kind==='extra'?'font-normal':'font-semibold'}`}>{content}{kind==='item'&&report.currentCatalogUnits.has(i+1)&&<small className="block text-[11px] font-normal text-slate-500">ĐVT hiện hành: {report.currentCatalogUnits.get(i+1)} · ĐVT thanh toán giữ nguyên</small>}</th>
                  : <td key={columns[c]} data-hnl-payment-preview-col={columns[c]} className={style}>{content}</td>;
              })}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <p className="text-[12px] text-slate-600">{formulaValues.get('A'+(report.kinds.lastIndexOf('note')+1))}</p>
  </section>;
}
