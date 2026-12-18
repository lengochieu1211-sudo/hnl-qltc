import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MaterialNorm } from '../types';
import { useProjectEquipmentLabels } from '../hooks/useProjectEquipmentLabels';
import { createWarehouseDisplayNames } from '../utils/warehouseDisplayName';
import { RotateCcw, Trash2 } from 'lucide-react';
import { listDeletedWarehouseVouchers, restoreWarehouseTransactionAtomic, discardWarehouseVoucherTrashAtomic, type DeletedWarehouseVoucher } from '../lib/warehouseTransactions';
import { getWarehouseTrashExpiry, snapshotWarehouseTrashTargets, type WarehouseTrashTarget } from '../utils/warehouseTrashPolicy';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDecimal } from '../utils/numberUtils';
import { formatDateDDMMYYYY } from '../utils/dateFormatter';

export type WarehouseTrashPurgeRequest = { projectId: string; token: number; targets: readonly WarehouseTrashTarget[] };
/** In the common Trash card; warehouse-only atomic ledger transaction stays separate. */
export const WarehouseDeletedVoucherRecovery: React.FC<{
  projectId: string;
  materialNorms?: MaterialNorm[];
  onCountChange?: (projectId: string, targets: readonly WarehouseTrashTarget[], ready: boolean, mutating: boolean) => void;
  purgeRequest?: WarehouseTrashPurgeRequest | null;
  refreshToken?: number;
  online?: boolean;
  loadRows?: typeof listDeletedWarehouseVouchers;
}> = ({ projectId, materialNorms = [], onCountChange, purgeRequest, refreshToken = 0, online = true, loadRows = listDeletedWarehouseVouchers }) => {
  const equipment = useProjectEquipmentLabels(projectId, Boolean(projectId));
  const names = useMemo(() => createWarehouseDisplayNames(materialNorms, equipment), [materialNorms, equipment]);
  const [rows, setRows] = useState<DeletedWarehouseVoucher[]>([]);
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const requestRef = useRef(0);
  const projectEpochRef = useRef(0);
  const restorePendingRef = useRef(false);
  const seenPurgeAllTokenRef = useRef(purgeRequest?.token ?? 0);
  const busyRef = useRef(false);

  const refresh = async () => {
    if (!projectId || !online || busyRef.current) return;
    const request = ++requestRef.current;
    busyRef.current = true;
    setBusy(true); setReady(false); setError('');
    try {
      const result = await loadRows(projectId);
      if (request === requestRef.current) { setRows(Array.from(new Map(result.map(row => [row.id, row])).values())); setReady(true); }
    } catch (e) {
      if (request === requestRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === requestRef.current) { busyRef.current = false; setBusy(false); }
    }
  };

  useEffect(() => {
    projectEpochRef.current += 1;
    requestRef.current += 1;
    restorePendingRef.current = false;
    busyRef.current = false;
    setRows([]); setError(''); setReady(false); setBusy(true);
    void refresh();
    return () => {
      projectEpochRef.current += 1;
      requestRef.current += 1;
      restorePendingRef.current = false;
      busyRef.current = false;
    };
  }, [projectId, refreshToken, online, loadRows]);

  useEffect(() => { onCountChange?.(projectId, snapshotWarehouseTrashTargets(rows), online && ready && !busy && !error, restorePendingRef.current); }, [projectId, rows, ready, busy, error, online, onCountChange]);

  const restore = async (row: DeletedWarehouseVoucher) => {
    if (!projectId || !online || !ready || error || busyRef.current || restorePendingRef.current) return;
    const projectEpoch = projectEpochRef.current;
    restorePendingRef.current = true; busyRef.current = true;
    setBusy(true); setError('');
    let request = 0;
    try {
      if (!(await confirmAsync(`Khôi phục phiếu ${row.type === 'in' ? 'Nhập' : 'Xuất'} ${names.forItem(row)} (${formatDecimal(row.quantity)} ${row.unit})? Tồn kho sẽ được tính lại.`))) return;
      if (projectEpoch !== projectEpochRef.current) return;
      request = ++requestRef.current;
      await restoreWarehouseTransactionAtomic(projectId, row.id);
      if (projectEpoch === projectEpochRef.current && request === requestRef.current) {
        setRows((prev) => prev.filter((item) => item.id !== row.id));
      }
    } catch (e) {
      if (projectEpoch === projectEpochRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (projectEpoch === projectEpochRef.current) {
        restorePendingRef.current = false;
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const discard = async (row: DeletedWarehouseVoucher) => {
    if (!projectId || !online || !ready || error || busyRef.current || restorePendingRef.current) return;
    const projectEpoch = projectEpochRef.current;
    restorePendingRef.current = true; busyRef.current = true;
    setBusy(true); setError('');
    try {
      if (!(await confirmAsync('Bỏ phiếu này khỏi Thùng rác? Sẽ không thể khôi phục. Lịch sử kho và ảnh hiện vẫn được giữ.'))) return;
      if (projectEpoch !== projectEpochRef.current) return;
      const request = ++requestRef.current;
      await discardWarehouseVoucherTrashAtomic(projectId, row.id, snapshotWarehouseTrashTargets([row])[0]);
      if (projectEpoch === projectEpochRef.current && request === requestRef.current) {
        setRows((prev) => prev.filter((item) => item.id !== row.id));
      }
    } catch (e) {
      if (projectEpoch === projectEpochRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (projectEpoch === projectEpochRef.current) {
        restorePendingRef.current = false; busyRef.current = false; setBusy(false);
      }
    }
  };

  // Parent confirms a frozen list, never re-query and expand the scope after confirmation.
  useEffect(() => {
    if (!purgeRequest || purgeRequest.token === seenPurgeAllTokenRef.current) return;
    seenPurgeAllTokenRef.current = purgeRequest.token;
    if (purgeRequest.projectId !== projectId) return;
    const epoch = projectEpochRef.current;
    void (async () => {
      if (!online || !ready || error || busyRef.current || restorePendingRef.current || !projectId) {
        setError('Chưa thể dọn phiếu kho. Hãy kiểm tra lại sau khi hoàn tất.');
        return;
      }
      busyRef.current = true; restorePendingRef.current = true;
      setBusy(true); setError('');
      try {
        for (const target of purgeRequest.targets) {
          if (epoch !== projectEpochRef.current) return;
          await discardWarehouseVoucherTrashAtomic(projectId, target.id, target);
          if (epoch === projectEpochRef.current) setRows(prev => prev.filter(row => row.id !== target.id));
        }
      } catch (e) {
        if (epoch === projectEpochRef.current) setError('Chưa dọn hết phiếu kho: ' + (e instanceof Error ? e.message : String(e)) + '. Bấm Kiểm tra lại để đối chiếu.');
      } finally {
        if (epoch === projectEpochRef.current) {
          busyRef.current = false; restorePendingRef.current = false; setBusy(false);
        }
      }
    })();
  }, [purgeRequest]);

  // One stable section and one mutually exclusive status. No empty-state branch
  // before a server response; never announce a cached or failed read as empty.
  return <section className="space-y-2 rounded-xl border border-slate-200 p-3" data-hnl-warehouse-deleted-recovery="true">
    <h3 className="text-xs font-bold text-slate-800">Phiếu nhập/xuất kho ({online && ready && !busy && !error ? rows.length : '…'})</h3>
    <p className="text-[10px] leading-4 text-amber-800">Khôi phục phiếu xuất cần đủ tồn kho. Bỏ phiếu khỏi Thùng rác sẽ không thể khôi phục; lịch sử và ảnh hiện vẫn được giữ.</p>
    {!online ? <p role="status" className="text-[10px] text-slate-500">Ngoại tuyến – chưa xác minh phiếu kho.</p> : error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-[10px] text-rose-800">{error}</p>
      : busy || !ready ? <p role="status" className="text-[10px] text-slate-500">Đang kiểm tra phiếu kho…</p>
      : rows.length === 0 ? <p data-hnl-warehouse-empty-recovery="true" className="text-[10px] text-slate-500">Không có phiếu kho cần khôi phục.</p> : null}
    <div className="space-y-2" data-hnl-deleted-voucher-list="true">
      {online && ready && !error && rows.map((row) => <div key={row.id} data-hnl-trash-row="warehouse" className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center text-xs">
        <div data-hnl-trash-info="true" className="min-w-0 break-words leading-4">
          <b>{row.type === 'in' ? 'Nhập' : 'Xuất'} · {names.forItem(row)}</b> · {formatDecimal(row.quantity)} {row.unit}
          <div className="text-[10px] leading-4 text-slate-500">{formatDateDDMMYYYY(row.date)} · Mã {row.id.slice(0, 8)} · còn {Math.max(0, Math.ceil((getWarehouseTrashExpiry(row) - Date.now()) / 86400000))} ngày</div>
        </div>
        <div data-hnl-trash-actions="true" className="grid min-w-0 grid-cols-2 gap-2 lg:w-auto">
          <button type="button" disabled={busy || !ready || Boolean(error)} onClick={() => void restore(row)} className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-2 text-center text-xs font-bold leading-4 text-white disabled:opacity-40"><RotateCcw className="h-3.5 w-3.5 shrink-0"/><span className="min-w-0 break-words">Khôi phục</span></button>
          <button type="button" disabled={busy || !ready || Boolean(error)} onClick={() => void discard(row)} className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg border border-rose-200 px-2 py-2 text-center text-xs font-bold leading-4 text-rose-700 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5 shrink-0"/><span className="min-w-0 break-words">Bỏ khỏi Thùng rác</span></button>
        </div>
      </div>)}
    </div>
  </section>;
};
