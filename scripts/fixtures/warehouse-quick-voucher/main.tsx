import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WarehouseTab } from '../../../src/components/WarehouseTab';
import { GlobalConfirmModal } from '../../../src/components/GlobalConfirmModal';
import type { WarehouseOrderSync } from '../../../src/hooks/useWarehouseOrderSync';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import type { InventoryItem, MaterialNorm } from '../../../src/types';
import '../../../src/index.css';

const defineNorm = (id: string, name: string, unit: string): MaterialNorm => ({
  id, materialId: id, materialName: name, unit, category: 'Kiểm thử', quotaQuantity: 0,
});
const norms = [
  defineNorm('MAT-A', 'Thạch cao đang dùng', 'Tấm'),
  defineNorm('MAT-B', 'Vít hộp mới', 'Hộp'),
  defineNorm('MAT-D1', 'Trùng tên', 'Cái'),
  defineNorm('MAT-D2', 'Trùng tên', 'Cái'),
];
const item = (id: string, name: string, unit: string, itemKind: 'material' | 'equipment', materialId?: string): InventoryItem => ({
  id, type: 'in', materialId, itemKind, materialName: name, unit, quantity: 6,
  date: '2026-12-18', location: 'Kho mẫu', handler: 'Người kiểm thử',
  inputExpressions: { quantity: '2*3' },
});
const items = [
  item('material-voucher', 'Thạch cao tên gốc', 'Tấm', 'material', 'MAT-A'),
  item('equipment-voucher', 'Máy cũ', 'Cái', 'equipment'),
  { ...item('equipment-reference', 'Máy mới', 'Bộ', 'equipment'), type: 'out' as const },
];
const orderSync = { draft: {}, cloudState: 'ready', canEdit: false, pendingCount: 0, conflicts: [] } as unknown as WarehouseOrderSync;
const forbidden = () => { throw new Error('Unexpected write in test'); };

function Fixture() {
  const [inventory, setInventory] = useState(items);
  const [catalog, setCatalog] = useState(norms);
  useEffect(() => {
    const replace = () => {
      setInventory(list => list.map(row => row.id === 'material-voucher' ? { ...row, unit: 'Bao' } : row));
      setCatalog(list => list.map(row => row.id === 'MAT-A' ? { ...row, materialName: 'Thạch cao sau đồng bộ', unit: 'Bao' } : row));
    };
    window.addEventListener('fixture-sync', replace);
    return () => window.removeEventListener('fixture-sync', replace);
  }, []);
  const synced = inventory.some(row => row.id === 'material-voucher' && row.unit === 'Bao')
    && catalog.some(row => row.id === 'MAT-A' && row.materialName === 'Thạch cao sau đồng bộ' && row.unit === 'Bao');
  return <>
    <output hidden data-fixture-warehouse-sync={synced ? 'committed' : 'initial'} />
    <WarehouseTab isActive quickEditEnabled currentProjectId="" roleResolved userRole="ADMIN"
      inventory={inventory} materialNorms={catalog} structureConfig={DEFAULT_STRUCTURE_CONFIG} orderSync={orderSync}
      onAddInventory={forbidden} onDeleteInventory={forbidden} onOpenNormModal={forbidden}
      onImportInventory={async (updates) => {
        document.body.dataset.savedVouchers = JSON.stringify(updates);
        setInventory(previous => previous.map(row => updates.find(update => update.id === row.id) ?? row));
      }} />
    <GlobalConfirmModal />
  </>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
