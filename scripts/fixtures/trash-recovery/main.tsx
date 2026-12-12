import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Trash2 } from 'lucide-react';
import { SettingsAccordionCard } from '../../../src/components/SettingsAccordionCard';
import { WarehouseDeletedVoucherRecovery } from '../../../src/components/WarehouseDeletedVoucherRecovery';
import { EquipmentDeletedCatalogRecovery } from '../../../src/components/EquipmentDeletedCatalogRecovery';
import type { subscribeEquipmentCatalog, EquipmentCatalogRecord } from '../../../src/lib/equipmentCatalog';
import type { DeletedWarehouseVoucher } from '../../../src/lib/warehouseTransactions';
import '../../../src/index.css';

// Synthetic read-only fixture; no real project ID or account, no data mutation.
let mode: 'empty' | 'error' | 'rows' | 'slow' = 'empty';
const loadRows = async (projectId: string): Promise<DeletedWarehouseVoucher[]> => {
  const selected = mode;
  await new Promise(resolve => setTimeout(resolve, selected === 'slow' ? 1100 : 180));
  if (selected === 'error') throw Error('Mạng kiểm thử mất kết nối');
  if (selected === 'empty' || projectId === 'TEST-PROJECT-B') return [];
  const row: DeletedWarehouseVoucher = {id: 'TEST-VOUCHER-A', type:'in', materialName:'Tấm thạch cao chống ẩm tên dài kiểm thử bố cục', unit:'Tấm',quantity:1, date:'2026-12-11',location:'Kho giả',handler:'Test',deleted:true,deletedAt:Date.now(),revision:2};
  return [row, {...row}]; // duplicate read evidence must produce only one visible row.
};
// Authoritative synthetic equipment listener: repeatedly emits equal empty snapshots
// like metadata/reconnect updates. Never connects to a real project.
const equipmentListeners = new Set<() => void>();
const subscribeRows: typeof subscribeEquipmentCatalog = (projectId, onData) => {
  const make = (id: string, name: string, days: number): EquipmentCatalogRecord => ({id, projectId, name, unit:'Cái', category:'', brand:'', model:'', specifications:'', notes:'', revision:2, createdAt:1, updatedAt:2, deletedAt:Date.now()-days*86400000});
  const emit = () => onData(mode === 'rows' && projectId === 'TEST-PROJECT-A' ? [make('TEST-EQ-1','Máy in canon',1),make('TEST-EQ-2','Xe nâng tay thủy lực kiểm thử tên dài',40),make('TEST-EQ-3','ThiếtBịKhôngCóKhoảngTrắng'.repeat(5),45)] : [], true);
  equipmentListeners.add(emit);
  const timer = setTimeout(emit, 30);
  return () => { clearTimeout(timer); equipmentListeners.delete(emit); };
};
const legacyKeys = new URLSearchParams(location.search).has('legacyKeys');
function Fixture() {
  const [token,setToken] = useState(0);
  const [project,setProject] = useState('TEST-PROJECT-A');
  const [state,setState] = useState('unknown');
  const [equipmentState,setEquipmentState] = useState({count:0,ready:false});
  const [tick,setTick] = useState(0);
  const [admin,setAdmin] = useState(true);
  const [online,setOnline] = useState(true);
  const [stressDone,setStressDone] = useState(false);
  const onEquipmentCount = React.useCallback((_projectId: string, count: number, _targets: readonly unknown[], ready: boolean) => setEquipmentState({count,ready}),[]);
  const stress = async () => {
    setStressDone(false);
    for(let i=0;i<100;i++) {
      for(const emit of equipmentListeners) emit();
      setTick(n=>n+1);
      // Exercise repeated parent renders across separate animation frames.
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    }
    setStressDone(true);
  };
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
      <button type="button" data-stress onClick={()=>void stress()}>Stress 100</button>
      <button type="button" data-admin onClick={()=>setAdmin(v=>!v)}>Đổi quyền giả lập</button>
      <button type="button" data-online onClick={()=>setOnline(v=>!v)}>Đổi mạng giả lập</button>
      <p data-count>{state}</p><p data-equipment-count>{equipmentState.ready ? equipmentState.count : 'unknown'}</p>
      <p data-stress-done>{stressDone?'done':'idle'}:{tick}</p>
      {tick % 2 === 0 && <p data-parent-tick>Parent update</p>}
      <section>Dữ liệu dự án (1)</section>
      {admin && <WarehouseDeletedVoucherRecovery key={legacyKeys ? project : `warehouse-trash:${project}`} projectId={project} refreshToken={token} loadRows={loadRows} onCountChange={count} online={online}/>}
      {admin && <EquipmentDeletedCatalogRecovery key={legacyKeys ? project : `equipment-trash:${project}`} projectId={project} retentionDays={30} refreshToken={token} onCountChange={onEquipmentCount} online={online} subscribeRows={subscribeRows}/>}
      {!admin && <p>Chỉ quản trị viên</p>}
    </SettingsAccordionCard>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Fixture/></React.StrictMode>);
