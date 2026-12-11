import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Trash2 } from 'lucide-react';
import { SettingsAccordionCard } from '../../../src/components/SettingsAccordionCard';
import { WarehouseDeletedVoucherRecovery } from '../../../src/components/WarehouseDeletedVoucherRecovery';
import type { DeletedWarehouseVoucher } from '../../../src/lib/warehouseTransactions';
import '../../../src/index.css';

// Synthetic read-only fixture; no real project ID or account, no data mutation.
let mode: 'empty' | 'error' | 'rows' | 'slow' = 'empty';
const loadRows = async (projectId: string): Promise<DeletedWarehouseVoucher[]> => {
  const selected = mode;
  await new Promise(resolve => setTimeout(resolve, selected === 'slow' ? 1100 : 180));
  if (selected === 'error') throw Error('Mạng kiểm thử mất kết nối');
  if (selected === 'empty' || projectId === 'TEST-PROJECT-B') return [];
  const row: DeletedWarehouseVoucher = {id: 'TEST-VOUCHER-A', type:'in', materialName:'Tấm thử nghiệm', unit:'Tấm',quantity:1, date:'2026-12-11',location:'Kho giả',handler:'Test',deleted:true,deletedAt:Date.now(),revision:2};
  return [row, {...row}]; // duplicate read evidence must produce only one visible row.
};
function Fixture() {
  const [token,setToken] = useState(0);
  const [project,setProject] = useState('TEST-PROJECT-A');
  const [state,setState] = useState('unknown');
  const count = React.useCallback((_projectId: string, targets: readonly unknown[], ready: boolean) => setState(ready ? String(targets.length) : 'unknown'),[]);
  return <div className="min-h-screen bg-slate-100 p-4">
    <SettingsAccordionCard id="trash-recovery-card" icon={Trash2} title="Thùng rác" description="Kiểm thử chỉ đọc" unmountOnClose>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-refresh onClick={() => setToken(n=>n+1)}>Kiểm tra lại toàn bộ</button>
        <button type="button" data-error onClick={() => {mode='error';setToken(n=>n+1);}}>Mô phỏng lỗi</button>
        <button type="button" data-empty onClick={() => {mode='empty';setToken(n=>n+1);}}>Mô phỏng trống</button>
        <button type="button" data-rows onClick={() => {mode='rows';setToken(n=>n+1);}}>Mô phỏng có phiếu</button>
        <button type="button" data-slow onClick={() => {mode='slow';setToken(n=>n+1);}}>Mô phỏng chậm</button>
        <button type="button" data-switch onClick={() => {mode='empty';setProject('TEST-PROJECT-B');}}>Đổi dự án</button>
      </div>
      <p data-count>{state}</p>
      <WarehouseDeletedVoucherRecovery key={project} projectId={project} refreshToken={token} loadRows={loadRows} onCountChange={count}/>
    </SettingsAccordionCard>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Fixture/></React.StrictMode>);
