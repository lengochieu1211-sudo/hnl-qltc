import React from 'react';
import { createRoot } from 'react-dom/client';
import { WarehouseTab } from '../../../src/components/WarehouseTab';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import type { InventoryItem, MaterialNorm } from '../../../src/types';
import type { WarehouseOrderSync } from '../../../src/hooks/useWarehouseOrderSync';
import '../../../src/index.css';
const norms: MaterialNorm[] = ['A','B'].map(group=>({id:'N-'+group,materialId:'M-'+group,materialName:'Tấm nhóm '+group,category:'Vật tư',unit:'Tấm',quotaQuantity:100}));
const rows: InventoryItem[] = Array.from({length:59},(_,i)=>({
 id:'PAGE-'+String(i+1).padStart(4,'0'),itemKind:'material',materialId:i<19?'M-A':'M-B',
 type:'in',materialName:'Tấm nhóm '+(i<19?'A':'B'),unit:'Tấm',quantity:1,date:'2026-11-29',location:'Kho A',handler:'Fixture',
}));
const orderSync = {draft:{},expectedDate:'',cloudState:'ready',materialMode:'legacy',heldMaterialCount:0,getHeldMaterialChanges:()=>[],recoveryScope:'fixture',cloudError:'',saveError:'',pendingCount:0,conflicts:[],eligibleLegacyCount:0,canEdit:false,
 setValue:()=>{},updateExpectedDate:()=>{},flushPending:()=>{},importLocalDraft:()=>{},acceptCloudConflicts:()=>{}} as unknown as WarehouseOrderSync;
const unexpectedWrite=()=>{document.body.dataset.unexpectedWrite='true';throw Error('Read-only fixture')};
function Fixture(){
 const [role,setRole]=React.useState<'ADMIN'|'VIEWER'>('ADMIN');
 return <div className="min-h-screen bg-slate-100">
 <button data-page-viewer onClick={()=>setRole('VIEWER')}>VIEWER</button>
 <WarehouseTab currentProjectId="" roleResolved userRole={role} quickEditEnabled={false}
 inventory={rows} materialNorms={norms} structureConfig={DEFAULT_STRUCTURE_CONFIG} orderSync={orderSync}
 onOpenNormModal={()=>{}} onAddInventory={unexpectedWrite} onDeleteInventory={unexpectedWrite} onDeleteMultipleInventory={unexpectedWrite}/>
 </div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
