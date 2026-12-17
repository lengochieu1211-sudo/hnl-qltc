import React from 'react';
import { DEFAULT_QUICK_SORT_MIN_ITEMS } from './QuickSortBar';

interface QuickViewBarProps<K extends string> {
  labels: Readonly<Record<K,string>>;
  value: K;
  onChange: (value: K) => void;
  ariaLabel?: string;
}
export function QuickViewBar<K extends string>({labels,value,onChange,ariaLabel='Kiểu hiển thị'}: QuickViewBarProps<K>) {
  return <div data-hnl-quick-view-bar="true" className="flex w-full min-w-0 max-w-full shrink-0 items-center gap-2 rounded-xl lg:w-auto border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-700">
    <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] font-bold text-slate-600"><span data-hnl-quick-view-label="true" className="shrink-0">Hiển thị:</span>
      <select aria-label={ariaLabel} value={value} onChange={e=>{
        const next=e.target.value;
        if(Object.prototype.hasOwnProperty.call(labels,next))onChange(next as K);
      }} className="min-h-9 min-w-0 max-w-full flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 sm:min-h-8 sm:bg-white sm:py-1">
        {(Object.keys(labels) as K[]).map(key=><option key={key} value={key} className="text-[11px]">{labels[key]}</option>)}
      </select>
    </label>
  </div>;
}
interface QuickViewSortToolbarProps {
  itemCount: number;
  minItems?: number;
  view: React.ReactNode;
  sort: React.ReactNode;
  className?: string;
  /** Narrow sidebars keep controls stacked even on desktop. */
  stacked?: boolean;
  /** View choice remains reachable even for short lists; sort keeps its own threshold. */
  viewMinItems?: number;
}
/** Pass the same itemCount/minItems to the existing QuickSortBar. No sorting or writes here. */
export function QuickViewSortToolbar({itemCount,minItems=DEFAULT_QUICK_SORT_MIN_ITEMS,view,sort,className='',stacked=false,viewMinItems=minItems}: QuickViewSortToolbarProps) {
  if(itemCount<viewMinItems&&itemCount<minItems)return null;
  return <div data-hnl-quick-view-sort-toolbar="true" className={'flex min-w-0 flex-col gap-2 '+(stacked?'':'lg:flex-row lg:items-center ')+className}>
    {itemCount>=viewMinItems&&view}
    {itemCount>=minItems&&<div data-hnl-quick-view-sort-controls="true" className="min-w-0 flex-1">{sort}</div>}
  </div>;
}
