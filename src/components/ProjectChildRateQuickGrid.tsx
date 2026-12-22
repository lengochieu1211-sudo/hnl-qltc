import "../styles/childCatalogCompact.css";
import React, {useEffect,useMemo,useRef,useState} from 'react';
import type {FloorPlan,RoomProgressItem,WorkVolume} from '../types';
import {QuickEditGridModal,type QuickGridColumn,type QuickGridRow} from './QuickEditGridModal';
import {readChildCatalogBackup,writeProjectChildCatalogRateBatch} from '../lib/projectChildCatalogStore';
import {getCurrentRealFirebaseUser} from '../lib/firebase';
import {evaluateMathExpression} from '../utils/numberUtils';
import type {ChildCatalogBackupProject} from '../utils/projectChildCatalog';
import {readProjectTeamRates} from '../lib/projectTeamRateStore';
import {resolveTeamRateItems,type TeamRateVersion} from '../utils/projectTeamRates';
import {getCurrentProjectChildInventory,prepareCurrentProjectChildSources} from '../utils/projectChildCatalogInventory';

export function ProjectChildRateQuickGrid({projectId,workVolumes,rooms,floorPlans,onClose,onTabChange,onRatesChanged}:{
 projectId:string;workVolumes:WorkVolume[];rooms:RoomProgressItem[];floorPlans:FloorPlan[];onClose:()=>void;onTabChange:(key:string)=>void;onRatesChanged?:()=>void;
}){
 const uid=getCurrentRealFirebaseUser()?.uid||'';
 const [data,setData]=useState<ChildCatalogBackupProject>();
 const [error,setError]=useState('');
 const [legacyRates,setLegacyRates]=useState<TeamRateVersion[]>([]);
 const [version,reload]=useState(0);
 const scope=JSON.stringify([projectId,uid]);
 const liveScope=useRef(scope);liveScope.current=scope;
 useEffect(()=>{
  let active=true;setData(undefined);setLegacyRates([]);setError('');
  Promise.all([readChildCatalogBackup(projectId,uid),readProjectTeamRates(projectId,uid)])
    .then(([row,rates])=>{if(active){setData(row);setLegacyRates(rates);}})
    .catch(()=>{if(active)setError('Không xác minh được quyền hoặc danh mục giá hiện tại.');});
  return()=>{active=false;};
 },[projectId,uid,version]);
 const lookup=useMemo(()=>new Map(workVolumes.filter(item=>!item.deletedAt).map(item=>[item.workCategoryId||item.id,item.title])),[workVolumes]);
 const rows=useMemo(()=>{
  if(data?.projectId!==projectId)return [];
  const sources=prepareCurrentProjectChildSources(rooms,workVolumes,floorPlans);
  const metaByParent=new Map<string,typeof data.items>();
  const legacyByParent=new Map<string,TeamRateVersion[]>();
  for(const item of data.items){const list=metaByParent.get(item.parentId)??[];list.push(item);metaByParent.set(item.parentId,list);}
  for(const rate of legacyRates){const list=legacyByParent.get(rate.categoryId)??[];list.push(rate);legacyByParent.set(rate.categoryId,list);}
  const current=data.items.filter(item=>!item.archived&&lookup.has(item.parentId)).map(item=>{
   const rate=data.rates.find(row=>row.childId===item.id&&row.parentId===item.parentId&&row.unit===item.unit);
   return {__rowKey:item.id,__catalogWritable:true,parent:lookup.get(item.parentId)||'',name:item.name,unit:item.unit,price:rate?.amount??'',source:'Giá chung theo danh mục'};
  });
  const sourced=[...lookup].flatMap(([parentId,parent])=>{
   const {rows,rateItems}=getCurrentProjectChildInventory(parentId,metaByParent.get(parentId)??[],rooms,workVolumes,floorPlans,sources);
   const matches=resolveTeamRateItems(legacyByParent.get(parentId)??[],rateItems);
   return rows.filter(row=>!row.catalog).map(row=>{
    const match=row.billingKey?matches.rows.get(row.billingKey):undefined;
    const conflicted=Boolean(row.issue||match?.conflict||match?.shared);
    return {__rowKey:row.key,__catalogWritable:false,parent,name:row.name,unit:row.unit||'—',
      price:conflicted?'':match?.rate?.amount??'',source:conflicted?'Cần đối chiếu trong hạng mục chính':'Giá từ căn · mở hạng mục chính để sửa'};
   });
  });
  return [...current,...sourced];
 },[data,lookup,projectId,legacyRates,rooms,workVolumes,floorPlans]);
 const columns:QuickGridColumn[]=[
  {key:'parent',wrapReadOnly:true,label:'Hạng mục chính',editable:false,width:200},
  {key:'name',wrapReadOnly:true,label:'Hạng mục con',editable:false,width:195},
  {key:'unit',wrapReadOnly:true,label:'ĐVT',editable:false,width:75},
  {key:'price',label:'Đơn giá hiện hành (VNĐ)',editable:row=>row.__catalogWritable===true,type:'number',width:155,allowExpression:true,allowBlankExpression:true,
   resolveExpression:value=>{
    const amount=evaluateMathExpression(String(value??''));
    return amount!==null&&Number.isSafeInteger(amount)&&amount>=0&&amount<=1_000_000_000_000?amount:null;
   }},
  {key:'source',wrapReadOnly:true,label:'Nguồn / cách sửa',editable:false,width:205},
 ];
 const save=async(grid:QuickGridRow[],dirty:Set<string>)=>{
  if(!data||data.projectId!==projectId||liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)
    throw Error('Dự án hoặc quyền đã đổi. Mở lại bảng.');
  const edits=grid.filter(row=>dirty.has(row.__rowKey+'::price')).map(row=>{
    const item=data.items.find(value=>value.id===row.__rowKey&&!value.archived);
    if(!row.__catalogWritable||!item||!lookup.has(item.parentId))throw Error('Mục đã đổi hoặc ngoài dự án.');
    const original=data.rates.find(rate=>rate.childId===item.id&&rate.parentId===item.parentId&&rate.unit===item.unit);
    const raw=String(row.price??'').trim();
    const amount=raw===''?null:evaluateMathExpression(raw);
    if(raw&&amount===null)throw Error('Công thức đơn giá không hợp lệ.');
    return {item,amount,expectedRevision:original?.revision??0};
  });
  if(edits.length){await writeProjectChildCatalogRateBatch(projectId,uid,edits);onRatesChanged?.();reload(x=>x+1);}
 };
 return <div data-hnl-child-rate-quick-grid="true"><QuickEditGridModal open title="Bảng chỉnh nhanh · Khối lượng" subtitle={error||(!data?'Đang tải đơn giá…':'Giá danh mục: sửa tối đa 8 dòng mỗi lượt. Giá từ căn chỉ xem ở đây; sửa trong Hạng mục con của hạng mục chính. Không đổi kỳ thanh toán đã lưu.')}
  tabs={[{key:'volume',label:'Khối lượng'},{key:'catalog-rates',label:'Đơn giá hạng mục con'}]}
  activeTab="catalog-rates" onTabChange={onTabChange} columns={columns} rows={rows}
  canEdit={!!data&&!error} canAddRows={false} canDeleteRows={false} onClose={onClose} onSave={save}/></div>;
}
