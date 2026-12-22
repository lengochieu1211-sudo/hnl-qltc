import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WarehouseOrderSheet} from '../../../src/components/WarehouseOrderSheet';
import type {WarehouseOrderSync} from '../../../src/hooks/useWarehouseOrderSync';
import {warehouseOrderKey,type WarehouseOrderValues} from '../../../src/utils/warehouseCatalogOrder';
import '../../../src/index.css';
const items=[{kind:'material' as const,name:'Tấm thạch cao',unit:'Tấm',category:'Vật tư'},{kind:'equipment' as const,name:'Máy bắn vít',unit:'Cái',category:'Thiết bị'}].map(i=>({...i,key:warehouseOrderKey(i.kind,i.name,i.unit)}));
function Fixture(){
 const [commits,setCommits]=useState(0),[date,setDate]=useState('2026-12-31'),[draft,setDraft]=useState<Record<string,WarehouseOrderValues>>({});
 const sync:WarehouseOrderSync={canEdit:true,draft,expectedDate:date,cloudState:'ready',cloudError:'',saveError:false,pendingCount:0,conflicts:[],eligibleLegacyCount:0,
 setValue:(key,field,value,expression)=>{setCommits(n=>n+1);setDraft(prev=>({...prev,[key]:{quantity:0,kgPerUnit:null,...prev[key],[field]:value,[field+'Expression']:expression}}));},updateExpectedDate:setDate,flushPending:()=>{},acceptCloudConflicts:()=>{},importLocalDraft:()=>{}};
 return <><output data-hnl-fixture-order-commits>{commits}</output><WarehouseOrderSheet open onClose={()=>{}} projectId="SYNTHETIC" projectName="Dự án thử" projectLocation="" contractorName="" canEdit initialKind="material" sync={sync} items={items}/></>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
