import React from 'react';
import { createRoot } from 'react-dom/client';
import { WarehouseTab } from '../../../src/components/WarehouseTab';
import { MaterialNormModal } from '../../../src/components/MaterialNormModal';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import { WarehouseOrderSheet } from '../../../src/components/WarehouseOrderSheet';
import type { WarehouseOrderItem } from '../../../src/utils/warehouseCatalogOrder';
import type { InventoryItem, MaterialNorm, RoomProgressItem, WorkVolume } from '../../../src/types';
import type { WarehouseOrderSync } from '../../../src/hooks/useWarehouseOrderSync';
import '../../../src/index.css';
const name='Tấm thạch cao Golden P0';
const materialNorms:MaterialNorm[]=[{id:'NORM-P0-001',materialId:'MAT-P0-001',materialName:name,category:'Tấm thạch cao',unit:'Tấm',quotaQuantity:100}];
const inventory:InventoryItem[]=[
{id:'P0-IN-20261013-001',itemKind:'material',materialId:'MAT-P0-001',type:'in',materialName:name,unit:'Tấm',quantity:12,date:'2026-10-13',location:'Kho A',handler:'Người nhập P0'},
{id:'P0-IN-20261013-005',itemKind:'material',materialId:'MAT-P0-002',type:'in',materialName:'Ty ren M8 – quy cách 4m',unit:'Cây',quantity:35,date:'2026-10-13',location:'Kho A',handler:'Người nhập P0',notes:'Kiểm tra đủ số lượng trước khi giao'},
{id:'P0-IN-20261012-002',itemKind:'material',materialId:'MAT-P0-001',type:'in',materialName:name,unit:'Tấm',quantity:8,date:'2026-10-12',location:'Kho A',handler:'Người nhập P0'},
{id:'P0-OUT-20261013-003',itemKind:'material',materialId:'MAT-P0-001',type:'out',materialName:name,unit:'Tấm',quantity:5,date:'2026-10-13',location:'Tầng 2',handler:'Người xuất P0'},
{id:'P0-EQUIP-IN-004',itemKind:'equipment',type:'in',materialName:'Máy bắn vít Golden P0',unit:'Cái',quantity:3,date:'2026-10-11',location:'Kho A',handler:'Người nhập P0'}];
// Fixture must supply the same centralized order-sync contract as the real App.
// Never construct a second Firebase watcher or change Cloud rows during browser tests.
const orderSyncFixture = {
  draft: {}, expectedDate: '', cloudState: 'ready', cloudError: '', saveError: '',
  pendingCount: 0, conflicts: [], eligibleLegacyCount: 0, canEdit: false,
  setValue: () => {}, updateExpectedDate: () => {}, flushPending: () => {},
  importLocalDraft: () => {}, acceptCloudConflicts: () => {},
} as unknown as WarehouseOrderSync;
const sttMode = new URLSearchParams(location.search).has('stt');
const sttWork = [{id:'stt-work',title:'Trần thạch cao',unit:'m²'}] as WorkVolume[];
const sttRooms = [{id:'stt-room',roomName:'101',floorId:'stt-floor',workCategoryId:'stt-work',workCategory:'Trần thạch cao',workVolume:100,volumeUnit:'m²'}] as RoomProgressItem[];
const sttNorms = [name,'Ty ren M8 – quy cách 4m'].map((materialName,index)=>({id:'stt-norm-'+index,materialId:'MAT-P0-00'+(index+1),materialName,category:'Vật tư',unit:index?'Cây':'Tấm',quotaQuantity:0,workCategoryId:'stt-work',workCategoryIds:['stt-work'],workCategoryNormsById:{'stt-work':0.35},normBasisUnit:'m²',unitNormPerM2:0.35})) as MaterialNorm[];
const sttOrderItems:WarehouseOrderItem[] = [
  {key:'m1',kind:'material',name:'Tấm thạch cao',category:'Tấm',unit:'Tấm',kgPerUnit:10},
  {key:'m2',kind:'material',name:'Ty ren',category:'Phụ kiện',unit:'Cây',kgPerUnit:1},
  {key:'e1',kind:'equipment',name:'Máy bắn vít',category:'Máy',unit:'Cái'},
  {key:'e2',kind:'equipment',name:'Máy khoan',category:'Máy',unit:'Cái'},
];
function NormLayoutFixture() {
  const [sttOrderOpen,setSttOrderOpen] = React.useState(false);
  const editableOrder = new URLSearchParams(location.search).has('edit-order');
  const [fixtureOrderDraft,setFixtureOrderDraft] = React.useState<WarehouseOrderSync['draft']>({});
  const [fixtureOrderCommits,setFixtureOrderCommits] = React.useState(0);
  const fixtureOrderSync: WarehouseOrderSync = editableOrder ? {
    ...orderSyncFixture, canEdit:true, draft:fixtureOrderDraft,
    setValue:(key,field,value,expression)=>{
      setFixtureOrderDraft(prev=>{
        const old=prev[key] ?? {quantity:0,kgPerUnit:null};
        return {...prev,[key]:field==='quantity'
          ? {...old,quantity:value ?? 0,quantityExpression:expression}
          : {...old,kgPerUnit:value,kgPerUnitExpression:expression}};
      });
      setFixtureOrderCommits(n=>n+1);
    },
  } : orderSyncFixture;
  const [open, setOpen] = React.useState(false);
  const [returnToken, setReturnToken] = React.useState(0);
  const [role, setRole] = React.useState<'VIEWER' | 'ADMIN'>('ADMIN');
  const [tab, setTab] = React.useState<'material' | 'equipment'>('material');
  const [target, setTarget] = React.useState<{name:string;unit:string}>();
  const [duplicate, setDuplicate] = React.useState(false);
  const norms = React.useMemo(() => duplicate
    ? [...materialNorms, {...materialNorms[0],id:'NORM-P0-002',category:'Phụ kiện & Vít',workCategory:'Trần khác'}]
    : materialNorms, [duplicate]);
  const openMaster = (nextTab:'material'|'equipment'='material', nextTarget?:{name:string;unit:string}) => {
    setTab(nextTab);
    setTarget(nextTarget);
    setOpen(true);
  };
  return <>
    {editableOrder && <p data-hnl-fixture-order-commits>{fixtureOrderCommits}</p>}
    {sttMode && <><button type="button" data-hnl-stt-order-fixture="true" onClick={()=>setSttOrderOpen(true)}>STT order fixture</button>{sttOrderOpen && <WarehouseOrderSheet open onClose={()=>setSttOrderOpen(false)} projectId="stt-fixture" projectName="STT fixture" projectLocation="" contractorName="" items={new URLSearchParams(location.search).has('long')?[...sttOrderItems,...Array.from({length:24},(_,i):WarehouseOrderItem=>({key:'long-'+i,kind:'material',name:'Vật tư kiểm tra '+(i+1),category:'Kiểm thử',unit:'Cái'}))]:sttOrderItems} canEdit={editableOrder} initialKind="material" sync={fixtureOrderSync}/>}</>}
    <button type="button" data-hnl-open-norm-fixture="true" onClick={() => openMaster()} className="rounded-xl bg-indigo-700 px-3 py-2 text-white">Kiểm tra form định mức</button>
    <button type="button" data-hnl-fixture-admin="true" onClick={() => setRole('ADMIN')}>Chế độ ADMIN kiểm thử</button>
    <button type="button" data-hnl-fixture-viewer="true" onClick={() => setRole('VIEWER')}>Chế độ VIEWER kiểm thử</button>
    <button type="button" data-hnl-fixture-duplicate="true" onClick={() => setDuplicate(value => !value)}>Định mức trùng tên/ĐVT</button>
    {open && <MaterialNormModal
      isOpen={true} onClose={() => setOpen(false)}
      onBackToWarehouseCatalog={target ? () => {
        setOpen(false);
        setReturnToken(previous => previous + 1);
      } : undefined}
      initialTab={tab} initialTarget={target} currentProjectId=""
      userRole={role} roleResolved={true}
      materialNorms={norms} inventory={inventory}
      onAddNorm={() => {}} onUpdateNorm={() => {}} onDeleteNorm={async () => false}
    />}
    <WarehouseTab isActive quickEditEnabled={false} orderSync={orderSyncFixture} currentProjectId=""
      projectName="Công trình Trung tâm Kiểm thử QLTC"
      projectLocation="123 Đường Thử Nghiệm, Quận 1, TP.HCM"
      contractorName="Công ty Thi công Kiểm thử"
      inventory={inventory} userRole={role} roleResolved
      materialNorms={sttMode?sttNorms:norms} workVolumes={sttMode?sttWork:undefined} roomProgressList={sttMode?sttRooms:undefined} structureConfig={DEFAULT_STRUCTURE_CONFIG}
      onAddInventory={()=>{throw new Error('Read-only fixture');}}
      onDeleteInventory={()=>{throw new Error('Read-only fixture');}}
      onOpenNormModal={openMaster} returnToCatalogToken={returnToken}/>
  </>;
}
createRoot(document.getElementById('root')!).render(<div className="min-h-screen bg-slate-100 p-4">
 <NormLayoutFixture />
</div>);
