import { ChevronDown } from 'lucide-react';
import { compareDateValues } from '../utils/sortUtils';
import { formatDateDDMMYYYY } from '../utils/dateFormatter';
import { formatDecimal } from '../utils/numberUtils';
import type { InventoryItem } from '../types';
interface Props {
  kind: 'material' | 'equipment';
  unit: string;
  vouchers: readonly Pick<InventoryItem, 'id' | 'date' | 'quantity' | 'handler' | 'notes'>[];
  issuedQty: number;
  disabled: boolean;
  expandedDate?: string | null;
  onChangeExpandedDate: (date: string) => void;
  onOpen: (id: string) => void;
}
export function TeamIssuedVoucherHistory({ kind, unit, vouchers, issuedQty, disabled, onOpen, expandedDate, onChangeExpandedDate }: Props) {
  const byDate = new Map<string, (typeof vouchers)[number][]>();
  for (const voucher of vouchers) {
    const key = voucher.date || '—';
    const list = byDate.get(key) ?? [];
    list.push(voucher); byDate.set(key, list);
  }
  const groups = [...byDate].sort(([a],[b]) => compareDateValues(b,a));
  const expanded = expandedDate === '' ? '' : expandedDate && byDate.has(expandedDate) ? expandedDate : groups[0]?.[0];
  return <section data-hnl-team-issued-history={kind} className="space-y-3 rounded-xl border border-indigo-200 bg-white p-3">
    <p className="text-xs font-bold text-slate-700">Tổng xuất: {formatDecimal(issuedQty)} {unit} · {vouchers.length} phiếu</p>
    {vouchers.length === 0 ? <p className="text-xs text-slate-600">Không còn phiếu xuất phù hợp để xem.</p> :
      <div className="space-y-2">
        {groups.map(([date,entries]) => {
          const isOpen = expanded === date;
          return <div key={date} className="overflow-hidden rounded-lg border border-slate-200">
            <button type="button" data-hnl-team-history-date={date} aria-expanded={isOpen}
              onClick={() => onChangeExpandedDate(isOpen ? '' : date)}
              className="flex min-h-10 w-full items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-left text-xs font-bold text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600">
              <span>{formatDateDDMMYYYY(date) || 'Chưa rõ ngày'} · {entries.length} lần</span>
              <span className="flex shrink-0 items-center gap-1.5">{formatDecimal(entries.reduce((total, row) => total + Number(row.quantity || 0), 0))} {unit}
                <ChevronDown data-open={isOpen} className="hnl-disclosure-chevron h-4 w-4 shrink-0" aria-hidden="true" />
              </span>
            </button>
            {isOpen && <ul className="space-y-2 p-2">
        {entries.map(voucher => (
          <li key={voucher.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
            <div className="min-w-0 space-y-1 break-words">
              <p className="font-bold text-slate-800">{formatDateDDMMYYYY(voucher.date)}</p>
              {voucher.handler && <p className="text-slate-700">{voucher.handler}</p>}
              {voucher.notes && <p className="text-slate-600">{voucher.notes}</p>}
              <p className="break-all text-slate-600">Mã phiếu: {voucher.id}</p>
            </div>
            <p className="font-bold text-slate-800">{formatDecimal(voucher.quantity)} {unit}</p>
            <div className="col-span-2 flex justify-end">
              <button type="button" {...{[`data-hnl-team-${kind}-voucher`]: voucher.id}}
                disabled={disabled} onClick={() => onOpen(voucher.id)}
                className="min-h-9 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50"
                aria-label={`Xem phiếu gốc ${voucher.id}`}>Xem phiếu gốc</button>
            </div>
          </li>
        ))}
            </ul>}
          </div>;
        })}
      </div>}
  </section>;
}
