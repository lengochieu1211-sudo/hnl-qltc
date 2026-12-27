import React from 'react';
import type {JsonRestoreReview} from '../lib/projectJsonRestorePlan';
import {formatVND,formatAdaptiveDecimal} from '../utils/numberUtils';
type RateValue=NonNullable<NonNullable<JsonRestoreReview['rates']>['rows'][number]['live']>;
const priceLabel=(rate:RateValue|undefined)=>!rate?'Chưa có':rate.amount===null?'Ngừng áp giá':formatVND(rate.amount);
const actions:Record<string,string>={protected:'Giữ nguyên',add:'Bổ sung',skip:'Bỏ qua (lưu trữ)', 'no-rate':'Không có giá'};
function RateCell({rate}:{rate:RateValue|undefined}){
 return <>{priceLabel(rate)}{rate?.expression&&<small className="block max-w-44 break-all text-[11px] text-slate-500">{rate.expression}</small>}</>;
}
export function ChildRateRestoreReview({review}:{review:JsonRestoreReview}){
 const rate=review.rates,payment=review.payment,aux=review.auxiliary;
 return <section className="mt-3 rounded-lg border border-slate-200 bg-white p-3 space-y-2" data-hnl-child-rate-restore-review={review.projectId}>
   {rate&&<>
    <h4 className="text-[13px] font-semibold text-slate-800">Đối chiếu đơn giá hạng mục con</h4>
    <p className="text-xs text-slate-600">Bổ sung {rate.addCount} · Giữ nguyên {rate.protectedCount} · Bỏ qua {rate.skippedCount}</p>
    {rate.rows.length?<div className="max-h-[300px] overflow-auto rounded border border-slate-200">
     <table className="w-full text-xs text-left">
      <thead className="sticky top-0 bg-slate-100"><tr>
       <th className="p-2 min-w-36" scope="col">Hạng mục / ĐVT</th><th className="p-2 min-w-24" scope="col">Trong JSON</th>
       <th className="p-2 min-w-24" scope="col">Hiện hành</th><th className="p-2 min-w-24" scope="col">Xử lý</th>
      </tr></thead>
      <tbody>{rate.rows.map(row=><tr className="border-t border-slate-100 align-top" key={row.id} data-hnl-child-rate-restore-row={row.id}>
        <td className="p-2"><div className="break-words font-medium">{row.name} · {row.unit}</div>
         <div className="text-[11px] text-slate-500 break-words">{row.parentName}</div>
         {row.savedName&&row.savedName!==row.name&&<div className="text-[11px] text-slate-500 break-words">Tên trong JSON: {row.savedName}</div>}
         {row.liveDisplayUnit&&row.liveDisplayUnit!==row.unit&&<div className="text-[11px] text-slate-500">ĐVT hiển thị: {row.liveDisplayUnit}</div>}
         <div className="text-[10px] text-slate-500 break-all" title={row.id}>ID: {row.id}</div>
        </td>
        <td className="p-2 whitespace-nowrap"><RateCell rate={row.saved}/></td>
        <td className="p-2 whitespace-nowrap"><RateCell rate={row.live}/></td>
        <td className="p-2">{actions[row.status]}</td>
      </tr>)}</tbody>
     </table>
    </div>:<p className="text-xs text-slate-500">Không có hạng mục hoặc đơn giá cần đối chiếu.</p>}
   </>}
   {Boolean(rate?.weights.length)&&rate&&<div className="space-y-1" data-hnl-weight-restore-review>
    <h4 className="text-[13px] font-semibold text-slate-800">Đối chiếu tỷ trọng</h4>
    {rate.weights.map(row=><div key={row.parentId} className="rounded border border-slate-200 p-2 text-xs space-y-1" data-hnl-weight-restore-parent={row.parentId}>
      <div className="flex flex-wrap justify-between gap-1"><span className="font-medium break-words">{row.parentName}</span><span>{row.status==='protected'?'Giữ nguyên':row.status==='add'?'Bổ sung':'Bỏ qua (không khớp danh mục)'}</span></div>
      <div className="grid grid-cols-2 gap-2">
       <div className="min-w-0"><span className="text-slate-500">Trong JSON</span>{row.saved?.stages.map(s=><div key={s.id} className="break-words">{s.name}: {formatAdaptiveDecimal(s.bp/100)}%</div>)||<div>—</div>}</div>
       <div className="min-w-0"><span className="text-slate-500">Hiện hành</span>{row.live?.stages.map(s=><div key={s.id} className="break-words">{s.name}: {formatAdaptiveDecimal(s.bp/100)}%</div>)||<div>—</div>}</div>
      </div>
    </div>)}
   </div>}
   {aux&&<div data-hnl-aux-restore-review className="space-y-1 text-xs text-slate-700">
    <h4 className="text-[13px] font-semibold text-slate-800">Đối chiếu kho và đặt hàng</h4>
    <p>Thiết bị: bổ sung {aux.equipmentAdd.length} · giữ nguyên {aux.equipmentProtected} · bỏ qua {aux.equipmentArchived}</p>
    {aux.equipmentAdd.length>0&&<div className="max-h-24 overflow-auto text-slate-600">{aux.equipmentAdd.map(row=><div key={row.id} className="break-words">{row.name} · {row.unit}</div>)}</div>}
    <p>Đặt hàng: bổ sung {aux.orderAdd.length} · giữ nguyên {aux.orderProtected}</p>
   </div>}
   {payment&&<p className="text-xs text-slate-700">Thanh toán: bổ sung {payment.addCount} ô · giữ nguyên {payment.protectedCount} ô. Đã kiểm tra ID đội cần phục hồi.</p>}
 </section>;
}
