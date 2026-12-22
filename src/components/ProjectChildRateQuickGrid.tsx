import React, {useEffect,useMemo,useRef,useState} from 'react';
import type {WorkVolume} from '../types';
import {QuickEditGridModal,type QuickGridColumn,type QuickGridRow} from './QuickEditGridModal';
import {readChildCatalogBackup,writeProjectChildCatalogRateBatch} from '../lib/projectChildCatalogStore';
import {getCurrentRealFirebaseUser} from '../lib/firebase';
import {evaluateMathExpression} from '../utils/numberUtils';
import type {ChildCatalogBackupProject} from '../utils/projectChildCatalog';

export function ProjectChildRateQuickGrid({projectId,workVolumes,onClose,onTabChange,onRatesChanged}:{
 projectId:string;workVolumes:WorkVolume[];onClose:()=>void;onTabChange:(key:string)=>void;onRatesChanged?:()=>void;
}){
 const uid=getCurrentRealFirebaseUser()?.uid||'';
 const [data,setData]=useState<ChildCatalogBackupProject>();
 const [error,setError]=useState('');
 const [version,reload]=useState(0);
 const scope=JSON.stringify([projectId,uid]);
 const liveScope=useRef(scope);liveScope.current=scope;
 useEffect(()=>{
  let active=true;setData(undefined);setError('');
  readChildCatalogBackup(projectId,uid)
    .then(row=>{if(active)setData(row);})
    .catch(()=>{if(active)setError('Không xác minh được quyền hoặc danh mục giá hiện tại.');});
  return()=>{active=false;};
 },[projectId,uid,version]);
 const lookup=useMemo(()=>new Map(workVolumes.filter(item=>!item.deletedAt).map(item=>[item.workCategoryId||item.id,item.title])),[workVolumes]);
 const rows=useMemo(()=>data?.projectId!==projectId?[]:data.items.filter(item=>!item.archived&&lookup.has(item.parentId)).map(item=>{
  const rate=data.rates.find(row=>row.childId===item.id&&row.parentId===item.parentId&&row.unit===item.unit);
  return {__rowKey:item.id,parent:lookup.get(item.parentId)||'',name:item.name,unit:item.unit,price:rate?.amount??''};
 }),[data,lookup,projectId]);
 const columns:QuickGridColumn[]=[
  {key:'parent',label:'Hạng mục chính',editable:false,width:230},
  {key:'name',label:'Hạng mục con',editable:false,width:220},
  {key:'unit',label:'ĐVT',editable:false,width:90},
  {key:'price',label:'Đơn giá hiện hành (VNĐ)',editable:true,type:'number',width:155,allowExpression:true,allowBlankExpression:true,
   resolveExpression:value=>{
    const amount=evaluateMathExpression(String(value??''));
    return amount!==null&&Number.isSafeInteger(amount)&&amount>=0&&amount<=1_000_000_000_000?amount:null;
   }},
 ];
 const save=async(grid:QuickGridRow[],dirty:Set<string>)=>{
  if(!data||data.projectId!==projectId||liveScope.current!==scope||getCurrentRealFirebaseUser()?.uid!==uid)
    throw Error('Dự án hoặc quyền đã đổi. Mở lại bảng.');
  const edits=grid.filter(row=>dirty.has(row.__rowKey+'::price')).map(row=>{
    const item=data.items.find(value=>value.id===row.__rowKey&&!value.archived);
    if(!item||!lookup.has(item.parentId))throw Error('Mục đã đổi hoặc ngoài dự án.');
    const original=data.rates.find(rate=>rate.childId===item.id&&rate.parentId===item.parentId&&rate.unit===item.unit);
    const raw=String(row.price??'').trim();
    const amount=raw===''?null:evaluateMathExpression(raw);
    if(raw&&amount===null)throw Error('Công thức đơn giá không hợp lệ.');
    return {item,amount,expectedRevision:original?.revision??0};
  });
  if(edits.length){await writeProjectChildCatalogRateBatch(projectId,uid,edits);onRatesChanged?.();reload(x=>x+1);}
 };
 return <QuickEditGridModal open title="Bảng chỉnh nhanh · Khối lượng" subtitle={error||(!data?'Đang tải đơn giá…':'Giá chung theo danh mục. Mỗi lượt lưu tối đa 8 mục. Dữ liệu kỳ thanh toán đã lưu không đổi.')}
  tabs={[{key:'volume',label:'Khối lượng'},{key:'catalog-rates',label:'Đơn giá hạng mục con'}]}
  activeTab="catalog-rates" onTabChange={onTabChange} columns={columns} rows={rows}
  canEdit={!!data&&!error} canAddRows={false} canDeleteRows={false} onClose={onClose} onSave={save}/>;
}
