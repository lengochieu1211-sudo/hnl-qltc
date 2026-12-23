import React, {useEffect,useMemo,useRef,useState} from 'react';
import {Search} from 'lucide-react';
import {formatDecimal} from '../utils/numberUtils';
import {naturalCompare,compareFloorValues,normalizeSortText} from '../utils/sortUtils';
import type {ChildQuantityProgress,ChildQuantityLine} from '../utils/projectChildQuantityProgress';
import {QuickSortBar,type UnifiedSortOrder} from './QuickSortBar';
import {TableRowNumberHeader,TableRowNumberCell} from './TableRowNumber';

type FilterKey='group'|'floorId'|'roomId'|'team';
type SortKey='floor'|'room'|'team'|'quantity'|'actual'|'progress';
export type ChildDetailView={filters:Partial<Record<FilterKey,string>>;search:string;sort:SortKey;order:UnifiedSortOrder;scrollTop:number;scrollLeft:number;fromRef:string};
export function readChildDetailView(value:unknown):ChildDetailView|undefined{
 if(!value||typeof value!=='object')return undefined;
 const raw=value as Record<string,unknown>;
 const filters:ChildDetailView['filters']={};
 if(raw.filters&&typeof raw.filters==='object'){
  for(const key of ['group','floorId','roomId','team'] as const){
   const entry=(raw.filters as Record<string,unknown>)[key];
   if(typeof entry==='string')filters[key]=entry;
  }
 }
 const allowedSort:SortKey[]=['floor','room','team','quantity','actual','progress'];
 return {filters,search:typeof raw.search==='string'?raw.search:'',sort:allowedSort.includes(raw.sort as SortKey)?raw.sort as SortKey:'floor',order:raw.order==='desc'?'desc':'asc',scrollTop:Math.max(0,Number(raw.scrollTop)||0),scrollLeft:Math.max(0,Number(raw.scrollLeft)||0),fromRef:typeof raw.fromRef==='string'?raw.fromRef:''};
}
const actual=(line:ChildQuantityLine)=>line.status==='Đã hoàn thành'?line.quantity:0;
const accepted=(line:ChildQuantityLine)=>line.inspection==='Đạt nghiệm thu'?actual(line):0;
const pct=(line:ChildQuantityLine)=>line.quantity>0?actual(line)/line.quantity*100:0;
export function ProjectChildProgressDetail({progress,unit,showGroup,amount,onOpenRoom,initialView}:{progress:ChildQuantityProgress;unit:string;showGroup:boolean;amount?:number;onOpenRoom?:(roomId:string,floorId:string,view:ChildDetailView)=>void;initialView?:ChildDetailView}){
 const [filters,setFilters]=useState<Partial<Record<FilterKey,string>>>(()=>initialView?.filters??{});
 const [search,setSearch]=useState(()=>initialView?.search??'');
 const [sort,setSort]=useState<SortKey>(()=>initialView?.sort??'floor');
 const [order,setOrder]=useState<UnifiedSortOrder>(()=>initialView?.order??'asc');
 const tableScrollRef=useRef<HTMLDivElement>(null);
 const restoreRef=useRef(initialView);
 useEffect(()=>{
  const view=restoreRef.current;if(!view)return;
  const frame=requestAnimationFrame(()=>{
   const region=tableScrollRef.current;
   if(region){
    region.scrollLeft=view.scrollLeft;
    const sheet=region.closest('[data-hnl-settings-sheet]')?.querySelector<HTMLElement>('[data-hnl-settings-sheet-scrollbody]');
    if(sheet)sheet.scrollTop=view.scrollTop;
    Array.from<HTMLElement>(region.querySelectorAll('[data-hnl-child-detail-room]')).find(el=>el.dataset.hnlChildDetailRoom===view.fromRef)?.focus({preventScroll:true});
   }
   restoreRef.current=undefined;
  });
  return()=>cancelAnimationFrame(frame);
 },[]);
 const openRoom=(line:ChildQuantityLine)=>{
  if(!onOpenRoom)return;
  const region=tableScrollRef.current;
  const sheet=region?.closest('[data-hnl-settings-sheet]')?.querySelector<HTMLElement>('[data-hnl-settings-sheet-scrollbody]');
  onOpenRoom(line.roomId,line.floorId,{filters,search,sort,order,scrollTop:sheet?.scrollTop??0,scrollLeft:region?.scrollLeft??0,fromRef:line.ref});
 };
 const filtered=useMemo(()=>progress.lines.filter(line=>Object.entries(filters).every(([key,value])=>!value||line[key as FilterKey]===value)&&normalizeSortText([line.group,line.floor,line.room,line.team].join(' ')).includes(normalizeSortText(search))).sort((a,b)=>{
   const comparison=sort==='floor'?naturalCompare(a.group,b.group)||compareFloorValues({floorId:a.floorId,floorName:a.floor},{floorId:b.floorId,floorName:b.floor}):sort==='room'?naturalCompare(a.room,b.room):sort==='team'?naturalCompare(a.team,b.team):sort==='quantity'?a.quantity-b.quantity:sort==='actual'?actual(a)-actual(b):pct(a)-pct(b);
   return (order==='asc'?comparison:-comparison)||naturalCompare(a.room,b.room)||naturalCompare(a.ref,b.ref);
 }),[progress.lines,filters,search,sort,order]);
 const options=(key:FilterKey,label:(l:ChildQuantityLine)=>string)=>Array.from(new Map(progress.lines.map(line=>[line[key],label(line)])).entries()).sort((a,b)=>naturalCompare(a[1],b[1]));
 const picker=(key:FilterKey,title:string,label:(l:ChildQuantityLine)=>string)=><select aria-label={title} value={filters[key]||''} onChange={e=>setFilters(old=>({...old,[key]:e.target.value}))} className="w-full min-w-0 rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold"><option value="">{title}</option>{options(key,label).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select>;
 const sum=(fn:(line:ChildQuantityLine)=>number)=>filtered.reduce((v,line)=>v+fn(line),0);
 const qty=(n:number)=>formatDecimal(n)+' '+unit;
 const roomCount=new Set(filtered.map(l=>l.roomId)).size;
 return <div data-hnl-child-progress-detail="true" className="min-w-0 space-y-2 text-xs">
   <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
    <div className={'grid grid-cols-1 gap-2 sm:grid-cols-2 '+(showGroup?'xl:grid-cols-4':'xl:grid-cols-3')}>
     {showGroup&&picker('group','Tất cả Khu / Khối',l=>l.group)}
     {picker('floorId','Tất cả tầng',l=>l.floor)}
     {picker('roomId','Tất cả Căn / Phòng',l=>l.room+' · '+l.floor)}
     {picker('team','Tất cả đội',l=>l.team)}
    </div>
    <div className="flex items-center gap-2">
     <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tìm Căn / Phòng, tầng hoặc đội..." className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs font-semibold text-slate-700"/></div>
     {(search||Object.values(filters).some(Boolean))&&<button type="button" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[11px] font-extrabold text-indigo-700" onClick={()=>{setFilters({});setSearch('');}}>Đặt lại bộ lọc</button>}
    </div>
    <QuickSortBar<SortKey> itemCount={filtered.length} minItems={0} options={[{key:'floor',label:'Tầng',kind:'floor'},{key:'room',label:'Căn / Phòng',kind:'alpha'},{key:'team',label:'Đội',kind:'alpha'},{key:'quantity',label:'Khối lượng',kind:'number'},{key:'actual',label:'Khối lượng thực hiện',kind:'number'},{key:'progress',label:'Tiến độ',kind:'number'}]} activeKey={sort} order={order} onChange={(k,o)=>{setSort(k);setOrder(o);}} onReset={()=>{setSort('floor');setOrder('asc');}} summary={roomCount+' Căn / Phòng'}/>
   </div>
   {(progress.excluded>0||progress.unlinked>0)&&<p className="text-amber-800">{progress.excluded>0?progress.excluded+' dòng cần đối chiếu, không tính vào tổng. ':''}{progress.unlinked>0?progress.unlinked+' dòng chưa liên kết ID.':''}</p>}
   {typeof amount==='number'&&<p className="text-slate-700 font-medium">Giá trị hoàn thành theo đơn giá hiện hành: {formatDecimal(sum(actual)*amount)} đ</p>}
   {!filtered.length?<div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-slate-500">Không có Căn / Phòng phù hợp phạm vi lọc.</div>:<div ref={tableScrollRef} role="region" aria-label="Cuộn bảng chi tiết khối lượng con" tabIndex={0} className="min-w-0 overflow-x-auto rounded-2xl border border-slate-200">
    <table className="w-max min-w-full table-auto whitespace-nowrap text-[11px] leading-4" data-hnl-table-row-height="32">
     <thead className="bg-slate-100 text-slate-700"><tr className="h-8"><TableRowNumberHeader tone="soft"/>{showGroup&&<th className="px-2 text-left">Khu / Khối</th>}<th className="px-2 text-left">Tầng</th><th className="px-2 text-left">Căn / Phòng</th><th className="px-2 text-left">Đội thi công</th><th className="px-2 text-right">Khối lượng</th><th className="px-2 text-right">Đã thực hiện</th><th className="px-2 text-right">Đạt NT</th><th className="px-2 text-right">Tiến độ</th><th className="px-2 text-left">Trạng thái</th></tr></thead>
     <tbody className="divide-y divide-slate-100">{filtered.map((line,index)=><tr key={line.ref} className="h-8 bg-white hover:bg-indigo-50/40"><TableRowNumberCell index={index}/>{showGroup&&<td className="px-2 font-bold text-indigo-700">{line.group}</td>}<td className="px-2 font-semibold text-slate-700">{line.floor}</td><td className="px-2 font-extrabold text-slate-900">{onOpenRoom?<button type="button" data-hnl-child-detail-room={line.ref} onClick={()=>openRoom(line)} className="h-8 min-h-8 rounded-md px-1 text-left text-indigo-700 underline decoration-dotted underline-offset-2 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500" title={`Mở căn/phòng ${line.room} trên Mặt bằng; có thể quay lại Chi tiết khối lượng`}>{line.room}</button>:line.room}</td><td className="px-2 text-slate-600">{line.team}</td><td className="px-2 text-right font-semibold">{qty(line.quantity)}</td><td className="px-2 text-right font-extrabold text-emerald-700">{qty(actual(line))}</td><td className="px-2 text-right">{qty(accepted(line))}</td><td className="px-2 text-right"><span className={'inline-flex min-w-[48px] justify-center rounded-full px-2 py-1 font-extrabold '+(line.status==='Đã hoàn thành'?'bg-emerald-100 text-emerald-800':'bg-slate-100 text-slate-500')}>{formatDecimal(pct(line))}%</span></td><td className="px-2 text-slate-600">{line.status} · {line.inspection}</td></tr>)}</tbody>
     <tfoot className="bg-slate-50 font-extrabold text-slate-800"><tr className="h-8"><td className="px-2" colSpan={showGroup?5:4}>TỔNG TRONG PHẠM VI ĐANG XEM · {roomCount} Căn / Phòng</td><td className="px-2 text-right">{qty(sum(l=>l.quantity))}</td><td className="px-2 text-right text-emerald-700">{qty(sum(actual))}</td><td className="px-2 text-right">{qty(sum(accepted))}</td><td className="px-2 text-right">{sum(l=>l.quantity)>0?formatDecimal(sum(actual)/sum(l=>l.quantity)*100)+'%':'—'}</td><td/></tr></tfoot>
    </table>
   </div>}
 </div>;
}
