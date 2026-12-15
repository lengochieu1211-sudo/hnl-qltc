import React,{useState} from 'react';
import {WarehouseOrderSheet} from '../../../src/components/WarehouseOrderSheet';
import type {WarehouseOrderSync} from '../../../src/hooks/useWarehouseOrderSync';
import {createRoot} from 'react-dom/client';
import {MaterialOrderReviewTable} from '../../../src/components/MaterialOrderReadOnlyReview';
import {buildMaterialOrderReadOnlyReview} from '../../../src/utils/materialOrderReadOnlyReview';
import {QuickEditGridModal,type QuickGridColumn,type QuickGridRow} from '../../../src/components/QuickEditGridModal';
import {warehouseOrderKey,evaluateWarehouseOrderInput,formatWarehouseOrderEditableNumber} from '../../../src/utils/warehouseCatalogOrder';
import '../../../src/index.css';
const pid='SYNTHETIC';
const order=(name:string)=>{const itemKey=warehouseOrderKey('material',name,'Cây');return {id:encodeURIComponent(itemKey),data:{projectId:pid,itemKey,quantity:68,kgPerUnit:0.03,quantityExpression:'=12*5+8',kgPerUnitExpression:'=0,01*3',expectedDeliveryDate:'',revision:7}};};
const norm={id:'N1',data:{materialName:'Thanh thử mới',materialId:'MAT-LEGACY-aabbccdd',unit:'Cây'}};
const data=buildMaterialOrderReadOnlyReview(pid,[order('Thanh thử mới'),order('Vật tư chưa có ID')],[norm],[]);
const compact=new URLSearchParams(location.search).has('compact');
const retainedRows=[
  {key:warehouseOrderKey('material','Vật tư chưa có ID','Cây'),name:'Vật tư chưa có ID',unit:'Cây',values:{quantity:1000,kgPerUnit:6.76,quantityExpression:'',kgPerUnitExpression:''}},
  {key:warehouseOrderKey('material','Chỉ lưu tại máy','Cây'),name:'Chỉ lưu tại máy',unit:'Cây',values:{quantity:5,kgPerUnit:2,quantityExpression:'=2+3',kgPerUnitExpression:''}}
];
function OrderSheetFixture(){
  const [date,setDate]=useState('2026-12-31');
  const activeKey=warehouseOrderKey('material','Thanh thử mới','Cây');
  const equipmentKey=warehouseOrderKey('equipment','Máy khoan','Bộ');
  const oldKey=warehouseOrderKey('material','Chỉ lưu tại máy','Cây');
  const emptyOldKey=warehouseOrderKey('material','Vật tư cũ không đặt','Cây');
  const sync:WarehouseOrderSync={canEdit:true,draft:{
    [activeKey]:{quantity:10,kgPerUnit:2},
    [equipmentKey]:{quantity:1,kgPerUnit:4},
    [oldKey]:{quantity:1000,kgPerUnit:6.76,quantityExpression:'=500*2'},
    [emptyOldKey]:{quantity:0,kgPerUnit:3}
  },expectedDate:date,cloudState:'ready',cloudError:'',saveError:false,pendingCount:0,conflicts:[],eligibleLegacyCount:0,
  setValue:()=>{},updateExpectedDate:setDate,flushPending:()=>{},acceptCloudConflicts:()=>{},importLocalDraft:()=>{}};
  return <WarehouseOrderSheet open onClose={()=>{}} projectId={pid} projectName="Dự án thử" projectLocation="" contractorName="" canEdit initialKind="material" sync={sync} items={[
    {key:activeKey,kind:'material',name:'Thanh thử mới',unit:'Cây',category:'Vật tư'},
    {key:equipmentKey,kind:'equipment',name:'Máy khoan',unit:'Bộ',category:'Thiết bị'}
  ]}/>;
}
const orderSheet=new URLSearchParams(location.search).has('order');
const quickColumns:QuickGridColumn[] = [
      { key: 'materialName', label: 'Vật tư / Thiết bị 🔒', editable: false, width: 240 },
      { key: 'category', label: 'Chủng loại 🔒', editable: false, width: 180 },
      { key: 'unit', label: 'ĐVT 🔒', editable: false, width: 100 },
      { key: 'quantity', label: 'Số lượng đặt', editable: true, type: 'number', allowExpression: true, resolveExpression: value => evaluateWarehouseOrderInput(String(value ?? ''), 'quantity'), width: 145,
        validate: (value) => {
          const raw = String(value ?? '').trim();
          return raw && evaluateWarehouseOrderInput(raw, 'quantity') === null ? 'Số lượng/công thức không hợp lệ' : null;
        } },
      { key: 'kgPerUnit', label: 'KL/đơn vị (kg)', editable: true, type: 'number', allowExpression: true, resolveExpression: value => evaluateWarehouseOrderInput(String(value ?? ''), 'kgPerUnit'), width: 165,
        validate: (value) => {
          const raw = String(value ?? '').trim();
          if (!raw) return null;
          const parsed = evaluateWarehouseOrderInput(raw, 'kgPerUnit');
          return parsed === null || parsed <= 0 ? 'KL/đơn vị phải lớn hơn 0' : null;
        } },
      { key: 'totalKg', label: 'Thành KL (kg) 🔒', editable: false, type: 'number', width: 170 },
    ];
function QuickFormulaFixture(){
  const [saved,setSaved]=useState('');
  const rows=React.useMemo<QuickGridRow[]>(()=>[
    {__rowKey:'material',materialName:'Thanh thử',category:'Vật tư',unit:'Cây',quantity:'=12*5',kgPerUnit:'=0,01*3',totalKg:1.8},
    {__rowKey:'equipment',materialName:'Máy thử',category:'Thiết bị',unit:'Bộ',quantity:'=20,000/2',kgPerUnit:formatWarehouseOrderEditableNumber(1.234,'kgPerUnit'),totalKg:12340},
    {__rowKey:'precision',materialName:'Lẻ',category:'Vật tư',unit:'kg',quantity:formatWarehouseOrderEditableNumber(1.234,'quantity'),kgPerUnit:'',totalKg:''}
  ],[]);
  return <><output data-hnl-quick-test-saved="true">{saved}</output><QuickEditGridModal open title="Kiểm tra công thức đặt hàng" columns={quickColumns} rows={rows} canEdit canAddRows={false} canDeleteRows={false} onClose={()=>{}} onSave={(next,dirty)=>{setSaved(JSON.stringify({next,dirty:[...dirty]}));return false;}}/></>;
}
const quickFormula=new URLSearchParams(location.search).has('quickFormula');
createRoot(document.getElementById('root')!).render(quickFormula?<QuickFormulaFixture/>:orderSheet?<OrderSheetFixture/>:<main className="mx-auto max-w-5xl p-3">{compact?<details data-hnl-retained-material-order-drafts="true"><summary>Dữ liệu đặt hàng đã giữ lại (2)</summary><MaterialOrderReviewTable review={data} retainedRows={retainedRows}/></details>:<MaterialOrderReviewTable review={data}/>}</main>);
