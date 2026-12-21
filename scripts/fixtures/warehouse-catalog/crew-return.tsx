import React from 'react';
import { createRoot } from 'react-dom/client';
import { CrewTab, type CrewVoucherOrigin, type CrewVoucherReturnRequest } from '../../../src/components/CrewTabBase';
import { WarehouseTab } from '../../../src/components/WarehouseTab';
import { DEFAULT_STRUCTURE_CONFIG } from '../../../src/utils/structureGroupUtils';
import type { InventoryItem, MaterialNorm, TeamInfo } from '../../../src/types';
import type { WarehouseOrderSync } from '../../../src/hooks/useWarehouseOrderSync';
import '../../../src/index.css';

const projectId='test-source-return-dev';
const team:TeamInfo={id:'TEAM-RETURN-001',name:'Đội HNL Golden',leader:'Trưởng đội Golden',defaultCount:3};
const norms:MaterialNorm[]=[{id:'NORM-RETURN',materialId:'MAT-RETURN',materialName:'Tấm thạch cao Golden Return',category:'Tấm thạch cao',unit:'Tấm',quotaQuantity:100}];
const inventory:InventoryItem[]=[
 {id:'FLOW-OUT-MAT-001',itemKind:'material',type:'out',materialId:'MAT-RETURN',materialName:'Tấm thạch cao Golden Return',unit:'Tấm',quantity:7,date:'2026-11-17',location:'Tầng 2',handler:'Người xuất',sourceTeamId:team.id,issuePurpose:'project-work'},
 {id:'FLOW-OUT-EQUIP-002',itemKind:'equipment',type:'out',materialName:'Máy bắn vít Golden Return',unit:'Cái',quantity:2,date:'2026-11-18',location:'Tầng 2',handler:'Người xuất',sourceTeamId:team.id,issuePurpose:'project-work'},
];
const orderSync={
 draft:{},expectedDate:'',cloudState:'ready',cloudError:'',saveError:'',pendingCount:0,conflicts:[],eligibleLegacyCount:0,canEdit:false,
 setValue:()=>{},updateExpectedDate:()=>{},flushPending:()=>{},importLocalDraft:()=>{},acceptCloudConflicts:()=>{},
} as unknown as WarehouseOrderSync;
const forbidden=()=>{throw new Error('Fixture is read-only: no stock or crew writes permitted');};

function ReturnFixture(){
 const mobile=window.innerWidth<500;
 const params=new URLSearchParams(window.location.search);
 const editorMode=params.get('editor')==='1';
 const multi=params.get('multi')==='1';
 // An editor may revise an existing OUT voucher only against real positive stock.
 // These IN rows belong to the fixture, not Firestore/PROD; VIEWER tests are unchanged.
 const [rows,setRows]=React.useState<InventoryItem[]>(() => editorMode ? [
   ...inventory,
   {id:'FLOW-IN-MAT-STOCK',itemKind:'material',type:'in',materialId:'MAT-RETURN',materialName:'Tấm thạch cao Golden Return',unit:'Tấm',quantity:100,date:'2026-11-16',location:'Kho',handler:'Nhập thử'},
   {id:'FLOW-IN-EQUIP-STOCK',itemKind:'equipment',type:'in',materialName:'Máy bắn vít Golden Return',unit:'Cái',quantity:5,date:'2026-11-16',location:'Kho',handler:'Nhập thử'},
 ] : multi ? [
   ...inventory,
   {...inventory[1],id:'FLOW-OUT-EQUIP-SECOND',quantity:1,date:'2026-11-20'},
   {...inventory[0],id:'FLOW-OUT-MAT-SECOND',quantity:3,date:'2026-11-19',handler:'Người giao mẫu',notes:'Ghi chú thử'},
   {...inventory[0],id:'FLOW-OUT-MAT-OTHER-TEAM',sourceTeamId:'OTHER-TEAM',quantity:4},
 ] : inventory);
 const [savedCount,setSavedCount]=React.useState(0);
 const updateVoucher=(id:string,changes:Omit<InventoryItem,'id'>)=>{
   if(!editorMode)throw Error('VIEWER must not edit a voucher');
   setRows(previous=>previous.map(row=>row.id===id?{...row,...changes,id}:row));
   setSavedCount(count=>count+1);
 };
 const [tab,setTab]=React.useState<'crew'|'warehouse'>('crew');
 const [origin,setOrigin]=React.useState<CrewVoucherOrigin|null>(null);
 const [returnRequest,setReturnRequest]=React.useState<CrewVoucherReturnRequest|null>(null);
 const [focus,setFocus]=React.useState<{id:string;projectId:string;token:number}|null>(null);
 const focusSequence=React.useRef(0);
 const returnSequence=React.useRef(0);
 const openVoucher=(id:string,source:CrewVoucherOrigin)=>{
   if(source.projectId!==projectId || source.teamId!==team.id || !rows.some(row=>row.id===id&&row.type==='out'&&row.sourceTeamId===team.id))return;
   setOrigin(source);setReturnRequest(null);setFocus({id,projectId,token:++focusSequence.current});setTab('warehouse');
 };
 const returnToCrew=()=>{
   if(!origin || origin.projectId!==projectId)return;
   setFocus(null);
   setReturnRequest({...origin,token:++returnSequence.current});
   setTab('crew');
 };
 return <div>
  <div data-hnl-fixture-active-tab={tab} className="p-1 text-xs">{tab}</div>
  <div data-hnl-fixture-saved-count="true" className="hidden">{savedCount}</div>
  <div className="flex gap-2 p-2">
   <button data-hnl-fixture-open-crew="true" onClick={()=>setTab('crew')}>Mở Đội</button>
   <button data-hnl-fixture-open-warehouse="true" onClick={()=>{setFocus(null);setTab('warehouse');}}>Mở Kho</button>
  </div>
  {(tab==='crew'||!mobile)&&<div style={{display:tab==='crew'?'block':'none'}} data-hnl-fixture-crew="true">
   <CrewTab isActive={tab==='crew'} quickEditEnabled={false} projectId={projectId} roleResolved userRole={editorMode?'EDITOR':'VIEWER'}
    crewRecords={[]} floorPlans={[]} structureConfig={DEFAULT_STRUCTURE_CONFIG}
    roomProgressList={[]} defects={[]} workVolumes={[]} inventory={rows} materialNorms={norms}
    teams={[team]} onAddCrewRecord={forbidden} onUpdateCrewRecord={forbidden} onDeleteCrewRecord={forbidden}
    onCopyCrewRecordsFromDate={forbidden} onOpenWarehouseVoucher={openVoucher}
    voucherReturnRequest={returnRequest} onVoucherReturnRestored={token=>setReturnRequest(prev=>prev?.token===token?null:prev)} />
  </div>}
  {(tab==='warehouse'||!mobile)&&<div style={{display:tab==='warehouse'?'block':'none'}} data-hnl-fixture-warehouse="true">
   <WarehouseTab isActive={tab==='warehouse'} currentProjectId={projectId} quickEditEnabled={false}
    orderSync={orderSync} inventory={rows} materialNorms={norms} structureConfig={DEFAULT_STRUCTURE_CONFIG}
    userRole={editorMode?'EDITOR':'VIEWER'} roleResolved onAddInventory={forbidden} onDeleteInventory={forbidden}
    onUpdateInventory={editorMode?updateVoucher:undefined}
    onOpenNormModal={forbidden} focusVoucher={focus} onContextReturn={returnToCrew}/>
  </div>}
 </div>;
}
createRoot(document.getElementById('root')!).render(<ReturnFixture/>);