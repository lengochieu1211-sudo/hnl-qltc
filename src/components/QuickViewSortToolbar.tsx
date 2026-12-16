import React from 'react';
import { DEFAULT_QUICK_SORT_MIN_ITEMS } from './QuickSortBar';

interface QuickViewBarProps<K extends string> {
  labels: Readonly<Record<K,string>>;
  value: K;
  onChange: (value: K) => void;
  ariaLabel?: string;
}
export function QuickViewBar<K extends string>({labels,value,onChange,ariaLabel='Kiểu hiển thị'}: QuickViewBarProps<K>) {
  return <div className="flex min-w-0 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1">
    <label className="flex min-w-0 items-center gap-1 font-semibold text-slate-600">Hiển thị
      <select aria-label={ariaLabel} value={value} onChange={e=>{
        const next=e.target.value;
        if(Object.prototype.hasOwnProperty.call(labels,next))onChange(next as K);
      }} className="min-h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700">
        {(Object.keys(labels) as K[]).map(key=><option key={key} value={key}>{labels[key]}</option>)}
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
}
/** Pass the same itemCount/minItems to the existing QuickSortBar. No sorting or writes here. */
export function QuickViewSortToolbar({itemCount,minItems=DEFAULT_QUICK_SORT_MIN_ITEMS,view,sort,className='',stacked=false}: QuickViewSortToolbarProps) {
  if(itemCount<minItems)return null;
  return <div data-hnl-quick-view-sort-toolbar="true" className={'flex min-w-0 flex-col gap-2 '+(stacked?'':'lg:flex-row lg:items-center ')+className}>
    {view}
    <div data-hnl-quick-view-sort-controls="true" className="min-w-0 flex-1">{sort}</div>
  </div>;
}
