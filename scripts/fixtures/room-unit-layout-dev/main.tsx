import { applyDefectManualOrder, type DefectOrderRequest } from '../../../src/utils/defectManualOrder';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { RoomHighlightModal } from '../../../src/components/RoomHighlightModal';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import { WorkVolumeTab } from '../../../src/components/WorkVolumeTab';
import { DEFAULT_STRUCTURE_CONFIG, type ProjectStructureConfig } from '../../../src/utils/structureGroupUtils';
import { planQuickGroupRename } from '../../../src/utils/quickGridStructureEdits';
import { subscribeConfirm } from '../../../src/utils/confirmAsync';
import { validateEmptyRoomCategoryDetach } from '../../../src/utils/emptyRoomCategoryDetach';
import { mergeOperationalFloorRoomOrder } from '../../../src/utils/operationalFloorCategories';
import { validateHighlightLayerOrder } from '../../../src/utils/highlightLayerOrder';
import {validateRoomMainCategoryChange} from '../../../src/utils/roomMainCategoryChange';
import {createFloorMetricCalibration} from '../../../src/utils/highlightMetricGeometry';
import {recalculateLinkedRoomQuantities} from '../../../src/utils/roomQuantityAutoUpdate';
import type { FloorPlan, RoomProgressItem, WorkVolume, InventoryItem, MaterialNorm, DefectItem } from '../../../src/types';
import '../../../src/index.css';
import '../../../src/styles/desktopWorkspace.css';
import '../../../src/styles/desktopWorkspaceDeep.css';
import '../../../src/styles/desktopWorkspaceCompact.css';
const work:WorkVolume={id:'FIXTURE-C1',workCategoryId:'FIXTURE-C1',title:'Trần kiểm thử',floor:'Tầng kiểm thử',floorId:'F1',floorIds:['F1'],category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const room:RoomProgressItem={id:'R1',floorId:'F1',floorName:'Tầng kiểm thử',roomName:'Phòng kiểm thử',workCategory:work.title,workCategoryId:work.id,categoryVolumes:{[work.title]:25},categoryVolumeUnits:{[work.title]:'m²'},workVolume:25,volumeUnit:'m²',x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'FIXTURE-S1',name:'Khung',category:work.title,workCategoryId:work.id,status:'Chưa làm',workVolume:20,volumeUnit:'bộ'},{id:'FIXTURE-S2',name:'Tấm',category:work.title,workCategoryId:work.id,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:8,volumeUnit:'bộ'}]};
const forbidden=()=>{document.body.dataset.fixtureUnexpectedWrite='true';throw new Error('Synthetic fixture: business write forbidden');};
if(new URLSearchParams(location.search).get('dark')==='1')document.documentElement.dataset.hnlTheme='dark';
const params=new URLSearchParams(location.search);
const plan:FloorPlan={id:'F1',floorName:'Tầng kiểm thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="white"/></svg>'),uploadedAt:'2026-11-30'};
const work2:WorkVolume={...work,id:'FIXTURE-C2',workCategoryId:'FIXTURE-C2',title:'Vách kiểm thử',unit:'md'};
const catalog=[work,work2],floors=[plan];
const gridRoom:RoomProgressItem={...room,categoryVolumes:{...room.categoryVolumes,[work2.id]:12},categoryVolumeUnits:{...room.categoryVolumeUnits,[work2.id]:'md'},subItems:[...room.subItems!,{id:'FIXTURE-S3',name:'Vách',category:work2.title,workCategoryId:work2.id,status:'Chưa làm',workVolume:12,volumeUnit:'md'}]};
function GridFixture(){
 const [rooms,setRooms]=React.useState([params.get('mode')==='detach'?{...room,revision:1,categoryVolumes:{...room.categoryVolumes,[work2.id]:0},categoryVolumeUnits:{...room.categoryVolumeUnits,[work2.id]:'md'}}:gridRoom]);
 React.useEffect(()=>subscribeConfirm(req=>{if(req)queueMicrotask(()=>req.resolve(true));}),[]);
 return <FloorPlanDefectTab projectId="fixture-quick-no-cloud" isActive roleResolved userRole={params.get('role')==='VIEWER'?'VIEWER':'ADMIN'} quickEditEnabled floorPlans={floors} structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={rooms} defects={[]} workVolumes={catalog} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}
 onDetachEmptyRoomCategory={params.get('mode')==='detach'?async request=>{
  if(params.get('role')==='VIEWER')forbidden();
  setRooms(prev=>prev.map(r=>{if(r.id!==request.roomId)return r;const p=validateEmptyRoomCategoryDetach(r,catalog,request);return {...r,categoryVolumes:p.categoryVolumes,categoryVolumeUnits:p.categoryVolumeUnits,revision:2,updatedAt:2};}));
  document.body.dataset.fixtureDetached='true';
 }:undefined}
 onBatchSaveRooms={(changed)=>{if(params.get('role')==='VIEWER')forbidden();document.body.dataset.fixtureSavedRooms=JSON.stringify(changed);setRooms(prev=>prev.map(r=>changed.find(x=>x.id===r.id)||r));}}/>;
}
function LargeQuickGridFixture(){
 const count=Math.min(1000,Math.max(100,Number(params.get('count'))||100));
 const largeFloors=React.useMemo<FloorPlan[]>(()=>Array.from({length:10},(_,i)=>({...plan,id:'L'+i,floorName:'Tầng '+i})),[]);
 const largeCatalog=React.useMemo<WorkVolume[]>(()=>[{...work,floorId:'L0',floorIds:largeFloors.map(f=>f.id)}],[]);
 const largeRooms=React.useMemo<RoomProgressItem[]>(()=>Array.from({length:count},(_,i)=>({
  ...room,id:'LR'+i,revision:1,floorId:'L'+(i%10),floorName:'Tầng '+(i%10),roomName:'Phòng '+i,
  subItems:[{...room.subItems![0],id:'LS'+i,volumeUnit:'m²',workVolume:20}],
 })),[count]);
 const warehouse=React.useMemo<InventoryItem[]>(()=>{
  const rows=Array.from({length:10000},(_,i):InventoryItem=>({id:'LTX'+i,type:'in',materialId:'LM'+(i%500),
   materialName:'Vật tư thử '+(i%500),unit:'tấm',quantity:100,location:'Kho thử',handler:'Fixture',date:'2026-12-14'}));
  return new Proxy(rows,{get(target,prop,receiver){
   if(typeof prop==='string'&&/^\d+$/.test(prop))document.body.dataset.largeWarehouseReads=String(Number(document.body.dataset.largeWarehouseReads||0)+1);
   return Reflect.get(target,prop,receiver);
  }});
 },[]);
 React.useEffect(()=>subscribeConfirm(req=>{if(req)queueMicrotask(()=>req.resolve(true));}),[]);
 return <FloorPlanDefectTab projectId="fixture-large-grid-no-cloud" isActive roleResolved userRole="ADMIN" quickEditEnabled floorPlans={largeFloors}
 structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={largeRooms} defects={[]} inventory={warehouse} workVolumes={largeCatalog}
 onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden}
 onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden} onBatchSaveRooms={forbidden} onChangeRoomMainCategories={async()=>forbidden()}/>;
}
function QuickStructureFixture(){
 const initial:ProjectStructureConfig={enabled:true,label:'Khu/Khối',defaultGroupId:'A',groups:[{id:'A',name:'Khối A'},{id:'B',name:'Khối B'},{id:'C',name:'Khối C'}]};
 const [config,setConfig]=React.useState(initial);
 const [plans,setPlans]=React.useState<FloorPlan[]>([{...plan,structureGroupId:'A',revision:1},{...plan,id:'F2',floorName:'Tầng 1',structureGroupId:'B',revision:1}]);
 const [rooms,setRooms]=React.useState<RoomProgressItem[]>([{...room,revision:1},{...room,id:'R2',roomName:'Phòng B',floorId:'F2',floorName:'Tầng 1',revision:1,subItems:room.subItems!.map(s=>({...s,id:'B-'+s.id}))}]);
 const role=params.get('role')==='VIEWER'?'VIEWER':'ADMIN';
 React.useEffect(()=>subscribeConfirm(req=>{if(req)queueMicrotask(()=>req.resolve(true));}),[]);
 React.useEffect(()=>{document.body.dataset.fixtureStructure=JSON.stringify({config,plans,rooms});},[config,plans,rooms]);
 return <FloorPlanDefectTab projectId="fixture-structure-no-cloud" isActive roleResolved userRole={role} quickEditEnabled floorPlans={plans} structureConfig={config} roomProgressList={rooms} defects={[]} workVolumes={[work,{...work,id:'C2',workCategoryId:'C2',floorId:'F2',floorIds:['F2']}]} onAddFloorPlan={forbidden}
 onQuickRenameGroup={async req=>{if(role!=='ADMIN')return forbidden();setConfig(planQuickGroupRename(config,req));}}
 onUpdateFloorPlan={(id,patch)=>{if(role!=='ADMIN'||Object.keys(patch).some(k=>k!=='structureGroupId'))return forbidden();setPlans(prev=>prev.map(f=>f.id===id?{...f,...patch,revision:(f.revision||0)+1}:f));}}
 onRenameFloorPlan={(id,name)=>{if(role!=='ADMIN')return forbidden();setPlans(prev=>prev.map(f=>f.id===id?{...f,floorName:name,revision:(f.revision||0)+1}:f));setRooms(prev=>prev.map(r=>r.floorId===id?{...r,floorName:name}:r));}}
 onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}
 onBatchSaveRooms={changed=>{if(role!=='ADMIN')return forbidden();setRooms(prev=>prev.map(r=>changed.find(x=>x.id===r.id)||r));}}/>;
}
function DeletedQuickGridFixture(){
 const first={...plan,structureGroupId:'group-A'};
 const other={...plan,id:'F2',floorName:'Tầng khác',structureGroupId:'group-B'};
 const config={enabled:true,label:'Khu/Khối',defaultGroupId:'group-A',groups:[{id:'group-A',name:'Khối A'},{id:'group-B',name:'Khối B'}]};
 const archived={...plan,id:'F3',floorName:'Tầng đã xóa',deletedAt:2};
 const foreign={...work,id:'OTHER-ONLY',workCategoryId:'OTHER-ONLY',title:'Chỉ tầng khác',floorId:'F2',floorIds:['F2']};
 const [rooms,setRooms]=React.useState<RoomProgressItem[]>([{...room,revision:1},{...room,id:'deleted-R',roomName:'Phòng đã xóa',deletedAt:2},{...room,id:'deleted-legacy',roomName:'Phòng xóa cũ',deleted:true} as RoomProgressItem,{...room,id:'archived-R',floorId:'F3',roomName:'Phòng tầng xóa'}]);
 const [activeFloors]=React.useState([first,other,archived]);
 React.useEffect(()=>{const fn=()=>setRooms(prev=>prev.map(r=>r.id==='R1'?{...r,deletedAt:5}:r));window.addEventListener('fixture-delete-room',fn);return()=>window.removeEventListener('fixture-delete-room',fn);},[]);
 return <FloorPlanDefectTab projectId="fixture-deleted-grid-no-cloud" isActive roleResolved userRole="ADMIN" quickEditEnabled floorPlans={activeFloors} structureConfig={config} roomProgressList={rooms} defects={[]} workVolumes={[work,foreign]} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden} onBatchSaveRooms={forbidden}/>;
}
function CategoryFixture(){
 const target:WorkVolume={...work,id:'FIXTURE-C3',workCategoryId:'FIXTURE-C3',title:'Trần mới kiểm thử'};
 const categoryCatalog=React.useMemo(()=>[
  {...work,id:'OTHER-ONLY',workCategoryId:'OTHER-ONLY',title:'Chỉ tầng khác',floorId:'F2',floorIds:['F2']},
  {...work,id:'OTHER-C1',workCategoryId:'OTHER-C1',floorId:'F2',floorIds:['F2']},
  {...target,id:'OTHER-C3',workCategoryId:'OTHER-C3',floorId:'F2',floorIds:['F2']},
  work,work2,target],[]);
 const initial:RoomProgressItem={...room,revision:1,
  subItems:[{...room.subItems![0],volumeUnit:'m²',workVolume:50}],
  quantityFormulaSettings:{
    'main:id:FIXTURE-C1':{expression:'5*5',auto:false,categoryKey:'id:FIXTURE-C1',unit:'m²',value:25},
    'sub:FIXTURE-S1':{expression:'KL*2',auto:true,categoryKey:'id:FIXTURE-C1',unit:'m²',value:50}
  }};
 const [rooms,setRooms]=React.useState([initial]);
 const role=params.get('role')==='VIEWER'?'VIEWER':'ADMIN';
 React.useEffect(()=>subscribeConfirm(req=>{if(req)queueMicrotask(()=>req.resolve(true));}),[]);
 return <FloorPlanDefectTab projectId="fixture-category-no-cloud" isActive roleResolved userRole={role} quickEditEnabled floorPlans={floors} structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={rooms} defects={[]} workVolumes={categoryCatalog}
 onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden} onBatchSaveRooms={forbidden}
 onChangeRoomMainCategories={async requests=>{
   if(role!=='ADMIN'||requests.length!==1)return forbidden();
   const current=rooms[0];const p=validateRoomMainCategoryChange(current,categoryCatalog,requests[0]);
   const next={...current,...p.patch,revision:2,updatedAt:2};
   document.body.dataset.fixtureCategorySaved=JSON.stringify(next);
   setRooms([next]);
 }}/>;
}
function LayerFixture(){
 const rooms=[{...room,id:'layer-A',roomName:'Layer A'},{...room,id:'layer-B',roomName:'Layer B',x:12,y:12},{...room,id:'layer-C',roomName:'Layer C',x:14,y:14}];
 const [floor,setFloor]=React.useState<FloorPlan>(()=>({...plan,revision:1,highlightLayerOrder:JSON.parse(localStorage.getItem('fixture-layers')||'null')||undefined}));
 const role=params.get('role')==='VIEWER'?'VIEWER':'ADMIN';
 return <FloorPlanDefectTab projectId="fixture-layer-no-cloud" isActive roleResolved userRole={role} quickEditEnabled floorPlans={[floor]} structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={rooms} defects={[]} workVolumes={catalog}
 onAddFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden} onBatchSaveRooms={forbidden}
 onUpdateFloorPlan={(id,updates,token)=>{
  if(role!=='ADMIN'||id!==floor.id||Object.keys(updates).length!==1||!validateHighlightLayerOrder(floor,rooms,updates.highlightLayerOrder,token))return forbidden();
  localStorage.setItem('fixture-layers',JSON.stringify(updates.highlightLayerOrder));setFloor({...floor,highlightLayerOrder:updates.highlightLayerOrder,revision:(floor.revision||0)+1});
 }}/>
}
function CompletedCategoryFixture(){
 const source:WorkVolume={...work,id:'LEGACY-C1',workCategoryId:'FIXTURE-C1'};
 const target:WorkVolume={...work,id:'FIXTURE-C3',workCategoryId:'FIXTURE-C3',title:'Trần mới kiểm thử'};
 const key='fixture-completed-category';
 const initial:RoomProgressItem={...room,revision:1,workCategoryId:source.workCategoryId,workVolume:7256.94,
  categoryVolumes:{[source.title]:7256.94,[work2.title]:12},categoryVolumeUnits:{[source.title]:'m²',[work2.title]:'md'},
  frameStatus:'Đã hoàn thành',boardStatus:'Chưa làm',subItems:[
   {...room.subItems![0],name:'Ty trần',workCategoryId:source.id,status:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',volumeUnit:'Điểm',workVolume:5039.54,assignedTeam:'Đội kiểm thử'},
   {id:'FIXTURE-S3',name:'Vách độc lập',category:work2.title,workCategoryId:work2.id,status:'Chưa làm',workVolume:12,volumeUnit:'md'}],
  quantityFormulaSettings:{
   'main:id:FIXTURE-C1':{expression:'7200+56.94',auto:false,categoryKey:'id:FIXTURE-C1',unit:'m²',value:7256.94},
   'sub:FIXTURE-S1':{expression:'5000+39.54',auto:false,categoryKey:'id:LEGACY-C1',unit:'Điểm',value:5039.54},
   'main:id:FIXTURE-C2':{expression:'6*2',auto:false,categoryKey:'id:FIXTURE-C2',unit:'md',value:12}
  }};
 const [saved,setSaved]=React.useState<RoomProgressItem>(()=>JSON.parse(localStorage.getItem(key)||'null')||initial);
 const [open,setOpen]=React.useState(true);
 return <><button type="button" onClick={()=>setOpen(true)}>Mở lại phòng fixture</button>
  <RoomHighlightModal isOpen={open} onClose={()=>setOpen(false)} roomItem={saved} floorId={saved.floorId} floorName={saved.floorName}
   workVolumes={[source,work2,target]} onDeleteRoom={forbidden} onSaveRoom={next=>{
    const merged={...saved,...next,id:saved.id,revision:(saved.revision||0)+1,updatedAt:saved.updatedAt+1} as RoomProgressItem;
    localStorage.setItem(key,JSON.stringify(merged));document.body.dataset.fixtureCompletedSaved='true';setSaved(merged);
   }}/></>;
}
function EditorCategoryFixture(){
 const target:WorkVolume={...work,id:'FIXTURE-C3',workCategoryId:'FIXTURE-C3',title:'Trần mới kiểm thử'};
 // Same-name rows from another floor precede the authoritative current-floor rows.
 const categoryCatalog=React.useMemo(()=>[
   {...work,id:'OTHER-C1',workCategoryId:'OTHER-C1',floorId:'F2',floorIds:['F2']},
   {...target,id:'OTHER-C3',workCategoryId:'OTHER-C3',floorId:'F2',floorIds:['F2']},
   work,work2,target],[]);
 const norms=React.useMemo<MaterialNorm[]>(()=>Array.from({length:500},(_,i)=>({
   id:'N'+i,materialId:'M'+i,materialName:'Vật tư thử '+i,category:'Tấm',unit:'tấm',quotaQuantity:100,
   workCategoryIds:[work.id,target.id],unitNormPerM2:0.5,normBasisUnit:'m²'
 })),[]);
 // Proxy counts actual row reads; no hidden preview may traverse these 10,000 rows.
 const warehouse=React.useMemo<InventoryItem[]>(()=>{
   const rows=Array.from({length:10000},(_,i):InventoryItem=>({id:'TX'+i,type:'in',materialId:'M'+(i%500),
      materialName:'Vật tư thử '+(i%500),unit:'tấm',quantity:100,location:'Kho thử',handler:'Fixture',date:'2026-12-13'}));
   return new Proxy(rows,{get(target,prop,receiver){
      if(typeof prop==='string'&&/^\d+$/.test(prop))document.body.dataset.fixtureWarehouseReads=String(Number(document.body.dataset.fixtureWarehouseReads||0)+1);
      return Reflect.get(target,prop,receiver);
   }});
 },[]);
 const key='fixture-editor-category-formula';
 const initial:RoomProgressItem={...room,revision:1,subItems:[{...room.subItems![0],volumeUnit:'m²',workVolume:50}],
   quantityFormulaSettings:{
     'main:id:FIXTURE-C1':{expression:'5*5',auto:false,categoryKey:'id:FIXTURE-C1',unit:'m²',value:25},
     'sub:FIXTURE-S1':{expression:'KL*2',auto:true,categoryKey:'id:FIXTURE-C1',unit:'m²',value:50}
   }};
 const [saved,setSaved]=React.useState<RoomProgressItem>(()=>JSON.parse(localStorage.getItem(key)||'null')||initial);
 const [open,setOpen]=React.useState(true);
 return <><button type="button" onClick={()=>setOpen(true)}>Mở lại phòng fixture</button>
  <RoomHighlightModal isOpen={open} onClose={()=>setOpen(false)} roomItem={saved} floorId={saved.floorId} floorName={saved.floorName}
    workVolumes={categoryCatalog} materialNorms={norms} inventory={warehouse} onDeleteRoom={forbidden} onSaveRoom={next=>{
      const merged={...saved,...next,id:saved.id,revision:(saved.revision||0)+1,updatedAt:saved.updatedAt+1} as RoomProgressItem;
      localStorage.setItem(key,JSON.stringify(merged));document.body.dataset.fixtureEditorCategorySaved='true';setSaved(merged);
    }}/></>;
}
// Real floor-plan pointer resize after saving a category switch in the room editor.
// Production App uses the same recalculateLinkedRoomQuantities at its save boundary.
function EditorResizeFixture(){
 const target:WorkVolume={...work,id:'FIXTURE-C3',workCategoryId:'FIXTURE-C3',title:'Trần mới kiểm thử'};
 const categoryCatalog=React.useMemo(()=>[
  {...target,id:'OTHER-C3',workCategoryId:'OTHER-C3',floorId:'F2',floorIds:['F2']},work,target],[]);
 const calibratedFloor=React.useMemo<FloorPlan>(()=>{
   const result=createFloorMetricCalibration(plan,{width:1000,height:500},{x:0,y:0},{x:10,y:0},1);
   if(!result)throw Error('Fixture calibration failed');
   return {...plan,highlightMetricCalibration:result};
 },[]);
 const initial:RoomProgressItem={...room,revision:1,x:10,y:20,width:40,height:40,workVolume:8,categoryVolumes:{[work.title]:8},
   subItems:[{...room.subItems![0],volumeUnit:'m²',workVolume:16}],
   quantityFormulaSettings:{
     'main:id:FIXTURE-C1':{expression:'S',auto:true,categoryKey:'id:FIXTURE-C1',unit:'m²',value:8},
     'sub:FIXTURE-S1':{expression:'KL*2',auto:true,categoryKey:'id:FIXTURE-C1',unit:'m²',value:16}
   }};
 const [saved,setSaved]=React.useState(initial);
 const [open,setOpen]=React.useState(true);
 const save=(next:RoomProgressItem)=>{
   const updated=recalculateLinkedRoomQuantities({...next,revision:(saved.revision||0)+1,updatedAt:saved.updatedAt+1},calibratedFloor,categoryCatalog);
   document.body.dataset.fixtureResizeSaved=JSON.stringify(updated);setSaved(updated);
 };
 return open?<RoomHighlightModal isOpen onClose={()=>setOpen(false)} roomItem={saved} floorId={saved.floorId} floorName={saved.floorName}
   workVolumes={categoryCatalog} onDeleteRoom={forbidden} onSaveRoom={next=>save({...saved,...next,id:saved.id})}/>:
   <FloorPlanDefectTab projectId="fixture-resize-no-cloud" isActive roleResolved userRole="ADMIN" quickEditEnabled floorPlans={[calibratedFloor]} structureConfig={DEFAULT_STRUCTURE_CONFIG}
    roomProgressList={[saved]} defects={[]} workVolumes={categoryCatalog} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden}
    onSaveRoomProgress={next=>save({...saved,...next,id:saved.id})} onDeleteRoomProgress={forbidden}/>;
}
function FormulaFixture(){
 const conflict=params.get('conflict')==='1';
 const key='fixture-formula-retention-'+(conflict?'conflict':'normal');
 const initial:RoomProgressItem={...room,subItems:room.subItems!.map(s=>s.id==='FIXTURE-S1'?{...s,volumeUnit:'m²',workVolume:conflict?49:20}:s),
  ...(conflict?{workVolume:26,categoryVolumes:{[work.title]:26},quantityFormulaSettings:{
   'main:id:FIXTURE-C1':{expression:'5*5',auto:false,categoryKey:'id:FIXTURE-C1',unit:'m²',value:25},
   'sub:FIXTURE-S1':{expression:'KL*2',auto:true,categoryKey:'id:FIXTURE-C1',unit:'m²',value:50}
  }}:{})};
 const [saved,setSaved]=React.useState<RoomProgressItem>(()=>JSON.parse(localStorage.getItem(key)||'null')||initial);
 const [open,setOpen]=React.useState(true);
 return <><button type="button" onClick={()=>setOpen(true)}>Mở lại phòng fixture</button>
  <RoomHighlightModal isOpen={open} onClose={()=>setOpen(false)} roomItem={saved} floorId={saved.floorId} floorName={saved.floorName} workVolumes={[work]} onDeleteRoom={forbidden}
  onSaveRoom={next=>{
   // Synthetic nested map merge models persistence/reload; no Firebase connection.
   const merged={...saved,...next,id:saved.id,updatedAt:saved.updatedAt+1,revision:(saved.revision||0)+1,
     quantityFormulaSettings:{...saved.quantityFormulaSettings,...next.quantityFormulaSettings}} as RoomProgressItem;
   localStorage.setItem(key,JSON.stringify(merged));document.body.dataset.fixtureFormulaSaved='true';setSaved(merged);
  }}/></>;
}
function StructureViewFixture(){
 const count=params.get('count')==='5'?5:6;
 const enabled=params.get('grouped')!=='0';
 const role=params.get('role')==='VIEWER'?'VIEWER':'ADMIN';
 const config=React.useMemo<ProjectStructureConfig>(()=>({enabled,label:'Khu/Khối',defaultGroupId:'G0',groups:Array.from({length:count},(_,i)=>({id:'G'+i,name:'Khối '+(i+1),order:i}))}),[count,enabled]);
 const plans=React.useMemo<FloorPlan[]>(()=>Array.from({length:enabled?count+1:count},(_,i)=>({...plan,id:'SF'+i,floorName:'Tầng '+(i+1),structureGroupId:i<count?'G0':'G1',order:i,revision:1})),[count,enabled]);
 const rooms=React.useMemo<RoomProgressItem[]>(()=>[{...room,id:'SR0',floorId:'SF0',floorName:'Tầng 1'}],[]);
 React.useEffect(()=>{document.body.dataset.fixtureStructure=JSON.stringify({config,plans,rooms});},[config,plans,rooms]);
 return <FloorPlanDefectTab projectId="fixture-structure-view-no-cloud" isActive roleResolved userRole={role} quickEditEnabled floorPlans={plans} structureConfig={config}
 roomProgressList={rooms} defects={[]} workVolumes={[work]} onStructureConfigChange={forbidden} onReorderFloorPlans={forbidden} onRenameFloorPlan={forbidden} onDeleteStructureGroup={async()=>forbidden()} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden} onBatchSaveRooms={forbidden}/>;
}
function RoomDefectViewFixture(){
 const count=params.get('count')==='5'?5:6;
 const role=params.get('role')==='VIEWER'?'VIEWER':'ADMIN';
 const initialRooms=React.useMemo<RoomProgressItem[]>(()=>Array.from({length:count},(_,i)=>({...room,id:'VR'+i,roomName:'Phòng '+(i+1),x:5+i*10,y:5,subItems:room.subItems!.map(sub=>({...sub,id:sub.id+'-'+i,assignedTeam:'Đội thi công tên dài kiểm tra phần khối lượng và đơn vị',...(sub.id==='FIXTURE-S2'?{workVolume:0,volumeUnit:'cái'}:{})}))})),[count]);
 const manualTest=params.get('manual-order')==='1';
 const testStorageKey='fixture-room-manual-order-cloud-snapshot';
 const [manualRooms,setManualRooms]=React.useState<RoomProgressItem[]>(()=>{
  if(!manualTest)return initialRooms;
  try{return JSON.parse(localStorage.getItem(testStorageKey)||'null')||initialRooms;}catch{return initialRooms;}
 });
 const rooms=manualTest?manualRooms:initialRooms;
 const reorderRooms=(requested:RoomProgressItem[])=>{
  if(!manualTest||role!=='ADMIN')return forbidden();
  setManualRooms(prev=>{
   const reordered=mergeOperationalFloorRoomOrder(prev,requested);
   // Simulate a detached, document-ID-ordered Cloud snapshot, not a preserved array.
   const snapshot=JSON.parse(JSON.stringify(reordered)) as RoomProgressItem[];
   snapshot.sort((a,b)=>a.id.localeCompare(b.id));
   localStorage.setItem(testStorageKey,JSON.stringify(snapshot));
   return snapshot;
  });
 };
 const manualDefectTest=params.get('defect-manual-order')==='1';
 const defectKey='fixture-defect-manual-order-cloud-snapshot';
 const initialDefects=React.useMemo<DefectItem[]>(()=>Array.from({length:count},(_,i)=>({id:'VD'+i,floorId:plan.id,floorName:plan.floorName,roomId:rooms[i].id,x:5+i*10,y:5,category:'Khác',description:'Lỗi thử '+(i+1),severity:'Thấp',assignedTo:'Đội kiểm thử',createdAt:i%2===0?'2026-12-16':'2026-08-15',status:manualDefectTest&&i===2?'Đang sửa':'Mới phát hiện'})),[count,rooms,manualDefectTest]);
 const [manualDefects,setManualDefects]=React.useState<DefectItem[]>(()=>{
   if(!manualDefectTest)return initialDefects;
   try{return JSON.parse(localStorage.getItem(defectKey)||'null')||initialDefects;}catch{return initialDefects;}
 });
 const defects=manualDefectTest?manualDefects:initialDefects;
 const reorderDefects=(request:DefectOrderRequest)=>{
   if(!manualDefectTest||role!=='ADMIN'||request.projectId!=='fixture-room-defect-view-no-cloud')return forbidden();
   setManualDefects(previous=>{
     const next=applyDefectManualOrder(previous,request);
     if(next===previous)throw Error('Defect fixture rejected a valid reorder');
     const snapshot=JSON.parse(JSON.stringify(next)) as DefectItem[];
     snapshot.sort((a,b)=>a.id.localeCompare(b.id));
     localStorage.setItem(defectKey,JSON.stringify(snapshot));
     return snapshot;
   });
 };
 const secondPlan=React.useMemo<FloorPlan>(()=>({...plan,id:'F2',floorName:'Tầng ít bản ghi'}),[]);
 const secondRooms=React.useMemo<RoomProgressItem[]>(()=>[{...room,id:'VR-B',floorId:'F2',floorName:secondPlan.floorName,roomName:'Phòng B',subItems:[]}],[secondPlan]);
 const secondDefects=React.useMemo<DefectItem[]>(()=>[{...defects[0],id:'VD-B',floorId:'F2',floorName:secondPlan.floorName,roomId:'VR-B'}],[defects,secondPlan]);
 const multi=params.get('multi')==='1';
 React.useEffect(()=>{document.body.dataset.fixtureRoomDefect=JSON.stringify({rooms,defects});},[rooms,defects]);
 return <FloorPlanDefectTab projectId="fixture-room-defect-view-no-cloud" isActive roleResolved userRole={role} floorPlans={multi?[plan,secondPlan]:floors} structureConfig={DEFAULT_STRUCTURE_CONFIG} roomProgressList={multi?[...rooms,...secondRooms]:rooms} defects={multi?[...defects,...secondDefects]:defects} workVolumes={catalog}
 onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onUpdateDefect={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden} onBatchSaveRooms={forbidden} onReorderRoomProgressList={manualTest?reorderRooms:forbidden} onReorderDefects={manualDefectTest?reorderDefects:undefined}/>;
}
function VolumeSttFixture(){
 const grouped=params.get('grouped')==='1';
 const config:ProjectStructureConfig={enabled:grouped,label:'Khu/Khối',defaultGroupId:'G0',groups:[{id:'G0',name:'Khối A',order:0},{id:'G1',name:'Khối B',order:1}]};
 const testFloors:FloorPlan[]=[{...plan,id:'F1',floorName:'Tầng 1',structureGroupId:'G0'},{...plan,id:'F2',floorName:'Tầng 2',structureGroupId:'G1'}];
 const testWork:WorkVolume={...work,floorId:'F1',floorIds:['F1','F2']};
 const testRooms:RoomProgressItem[]=[
 {...room,id:'R-A',roomName:'Phòng A',floorId:'F1',floorName:'Tầng 1',workVolume:25,categoryVolumes:{[work.title]:25},subItems:[]},
 {...room,id:'R-B',roomName:'Phòng B',floorId:'F2',floorName:'Tầng 2',workVolume:40,categoryVolumes:{[work.title]:40},subItems:[]}
 ];
 return <WorkVolumeTab isActive quickEditEnabled={false} currentProjectId="fixture-volume-stt" userRole="VIEWER" structureConfig={config} workVolumes={[testWork]} floorPlans={testFloors} roomProgressList={testRooms} onAddWorkVolume={forbidden} onUpdateActualVolume={forbidden} onDeleteWorkVolume={forbidden}/>;
}
function VolumeViewFixture(){
 const role=params.get('role')==='ADMIN'?'ADMIN':params.get('role')==='EDITOR'?'EDITOR':'VIEWER';
 const initial=React.useMemo<WorkVolume[]>(()=>Array.from({length:6},(_,i)=>({...work,id:'V'+i,workCategoryId:'V'+i,title:'Hạng mục '+(i+1),category:i===5?'Vách':'Trần',order:i+1,planned:i===2?0:100,actual:i===0?40:i===1?120:0,unitPrice:123456,dueDate:'2026-12-16',subItems:['Khung','Tấm']})),[]);
 const [volumes,setVolumes]=React.useState(initial);
 React.useEffect(()=>{document.body.dataset.fixtureVolumeData=JSON.stringify(volumes);},[volumes]);
 return <WorkVolumeTab isActive quickEditEnabled={false} currentProjectId="fixture-volume-view" userRole={role} structureConfig={DEFAULT_STRUCTURE_CONFIG} workVolumes={volumes} floorPlans={floors} roomProgressList={[]} onAddWorkVolume={forbidden} onUpdateActualVolume={forbidden} onDeleteWorkVolume={forbidden} onReorderWorkVolumes={role==='ADMIN'?(ids)=>{
   document.body.dataset.fixtureVolumeReorder=JSON.stringify(ids);
   // The fixture only allows the original visible-subset reorder callback;
   // simulate persistence without touching any data backend.
   const changed=new Set(ids),ordered=volumes.filter(v=>changed.has(v.id)).sort((a,b)=>(a.order||0)-(b.order||0));
   const ranks=new Map(ids.map((id,i)=>[id,ordered[i].order]));
   setVolumes(old=>old.map(v=>ranks.has(v.id)?{...v,order:ranks.get(v.id)}:v));
 }:undefined}/>;
}
createRoot(document.getElementById('root')!).render(params.get('mode')==='volume-view'?<VolumeViewFixture/>:params.get('mode')==='room-defect-view'?<RoomDefectViewFixture/>:params.get('mode')==='volume-stt'?<VolumeSttFixture/>:params.get('mode')==='structure-view'?<StructureViewFixture/>:params.get('mode')==='quick-structure'?<QuickStructureFixture/>:params.get('mode')==='deleted-grid'?<DeletedQuickGridFixture/>:params.get('mode')==='large-grid'?<LargeQuickGridFixture/>:params.get('mode')==='editor-resize'?<EditorResizeFixture/>:params.get('mode')==='completed-category'?<CompletedCategoryFixture/>:params.get('mode')==='editor-category'?<EditorCategoryFixture/>:params.get('mode')==='category'?<CategoryFixture/>:params.get('mode')==='layers'?<LayerFixture/>:params.get('mode')==='formula'?<FormulaFixture/>:['grid','detach'].includes(params.get('mode')||'')?<GridFixture/>:<RoomHighlightModal isOpen onClose={()=>{}} roomItem={room} floorId={room.floorId} floorName={room.floorName} workVolumes={[work]} onSaveRoom={forbidden} onDeleteRoom={forbidden}/>);
