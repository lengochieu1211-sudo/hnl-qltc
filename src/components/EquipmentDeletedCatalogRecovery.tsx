import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { discardEquipmentCatalogTrashBatch, restoreEquipmentCatalog, subscribeEquipmentCatalog, type EquipmentCatalogRecord } from '../lib/equipmentCatalog';
import { isEquipmentTrashRecoverable, isEquipmentTrashPastRetention, type EquipmentTrashTarget } from '../utils/equipmentTrashPolicy';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDateTime } from '../utils/dateFormatter';

export type EquipmentTrashPurgeRequest = { projectId: string; token: number; targets: readonly EquipmentTrashTarget[] };

// Existing equipment tombstones remain authoritative. Never synthesize a generic
// trash receipt or send equipment to the binary purge/retention pipeline.
export const EquipmentDeletedCatalogRecovery: React.FC<{
  projectId: string;
  onCountChange: (projectId: string, count: number, targets: readonly EquipmentTrashTarget[]) => void;
  purgeRequest?: EquipmentTrashPurgeRequest | null;
  retentionDays: number;
}> = ({ projectId, onCountChange, purgeRequest, retentionDays }) => {
  const [rows, setRows] = useState<EquipmentCatalogRecord[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const busyRef = useRef(false);
  const seenPurgeToken = useRef(purgeRequest?.token ?? 0);

  useEffect(() => {
    const scope = ++epoch.current;
    busyRef.current = false;
    setRows([]); setStatus('loading'); setError(''); setBusy(false);
    onCountChange(projectId, 0, []);
    const unsubscribe = subscribeEquipmentCatalog(projectId, (records) => {
      if (epoch.current !== scope) return;
      const deleted = records.filter(isEquipmentTrashRecoverable)
        .sort((a,b) => Number(b.deletedAt) - Number(a.deletedAt));
      setRows(deleted); setStatus('ready'); setError('');
      onCountChange(projectId, deleted.length, deleted);
    }, (err) => {
      if (epoch.current !== scope) return;
      setRows([]); setStatus('error'); setError(err.message);
      onCountChange(projectId, 0, []);
    }, { includeDeleted: true });
    return () => { ++epoch.current; unsubscribe(); };
  }, [projectId, onCountChange]);

  const restoreCatalogItem = async (item: EquipmentCatalogRecord) => {
    if (busyRef.current || status !== 'ready') return;
    const scope = epoch.current;
    busyRef.current = true; setBusy(true); setError('');
    try {
      if (!(await confirmAsync('Khôi phục thiết bị “' + (item.displayName || item.name) + '” bằng mã gốc?'))) return;
      if (epoch.current !== scope) return;
      await restoreEquipmentCatalog(projectId, { id: item.id, name: item.name, unit: item.unit, revision: item.revision });
      // The realtime listener removes the recovered row. Never overwrite inventory.
    } catch (err) {
      if (epoch.current === scope) setError('Chưa khôi phục thiết bị: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      if (epoch.current === scope) { busyRef.current = false; setBusy(false); }
    }
  };

  const discardRows = async (targets: readonly EquipmentTrashTarget[], confirmed = false) => {
    if (!targets.length) return;
    if (busyRef.current || status !== 'ready') {
      setError('Chưa thể dọn thiết bị. Hãy đợi thao tác hiện tại hoàn tất và thử lại.');
      return;
    }
    const scope = epoch.current;
    busyRef.current = true; setBusy(true); setError('');
    try {
      if (!confirmed && !(await confirmAsync(
        'Bỏ ' + targets.length + ' thiết bị khỏi Thùng rác? Không thể khôi phục lại từ Thùng rác. Mã gốc, lịch sử kho và dữ liệu đặt hàng vẫn được giữ.',
        { confirmLabel: 'Xóa khỏi Thùng rác' }
      ))) return;
      if (epoch.current !== scope) return;
      await discardEquipmentCatalogTrashBatch(projectId, targets);
      // Authoritative subscription updates count and removes the discarded rows.
    } catch (err) {
      if (epoch.current === scope) setError('Chưa dọn thiết bị: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      if (epoch.current === scope) { busyRef.current = false; setBusy(false); }
    }
  };
  useEffect(() => {
    if (!purgeRequest || purgeRequest.token === seenPurgeToken.current) return;
    seenPurgeToken.current = purgeRequest.token;
    if (purgeRequest.projectId !== projectId) return;
    if (status !== 'ready') { setError('Chưa tải xong danh mục thiết bị đã xóa; hãy dọn lại sau.'); return; }
    void discardRows(purgeRequest.targets, true);
  // Only an explicit confirmed parent action starts cleanup, never a listener update.
  }, [purgeRequest]);

  const expired = rows.filter(row => isEquipmentTrashPastRetention(row, retentionDays, Date.now()));
  return <section data-hnl-equipment-trash-common="true" className="space-y-2 rounded-xl border border-slate-200 p-3">
    <h3 className="text-xs font-bold text-slate-800">Danh mục thiết bị đã xóa ({rows.length})</h3>
    <p className="text-[10px] text-slate-600">Bỏ khỏi Thùng rác không xóa mã gốc, phiếu kho, ảnh hay dữ liệu đặt hàng. Mục cũ quá {retentionDays} ngày chỉ dọn khi ADMIN xác nhận.</p>
    {expired.length > 0 && <button type="button" disabled={busy || status !== 'ready'} onClick={() => void discardRows(expired)}
      className="min-h-10 rounded-lg border border-rose-200 px-3 text-xs font-bold text-rose-700 disabled:opacity-40">Dọn quá hạn ({expired.length})</button>}
    {status === 'loading' && <p className="text-[10px] text-slate-500">Đang tải thiết bị đã xóa…</p>}
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    {status === 'ready' && rows.length === 0 && <p className="text-[10px] text-slate-500">Không có thiết bị đã xóa.</p>}
    <div className="space-y-2 max-h-80 overflow-y-auto">
      {rows.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-white p-2">
        <div className="min-w-0 flex-1 break-words text-xs text-slate-700">
          <div className="font-bold">{item.displayName || item.name} · {item.unit}</div>
          <div className="text-[10px] text-slate-500">{formatDateTime(Number(item.deletedAt))}</div>
        </div>
        <button type="button" disabled={busy || status !== 'ready'} onClick={() => { void restoreCatalogItem(item); }}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">
          <RotateCcw className="h-3.5 w-3.5" /> Khôi phục
        </button>
        <button type="button" disabled={busy || status !== 'ready'} onClick={() => void discardRows([item])}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-40">
          <Trash2 className="h-3.5 w-3.5" /> Bỏ khỏi Thùng rác
        </button>
      </div>)}
    </div>
  </section>;
};
