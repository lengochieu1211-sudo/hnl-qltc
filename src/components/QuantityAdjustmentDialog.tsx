import React from 'react';
import {AlertCircle} from 'lucide-react';
import {ViewportModalPortal} from './ViewportModalPortal';
import {formatDecimal} from '../utils/numberUtils';
import type {QuantityAdjustmentPlan,QuantityChange} from '../utils/roomQuantityAdjustment';
import type {RoomProgressItem} from '../types';
import type {ProjectChildCatalogItem} from '../utils/projectChildCatalog';
import {presentQuantityAdjustmentRows} from '../utils/quantityAdjustmentPresentation';
export const QuantityChangeRows=({rows,rooms=[],childDisplayCatalog=[]}:{rows:QuantityChange[];rooms?:readonly RoomProgressItem[];childDisplayCatalog?:readonly ProjectChildCatalogItem[]})=><div className="min-w-0 space-y-1.5">
  <div className="grid grid-cols-3 text-center font-bold bg-slate-100 rounded-md p-1"><span>KL cũ</span><span>KL mới</span><span>Chênh lệch</span></div>
  {presentQuantityAdjustmentRows(rows,rooms,childDisplayCatalog).map(r=><div key={r.roomId+'|'+r.settingId} className="border-b border-slate-200 pb-1.5 min-w-0">
    <div className="font-medium break-words">{r.roomName} · {r.label} ({r.unit})</div>
    {r.formulaUnit&&<div className="text-[11px] text-slate-500">Công thức theo ĐVT gốc: {r.formulaUnit} · Không quy đổi</div>}
    <div className="grid grid-cols-3 gap-1 text-right tabular-nums">
      <span>{formatDecimal(r.before)}</span><span>{formatDecimal(r.after)}</span>
      <span className={r.after-r.before<0?'text-rose-700':'text-emerald-700'}>{r.after>r.before?'+':''}{formatDecimal(Math.round((r.after-r.before)*100)/100)}</span>
    </div>
  </div>)}
</div>;

export function QuantityAdjustmentDialog({plan,rooms,childDisplayCatalog,busy,error,onCancel,onConfirm}:{plan:QuantityAdjustmentPlan;rooms?:readonly RoomProgressItem[];childDisplayCatalog?:readonly ProjectChildCatalogItem[];busy:boolean;error?:string;onCancel:()=>void;onConfirm:()=>void}){
 const cancelRef=React.useRef<HTMLButtonElement>(null);
 React.useEffect(()=>{cancelRef.current?.focus({preventScroll:true})},[]);
 return <ViewportModalPortal>
  <div data-hnl-quantity-adjustment-dialog="true" role="dialog" aria-modal="true" aria-label="Xác nhận điều chỉnh Highlight" className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onKeyDown={e=>{if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();onCancel()}}}>
   <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-5 text-xs text-slate-700 space-y-3">
    <div className="flex items-center gap-2"><span className="w-9 h-9 shrink-0 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center"><AlertCircle className="w-5 h-5"/></span><div><h3 className="text-base font-bold text-slate-900">Xác nhận điều chỉnh Highlight</h3><p className="text-[11px] text-slate-500">{plan.changedRooms.size} Căn / Phòng · {plan.acceptedGeometryIds.length} đã nghiệm thu</p></div></div>
    {plan.changes.length?<QuantityChangeRows rows={plan.changes} rooms={rooms} childDisplayCatalog={childDisplayCatalog}/>:<p className="rounded-lg bg-slate-50 p-2">Hình Highlight thay đổi, khối lượng giữ nguyên.</p>}
    <div className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-1.5 text-amber-800">Giữ trạng thái nghiệm thu; KL nhập tay không đổi. Lưu lịch sử điều chỉnh sau khi xác nhận. Điều chỉnh đã nghiệm thu không dùng Ctrl+Z; muốn đảo lại, xác nhận điều chỉnh mới. Lịch sử hoàn tác trước đó sẽ kết thúc.</div>
    {error&&<p role="alert" className="text-rose-700 break-words">{error}</p>}
    <div className="flex gap-2">
     <button ref={cancelRef} type="button" disabled={busy} onClick={onCancel} className="flex-1 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl disabled:opacity-50">Hủy</button>
     <button type="button" disabled={busy} onClick={onConfirm} className="flex-1 px-3 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl disabled:opacity-50">{busy?'Đang lưu…':'Xác nhận điều chỉnh'}</button>
    </div>
   </div>
  </div>
 </ViewportModalPortal>
}
