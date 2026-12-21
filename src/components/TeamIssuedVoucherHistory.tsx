import { formatDateDDMMYYYY } from '../utils/dateFormatter';
import { formatDecimal } from '../utils/numberUtils';
import type { InventoryItem } from '../types';

type IssuedVoucher = Pick<InventoryItem, 'id' | 'date' | 'quantity' | 'handler' | 'notes'>;

interface Props {
  kind: 'material' | 'equipment';
  rowKey: string;
  unit: string;
  vouchers: readonly IssuedVoucher[];
  issuedLabel?: string;
  disabled: boolean;
  onOpen: (id: string) => void;
}

/** Both team reports use the same history and exact-voucher navigation. */
export function TeamIssuedVoucherHistory({ kind, rowKey, unit, vouchers, issuedLabel, disabled, onOpen }: Props) {
  const voucherAttrs = (voucherId: string) => ({ [`data-hnl-team-${kind}-voucher`]: voucherId });
  if (vouchers.length === 0) return <>{issuedLabel ?? '—'}</>;

  // Materials always show the history disclosure, even with one exact voucher.
  if (kind === 'equipment' && vouchers.length === 1) {
    const { id, date } = vouchers[0];
    const label = `Xem phiếu xuất gốc · ${formatDateDDMMYYYY(date)}`;
    return (
      <button type="button" {...voucherAttrs(id)}
        aria-label={issuedLabel ? `${issuedLabel} · ${label}` : undefined}
        disabled={disabled} onClick={() => onOpen(id)}
        className="min-h-9 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-left text-[11px] font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-60">
        {issuedLabel && <span className="block">{issuedLabel}</span>}
        {label}
      </button>
    );
  }

  return (
    <details {...{ [`data-hnl-team-${kind}-voucher-details`]: rowKey }} className="text-left text-[11px] font-normal text-slate-600">
      <summary className="hnl-native-disclosure cursor-pointer font-bold text-blue-700"
        aria-label={kind === 'material' && issuedLabel ? `${issuedLabel}, xem phiếu xuất` : undefined}>
        {kind === 'material' && issuedLabel ? issuedLabel : `${issuedLabel ? `${issuedLabel} · ` : ''}Xem ${vouchers.length} phiếu`}
      </summary>
      <div className="mt-2 space-y-1">
        {vouchers.map(voucher => (
          <div key={voucher.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2 break-words">
            <strong>{formatDateDDMMYYYY(voucher.date)}</strong> · {formatDecimal(voucher.quantity)} {unit}
            {voucher.handler && <span> · {voucher.handler}</span>}
            {voucher.notes && <div className="mt-0.5 text-slate-500">{voucher.notes}</div>}
            <div className="mt-0.5 text-[10px] text-slate-500 select-text" title={voucher.id}>Mã phiếu: {voucher.id}</div>
            <button type="button" {...voucherAttrs(voucher.id)}
              disabled={disabled} onClick={() => onOpen(voucher.id)}
              className="mt-1 min-h-8 rounded-md border border-blue-200 bg-blue-50 px-2 font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-60">
              Xem phiếu xuất gốc
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}
