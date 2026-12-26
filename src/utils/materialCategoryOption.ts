import type {WorkVolume} from '../types';
import {canonicalWorkCategoryId} from './linkageIntegrity';
const key=(s:string)=>s.trim().toLocaleLowerCase('vi-VN');
const PREFIX='hnl-category:';
/** Canonical IDs are editor values; labels never become identity. */
export const materialCategoryValue=(work:WorkVolume)=>PREFIX+JSON.stringify(canonicalWorkCategoryId(work));
/** One pass over IDs + title groups. Generated labels cannot collide with raw
 * titles, IDs or other labels, even if a title contains a generated suffix. */
function labelsFor(catalog:WorkVolume[]):Map<string,string>{
 const active=catalog.filter(w=>w.deletedAt==null);
 const representatives=new Map<string,WorkVolume>(),byTitle=new Map<string,Set<string>>(),occupied=new Map<string,Set<string>>();
 const reserve=(label:string,id:string)=>{const k=key(label);const ids=occupied.get(k)||new Set<string>();ids.add(id);occupied.set(k,ids);};
 for(const w of active){
  const id=canonicalWorkCategoryId(w);if(!representatives.has(id))representatives.set(id,w);
  const title=key(w.title),ids=byTitle.get(title)||new Set<string>();ids.add(id);byTitle.set(title,ids);
  for(const label of [w.title,w.id,id])reserve(label,id);
 }
 const floor=(w:WorkVolume)=>w.floor||w.floorId||'Tất cả tầng';
 const base=(w:WorkVolume)=>byTitle.get(key(w.title))!.size<=1?w.title.trim():`${w.title.trim()} · ${floor(w)}`;
 for(const [id,w] of representatives)reserve(base(w),id);
 const result=new Map<string,string>();
 for(const [id,w] of [...representatives].sort(([a],[b])=>a.localeCompare(b))){
  const collides=(label:string)=>[...(occupied.get(key(label))||[])].some(other=>other!==id);
  let label=base(w);
  if(collides(label)){
    label=`${w.title.trim()} · ${floor(w)} [${id}]`;
    while(collides(label))label+=' ·';
  }
  reserve(label,id);result.set(id,label);
 }
 return result;
}
export function materialCategoryOption(work:WorkVolume,catalog:WorkVolume[]):string {
 return labelsFor(catalog).get(canonicalWorkCategoryId(work))||work.title.trim();
}
export function materialCategoryOptions(catalog:WorkVolume[]):Array<{value:string;label:string}>{
 const labels=labelsFor(catalog);const ids=new Set(catalog.filter(w=>w.deletedAt==null).map(canonicalWorkCategoryId));
 return Array.from(ids,id=>({value:PREFIX+JSON.stringify(id),label:labels.get(id)!}));
}
export function materialCategoryMatches(value:string,catalog:WorkVolume[]):WorkVolume[]{
 const active=catalog.filter(w=>w.deletedAt==null);
 if(value.startsWith(PREFIX)){
   try{const id=JSON.parse(value.slice(PREFIX.length));return typeof id==='string'?active.filter(w=>canonicalWorkCategoryId(w)===id):[];}catch{return [];}
 }
 const labels=labelsFor(active);
 // Legacy imported strings must resolve to exactly one canonical identity.
 const candidates=active.filter(w=>w.id===value||canonicalWorkCategoryId(w)===value||key(w.title)===key(value)||labels.get(canonicalWorkCategoryId(w))===value);
 return new Set(candidates.map(canonicalWorkCategoryId)).size===1?candidates:[];
}
export function materialCategoryLabel(value:string,catalog:WorkVolume[]):string{
 const match=materialCategoryMatches(value,catalog)[0];return match?materialCategoryOption(match,catalog):value;
}
export function normalizeMaterialCategoryValue(value:string,catalog:WorkVolume[]):string{
 const match=materialCategoryMatches(value,catalog)[0];return match?materialCategoryValue(match):value;
}
