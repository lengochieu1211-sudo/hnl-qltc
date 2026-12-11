import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { restoreEquipmentCatalog, subscribeEquipmentCatalog, type EquipmentCatalogRecord } from '../lib/equipmentCatalog';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDateTime } from '../utils/dateFormatter';

// Existing equipment tombstones remain authoritative. Never synthesize a generic
// trash receipt or send equipment to the binary purge/retention pipeline.
export const EquipmentDeletedCatalogRecovery: React.FC<{
  projectId: string;
  onCountChange: (projectId: string, count: number) => void;
}> = ({ projectId, onCountChange }) => {
  const [rows, setRows] = useState<EquipmentCatalogRecord[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    const scope = ++epoch.current;
    busyRef.current = false;
    setRows([]); setStatus('loading'); setError(''); setBusy(false);
    onCountChange(projectId, 0);
    const unsubscribe = subscribeEquipmentCatalog(projectId, (records) => {
      if (epoch.current !== scope) return;
      const deleted = records.filter(item => item.deletedAt != null)
        .sort((a,b) => Number(b.deletedAt) - Number(a.deletedAt));
      setRows(deleted); setStatus('ready'); setError('');
      onCountChange(projectId, deleted.length);
    }, (err) => {
      if (epoch.current !== scope) return;
      setRows([]); setStatus('error'); setError(err.message);
      onCountChange(projectId, 0);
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

  return <section data-hnl-equipment-trash-common="true" className="space-y-2 rounded-xl border border-slate-200 p-3">
    <h3 className="text-xs font-bold text-slate-800">Danh mục thiết bị đã xóa ({rows.length})</h3>
    <p className="text-[10px] text-slate-600">Giữ mã gốc và lịch sử kho. Thiết bị không áp dụng tự dọn hoặc Dọn sạch; chỉ được khôi phục.</p>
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
      </div>)}
    </div>
  </section>;
};
