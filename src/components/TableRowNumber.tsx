import React from 'react';

// Display-only ordinal. Never use this number as an entity key or persist it.
export function TableRowNumberHeader({ tone = 'default' }: { tone?: 'default' | 'order' | 'soft' | 'floor' } = {}) {
  const colors = tone === 'order' ? 'border-b bg-slate-100 text-slate-800' : tone === 'soft' ? 'bg-slate-100 text-slate-700' : tone === 'floor' ? 'bg-slate-50 text-slate-500' : 'bg-slate-50 text-slate-600';
  return <th scope="col" data-hnl-stt="header" className={`sticky left-0 z-20 w-9 min-w-[36px] whitespace-nowrap px-1 text-center font-bold ${colors}`}>STT</th>;
}
export function TableRowNumberCell({ index, offset = 0, selected = false, middle = false }: { index: number; offset?: number; selected?: boolean; middle?: boolean }) {
  return <td data-hnl-stt="row" className={`sticky left-0 z-[1] w-9 min-w-[36px] whitespace-nowrap px-1 text-center tabular-nums text-slate-500 ${middle ? 'align-middle' : ''} ${selected ? 'bg-indigo-50' : 'bg-white'}`}>{offset + index + 1}</td>;
}
