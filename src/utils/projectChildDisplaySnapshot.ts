import type {ProjectChildCatalogItem} from './projectChildCatalog';
import {VERIFIED_PROJECT_ROLE_MAX_AGE_MS,type VerifiedProjectRoleCache} from './offlineAccess';

export type ChildDisplayIdentity={uid:string;email:string};
export type ChildDisplaySnapshot={version:1;projectId:string;uid:string;email:string;capturedAt:number;rows:ProjectChildCatalogItem[]};
const emailKey=(x:string)=>x.trim().toLowerCase();
export const childDisplaySnapshotKey=(projectId:string,identity:ChildDisplayIdentity)=>
 'hnl_verified_child_display_v1:'+JSON.stringify([identity.uid,emailKey(identity.email),projectId]);

// Only display metadata, never rate/price, cloud registry, or pending writes.
export function makeChildDisplaySnapshot(projectId:string,identity:ChildDisplayIdentity,rows:readonly ProjectChildCatalogItem[],now=Date.now()):ChildDisplaySnapshot{
 return {version:1,projectId,uid:identity.uid,email:emailKey(identity.email),capturedAt:now,rows:rows.map(({id,parentId,name,originName,unit,displayUnit,archived,revision,legacyDisplayApproved})=>({
  id,parentId,name,originName,unit,archived,revision,
  ...(typeof displayUnit==='string'?{displayUnit}:{}),...(typeof legacyDisplayApproved==='boolean'?{legacyDisplayApproved}:{})
 }))};
}
export function resolveOfflineChildDisplay(raw:unknown,projectId:string,identity:ChildDisplayIdentity,lease:VerifiedProjectRoleCache|null,now=Date.now()):ProjectChildCatalogItem[]|undefined{
 const x=raw as Partial<ChildDisplaySnapshot>|null;
 const recent=(t:unknown)=>typeof t==='number'&&Number.isFinite(t)&&t>0&&t<=now&&now-t<=VERIFIED_PROJECT_ROLE_MAX_AGE_MS;
 if(!lease?.allowed||lease.projectId!==projectId||lease.uid!==identity.uid||emailKey(lease.email)!==emailKey(identity.email)||!recent(lease.verifiedAt)||
   !x||x.version!==1||x.projectId!==projectId||x.uid!==identity.uid||x.email!==emailKey(identity.email)||!recent(x.capturedAt)||!Array.isArray(x.rows))return;
 if(x.rows.some(r=>!r||typeof r.id!=='string'||!r.id||typeof r.parentId!=='string'||!r.parentId||typeof r.name!=='string'||!r.name||
  typeof r.originName!=='string'||typeof r.unit!=='string'||!r.unit||typeof r.archived!=='boolean'||!Number.isSafeInteger(r.revision)||r.revision<1||
  (r.displayUnit!==undefined&&(typeof r.displayUnit!=='string'||!r.displayUnit.trim()))||
  (r.legacyDisplayApproved!==undefined&&typeof r.legacyDisplayApproved!=='boolean'))||new Set(x.rows.map(r=>r.id)).size!==x.rows.length)return;
 return makeChildDisplaySnapshot(projectId,identity,x.rows,now).rows;
}
