import {catalogCurrentUnit,type ProjectChildCatalogItem} from './projectChildCatalog.ts';
import {unitKey} from './unitUtils.ts';
type Source={name:string;volumeUnit?:string;childCatalogId?:string};
const key=(s:string)=>s.trim().normalize('NFC').toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
export const childDisplayAliasKey=(parent:string,name:string,unit:string)=>JSON.stringify([parent,key(name),unitKey(unit)]);

/** Presentation only: never mutate room identity, quantity, geometry or billing. */
export function createProjectChildIdentityResolver(rows:readonly ProjectChildCatalogItem[]){
 const aliases=new Map<string,Set<ProjectChildCatalogItem>>(), ids=new Map<string,ProjectChildCatalogItem[]>();
 for(const row of rows){
  if(row.archived||!row.parentId||!row.id||!row.name?.trim()||!row.originName?.trim()||!unitKey(row.unit))continue;
  const id=JSON.stringify([row.parentId,row.id]), hits=ids.get(id)??[];
  hits.push(row);ids.set(id,hits);
  for(const a of new Set([childDisplayAliasKey(row.parentId,row.name,row.unit),childDisplayAliasKey(row.parentId,row.originName,row.unit),childDisplayAliasKey(row.parentId,row.name,catalogCurrentUnit(row))])){
   const bucket=aliases.get(a)??new Set<ProjectChildCatalogItem>();bucket.add(row);aliases.set(a,bucket);
  }
 }
 return (stage:Source,parent?:string)=>{
  const raw={name:stage.name,unit:stage.volumeUnit||'',catalogId:undefined};
  if(!parent||!unitKey(raw.unit))return raw;
  if(stage.childCatalogId){
   const hits=ids.get(JSON.stringify([parent,stage.childCatalogId]));
   if(hits?.length!==1||unitKey(hits[0].unit)!==unitKey(raw.unit))return raw;
   return {name:hits[0].name,unit:catalogCurrentUnit(hits[0]),catalogId:hits[0].id};
  }
  const alias=childDisplayAliasKey(parent,raw.name,raw.unit),hits=aliases.get(alias);
  if(hits?.size!==1)return raw;
  const item=[...hits][0];
  if(item.legacyDisplayApproved!==true||alias!==childDisplayAliasKey(parent,item.originName,item.unit)||
     aliases.get(childDisplayAliasKey(parent,item.name,item.unit))?.size!==1)return raw;
  return {name:item.name,unit:catalogCurrentUnit(item),catalogId:item.id};
 };
}

/** Existing callers need only labels; the detailed resolver also exposes stable identity. */
export function createProjectChildDisplayResolver(rows:readonly ProjectChildCatalogItem[]){
 const resolve=createProjectChildIdentityResolver(rows);
 return (stage:Source,parent?:string)=>{const {name,unit}=resolve(stage,parent);return {name,unit};};
}
