import type {WorkVolume} from '../types';
import {canonicalWorkCategoryId} from './linkageIntegrity';
const key=(s:string)=>s.trim().toLocaleLowerCase('vi-VN');
/** Separate display labels for distinct canonical categories sharing a title.
 * Labels stay in the editor only, never in the persisted identity fields. */
export function materialCategoryOption(work:WorkVolume, catalog:WorkVolume[]):string {
 const id=canonicalWorkCategoryId(work);
 const ids=new Set(catalog.filter(w=>w.deletedAt==null&&key(w.title)===key(work.title)).map(canonicalWorkCategoryId));
 if(ids.size<=1)return work.title.trim();
 const floor=(w:WorkVolume)=>w.floor||w.floorId||'Tất cả tầng';
 const across=new Set(catalog.filter(w=>w.deletedAt==null&&key(w.title)===key(work.title)&&floor(w)===floor(work)).map(canonicalWorkCategoryId));
 return `${work.title.trim()} · ${floor(work)}${across.size>1?` [${id}]`:''}`;
}
export function materialCategoryMatches(label:string,catalog:WorkVolume[]):WorkVolume[]{
 const active=catalog.filter(w=>w.deletedAt==null);
 const direct=active.filter(w=>materialCategoryOption(w,active)===label);
 if(direct.length)return direct;
 const exact=active.filter(w=>w.id===label||canonicalWorkCategoryId(w)===label);
 if(exact.length)return exact;
 const legacy=active.filter(w=>key(w.title)===key(label));
 return new Set(legacy.map(canonicalWorkCategoryId)).size===1?legacy:[];
}
