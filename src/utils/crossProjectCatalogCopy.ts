import type {MaterialNorm,WorkVolume} from '../types';
import type {ProjectChildCatalogItem} from './projectChildCatalog';
import {materialChildSelection, type MaterialChildSelectionMap} from './materialChildSelection';
import {canonicalWorkCategoryId,normalizeLinkText,resolveAuthoritativeWorkVolumeRef,canonicalNormCategoryIds} from './linkageIntegrity';
import {normalizeMaterialNameKey,resolveNormMaterialId} from './inventoryUtils';
import {normalizeUnit,areSameUnit,unitKey} from './unitUtils';

const nameKey=(value:unknown)=>normalizeLinkText(value).normalize('NFC');
const active=<T extends {deletedAt?:number|null}>(x:T)=>x.deletedAt==null && (x as T & {deleted?:boolean}).deleted!==true;
const unique=<T>(rows:T[])=>[...new Set(rows)];
const fail=(message:string):never=>{throw Error(message);};

/** Data copied explicitly; no source identity, audit, formulas, financial or physical quantities. */
export function copyWorkVolumeMetadata(source:WorkVolume,id:string,now:number):WorkVolume {
 const title=String(source.title||'').trim(),unit=normalizeUnit(source.unit);
 if(!title||!unit||!id||!active(source))fail('Tên, ĐVT hoặc hạng mục nguồn không hợp lệ.');
 return {id,workCategoryId:id,title,unit,category:String(source.category||'').trim(),floor:'Toàn công trình',floorIds:[],
  planned:0,actual:0,unitPrice:0,status:'Chưa thi công',createdAt:now,updatedAt:now,revision:1,deletedAt:null};
}
export function planWorkVolumeCopies(source: readonly WorkVolume[],target:readonly WorkVolume[],newId:()=>string,now:number){
 const key=(x:WorkVolume)=>nameKey(x.title)+'|'+unitKey(x.unit);
 const existing=new Set(target.filter(active).map(key));
 const rows:WorkVolume[]=[],skipped:string[]=[];
 for(const item of source){
  if(!item.title||!normalizeUnit(item.unit)||!active(item)||existing.has(key(item))){skipped.push(String(item.title||'Không rõ tên'));continue;}
  rows.push(copyWorkVolumeMetadata(item,newId(),now)); existing.add(key(item));
 }
 return {rows,skipped};
}
function canonicalParents(rows:readonly WorkVolume[], title:string,unit?:string) {
 const matching=rows.filter(active).filter(w=>nameKey(w.title)===nameKey(title)&&(!unit||areSameUnit(unit,w.unit)));
 const byId=new Map<string,WorkVolume>();
 for(const w of matching){
  const id=canonicalWorkCategoryId(w);
  if(!id)fail('Hạng mục thiếu mã.');
  const prior=byId.get(id);
  if(prior&&!areSameUnit(prior.unit,w.unit))fail('Hạng mục có ĐVT mâu thuẫn.');
  byId.set(id,w);
 }
 if(byId.size!==1)fail('Hạng mục '+title+' '+(byId.size?'trùng tên/ĐVT':'thiếu hoặc sai ĐVT')+'.');
 return [...byId.values()][0]!;
}
const factor=(value:unknown):number=>{
 if((typeof value!=='number'&&(typeof value!=='string'||!value.trim()))||!Number.isFinite(Number(value))||Number(value)<0)fail('Hệ số định mức không hợp lệ.');
 return Number(value);
};
const childIdentity=(child:ProjectChildCatalogItem)=>nameKey(child.name)+'|'+unitKey(child.unit);
const safeKey=(value:string)=>!!value&&!['__proto__','prototype','constructor'].includes(value);
const validChild=(child:ProjectChildCatalogItem)=>child.archived===false&&safeKey(child.id)&&!!nameKey(child.name)&&!!unitKey(child.unit)&&!/^theo\s+(hạng mục\s+)?chính$/iu.test(child.unit);
export interface MaterialCopySource {
 norm:MaterialNorm;
 /** undefined = old saved template without verified source project identity. */
 works?:WorkVolume[];
 children?:readonly ProjectChildCatalogItem[];
}
export function planMaterialNormCopies(sources:readonly MaterialCopySource[],targetWorks:WorkVolume[],targetChildren:readonly ProjectChildCatalogItem[]|undefined,
 targetNorms:readonly MaterialNorm[],newId:()=>string,now:number){
 const rows:MaterialNorm[]=[],skipped:string[]=[];
 for(const {norm:source,works,children} of sources){
 try {
  if(!active(source)||!String(source.materialName||'').trim()||!normalizeUnit(source.unit))fail('Vật tư nguồn không hợp lệ.');
  if(source.workCategoryChildCatalogIdsById!=null&&(typeof source.workCategoryChildCatalogIdsById!=='object'||Array.isArray(source.workCategoryChildCatalogIdsById)))fail('Phạm vi hạng mục con không hợp lệ.');
  const explicitChildKeys=Object.keys(source.workCategoryChildCatalogIdsById||{});

  const refs=unique([...(source.workCategoryIds||[]),...(source.workCategoryId?[source.workCategoryId]:[])].filter(Boolean));
  const names=unique([...(source.workCategories||[]),...(source.workCategory?[source.workCategory]:[])].filter(Boolean));
  if(!refs.length&&!names.length)fail('Định mức chưa có hạng mục áp dụng.');
  let sourceParents:WorkVolume[]=[];
  if(works){
   if(refs.length)sourceParents=refs.map(id=>{
    const found=resolveAuthoritativeWorkVolumeRef({workVolumes:works,workCategoryId:id});
    if(found.state!=='resolved'||!found.work)fail('Hạng mục nguồn '+id+' không hợp lệ.');
    const work=found.work!;
    return canonicalParents(works,work.title,work.unit);
   });
   else sourceParents=names.map(name=>canonicalParents(works,name));
   sourceParents=[...new Map(sourceParents.map(w=>[canonicalWorkCategoryId(w),w])).values()];
  }
  // Legacy saved templates store aligned ID/name arrays but not the source
  // project catalog. Preserve normal imports, using IDs only to carry factors
  // and main-only selection when the stored alignment is unambiguous.
  const templateIdsByName=new Map<string,string>();
  if(!works&&refs.length){
   if(refs.length!==names.length||new Set(names.map(nameKey)).size!==names.length)
     fail('Mẫu có tên và mã hạng mục không khớp; hãy lấy trực tiếp từ công trình nguồn.');
   if(source.workCategoryId&&source.workCategory&&
      (refs.indexOf(source.workCategoryId)!==names.indexOf(source.workCategory)))
     fail('Mẫu có tên và mã hạng mục không khớp.');
   names.forEach((name,index)=>templateIdsByName.set(nameKey(name),refs[index]));
  }
  const mapping=works?sourceParents.map(work=>({source:work,sourceId:canonicalWorkCategoryId(work),target:canonicalParents(targetWorks,work.title,work.unit)})):
   names.map(name=>({source:undefined,sourceId:templateIdsByName.get(nameKey(name)),target:canonicalParents(targetWorks,name)}));
  if(!mapping.length||new Set(mapping.map(x=>canonicalWorkCategoryId(x.target))).size!==mapping.length)fail('Không ánh xạ duy nhất hạng mục nguồn sang công trình nhận.');
  const targets=mapping.map(x=>x.target);
  if(targets.some(w=>!normalizeUnit(w.unit))||new Set(targets.map(w=>unitKey(w.unit))).size!==1)fail('ĐVT khối lượng hạng mục không đồng nhất.');
  const targetIds=targets.map(canonicalWorkCategoryId);
  const sourceIds=mapping.map(x=>x.sourceId).filter(Boolean);
  if(explicitChildKeys.some(key=>!sourceIds.includes(key)))fail('Phạm vi con thuộc hạng mục nguồn không hợp lệ.');
  const remapped:MaterialChildSelectionMap={};
  const factors:Record<string,number>={};
  const normNames:Record<string,number>={};
  for(const {source:src,sourceId:sid,target} of mapping){
   const pid=canonicalWorkCategoryId(target);
   if(!safeKey(pid)||!safeKey(target.title))fail('Mã hoặc tên hạng mục không hợp lệ.');
   const choice=materialChildSelection(source.workCategoryChildCatalogIdsById,sid);
   if(choice.mode==='invalid')fail('Phạm vi hạng mục con sai cấu trúc.');
   if(choice.mode==='main')remapped[pid]=[];
   if(choice.mode==='subset'){
    if(!works)fail('Mẫu đã lưu có lựa chọn hạng mục con nhưng thiếu danh mục nguồn để đối chiếu. Hãy lấy trực tiếp từ công trình nguồn.');
    if(!children||!targetChildren)fail('Chưa xác minh danh mục hạng mục con của hai công trình.');
    const mapped=choice.ids.map(id=>{
     const matches=children!.filter(child=>child.id===id);
     if(matches.length!==1||matches[0].parentId!==sid||!validChild(matches[0]))fail('Hạng mục con nguồn '+id+' thiếu, sai ĐVT hoặc đã lưu trữ.');
     const old=matches[0];
     const found=targetChildren!.filter(child=>child.parentId===pid&&validChild(child)&&childIdentity(child)===childIdentity(old));
     if(found.length!==1||targetChildren!.filter(child=>child.id===found[0].id).length!==1)fail('Hạng mục con '+old.name+' ('+old.unit+') ở công trình nhận thiếu, trùng hoặc sai ĐVT.');
     return found[0].id;
    });
    if(new Set(mapped).size!==mapped.length)fail('Nhiều công đoạn nguồn khớp cùng một công đoạn nhận.');
    remapped[pid]=mapped;
   }
   // Mirror the engine precedence: explicit ID overrides, then name only for
   // legacy name-only source, otherwise general factor with matching basis.
   const byId=source.workCategoryNormsById||{};
   let value:unknown;
   if(src&&Object.keys(byId).length){
    const aliases=Object.entries(byId).filter(([key])=>canonicalWorkCategoryId(resolveAuthoritativeWorkVolumeRef({workVolumes:works!,workCategoryId:key}).work)===sid);
    if(Object.prototype.hasOwnProperty.call(byId,sid!))value=byId[sid!];
    else if(aliases.length===1)value=aliases[0][1];
    else if(aliases.length>1)fail('Định mức nguồn có nhiều hệ số theo ID.');
   }else if(!works&&Object.keys(byId).length){
    if(!sid||Object.keys(byId).some(id=>!sourceIds.includes(id)))fail('Mẫu có hệ số riêng không khớp mã hạng mục.');
    if(!areSameUnit(source.normBasisUnit||'m²',target.unit))fail('Mẫu thiếu ĐVT nguồn tương thích với hạng mục nhận.');
    if(Object.prototype.hasOwnProperty.call(byId,sid!))value=byId[sid!];
   }else if(!refs.length) {
    const exact=Object.entries(source.workCategoryNorms||{}).filter(([key])=>nameKey(key)===nameKey(src?.title??target.title));
    if(exact.length>1)fail('Hệ số theo tên bị trùng.');
    if(exact.length===1)value=exact[0][1];
   }
   if(value===undefined){
    if(!areSameUnit(source.normBasisUnit||'m²',target.unit))fail('ĐVT cơ sở định mức khác ĐVT hạng mục nhận.');
    value=source.unitNormPerM2;
   }
   factors[pid]=factor(value); normNames[target.title]=factors[pid];
  }
  const materialMatches=[...targetNorms,...rows].filter(n=>normalizeMaterialNameKey(n.materialName)===normalizeMaterialNameKey(source.materialName)&&areSameUnit(n.unit,source.unit));
  const sameMaterial=materialMatches.filter(active);
  const identities=unique(materialMatches.map(resolveNormMaterialId).filter((x):x is string=>!!x));
  if(identities.length>1)fail('Công trình nhận có nhiều mã vật tư trùng tên và ĐVT.');
  for(const existing of sameMaterial){
   const scope=canonicalNormCategoryIds(existing,targetWorks);
   if(scope.unresolved.length||scope.ids.length===0||scope.ids.some(id=>targetIds.includes(id)))fail('Định mức vật tư đã có hoặc phạm vi chưa rõ; giữ nguyên hệ số và lựa chọn hiện tại.');
  }
  const id=newId(),unit=normalizeUnit(source.unit),materialName=source.materialName.trim();
  const mass=source.kgPerUnit;
  if(mass!=null&&(!Number.isFinite(mass)||mass<=0))fail('Khối lượng một ĐVT không hợp lệ.');
  if(sameMaterial.some(n=>n.kgPerUnit!=null&&mass!=null&&n.kgPerUnit!==mass))fail('Khối lượng một ĐVT khác danh mục nhận; không ghi đè.');
  if(sameMaterial.some(n=>n.category!==source.category))fail('Chủng loại vật tư khác danh mục nhận; không ghi đè.');
  const existing=sameMaterial[0];
  rows.push({id,materialId:identities[0]||resolveNormMaterialId({materialName,unit}),materialName,unit,
   category:existing?.category??String(source.category||'').trim(),quotaQuantity:0,
   ...(existing?.kgPerUnit!=null?{kgPerUnit:existing.kgPerUnit}:mass!=null?{kgPerUnit:mass}:{}),
   workCategories:targets.map(w=>w.title),workCategory:targets[0].title,workCategoryIds:targetIds,workCategoryId:targetIds[0],
   workCategoryNormsById:factors,workCategoryNorms:normNames,unitNormPerM2:factors[targetIds[0]],normBasisUnit:targets[0].unit,
   workCategoryChildCatalogIdsById:remapped,notes:String(source.notes||'').trim(),createdAt:now,updatedAt:now,revision:1,deletedAt:null});
 }catch(error){skipped.push(String(source.materialName||'Vật tư')+': '+(error instanceof Error?error.message:String(error)));}
 }
 return {rows,skipped};
}
