import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WarehouseOrderSheet} from '../../../src/components/WarehouseOrderSheet';
import type {WarehouseOrderSync} from '../../../src/hooks/useWarehouseOrderSync';
import {warehouseOrderKey} from '../../../src/utils/warehouseCatalogOrder';
import '../../../src/index.css';
const pid='SYNTHETIC';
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
createRoot(document.getElementById('root')!).render(<OrderSheetFixture/>);
