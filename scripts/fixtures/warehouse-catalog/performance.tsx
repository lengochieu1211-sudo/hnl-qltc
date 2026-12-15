import React from 'react';
import { createRoot } from 'react-dom/client';
import { WarehouseTab } from '../../../src/components/WarehouseTab';
import { createWarehouseReadCache } from '../../../src/utils/warehouseReadCache';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import type { InventoryItem, MaterialNorm } from '../../../src/types';
import type { WarehouseOrderSync } from '../../../src/hooks/useWarehouseOrderSync';
import '../../../src/index.css';
const name = 'Tấm thạch cao PERF';
const norms: MaterialNorm[] = [{id:'N-PERF',materialId:'MAT-PERF',materialName:name,category:'Vật tư',unit:'Tấm',quotaQuantity:100000}];
const count = Math.min(50000, Math.max(1000, Number(new URLSearchParams(location.search).get('count')) || 50000));
const initial: InventoryItem[] = Array.from({length:count},(_,i)=>({
 id:'PERF-'+String(i+1).padStart(6,'0'), itemKind:'material', materialId:'MAT-PERF',type:i%2?'out':'in',
 materialName:name,unit:'Tấm',quantity:i%2?1:2,date:'2026-11-29',location:'Kho A',handler:'Fixture',
}));
const orderSync = {draft:{},expectedDate:'',cloudState:'ready',materialMode:'legacy',heldMaterialCount:0,getHeldMaterialChanges:()=>[],recoveryScope:'fixture',cloudError:'',saveError:'',pendingCount:0,conflicts:[],eligibleLegacyCount:0,canEdit:false,
 setValue:()=>{},updateExpectedDate:()=>{},flushPending:()=>{},importLocalDraft:()=>{},acceptCloudConflicts:()=>{}} as unknown as WarehouseOrderSync;
function Fixture(){
 const [rows,setRows]=React.useState(initial);
 const [open,setOpen]=React.useState(false);
 const cache=React.useMemo(()=>createWarehouseReadCache(rows,norms),[rows]);
 return <div className="min-h-screen bg-slate-100 p-2">
 <div className="flex gap-2"><button data-perf-open onClick={()=>setOpen(true)}>Mở kho</button><button data-perf-close onClick={()=>setOpen(false)}>Rời kho</button>
 <button data-perf-sync onClick={()=>setRows(old=>[...old,{...initial[0],id:'PERF-NEW-SYNC',date:'2026-11-30',quantity:123}])}>Mô phỏng đồng bộ</button></div>
 {open&&<WarehouseTab readCache={cache} currentProjectId="" roleResolved userRole="VIEWER" quickEditEnabled={false}
 inventory={rows} materialNorms={norms} structureConfig={DEFAULT_STRUCTURE_CONFIG} orderSync={orderSync}
 onOpenNormModal={()=>{}} onAddInventory={()=>{throw Error('read-only fixture')}} onDeleteInventory={()=>{throw Error('read-only fixture')}}/>}
 </div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
