import "../styles/childCatalogCompact.css";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { readProjectChildCatalog, readProjectChildCatalogRates, writeProjectChildCatalog, writeProjectChildCatalogRate,writeProjectChildCatalogQuickBatch } from '../lib/projectChildCatalogStore';
import {readProjectChildProgressWeights,MAX_PROGRESS_STAGES} from '../lib/projectChildProgressWeightStore';
import {buildWeightConfig,isValidWeightConfig,parseProgressPercentage,type ParentProgressWeightConfig} from '../utils/projectChildProgressWeights';
import { catalogCurrentUnit, currentChildCatalogRate, type ProjectChildCatalogItem, type ProjectChildCatalogRate } from '../utils/projectChildCatalog';
import type { FloorPlan, RoomProgressItem, WorkVolume, TeamInfo } from '../types';
import { getCurrentRealFirebaseUser } from '../lib/firebase';
import { getNumberFormatPreset, formatDecimal } from '../utils/numberUtils';
import {parseChildRateInput,rateInput,rateExpressionFields,sameRateValue} from '../utils/childRateExpression';
import {ExpressionDisplayInput} from './ExpressionDisplayInput';
import { readProjectTeamRates } from '../lib/projectTeamRateStore';
import { resolveTeamRateItems, teamRateKey, type EligibleTeamRateItem, type TeamRateVersion } from '../utils/projectTeamRates';
import { Banknote, Edit2, Eye, Layers3 } from 'lucide-react';
import { normalizeUnit, unitKey } from '../utils/unitUtils';
import { getCurrentProjectChildInventory, prepareCurrentProjectChildSources, type CurrentProjectChildRow } from '../utils/projectChildCatalogInventory';
import { buildProjectChildQuantityProgress } from '../utils/projectChildQuantityProgress';
import type {ProjectStructureConfig} from '../utils/structureGroupUtils';
import { ProjectChildProgressDetail, type ChildDetailView } from './ProjectChildProgressDetail';
import { SettingsFeatureSheet } from './SettingsFeatureSheet';
import { rateControlClass, rateEditIconClass } from './projectRateControlClasses';
import { WorkVolumeFormActionButton, workVolumeInlineActionClass } from './WorkVolumeFormActionButton';
type PendingWeightDraft={scope:string;revision:number;catalogKey:string;values:Record<string,string>};
let pendingWeightSession:PendingWeightDraft|undefined;
export function ProjectChildCatalogPanel({ projectId,parentId,title,canEdit,rooms,workVolumes,floorPlans,teams=[],structureConfig,onRatesChanged,onOpenLegacyRates,onClose,returnFocusRef,onOpenRoom,restoreDetail }:{
  projectId:string;parentId:string;title:string;canEdit:boolean;rooms:RoomProgressItem[];workVolumes:WorkVolume[];floorPlans:FloorPlan[];teams?:TeamInfo[];structureConfig?:ProjectStructureConfig;onRatesChanged?:()=>void;onOpenLegacyRates?:()=>void;onClose:()=>void;returnFocusRef?:React.RefObject<HTMLElement|null>;onOpenRoom?:(key:string,roomId:string,floorId:string,view:ChildDetailView)=>void;restoreDetail?:{key:string;view:ChildDetailView};
}){
 const uid=getCurrentRealFirebaseUser()?.uid||'';
 const scope=JSON.stringify([projectId,parentId,uid,canEdit]);
 const scopeRef=useRef(scope);scopeRef.current=scope;
 const saving=useRef(false);
 const [rows,setRows]=useState<ProjectChildCatalogItem[]>([]);
 const [rates,setRates]=useState<ProjectChildCatalogRate[]>([]);
 const [legacyRates,setLegacyRates]=useState<TeamRateVersion[]>([]);
 const [draft,setDraft]=useState<{name:string;unit:string;amount:string}>();
 const [editing,setEditing]=useState<ProjectChildCatalogItem>();
 const [legacyEdit,setLegacyEdit]=useState<{item:EligibleTeamRateItem;previous?:TeamRateVersion; row:CurrentProjectChildRow}>();
 const [registration,setRegistration]=useState<CurrentProjectChildRow>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [generation,reload]=useState(0);
 const [loadedScope,setLoadedScope]=useState<string>();
 const [loadedGeneration,setLoadedGeneration]=useState(-1);
 const ready=loadedScope===scope&&loadedGeneration===generation;
 const [weightConfig,setWeightConfig]=useState<ParentProgressWeightConfig>();
 const [weightReady,setWeightReady]=useState(false);
 const [weightLoading,setWeightLoading]=useState(true);
 const [weightInitialized,setWeightInitialized]=useState(false);
 const [pendingWeights,setPendingWeights]=useState<Record<string,string>>({});
 const [rowWeight,setRowWeight]=useState<string>('');
 const [weightInputInitial,setWeightInputInitial]=useState<string>('');
 const weights=weightConfig&&isValidWeightConfig(weightConfig,parentId,rows)?Object.fromEntries(Object.entries(weightConfig.basisPoints).map(([id,bp])=>[id,bp/100])):null;
 const weightText=(n:number)=>n.toLocaleString(getNumberFormatPreset()==='dot_comma'?'vi-VN':'en-US',{maximumFractionDigits:2,useGrouping:false});
 const catalogKey=JSON.stringify(rows.filter(r=>!r.archived).map(r=>r.id).sort());
 const weightPending=Object.keys(pendingWeights).length>0;
 const weightAvailable=weightReady&&rows.filter(r=>!r.archived).length<=MAX_PROGRESS_STAGES;
 const weightForm=Boolean(editing||legacyEdit||registration);
 const legacyWeightEnabled=Boolean(registration||legacyEdit);
 const newWeightInput=legacyWeightEnabled&&weightAvailable&&rowWeight.trim()!=='';

 const effectiveInput=(id:string)=>weights?.[id]!==undefined?weightText(weights[id]):'';
 const draftFor=(overrides:Record<string,string>)=>Object.fromEntries(rows.filter(r=>!r.archived).map(r=>[r.id,overrides[r.id]??effectiveInput(r.id)]));
 const normalizeWeightValue=(value:string)=>{const bp=parseProgressPercentage(value);return bp===null?value.trim():String(bp/100);};
 const rowWeightChanged=!!editing&&weightAvailable&&normalizeWeightValue(rowWeight)!==normalizeWeightValue(weightInputInitial);
 const currentPending:Record<string,string>={...pendingWeights};
 if(rowWeightChanged&&editing){
   if(normalizeWeightValue(rowWeight)===normalizeWeightValue(effectiveInput(editing.id)))delete currentPending[editing.id];
   else currentPending[editing.id]=rowWeight;
 }
 const hasCurrentPending=Object.keys(currentPending).length>0;
 const stagedDraft=draftFor(pendingWeights);
 const currentDraft=draftFor(currentPending);
 const totalFor=(draft:Record<string,string>)=>Object.keys(draft).reduce((n,id)=>n+(parseProgressPercentage(draft[id])||0),0)/100;
 const weightTotal=totalFor(currentDraft),stagedTotal=totalFor(stagedDraft);
 const nextWeights=hasCurrentPending?buildWeightConfig(parentId,currentDraft,rows,weightConfig?.revision??0):null;
 const validWeights=!!nextWeights&&Object.keys(nextWeights.basisPoints).length<=MAX_PROGRESS_STAGES;
 const persistPending=(values:Record<string,string>,revision=weightConfig?.revision??0)=>{
   setPendingWeights(values);
   pendingWeightSession=Object.keys(values).length?{scope,revision,catalogKey,values:{...values}}:undefined;
 };
 const discardPending=()=>{persistPending({});setError('');};

 useEffect(()=>{
  let current=true;setBusy(true);setLoadedScope(undefined);setError('');setRows([]);setRates([]);setLegacyRates([]);setWeightReady(false);setWeightLoading(true);setWeightConfig(undefined);setRowWeight('');setWeightInputInitial('');
  if(pendingWeightSession?.scope!==scope){pendingWeightSession=undefined;setPendingWeights({});}
  Promise.all([readProjectChildCatalog(projectId,uid,parentId),canEdit?readProjectChildCatalogRates(projectId,uid,parentId):Promise.resolve([]),canEdit?readProjectTeamRates(projectId,uid):Promise.resolve([])])
    .then(([metadata,prices,legacy])=>{if(current){setRows(metadata);setRates(prices);setLegacyRates(legacy.filter(row=>row.categoryId===parentId));setLoadedScope(scope);setLoadedGeneration(generation);}})
    .catch(e=>{if(current)setError(e instanceof Error?e.message:'Không tải được danh mục.');})
    .finally(()=>{if(current)setBusy(false);});
  void readProjectChildProgressWeights(projectId,uid,parentId).then(config=>{if(current){setWeightConfig(config);setWeightReady(true);}}).catch(()=>{if(current)setWeightReady(false);}).finally(()=>{if(current)setWeightLoading(false);});
  return()=>{current=false;};
 },[projectId,uid,parentId,canEdit,generation]);
 useEffect(()=>{
   if(!ready||!weightReady)return;
   if(pendingWeightSession?.scope===scope&&pendingWeightSession.revision===(weightConfig?.revision??0)&&pendingWeightSession.catalogKey===catalogKey)setPendingWeights({...pendingWeightSession.values});
   else if(pendingWeightSession?.scope===scope){pendingWeightSession=undefined;setPendingWeights({});setError('Danh mục hoặc tỷ trọng đã thay đổi. Bản nháp không còn phù hợp; hãy nhập lại.');}
 },[ready,weightReady,scope,catalogKey,weightConfig?.revision,generation]);

 const sources=useMemo(()=>prepareCurrentProjectChildSources(rooms,workVolumes,floorPlans),[rooms,workVolumes,floorPlans]);
 const inventory=useMemo(()=>getCurrentProjectChildInventory(parentId,rows,rooms,workVolumes,floorPlans,sources),[parentId,rows,rooms,workVolumes,floorPlans,sources]);
 const unresolvedCatalog=inventory.rows.some(r=>!r.catalog);
 const groupLimit=inventory.rows.length<=MAX_PROGRESS_STAGES;
 const canWeightInput=weightAvailable&&groupLimit&&Boolean(editing||legacyWeightEnabled);
 const canApplyWeights=ready&&weightReady&&groupLimit&&validWeights&&!unresolvedCatalog;
 const quantities=useMemo(()=>buildProjectChildQuantityProgress(parentId,inventory.rows,rows,sources,floorPlans,teams,structureConfig),[parentId,inventory.rows,rows,sources,floorPlans,teams,structureConfig]);
 const [expanded,setExpanded]=useState<{scope:string;key:string}>(()=>restoreDetail?{scope,key:restoreDetail.key}:undefined);
 const restoreRef=useRef(restoreDetail);
 const closeDetail=()=>{restoreRef.current=undefined;setExpanded(undefined);};
 const qtyText=(n:number)=>formatDecimal(n);

 const legacy=useMemo(()=>resolveTeamRateItems(legacyRates,inventory.rateItems),[legacyRates,inventory.rateItems]);
 const resetDraft=()=>{setDraft(undefined);setEditing(undefined);setLegacyEdit(undefined);setRegistration(undefined);setRowWeight('');setWeightInputInitial('');setWeightInitialized(false);};
 const begin=(row?:ProjectChildCatalogItem)=>{
  resetDraft();setEditing(row);setError('');
  const price=row?currentChildCatalogRate(row,rates):undefined;
  const current=row?inventory.rows.find(x=>x.catalog?.id===row.id):undefined;
  const match=current?.billingKey?legacy.rows.get(current.billingKey):undefined;
  const fallback=!match?.shared&&!match?.conflict?match?.rate:undefined;
  const amount=rateInput(price??fallback);
  setDraft({name:row?.name||'',unit:row?catalogCurrentUnit(row):'',amount});
  if(row&&weightReady){const initial=pendingWeights[row.id]??effectiveInput(row.id);setRowWeight(initial);setWeightInputInitial(initial);setWeightInitialized(true);}
 };
 // A pencil can be opened as soon as catalog data is ready, before the independent
 // weights request resolves. Do not overwrite user input after its initial hydration.
 useEffect(()=>{
  if(!editing||!weightAvailable||weightInitialized||!ready)return;
  const held=pendingWeightSession?.scope===scope&&pendingWeightSession.revision===(weightConfig?.revision??0)&&pendingWeightSession.catalogKey===catalogKey?pendingWeightSession.values:undefined;
  const initial=held?.[editing.id]??effectiveInput(editing.id);setRowWeight(initial);setWeightInputInitial(initial);setWeightInitialized(true);
 },[editing,weightAvailable,weightInitialized,ready,scope,catalogKey,weightConfig?.revision]);
 const keepRegisteredWeightDraft=(item:ProjectChildCatalogItem)=>{
  if((!newWeightInput&&!weightPending)||scopeRef.current!==scope)return;
  // Carry forward only explicit current IDs and values after registration.
  // This does not write progress weights or attach historical room stages.
  const values={...Object.fromEntries(Object.entries(weights??{}).map(([id,w])=>[id,weightText(w)])),...pendingWeights,...(newWeightInput?{[item.id]:rowWeight}:{})};
  const nextKey=JSON.stringify([...rows.filter(r=>!r.archived).map(r=>r.id),item.id].sort());
  pendingWeightSession={scope,revision:weightConfig?.revision??0,catalogKey:nextKey,values};
  setPendingWeights(values);
 };
 const beginRegistration=(row:CurrentProjectChildRow)=>{
  resetDraft();setRegistration(row);setError('');
  const match=row.billingKey?legacy.rows.get(row.billingKey):undefined;
  setDraft({name:row.name,unit:row.unit,amount:rateInput(!match?.shared&&!match?.conflict?match?.rate:undefined)});
 };
 const beginLegacy=(row:CurrentProjectChildRow)=>{
  if(!row.legacyItem?.stageRefs.length||!row.billingKey)return;
  const match=legacy.rows.get(row.billingKey);
  if(match?.conflict||match?.shared)return;
  resetDraft();setError('');setLegacyEdit({item:row.legacyItem,previous:match?.rate,row});
  setDraft({name:row.name,unit:row.unit,amount:rateInput(match?.rate)});
 };
 const rateIdentity=(row?:TeamRateVersion)=>row?JSON.stringify([row.id,row.revision,row.amount,row.expression,row.expressionPreset,[...(row.stageRefs??[])].sort()]):'';
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(!draft||!canEdit||!ready||busy||saving.current||scopeRef.current!==scope )return;
  if((rowWeightChanged||newWeightInput)&&rowWeight.trim()!==''&&parseProgressPercentage(rowWeight)===null){setError('Tỷ trọng nhập từ 0,01% đến 100%, tối đa 2 số lẻ.');return;}
  const parsed=parseChildRateInput(draft.amount,getNumberFormatPreset(),rateDraftSource);
  if(!parsed){setError('Nhập số hoặc công thức cho kết quả đơn giá VNĐ nguyên, không âm.');return;}
  const {amount}=parsed;
  const formula=rateExpressionFields(parsed);
  const oldLegacy=legacyEdit?.row??registration;
 if(newWeightInput&&oldLegacy&&!window.confirm('Đăng ký hạng mục cũ để thiết lập tỷ trọng? Giữ nguyên liên kết căn, khối lượng, giá và thanh toán cũ. Chỉ tính tiến độ theo tỷ trọng cho các căn khớp duy nhất tên gốc và ĐVT.'))return;
 if(canApplyWeights&&hasCurrentPending&&inventory.rows.some(r=>r.catalog?.legacyDisplayApproved&&r.unlinked>0)&&!window.confirm('Áp dụng tỷ trọng cho cả căn cũ đã đối chiếu duy nhất tên gốc và ĐVT? Không đổi ID, khối lượng, đơn giá hay lịch sử thanh toán. Các liên kết mơ hồ hoặc sai vẫn dùng cách tính cũ.'))return;
  const renamedLegacy=!!oldLegacy&&draft.name.trim()!==oldLegacy.name;
  const currentRow=editing?inventory.rows.find(x=>x.catalog?.id===editing.id):undefined;
  const correctedUnit=normalizeUnit(draft.unit.trim());
  if(!correctedUnit||correctedUnit.length>50){setError('ĐVT từ 1 đến 50 ký tự.');return;}
  const originalCurrentUnit=editing?catalogCurrentUnit(editing):oldLegacy?.unit;
  const unitChanged=!!originalCurrentUnit&&unitKey(correctedUnit)!==unitKey(originalCurrentUnit);
  if(unitChanged&&!window.confirm(`Đổi ĐVT ${originalCurrentUnit} → ${correctedUnit} cho ${(currentRow??oldLegacy)?.roomRefs.size??0} căn? Giữ nguyên số khối lượng, ID, giá và kỳ thanh toán cũ. Không quy đổi. Tiếp tục?`))return;
  const approveExistingAlias=!!editing&&(draft.name.trim()!==editing.name||unitChanged)&&Boolean(currentRow?.unlinked);
  if(approveExistingAlias&&!unitChanged&&!window.confirm(`Đổi tên hiển thị cho ${currentRow!.roomRefs.size} căn (${currentRow!.unlinkedRoomRefs.size} căn chưa liên kết ID)? Không đổi khối lượng và khóa thanh toán cũ.`))return;
  if(renamedLegacy&&!window.confirm(`Đổi tên hiển thị hạng mục con cho ${oldLegacy!.roomRefs.size} căn đang dùng tên và ĐVT này? Không đổi khối lượng và khóa thanh toán cũ.`))return;
  if((legacyEdit?.previous?.amount!=null||registration&&legacyAmount!=null)&&amount===null&&!window.confirm('Ngừng áp giá hiện hành? Không đổi các kỳ thanh toán đã lưu.'))return;
  saving.current=true;setBusy(true);setError('');
  if(legacyEdit){
   try{
    const item=inventory.rateItems.find(row=>row.key===legacyEdit.item.key);
    if(!item||JSON.stringify([...item.stageRefs].sort())!==JSON.stringify([...legacyEdit.item.stageRefs].sort()))
     throw Error('Danh sách hạng mục đã thay đổi. Mở lại để đối chiếu.');
    const latest=await readProjectTeamRates(projectId,uid);
    const next=resolveTeamRateItems(latest,inventory.rateItems);
    const match=next.rows.get(item.key);
    if(scopeRef.current!==scope||match?.shared||match?.conflict||rateIdentity(match?.rate)!==rateIdentity(legacyEdit.previous)
       ||next.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===item.key)))
     throw Error('Đơn giá đã thay đổi hoặc chưa xác định duy nhất. Kiểm tra lại trước khi lưu.');
    {
     const latestCatalog=await readProjectChildCatalog(projectId,uid,parentId);
     const freshInventory=getCurrentProjectChildInventory(parentId,latestCatalog,rooms,workVolumes,floorPlans);
     const source=freshInventory.rows.find(r=>r.key===legacyEdit.row.key&&!r.catalog&&!r.issue);
     if(scopeRef.current!==scope||JSON.stringify(latestCatalog.filter(r=>!r.archived).map(r=>r.id).sort())!==catalogKey||!source||source.roomRefs.size!==legacyEdit.row.roomRefs.size||source.stageRefs.size!==legacyEdit.row.stageRefs.size)throw Error('Danh sách căn đã đổi. Mở lại và xác nhận.');
     const next:ProjectChildCatalogItem={id:crypto.randomUUID(),parentId,name:draft.name.trim(),originName:source.name,unit:source.unit,archived:false,revision:1,legacyDisplayApproved:true,...(unitChanged?{displayUnit:correctedUnit}:{})};
     if(freshInventory.rows.some(r=>r.key!==source.key&&r.name.trim().normalize('NFC').toLocaleLowerCase('vi-VN')===next.name.normalize('NFC').toLocaleLowerCase('vi-VN')&&[r.unit,r.displayUnit].some(u=>unitKey(u||'')===unitKey(correctedUnit))))throw Error('Tên và ĐVT đã có. Không tự ghép hai mục.');
     await writeProjectChildCatalog(projectId,uid,next);
     // Copy the unique current legacy rate into the new catalog, keeping the
     // original historical record unchanged. Do not create absent/null rates.
     try{
       if(amount!==null||match?.rate?.amount!=null)await writeProjectChildCatalogRate(projectId,uid,next,amount,0,formula);
     }catch(e){onRatesChanged?.();reload(x=>x+1);resetDraft();throw Error('Đã lưu danh mục, đơn giá chưa lưu. Mở lại và kiểm tra: '+(e instanceof Error?e.message:String(e)));}
     keepRegisteredWeightDraft(next);
    }
    onRatesChanged?.();resetDraft();reload(x=>x+1);
   }catch(e){setError(e instanceof Error?e.message:'Không lưu được đơn giá.');}
   finally{saving.current=false;setBusy(false);}
   return;
  }
  if(registration&&!inventory.rows.some(x=>x.key===registration.key&&!x.catalog&&!x.issue)){
   saving.current=false;setBusy(false);setError('Mục đã thay đổi hoặc đã có danh mục. Mở lại và đối chiếu.');return;
  }
  const row:ProjectChildCatalogItem={id:editing?.id||crypto.randomUUID(),parentId,name:draft.name.trim(),originName:editing?.originName||registration?.name||draft.name.trim(),
   unit:editing?.unit||registration?.unit||normalizeUnit(draft.unit.trim()),archived:false,revision:(editing?.revision||0)+1,
   ...((editing?.legacyDisplayApproved||renamedLegacy||unitChanged||approveExistingAlias||registration)?{legacyDisplayApproved:true}:{}),...(unitChanged?{displayUnit:correctedUnit}:editing?.displayUnit?{displayUnit:editing.displayUnit}:{})};
  let metadataSaved=false;
  try{
   const changed=!editing||editing.name!==row.name||unitChanged;
   if(changed){
    if(registration&&registration.billingKey){
      const latestRates=await readProjectTeamRates(projectId,uid);
      const freshRates=resolveTeamRateItems(latestRates,inventory.rateItems);
      const match=freshRates.rows.get(registration.billingKey);
      if(match?.conflict||match?.shared||rateIdentity(match?.rate)!==rateIdentity(legacyMatch?.rate)
        ||freshRates.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===registration.billingKey)))
       throw Error('Đơn giá đã thay đổi hoặc chưa xác định duy nhất. Kiểm tra lại trước khi lưu.');
    }
    const fresh=await readProjectChildCatalog(projectId,uid,parentId);
    const now=getCurrentProjectChildInventory(parentId,fresh,rooms,workVolumes,floorPlans);
    if(registration&&JSON.stringify(fresh.filter(r=>!r.archived).map(r=>r.id).sort())!==catalogKey)throw Error('Danh mục đã thay đổi; mở lại để xác minh.');
    if(now.rows.some(x=>(!editing||x.catalog?.id!==editing.id)&&x.key!==registration?.key&&x.name.trim().normalize('NFC').toLocaleLowerCase('vi-VN')===row.name.normalize('NFC').toLocaleLowerCase('vi-VN')&&[x.unit,x.displayUnit].some(u=>unitKey(u||'')===unitKey(catalogCurrentUnit(row)))))throw Error('Tên và ĐVT đã có. Không tự ghép hai mục.');
   }
   if(scopeRef.current!==scope)throw Error('Dự án hoặc phiên đăng nhập đã đổi.');
   const old=rates.find(x=>x.childId===row.id);
   const initialValue=old??(!legacyMatch?.shared&&!legacyMatch?.conflict?legacyMatch?.rate:undefined);
   const priceChanged=editing?!sameRateValue(parsed,initialValue):registration?(amount!==null||legacyAmount!=null):!sameRateValue(parsed,old)||(!old&&amount===null&&legacyAmount!=null);
   if(editing){
    if(changed||priceChanged||canApplyWeights&&hasCurrentPending)await writeProjectChildCatalogQuickBatch(projectId,uid,[{expected:editing,...(changed?{next:row}:{}),...(priceChanged?{rate:{amount,expectedRevision:old?.revision||0,...formula}}:{})}],canApplyWeights&&hasCurrentPending&&nextWeights?{next:nextWeights,expectedRevision:weightConfig?.revision??0}:undefined);
    if((rowWeightChanged||canApplyWeights&&hasCurrentPending)&&scopeRef.current===scope){
      if(canApplyWeights&&nextWeights){persistPending({},nextWeights.revision);setWeightConfig(nextWeights);}
      else persistPending(currentPending);
    }
   }else{
    if(changed){await writeProjectChildCatalog(projectId,uid,row,editing);metadataSaved=true;}
    if(priceChanged)await writeProjectChildCatalogRate(projectId,uid,row,amount,old?.revision||0,formula);
    if(registration)keepRegisteredWeightDraft(row);
   }
   if(changed||priceChanged||canApplyWeights&&hasCurrentPending)onRatesChanged?.();
   resetDraft();reload(x=>x+1);
  }catch(e){
   if(metadataSaved){setEditing(row);setRows(old=>[...old.filter(x=>x.id!==row.id),row]);}
   setError((metadataSaved?'Đã lưu tên/ĐVT, nhưng chưa lưu giá. ':'')+(e instanceof Error?e.message:'Không lưu được.'));
  }finally{saving.current=false;setBusy(false);}
 };
 const billingKey=draft?teamRateKey(parentId,editing?.originName||registration?.name||legacyEdit?.row.name||draft.name,editing?.unit||registration?.unit||legacyEdit?.row.unit||draft.unit):undefined;
 const legacyMatch=billingKey?legacy.rows.get(billingKey):undefined;
 const legacyAmount=!legacyMatch?.shared&&!legacyMatch?.conflict?legacyMatch?.rate?.amount:undefined;
 const currentRate=editing?currentChildCatalogRate(editing,rates):undefined;
 const currentAmount=currentRate?.amount;
 const rateDraftSource=legacyEdit?.previous??currentRate??(!legacyMatch?.shared&&!legacyMatch?.conflict?legacyMatch?.rate:undefined);
 const fieldClass=rateControlClass+' mt-[4px] block font-medium disabled:bg-slate-50 disabled:text-slate-500';
 const selected=ready&&expanded?.scope===scope?inventory.rows.find(row=>row.key===expanded.key):undefined;
 if(selected){
  const row=selected;
     const match=row.billingKey?legacy.rows.get(row.billingKey):undefined;
     const unresolved=row.billingKey&&legacy.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===row.billingKey));
     const legacyBlocked=Boolean(match?.conflict||match?.shared||unresolved);
     const rate=row.catalog?currentChildCatalogRate(row.catalog,rates):undefined;
     const legacyAmount=!legacyBlocked?match?.rate?.amount:undefined;
     const effective=rate?rate.amount:legacyAmount;
  const progress=quantities.get(row.key)!;
     const showQty=(n:number)=>progress.excluded>0&&!progress.lines.length?'—':qtyText(n);
     const showMoney=canEdit&&ready&&typeof effective==='number'&&Number.isFinite(effective)&&effective>=0&&!row.issue&&!progress.excluded&&!legacyBlocked&&!(row.unlinked>0&&rate&&legacyAmount!==undefined&&legacyAmount!==rate.amount);
  return <SettingsFeatureSheet open sheetKey="project-child-catalog" icon={Layers3} title={'Chi tiết khối lượng · '+row.name} description={title+' · '+(row.displayUnit||row.unit)}
   headerBackLabel="Danh mục hạng mục con" onHeaderBack={closeDetail} onClose={closeDetail}
   manageBrowserHistory={false} preserveBackgroundScroll restoreReturnFocusOnClose={false} returnFocusRef={returnFocusRef} bodyClassName="space-y-2 text-xs">
    <p className="text-slate-600">KL giao: <b>{showQty(progress.assigned)}</b> · Hoàn thành: <b>{showQty(progress.completed)}</b> · Đạt NT: <b>{showQty(progress.accepted)}</b> {row.displayUnit||row.unit}</p>
    <div key={scope+row.key}><ProjectChildProgressDetail progress={progress} unit={row.displayUnit||row.unit} showGroup={progress.lines.some(line=>line.group!=='Toàn công trình')} amount={showMoney?effective!:undefined} initialView={restoreRef.current?.key===row.key?restoreRef.current.view:undefined} onOpenRoom={onOpenRoom?(roomId,floorId,view)=>onOpenRoom(row.key,roomId,floorId,view):undefined}/></div>
  </SettingsFeatureSheet>;
 }
 return <SettingsFeatureSheet open sheetKey="project-child-catalog" icon={Banknote}
   title="Danh mục hạng mục con" description={title}
   bodyClassName="space-y-3 text-[13px] leading-5" manageBrowserHistory={false} preserveBackgroundScroll returnFocusRef={returnFocusRef}
   beforeClose={()=>!busy&&(!draft||window.confirm('Đóng và bỏ phần đang nhập?'))} onClose={onClose}>
   {error&&<p role="alert" className="break-words text-[12px] leading-5 text-rose-700">{error}</p>}
   {busy&&<p role="status">Đang xử lý…</p>}
   <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
     <div className="min-w-0 text-xs text-slate-600">
       <span className="font-semibold text-slate-800">Tổng tỷ trọng: </span>
       <b className={weights?'text-emerald-700':'text-slate-500'}>{weights?'100%':!weightReady?(weightLoading?'Đang tải tỷ trọng…':'Chưa tải được tỷ trọng'):weightConfig?'Cần cập nhật tỷ trọng':'Chưa thiết lập tỷ trọng'}</b>
       {!weights&&<span className="block text-[11px]">Dùng cách tính tiến độ hiện tại</span>}
     </div>
   </div>
   {ready&&weightReady&&weightPending&&<div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 px-3 py-2 text-xs text-rose-700">
      <span><b>Tỷ trọng đang sửa: {weightText(stagedTotal)}%</b> · {stagedTotal<100?'Còn thiếu '+weightText(100-stagedTotal)+'%':stagedTotal>100?'Vượt '+weightText(stagedTotal-100)+'%':unresolvedCatalog?'Cần đăng ký các mục còn lại':'Kiểm tra đủ tỷ trọng các mục'} · Chưa áp dụng</span>
      <button type="button" disabled={busy||!!draft} className={workVolumeInlineActionClass} onClick={discardPending}>Bỏ bản nháp</button>
   </div>}
   <div role="table" aria-label="Hạng mục con hiện hành" className="overflow-hidden rounded-xl border border-slate-200 text-[13px] leading-5">
    <div role="row" className={`hidden gap-2 bg-slate-50 px-3 py-2 font-semibold text-slate-700 lg:grid ${canEdit?'lg:grid-cols-[minmax(0,1.9fr)_minmax(0,.5fr)_minmax(0,.85fr)_minmax(0,1.15fr)_minmax(0,1.55fr)_3.25rem]':'lg:grid-cols-[minmax(0,1.9fr)_minmax(0,.5fr)_minmax(0,.85fr)_minmax(0,1.55fr)]'}`}>
     <span role="columnheader">Tên hạng mục con</span><span role="columnheader">ĐVT</span><span role="columnheader">Tỷ trọng (%)</span>
     {canEdit&&<span role="columnheader">Đơn giá hiện hành</span>}<span role="columnheader">Trạng thái</span>
     {canEdit&&<span role="columnheader">Thao tác</span>}
    </div>
    {inventory.rows.map(row=>{
     const match=row.billingKey?legacy.rows.get(row.billingKey):undefined;
     const unresolved=row.billingKey&&legacy.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===row.billingKey));
     const legacyBlocked=Boolean(match?.conflict||match?.shared||unresolved);
     const rate=row.catalog?currentChildCatalogRate(row.catalog,rates):undefined;
     const legacyAmount=!legacyBlocked?match?.rate?.amount:undefined;
     const effective=rate?rate.amount:legacyAmount;
     const progress=quantities.get(row.key)!;

     const quantityUnknown=progress.excluded>0&&!progress.lines.length;
     const showQty=(n:number)=>quantityUnknown?'—':qtyText(n);
     const editableLegacy=canEdit&&!row.issue&&!legacyBlocked&&Boolean(row.legacyItem?.stageRefs.length);
     const status=row.issue==='missing-unit'?'Chưa rõ ĐVT':row.issue==='ambiguous'?'Tên trùng, cần đối chiếu':row.issue==='stale-link'?'Liên kết cần kiểm tra':row.catalog?(row.unlinked?'Có danh mục · Chưa liên kết hết':'Đã có trong danh mục'):'Từ nghiệm thu căn · Chưa liên kết';
     return <div role="row" key={row.key} data-hnl-current-child={row.catalog?'catalog':'room'} className={`grid items-center gap-x-2 gap-y-1 border-t border-slate-100 px-3 py-2 ${canEdit?'grid-cols-[minmax(0,.65fr)_minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.9fr)_minmax(0,.5fr)_minmax(0,.85fr)_minmax(0,1.15fr)_minmax(0,1.55fr)_3.25rem]':'grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.9fr)_minmax(0,.5fr)_minmax(0,.85fr)_minmax(0,1.55fr)]'}`}>
      <span role="cell" className={`min-w-0 break-words font-semibold text-slate-800 ${canEdit?'col-span-2 lg:col-span-1':''}`}><button type="button" disabled={!ready} aria-haspopup="dialog" data-hnl-child-progress-open={row.key} aria-label={'Xem khối lượng '+row.name} className="inline-flex max-w-full items-center gap-1 text-left font-semibold hover:text-indigo-700 disabled:opacity-60" onClick={()=>setExpanded({scope,key:row.key})}><span className="min-w-0 break-words">{row.name}</span></button></span>
      <span role="cell" className={`min-w-0 break-words text-slate-600 ${canEdit?'row-start-2 lg:row-auto':''}`}>{canEdit&&<span className="lg:hidden block text-[11px]">ĐVT</span>}{row.displayUnit||row.unit||'—'}</span>
      <span role="cell" className="row-start-2 min-w-0 text-slate-700 lg:row-auto">
        <span className="lg:hidden block text-[11px] text-slate-600">Tỷ trọng (%)</span>
        <b className="tabular-nums">{row.catalog&&weights?.[row.catalog.id]!==undefined?weightText(weights[row.catalog.id])+'%':'—'}</b>{row.catalog&&pendingWeights[row.catalog.id]!==undefined&&<small className="block text-[11px] text-amber-700">Nháp: {pendingWeights[row.catalog.id]||'—'}{pendingWeights[row.catalog.id]?'%':''}</small>}
      </span>
      {canEdit&&<span role="cell" className="row-start-2 min-w-0 break-words tabular-nums text-slate-800 lg:row-auto">
        <span className="lg:hidden block text-[11px] text-slate-600">Đơn giá</span>{!ready?(busy?'Đang tải…':'Chưa xác minh'):effective!=null?formatDecimal(effective)+' đ':rate?.amount===null?'Ngừng áp giá':legacyBlocked?'Cần đối chiếu':'Chưa có'}
        {effective!=null&&!rate&&legacyAmount!=null&&<small className="block text-[11px] text-slate-500">Giá đang dùng ở căn</small>}
        {rate?.amount!=null&&legacyAmount!=null&&row.unlinked>0&&legacyAmount!==rate.amount&&<small className="block text-[11px] text-slate-500">Căn chưa nối: {formatDecimal(legacyAmount)} đ</small>}
      </span>}
      <span role="cell" className={`col-span-full min-w-0 break-words text-[12px] lg:col-span-1 ${row.issue?'text-amber-800':'text-slate-600'}`}>{status}{row.roomRefs.size>0?' · '+row.roomRefs.size+' căn':''}</span>
      {canEdit&&<span role="cell" className="col-start-3 row-start-1 flex justify-end lg:col-auto lg:row-auto">
       {(row.catalog||(!row.issue&&!legacyBlocked&&row.billingKey))&&<button type="button" disabled={!ready||busy||Boolean(draft)} data-hnl-child-catalog-edit="true" className={rateEditIconClass} title="Sửa" aria-label={`Sửa ${row.name}`} onClick={()=>row.catalog?begin(row.catalog):editableLegacy?beginLegacy(row):beginRegistration(row)}><Edit2 className="w-3.5 h-3.5" aria-hidden="true" /></button>}
      </span>}
      <div role="cell" className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600" data-hnl-child-progress-summary={row.key}>
       {ready?<><span>KL giao: <b className="tabular-nums text-slate-800">{showQty(progress.assigned)}</b></span><span>Hoàn thành: <button type="button" aria-label={'Xem chi tiết hoàn thành '+row.name} aria-haspopup="dialog" className="tabular-nums font-bold text-emerald-700 underline underline-offset-2" onClick={()=>setExpanded({scope,key:row.key})}>{showQty(progress.completed)}</button></span><span>Đạt NT: <b className="tabular-nums text-slate-800">{showQty(progress.accepted)}</b></span>{progress.assigned>0&&<span>{qtyText(progress.completed/progress.assigned*100)}%</span>}{progress.excluded>0&&<span className="text-amber-700">{progress.excluded} dòng cần đối chiếu</span>}</>:<span>Đang xác minh khối lượng…</span>}
       {ready&&<button type="button" onClick={()=>setExpanded({scope,key:row.key})} className="text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-extrabold text-[11px]"><Eye className="w-3.5 h-3.5"/> Xem chi tiết</button>}
      </div>

     </div>;
    })}
   </div>
   {!busy&&!error&&!draft&&!inventory.rows.length&&<p className="text-[13px] text-slate-600">Chưa có hạng mục con trong các căn hoặc trong danh mục.</p>}
   {canEdit&&!draft&&<div data-hnl-pc-v35-actions="volume-save" className="flex flex-wrap items-center gap-3 text-xs">
    <WorkVolumeFormActionButton type="button" disabled={busy||!ready} className="min-h-[38px] px-4" onClick={()=>begin()}>Thêm hạng mục con</WorkVolumeFormActionButton>
    {onOpenLegacyRates&&<WorkVolumeFormActionButton type="button" tone="secondary" disabled={busy} onClick={onOpenLegacyRates}
      className="px-4">Đơn giá cũ chưa chuyển danh mục</WorkVolumeFormActionButton>}
   </div>}
   {!canEdit&&!busy&&!error&&<p className="text-[12px] leading-5 text-slate-600">Chỉ xem. Cần quyền quản lý đã xác minh của công trình để sửa danh mục và đơn giá.</p>}
   {canEdit&&draft&&<form onSubmit={save} className="grid gap-2">
    <div data-hnl-child-catalog-fields="true" data-hnl-child-weight-form={weightForm?'true':undefined} className="grid min-w-0 gap-2">
    <label data-hnl-child-edit-name="true" className="min-w-0 text-[13px] font-semibold">Tên <input className={fieldClass} value={draft.name} maxLength={200} required onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label className="min-w-0 text-[13px] font-semibold">ĐVT <input className={fieldClass} value={draft.unit} maxLength={50} required onChange={e=>setDraft({...draft,unit:e.target.value})}/></label>
    {weightForm&&<label className="min-w-0 whitespace-nowrap text-[13px] font-semibold">Tỷ trọng (%) <input type="text" inputMode="decimal" placeholder="—" aria-label={'Tỷ trọng '+(editing?.name??legacyEdit?.row.name??registration?.name??'')} className={fieldClass+' text-right tabular-nums'} disabled={!canWeightInput||busy||Boolean(editing&&!weightInitialized)} value={rowWeight} onChange={e=>setRowWeight(e.target.value.replace(/[^0-9.,]/g,''))}/></label>}
    <label data-hnl-child-edit-price="true" className="min-w-0 text-[13px] font-semibold"><span className={weightForm?'hidden lg:inline':''}>Đơn giá hiện hành (đ)</span>{weightForm&&<span className="lg:hidden">Đơn giá (đ)</span>} <ExpressionDisplayInput placeholder="VD: 12000*2" className={fieldClass} value={draft.amount} maxLength={160} resolvedValue={parseChildRateInput(draft.amount,getNumberFormatPreset(),rateDraftSource)?.amount??null} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
    </div>
    {editing&&canWeightInput&&<div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
      <b className={hasCurrentPending&&!canApplyWeights?'text-rose-700':canApplyWeights||weights?'text-emerald-700':'text-slate-600'}>Tổng dự kiến: {weightText(weightTotal)}%</b>
      {hasCurrentPending&&<span className={canApplyWeights?'text-emerald-700':'text-rose-700'}>{weightTotal<100?'Còn thiếu '+weightText(100-weightTotal)+'%':weightTotal>100?'Vượt '+weightText(weightTotal-100)+'%':unresolvedCatalog?'Cần đăng ký các mục chưa có danh mục':!validWeights?'Mỗi mục phải lớn hơn 0%':'Đủ 100%'}</span>}
      <span className="text-[11px] text-slate-600">{hasCurrentPending?(canApplyWeights?'Lưu sẽ áp dụng tỷ trọng.':'Chưa áp dụng; sửa các mục còn lại.') : weights?'Dùng tính tiến độ hạng mục chính.':'Để trống nếu chưa thiết lập.'}</span>
    </div>}
    {weightForm&&(!weightAvailable||!groupLimit)&&<span className="text-xs text-amber-700">{!weightReady?(weightLoading?'Đang tải tỷ trọng…':'Chưa tải được tỷ trọng; mở lại danh mục để thử lại.'):'Chỉ hỗ trợ tối đa '+MAX_PROGRESS_STAGES+' hạng mục con mỗi nhóm.'}</span>}
    {legacyWeightEnabled&&<p className="text-xs text-slate-600">Lưu vào danh mục để dùng cho các căn khác.</p>}
    {newWeightInput&&<p className="text-xs text-amber-700">Lưu tỷ trọng nháp; đăng ký đủ mục rồi mở lại bút và lưu tổng 100%.</p>}
    {editing&&!editing.legacyDisplayApproved&&inventory.rows.some(r=>r.catalog?.id===editing.id&&r.unlinked>0)&&<p className="text-xs text-amber-700">Các căn cũ chưa được xác nhận đối chiếu danh mục vẫn dùng cách tính tiến độ cũ.</p>}
    {!legacyEdit&&(legacyMatch?.conflict||legacyMatch?.shared)&&<p role="status" className="text-xs text-amber-800">Có nhiều giá lịch sử trùng tên/ĐVT. Không tự nhập giá.</p>}
    {!legacyEdit&&legacyAmount!=null&&<div className="text-xs">Giá cũ: {formatDecimal(legacyAmount)} đ
      {currentAmount==null&&<button type="button" disabled={busy} className={workVolumeInlineActionClass+' ml-2 inline-flex disabled:opacity-50'}
        onClick={()=>setDraft({...draft,amount:rateInput(legacyMatch?.rate)})}>Dùng giá cũ</button>}
    </div>}
    <div data-hnl-child-catalog-form-actions="standard" data-hnl-pc-v35-actions="volume-save" className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-white pt-3 text-xs">
      <WorkVolumeFormActionButton type="button" tone="secondary" disabled={busy} onClick={resetDraft}>Hủy</WorkVolumeFormActionButton>
      <WorkVolumeFormActionButton type="submit" disabled={busy||!ready||Boolean((rowWeightChanged||newWeightInput)&&rowWeight.trim()!==''&&parseProgressPercentage(rowWeight)===null)}>Lưu</WorkVolumeFormActionButton>
    </div>
   </form>}
   <p className="text-xs text-slate-600">Đổi ĐVT có xác nhận, giữ nguyên số KL và khóa thanh toán đã lưu.</p>
 </SettingsFeatureSheet>;
}
