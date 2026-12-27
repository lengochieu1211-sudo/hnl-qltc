import "../styles/childCatalogCompact.css";
import React, {useEffect,useMemo,useRef,useState} from 'react';
import type {FloorPlan,RoomProgressItem,WorkVolume} from '../types';
import {QuickEditGridModal,type QuickGridColumn,type QuickGridRow} from './QuickEditGridModal';
import {readChildCatalogBackup,writeProjectChildCatalogQuickBatch,type ChildCatalogQuickEdit} from '../lib/projectChildCatalogStore';
import {getCurrentRealFirebaseUser} from '../lib/firebase';
import {normalizeUnit,unitKey} from '../utils/unitUtils';
import {getNumberFormatPreset} from '../utils/numberUtils';
import {assertSafeExcelImportFile} from '../utils/excelImportUtils';
import {saveWorkbookFile} from '../utils/fileExport';
import {parseChildRateInput,rateInput,rateExpressionFields,type RateValue} from '../utils/childRateExpression';
import {currentChildCatalogRate,type ChildCatalogBackupProject} from '../utils/projectChildCatalog';
import {readProjectTeamRates} from '../lib/projectTeamRateStore';
import {resolveTeamRateItems,teamRateKey,type TeamRateVersion} from '../utils/projectTeamRates';
import {getCurrentProjectChildInventory,prepareCurrentProjectChildSources} from '../utils/projectChildCatalogInventory';
import {quickWeightGroupEditable,quickWeightInput,parseQuickWeightPercentage,planQuickWeightEdit,type QuickWeightEdit} from '../utils/quickChildProgressWeights';

const identity=(rate?:TeamRateVersion)=>rate?JSON.stringify([rate.id,rate.revision,rate.amount,rate.expression,rate.expressionPreset,[...(rate.stageRefs??[])].sort()]):'';
const refs=(values:Set<string>)=>JSON.stringify([...values].sort());
function buildRows(data:ChildCatalogBackupProject,legacyRates:TeamRateVersion[],workVolumes:WorkVolume[],rooms:RoomProgressItem[],floorPlans:FloorPlan[]){
 const lookup=new Map(workVolumes.filter(item=>!item.deletedAt).map(item=>[item.workCategoryId||item.id,item.title]));
 const sources=prepareCurrentProjectChildSources(rooms,workVolumes,floorPlans);
 return [...lookup].flatMap(([parentId,parent])=>{
  const {rows,rateItems}=getCurrentProjectChildInventory(parentId,data.items,rooms,workVolumes,floorPlans,sources);
  const matches=resolveTeamRateItems(legacyRates.filter(rate=>rate.categoryId===parentId),rateItems);
  const weightRows=rows.map(row=>({...row,key:row.catalog?.id??row.key,parentId}));
  const weightWritable=quickWeightGroupEditable(weightRows);
  const config=data.progressWeights?.find(cfg=>cfg.parentId===parentId);
  return rows.map((row,index)=>{
   const match=row.billingKey?matches.rows.get(row.billingKey):undefined;
   const unresolved=row.billingKey&&matches.unmatched.some(r=>r.kind==='current'&&[r.originChildName,r.childName].some(n=>teamRateKey(r.categoryId,n,r.unit)===row.billingKey));
   const blocked=Boolean(row.issue||match?.conflict||match?.shared||unresolved);
   const legacyEditable=!blocked&&Boolean(row.legacyItem?.stageRefs.length);
   const rate=row.catalog?currentChildCatalogRate(row.catalog,data.rates):undefined;
   const effectiveRate=rate??(!blocked?match?.rate:undefined);
   const writable=!!row.catalog&&!row.issue||legacyEditable;
   const source=blocked?'Cần đối chiếu':row.catalog?(row.unlinked?'Danh mục · còn căn chưa liên kết':'Danh mục'):'Từ căn · giữ ID và tên gốc';
   const weight=quickWeightInput(weightRows[index],config,data.items,getNumberFormatPreset()==='dot_comma'?',':'.');
   return {parentId,row,match,rate,blocked,legacyEditable,weightRow:weightRows[index],grid:{__weightWritable:weightWritable,weight,__rowKey:row.catalog?.id??row.key,__catalogWritable:writable,__priceWritable:!!row.catalog&&!row.issue||legacyEditable,parent,name:row.name,unit:row.displayUnit||row.unit||'—',price:rateInput(effectiveRate),__rateSource:effectiveRate,source}};
  });
 });
}
export function ProjectChildRateQuickGrid({projectId,workVolumes,rooms,floorPlans,onClose,onTabChange,onRatesChanged}:{
 projectId:string;workVolumes:WorkVolume[];rooms:RoomProgressItem[];floorPlans:FloorPlan[];onClose:()=>void;onTabChange:(key:string)=>void;onRatesChanged?:()=>void;
}){
 const uid=getCurrentRealFirebaseUser()?.uid||'';
 const [data,setData]=useState<ChildCatalogBackupProject>();
 const [error,setError]=useState('');
 const [legacyRates,setLegacyRates]=useState<TeamRateVersion[]>([]);
 const [version,reload]=useState(0);
 const [excelBusy,setExcelBusy]=useState(false);
 const [excelNotice,setExcelNotice]=useState('');
 const excelInput=useRef<HTMLInputElement>(null);
 const excelGate=useRef(false);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const scope=JSON.stringify([projectId,uid]);
 const liveScope=useRef(scope);liveScope.current=scope;
 const liveInputs=useRef({workVolumes,rooms,floorPlans});liveInputs.current={workVolumes,rooms,floorPlans};
 useEffect(()=>{
  let active=true;setData(undefined);setLegacyRates([]);setError('');
  Promise.all([readChildCatalogBackup(projectId,uid),readProjectTeamRates(projectId,uid)])
    .then(([row,rates])=>{if(active){setData(row);setLegacyRates(rates);}})
    .catch(()=>{if(active)setError('Không xác minh được quyền hoặc danh mục hiện tại.');});
  return()=>{active=false;};
 },[projectId,uid,version]);
 const model=useMemo(()=>data?.projectId===projectId?buildRows(data,legacyRates,workVolumes,rooms,floorPlans):[],[data,projectId,legacyRates,rooms,workVolumes,floorPlans]);
 const rows=useMemo(()=>model.map(x=>x.grid),[model]);
 const columns:QuickGridColumn[]=[
  {key:'parent',wrapReadOnly:true,label:'Hạng mục chính',editable:false,width:200},
  {key:'name',wrapReadOnly:true,label:'Hạng mục con',editable:row=>row.__catalogWritable===true,width:195,required:true,validate:value=>!String(value??'').trim()||String(value??'').trim().length>200?'Tên hạng mục con từ 1 đến 200 ký tự.':null},
  {key:'unit',wrapReadOnly:true,label:'ĐVT',editable:row=>row.__catalogWritable===true,width:90,required:true,validate:value=>!String(value??'').trim()||String(value??'').trim().length>50?'ĐVT từ 1 đến 50 ký tự.':null},
  {key:'price',label:'Đơn giá hiện hành (VNĐ)',editable:row=>row.__priceWritable===true,type:'number',width:155,allowExpression:true,allowBlankExpression:true,
   resolveExpression:(value,row)=>parseChildRateInput(String(value??''),getNumberFormatPreset(),row.__rateSource as RateValue|undefined)?.amount??null},
  {key:'weight',label:'Tỷ trọng (%)',type:'text',inputMode:'decimal',sortable:false,width:105,editable:row=>row.__weightWritable===true,
    validate:value=>String(value??'').trim()&&parseQuickWeightPercentage(String(value))===null?'Tỷ trọng 0,01–100%, tối đa 2 số lẻ.':null},
  {key:'source',wrapReadOnly:true,label:'Nguồn',editable:false,width:205},
 ];
 const save=async(grid:QuickGridRow[],dirty:Set<string>)=>{
  if(!data||data.projectId!==projectId||liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)
    throw Error('Dự án hoặc quyền đã đổi. Mở lại bảng.');
  const changes=grid.filter(row=>dirty.has(row.__rowKey+'::price')||dirty.has(row.__rowKey+'::name')||dirty.has(row.__rowKey+'::unit')||dirty.has(row.__rowKey+'::weight'));
  if(!changes.length)return;
  const [fresh,latestLegacy]=await Promise.all([readChildCatalogBackup(projectId,uid),readProjectTeamRates(projectId,uid)]);
  if(liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đã thay đổi.');
  const inputs=liveInputs.current;
  const latest=buildRows(fresh,latestLegacy,inputs.workVolumes,inputs.rooms,inputs.floorPlans);
  const weightChanges=changes.filter(cell=>dirty.has(cell.__rowKey+'::weight'));
  let weightEdit:QuickWeightEdit|undefined;
  if(weightChanges.length){
    const parentIds=new Set(weightChanges.map(cell=>model.find(x=>x.grid.__rowKey===cell.__rowKey)?.parentId));
    const parentId=[...parentIds][0];
    if(parentIds.size!==1||!parentId||changes.some(cell=>model.find(x=>x.grid.__rowKey===cell.__rowKey)?.parentId!==parentId))
      throw Error('Mỗi lượt sửa tỷ trọng chỉ lưu một hạng mục chính. Giữ bản nháp, hoàn tác các thay đổi ngoài nhóm trước khi lưu.');
    weightEdit=planQuickWeightEdit({parentId,loadedRows:model.map(x=>x.weightRow),freshRows:latest.map(x=>x.weightRow),
      loadedConfig:data.progressWeights?.find(cfg=>cfg.parentId===parentId),freshConfig:fresh.progressWeights?.find(cfg=>cfg.parentId===parentId),
      draft:new Map(grid.map(cell=>[cell.__rowKey,String(cell.weight??'')]))});
    const aliasRows=latest.filter(x=>x.parentId===parentId&&x.row.catalog?.legacyDisplayApproved&&x.row.unlinked>0);
    if(aliasRows.length&&!window.confirm('Áp dụng tỷ trọng cho cả căn cũ đã đối chiếu duy nhất tên gốc và ĐVT? Không đổi ID, khối lượng, đơn giá hay lịch sử thanh toán. Các liên kết mơ hồ vẫn dùng cách tính cũ.'))throw Error('Đã hủy cập nhật tỷ trọng, chưa lưu dữ liệu.');
    if(liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đã thay đổi.');
  }
  const edits:ChildCatalogQuickEdit[]=[];
  const renameSummary:string[]=[];
  for(const cell of changes){
   const old=model.find(x=>x.grid.__rowKey===cell.__rowKey),now=latest.find(x=>x.grid.__rowKey===cell.__rowKey);
   if(!old||!now||old.parentId!==now.parentId||old.row.catalog?.revision!==now.row.catalog?.revision||old.rate?.revision!==now.rate?.revision||identity(old.match?.rate)!==identity(now.match?.rate)||refs(old.row.stageRefs)!==refs(now.row.stageRefs)||old.row.name!==now.row.name||old.row.unit!==now.row.unit)throw Error('Hạng mục hoặc giá đã thay đổi. Chưa lưu dòng nào; mở lại bảng.');
   const rename=dirty.has(cell.__rowKey+'::name')&&String(cell.name??'').trim()!==now.row.name;
   const priceEdit=dirty.has(cell.__rowKey+'::price');
   const correctedUnit=normalizeUnit(String(cell.unit??'').trim());
   const visibleUnit=now.row.displayUnit||now.row.unit;
   const unitChanged=dirty.has(cell.__rowKey+'::unit')&&unitKey(correctedUnit)!==unitKey(visibleUnit);
   if(unitChanged&&(!correctedUnit||correctedUnit.length>50))throw Error('ĐVT không hợp lệ.');
   if((rename||unitChanged)&&!now.grid.__catalogWritable||priceEdit&&!now.grid.__priceWritable)throw Error('Dòng chưa xác minh được liên kết. Không lưu.');
   const name=rename?String(cell.name??'').trim():now.row.name;
   if(!name||name.length>200)throw Error('Tên hạng mục con không hợp lệ.');
   if((rename||unitChanged)&&latest.some(x=>x!==now&&x.parentId===now.parentId&&[x.row.unit,x.row.displayUnit].some(u=>teamRateKey(now.parentId,x.row.name,u||'')===teamRateKey(now.parentId,name,correctedUnit))))throw Error('Tên và ĐVT này đã có trong hạng mục chính. Không tự ghép hai mục.');
   const parsed=parseChildRateInput(String(cell.price??''),getNumberFormatPreset(),now.grid.__rateSource);
   if(priceEdit&&!parsed)throw Error('Công thức đơn giá không hợp lệ.');
   const amount=parsed?.amount??null,formula=parsed?rateExpressionFields(parsed):{};
   const expected=now.row.catalog;
   const edit:ChildCatalogQuickEdit={};
   if(expected){
    edit.expected=expected;
    if(rename||unitChanged)edit.next={...expected,name,revision:expected.revision+1,...((now.row.unlinked>0||unitChanged)?{legacyDisplayApproved:true}:{}),...(unitChanged?{displayUnit:correctedUnit}:{})};
    if(priceEdit)edit.rate={amount,...formula,expectedRevision:now.rate?.revision??0};
   }else{
    if(now.blocked||!now.legacyEditable||!now.row.legacyItem)throw Error('Hạng mục từ căn chưa đủ thông tin liên kết.');
    if(rename||unitChanged)edit.next={id:crypto.randomUUID(),parentId:now.parentId,name,originName:now.row.name,unit:now.row.unit,archived:false,revision:1,legacyDisplayApproved:true,...(unitChanged?{displayUnit:correctedUnit}:{})};
    if(priceEdit)edit.legacyRate={item:now.row.legacyItem,amount,...formula,previous:now.match?.rate};
   }
   if(rename||unitChanged)renameSummary.push(now.row.name+' ('+visibleUnit+') → '+name+' ('+(unitChanged?correctedUnit:visibleUnit)+') · '+now.row.roomRefs.size+' căn');
   if(edit.next||edit.rate||edit.legacyRate)edits.push(edit);
   else if(weightEdit&&dirty.has(cell.__rowKey+'::weight')&&(!expected||!now.grid.__weightWritable))throw Error('Mục chưa liên kết danh mục hợp lệ. Chưa lưu dữ liệu.');
  }
  if(renameSummary.length&&!window.confirm('Đổi tên/ĐVT hiển thị theo danh mục:\n'+renameSummary.join('\n')+'\nGiữ nguyên số khối lượng, ID công việc và kỳ thanh toán đã lưu. Không tự quy đổi. Tiếp tục?'))throw Error('Đã hủy cập nhật tên/ĐVT, chưa lưu thay đổi.');
  if(liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đã thay đổi.');
  if(edits.length||weightEdit){await writeProjectChildCatalogQuickBatch(projectId,uid,edits,weightEdit);onRatesChanged?.();reload(x=>x+1);}
 };
 const excelSnapshot=async()=>{
  if(!data||data.projectId!==projectId||liveScope.current!==scope||!mounted.current)throw Error('Dự án đã thay đổi.');
  const {catalogWorkbookRevision}=await import('../utils/childCatalogQuickExcel');
  return Promise.all(model.map(async item=>({row:item.grid,parentId:item.parentId,revisionToken:await catalogWorkbookRevision([
   item.parentId,item.row.catalog??null,item.rate??null,identity(item.match?.rate),refs(item.row.stageRefs),item.row.unlinked,
   item.grid.name,item.grid.unit,item.grid.price,item.grid.weight,item.grid.__catalogWritable,item.grid.__priceWritable,item.grid.__weightWritable,
   data.progressWeights?.find(cfg=>cfg.parentId===item.parentId)??null,
  ])})));
 };
 const excelAction=async(file?:File)=>{
  if(excelGate.current||!data||error||!model.length)return;
  excelGate.current=true;setExcelBusy(true);setExcelNotice('');
  try{
   const preset=getNumberFormatPreset();
   const snapshot=await excelSnapshot();
   const {buildChildCatalogQuickWorkbook,readChildCatalogQuickWorkbook}=await import('../utils/childCatalogQuickExcel');
   if(!mounted.current||liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Phiên đã thay đổi.');
   if(file){
    assertSafeExcelImportFile(file);
    if(!/\.xlsx$/i.test(file.name))throw Error('Chọn mẫu .xlsx đã xuất từ bảng.');
    const XLSX=await import('xlsx');
    const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellFormula:true,cellNF:true,sheetRows:10002});
    const result=readChildCatalogQuickWorkbook(wb,projectId,preset,snapshot);
    if(!result.dirty.size){setExcelNotice('Excel không có thay đổi.');return;}
    if(!mounted.current||liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid||getNumberFormatPreset()!==preset)throw Error('Phiên hoặc định dạng số đã thay đổi.');
    // Display all changes before applying; the existing authoritative save re-reads and validates revisions.
    if(result.review.length>32)throw Error('Chỉ nhập tối đa 32 ô đã sửa mỗi lần. Chia nhóm trong mẫu mới.');
    if(!window.confirm('Đối chiếu Excel: '+result.review.length+' ô thay đổi.\n'+result.review.join('\n')+'\nLưu qua kiểm tra danh mục? Không thay đổi khối lượng, thanh toán hoặc kho.')){setExcelNotice('Đã hủy nhập Excel.');return;}
    if(!mounted.current||liveScope.current!==scope||getNumberFormatPreset()!==preset)throw Error('Phiên đã thay đổi.');
    await save(result.rows,result.dirty);if(mounted.current)setExcelNotice('Đã cập nhật Excel qua kiểm tra danh mục.');
   }else{
    await saveWorkbookFile(buildChildCatalogQuickWorkbook(projectId,preset,snapshot),'HNL_Hang_muc_con_Chinh_sua.xlsx');
    if(mounted.current)setExcelNotice('Đã xuất mẫu chỉnh sửa, giữ nguyên các cột ID ẩn.');
   }
  }catch(e){if(mounted.current)setExcelNotice(e instanceof Error?e.message:'Không thể xử lý Excel.');}
  finally{excelGate.current=false;if(mounted.current)setExcelBusy(false);}
 };
 return <div data-hnl-child-rate-quick-grid="true"><QuickEditGridModal open title="Bảng chỉnh nhanh · Khối lượng" subtitle={error||(!data?'Đang tải danh mục…':'Sửa tên, ĐVT, đơn giá và tỷ trọng. Tỷ trọng: đủ 100% một nhóm đã đăng ký, tối đa 8 mục. Giữ nguyên KL và ID gốc; tối đa 3 dòng tên/ĐVT.')}
  tabs={[{key:'volume',label:'Khối lượng'},{key:'catalog-rates',label:'Hạng mục con'}]}
  activeTab="catalog-rates" onTabChange={onTabChange} columns={columns} rows={rows}
  renderScopeControls={locked=><div className="flex flex-wrap items-center gap-1.5" data-hnl-child-catalog-excel>
   <button type="button" className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs disabled:opacity-50" disabled={locked||excelBusy||!data||!!error||!model.length} onClick={()=>void excelAction()}>Xuất Excel</button>
   <button type="button" className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs disabled:opacity-50" disabled={locked||excelBusy||!data||!!error||!model.length} onClick={()=>excelInput.current?.click()}>Nhập Excel</button>
   <input hidden type="file" ref={excelInput} accept=".xlsx" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file&&!locked)void excelAction(file);}}/>
   {excelNotice&&<span role="status" className="text-xs text-slate-700 dark:text-slate-200">{excelNotice}</span>}
  </div>}
  canEdit={!!data&&!error&&!excelBusy} canAddRows={false} canDeleteRows={false} onClose={onClose} onSave={save}/></div>;
}
