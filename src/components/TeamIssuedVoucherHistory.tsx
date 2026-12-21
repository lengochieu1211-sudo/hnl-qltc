import { formatDateDDMMYYYY } from '../utils/dateFormatter';
import { formatDecimal } from '../utils/numberUtils';
import type { InventoryItem } from '../types';
interface Props {
  kind: 'material' | 'equipment';
  unit: string;
  vouchers: readonly Pick<InventoryItem, 'id' | 'date' | 'quantity' | 'handler' | 'notes'>[];
  issuedQty: number;
  disabled: boolean;
  onOpen: (id: string) => void;
}
export function TeamIssuedVoucherHistory({ kind, unit, vouchers, issuedQty, disabled, onOpen }: Props) {
  return <section data-hnl-team-issued-history={kind} className="space-y-3 rounded-xl border border-indigo-200 bg-white p-3">
    <p className="text-xs font-bold text-slate-700">Tổng xuất: {formatDecimal(issuedQty)} {unit} · {vouchers.length} phiếu</p>
    {vouchers.length === 0 ? <p className="text-xs text-slate-600">Không còn phiếu xuất phù hợp để xem.</p> :
      <ul className="space-y-2">
        {vouchers.map(voucher => (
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
  </section>;
}
