import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import React, {useEffect,useMemo,useRef,useState} from 'react';
import {Check, ClipboardList, Edit3, Search, X} from 'lucide-react';
import {SettingsFeatureSheet} from './SettingsFeatureSheet';
import {WarehouseReportActions} from './WarehouseReportActions';
import {TableRowNumberHeader, TableRowNumberCell} from './TableRowNumber';
import type {WarehouseReport} from '../utils/warehouseCatalogReport';
import {
  evaluateWarehouseOrderInput, formatWarehouseOrderEditableNumber, isWarehouseOrderExpression, orderWeightSummary, parseOrderQuantity, parseOrderWeight, retainedMaterialOrderDrafts, retainedOrderDrafts,
  type WarehouseOrderItem, type WarehouseOrderKind, type WarehouseOrderValues,
} from '../utils/warehouseCatalogOrder';
import { compareWarehouseOrderDisplayItems } from '../utils/catalogDisplayOrder';
import { formatAdaptiveDecimal, getNumberFormatPreset, useFormatSettings } from '../utils/numberUtils';
import type {WarehouseOrderSync} from '../hooks/useWarehouseOrderSync';
import { effectiveOrderMass } from '../utils/warehouseOrderCatalogMass';
import { type OrderIdentityPreview } from '../utils/warehouseOrderIdentityPreview';

type Props={
  open:boolean;onClose:()=>void;projectId:string;projectName:string;projectLocation:string;contractorName:string;
  items:WarehouseOrderItem[];canEdit:boolean;initialKind:WarehouseOrderKind;sync:WarehouseOrderSync;
  identityPreview?: Readonly<Record<string, OrderIdentityPreview>>;
};
const vi=(n:number)=>formatAdaptiveDecimal(n);
const empty:WarehouseOrderValues={quantity:0,kgPerUnit:null};
/** The Pencil explicitly unlocks a single field; losing focus never commits it. */
const NumberField:React.FC<{
  value:number|null;expression?:string;onCommit:(value:number|null, expression?:string)=>void;
  emptyAsBlank?:boolean;positive?:boolean;label:string;editable:boolean;editing:boolean;
  onStart:()=>void;onCancel:()=>void;
  parseValue:(text:string)=>number|null;field:'quantity'|'kgPerUnit';
}>=({value,expression,onCommit,emptyAsBlank,positive,label,editable,editing,onStart,onCancel,parseValue,field})=>{
  const [text,setText]=useState('');
  const [error,setError]=useState(false);
  const inputRef=useRef<HTMLInputElement>(null);
  const pencilRef=useRef<HTMLButtonElement>(null);
  const returnFocus=useRef(false);
  const active=editable&&editing;
  const display=value===null||(emptyAsBlank&&value===0)?'—':formatAdaptiveDecimal(value);
  useEffect(()=>{
    if(active)inputRef.current?.focus();
    else if(returnFocus.current){
      returnFocus.current=false;
      pencilRef.current?.focus();
    }
  },[active]);
  const start=()=>{
    if(!editable)return;
    setText(expression || (value===null||(emptyAsBlank&&value===0)?'':formatWarehouseOrderEditableNumber(value,field)));
    setError(false);
    onStart();
  };
  const finish=()=>{
    returnFocus.current=true;
    setError(false);
    onCancel();
  };
  const save=()=>{
    if(!active)return;
    const raw=text.trim();
    const original=expression || (value===null||(emptyAsBlank&&value===0)?'':formatWarehouseOrderEditableNumber(value,field));
    if(raw===original.trim()){finish();return;} // Never write a rounded or derived value merely by opening the pencil.
    if(!raw){onCommit(null);finish();return;}
    const number=isWarehouseOrderExpression(raw)?evaluateWarehouseOrderInput(raw,field):parseValue(raw);
    if(number===null||(positive&&number<=0)){setError(true);return;}
    onCommit(number,isWarehouseOrderExpression(raw)?raw:undefined);
    finish();
  };
  const iconButton='inline-flex shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600';
  return <div data-hnl-order-number-field={field}>
    <div data-hnl-order-number-line>
      {active ? <>
        <input ref={inputRef} data-hnl-order-number-input type="text" inputMode="text" size={1} autoComplete="off" aria-label={label} aria-invalid={error} value={text}
          onChange={e=>{setText(e.target.value);setError(false);}}
          onKeyDown={e=>{
            if(e.key==='Enter'){e.preventDefault();save();}
            if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();}
          }}
          title="Có thể nhập 12*5, (20+10)/2 hoặc =12*5"
          className={`min-w-0 w-full rounded-lg border bg-white px-2 text-right text-xs tabular-nums ${error?'border-rose-600 ring-1 ring-rose-300':'border-slate-300'}`}
          placeholder="—"/>
        <button type="button" aria-label={`Lưu ${label}`} title="Lưu" onClick={save} className={iconButton+' text-emerald-700 hover:bg-emerald-50'}><Check className="h-3.5 w-3.5" aria-hidden="true"/></button>
        <button type="button" aria-label={`Hủy sửa ${label}`} title="Hủy" onClick={finish} className={iconButton+' text-slate-500 hover:bg-slate-100'}><X className="h-3.5 w-3.5" aria-hidden="true"/></button>
      </> : <>
        <span data-hnl-order-number-value={field} title={expression ? `Công thức đã lưu: ${expression}` : undefined}
          className={`${editable?'col-span-2':'col-span-3'} min-w-0 flex items-center justify-end truncate rounded-lg border border-slate-200 bg-slate-50 px-2 text-right text-xs tabular-nums text-slate-700`}>{display}</span>
        {editable && <button ref={pencilRef} type="button" aria-label={`Sửa ${label}`} title="Sửa" onClick={start}
          className={iconButton+' text-indigo-700 hover:bg-indigo-50 hover:text-indigo-800'}><Edit3 className="h-3.5 w-3.5" aria-hidden="true"/></button>}
      </>}
    </div>
    {active&&error&&<p role="alert" className="text-[10px] text-rose-600">Số/công thức không hợp lệ</p>}
  </div>;
};
export const WarehouseOrderSheet:React.FC<Props>=({open,onClose,projectId,projectName,projectLocation,contractorName,items,canEdit,initialKind,sync})=>{
  useFormatSettings();
  const [kind,setKind]=useState<WarehouseOrderKind>(initialKind);
  const [search,setSearch]=useState('');
  const [activeNumber,setActiveNumber]=useState<{key:string;field:'quantity'|'kgPerUnit'}|null>(null);
  useEffect(()=>{setActiveNumber(null);},[projectId,kind,search,open,canEdit]);
  useEffect(()=>{setKind(initialKind);setSearch('');},[projectId,initialKind]);
  const {draft,expectedDate,cloudError,saveError,pendingCount,conflicts,setValue,updateExpectedDate}=sync;
  const filtered=useMemo(()=>{const tokens=displaySearchTokens(search);return items.filter(x=>x.kind===kind && matchesDisplaySearch(tokens,x.name,x.category,x.unit)).sort(compareWarehouseOrderDisplayItems);},[items,kind,search]);
  const retainedMaterialDrafts=useMemo(()=>retainedMaterialOrderDrafts(items,draft),[items,draft]);
  const retainedEquipmentDrafts=useMemo(()=>retainedOrderDrafts(items,draft,'equipment'),[items,draft]);
  const excludedOrderedCount=useMemo(()=>[...retainedMaterialDrafts,...retainedEquipmentDrafts].filter(row=>row.values.quantity>0).length,[retainedMaterialDrafts,retainedEquipmentDrafts]);
  const selected=useMemo(()=>items.filter(x=>(draft[x.key]?.quantity||0)>0).sort(compareWarehouseOrderDisplayItems),[items,draft]);
  const summary=useMemo(()=>orderWeightSummary(selected.map(row=>({quantity:draft[row.key]?.quantity||0,kgPerUnit:effectiveOrderMass(row,draft[row.key])}))),[selected,draft]);
  // The visible table covers the active kind/search only; keep its total scoped
  // to those visible rows, unlike the cross-tab exported order summary.
  const visibleSummary=useMemo(()=>orderWeightSummary(filtered.map(row=>({quantity:draft[row.key]?.quantity||0,kgPerUnit:effectiveOrderMass(row,draft[row.key])}))),[filtered,draft]);
  const report:WarehouseReport=useMemo(()=>({
    title:'ĐƠN ĐẶT HÀNG VẬT TƯ / THIẾT BỊ',projectName,projectLocation,contractorName,
    subtitle:`${selected.length} dòng được chọn · Dự kiến hàng về: ${expectedDate ? expectedDate.split('-').reverse().join('/') : 'Chưa khai báo'} · Khối lượng ước tính theo kg/đơn vị`,
    filePrefix:'HNL-QLTC-DON-DAT-HANG',
    columns:[{label:'STT',width:37},{label:'Vật tư / thiết bị',width:230},{label:'ĐVT',width:55},{label:'SL đặt',width:69,numeric:true},{label:'KL/đv (kg)',width:82,numeric:true},{label:'Thành KL (kg)',width:95,numeric:true}],
    rows:selected.map((row,i)=>{
      const v=draft[row.key]||empty;const mass=effectiveOrderMass(row,v);
      const weight=mass!==null?v.quantity*mass:null;
      return [i+1,row.name,row.unit,v.quantity,mass??'Chưa có',weight===null?'Chưa có':weight];
    }),
    // Export the summary as a REAL table row (PNG/PDF/XLSX), not a note.
    totalRow:['TỔNG CỘNG KHỐI LƯỢNG'+(summary.complete?'':' (CHƯA ĐỦ)'),'','', '', '',summary.kilograms],
    orderWeightFormulas:true,
    warning:excludedOrderedCount>0?`CẢNH BÁO: ${excludedOrderedCount} dòng còn số lượng đặt nhưng chưa khớp danh mục, không có trong đơn xuất. ${summary.missing?`Còn ${summary.missing} dòng thiếu kg/đơn vị. `:''}Tổng khối lượng chưa đầy đủ; không dùng để chốt tải trọng xe.`:summary.missing?`CẢNH BÁO tại thời điểm xuất: ${summary.missing} dòng chưa có kg/đơn vị. KHÔNG dùng tổng này để chốt tải trọng xe.`:'Khối lượng chỉ là ước tính hàng hóa, chưa gồm bao bì/pallet và tải trọng xe thực tế.',
  }),[projectName,projectLocation,contractorName,selected,draft,summary,expectedDate,excludedOrderedCount]);
  return <SettingsFeatureSheet open={open} onClose={onClose} sheetKey="warehouse-order" icon={ClipboardList}
    title="Đặt hàng vật tư / thiết bị" description="Lập danh sách và ước tính khối lượng vận chuyển, không tự tạo phiếu nhập kho.">
    <div data-hnl-warehouse-order="cloud-synced-with-local-backup" className="space-y-3">
      <div data-hnl-warehouse-order-kind-tabs="true" className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 min-[960px]:inline-grid min-[960px]:grid-cols-[repeat(2,160px)] min-[960px]:max-w-full" role="group" aria-label="Loại hàng đặt">
        {(['material','equipment'] as const).map(tab=><button type="button" key={tab} aria-pressed={kind===tab} onClick={()=>setKind(tab)}
          className={`min-h-10 rounded-lg px-3 py-2 text-xs font-bold ${kind===tab?'bg-white text-blue-700 shadow':'text-slate-600'}`}>
          {tab==='material'?'Vật tư':'Thiết bị'}
        </button>)}
      </div>
      <div data-hnl-order-search-date="true" className="grid grid-cols-1 items-center gap-2 min-[960px]:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative min-w-0"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"/>
          <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tìm vật tư, thiết bị…"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs" />
        </div>
        <label className="flex min-w-0 flex-row items-center min-h-11 flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700"><span className="shrink-0">Ngày dự kiến hàng về</span>
          <input aria-label="Ngày dự kiến hàng về" type="date" value={expectedDate} disabled={!canEdit}
            onChange={e=>updateExpectedDate(e.target.value)}
            className="h-9 min-w-0 w-[142px] sm:w-[166px] rounded-lg border border-slate-300 bg-white px-2 text-xs" />
        </label>
      </div>
      <div data-hnl-warehouse-order-sync="centralized" className={(conflicts.length>0||cloudError||pendingCount>0)?'rounded-xl border border-amber-200 bg-amber-50 p-2 text-xs':'hidden'}>
        {(conflicts.length>0 || cloudError || pendingCount>0) && <span role="status" aria-live="polite" className="text-amber-700 font-semibold">
          {conflicts.length>0?`${conflicts.length} dòng xung đột`:cloudError?'Lỗi đồng bộ':`Còn ${pendingCount} thay đổi chờ`} · Xử lý tại Kiểm tra dữ liệu → Trạng thái hệ thống & đồng bộ
        </span>}
      </div>
      <div className="max-h-[49vh] overflow-auto overscroll-contain rounded-xl border border-slate-200">
        <table className="w-max min-w-full border-collapse text-xs" data-hnl-warehouse-order-table="true">
          <thead className="sticky top-0 z-20 bg-slate-100 text-slate-800"><tr>
            <TableRowNumberHeader tone="order" />
            {['Tên vật tư / thiết bị','ĐVT','Số lượng đặt','KL/đơn vị (kg)','Thành KL (kg)'].map(label=><th key={label} scope="col" className="border-b px-2 py-3 text-left font-bold whitespace-nowrap">{label}</th>)}
          </tr></thead>
          <tbody>{filtered.map((item,index)=>{
            const values=draft[item.key]||empty;const mass=effectiveOrderMass(item,values);const hasWeight=mass!==null;
            const fromCatalog=values.kgPerUnit==null&&mass!==null;
            return <tr key={item.key} className="border-b border-slate-100 hover:bg-slate-50">
              <TableRowNumberCell index={index} />
              <td className="min-w-[170px] max-w-[330px] px-2 py-2 font-semibold text-slate-800"><span className="block whitespace-normal break-words">{item.name}</span><span className="text-[10px] font-normal text-slate-500">{item.category}</span></td>
              <td className="px-2 py-2 text-slate-600">{item.unit}</td>
              <td className="px-2 py-2"><NumberField editable={canEdit && sync.canEdit} editing={activeNumber?.key===item.key&&activeNumber.field==='quantity'} onStart={()=>setActiveNumber({key:item.key,field:'quantity'})} onCancel={()=>setActiveNumber(null)} value={values.quantity} expression={values.quantityExpression} emptyAsBlank field="quantity" parseValue={parseOrderQuantity} label={`Số lượng đặt ${item.name}`} onCommit={(value,expression)=>setValue(item.key,'quantity',value,expression)}/></td>
              <td className="px-2 py-2"><NumberField editable={canEdit && sync.canEdit} editing={activeNumber?.key===item.key&&activeNumber.field==='kgPerUnit'} onStart={()=>setActiveNumber({key:item.key,field:'kgPerUnit'})} onCancel={()=>setActiveNumber(null)} positive field="kgPerUnit" parseValue={parseOrderWeight} value={mass} expression={values.kgPerUnitExpression} label={`Khối lượng mỗi ${item.unit} của ${item.name}`} onCommit={(value,expression)=>{
                if (fromCatalog && value===mass && !expression) return; // Browsing a derived value must not create a Cloud override.
                setValue(item.key,'kgPerUnit',value,expression);
              }}/>{fromCatalog&&<span className="text-[10px] text-emerald-700">Tự lấy từ danh mục</span>}</td>
              <td className="px-2 py-2 text-right font-bold tabular-nums text-indigo-700">{values.quantity>0?(hasWeight?vi(values.quantity*mass!):'Chưa có'):'—'}</td>
            </tr>;
          })}{filtered.length===0&&<tr><td colSpan={6} className="p-5 text-center text-slate-500">Không có vật tư, thiết bị phù hợp.</td></tr>}</tbody>
          <tfoot data-hnl-warehouse-order-total="visible-weight" className="sticky bottom-0 z-10 bg-slate-100 font-extrabold text-slate-900">
            <tr className="border-t-2 border-slate-300"><td colSpan={5} className="px-2 py-3 text-right whitespace-nowrap">TỔNG CỘNG KHỐI LƯỢNG{visibleSummary.complete?'':' (CHƯA ĐỦ)'}</td>
            <td className="px-2 py-3 text-right tabular-nums text-indigo-800 whitespace-nowrap">{vi(visibleSummary.kilograms)} kg</td></tr>
          </tfoot>
        </table>
      </div>
      {saveError&&<p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">Thiết bị không lưu được bản nháp. Không nên đóng ứng dụng trước khi sao chép thông tin đặt hàng.</p>}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs" data-hnl-warehouse-order-summary="true">
        <p className="font-bold text-slate-800">Đã chọn {summary.selected} vật tư / thiết bị trong cả hai nhóm. Tổng khối lượng đặt hàng: {vi(summary.kilograms)} kg ({vi(summary.tonnes)} tấn).</p>
        {summary.missing>0?<p role="alert" className="mt-1 text-xs font-semibold text-amber-800">Còn {summary.missing} dòng chưa khai báo kg/đơn vị. Tổng chưa đầy đủ, không dùng để chốt xe vận chuyển.</p>
        :<p className="mt-1 text-xs text-slate-600">Chưa bao gồm bao bì, pallet hoặc giới hạn tải trọng thực tế của xe.</p>}
      </div>
      <p className="text-xs font-bold text-slate-700">Xuất / chia sẻ đơn đặt hàng</p>
      <WarehouseReportActions report={report} disabled={!selected.length}/>
    </div>
  </SettingsFeatureSheet>;
};
