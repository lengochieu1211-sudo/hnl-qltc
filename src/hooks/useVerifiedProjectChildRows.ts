import {useEffect,useState} from 'react';
import {getProjectChildDisplayUid,observeProjectChildDisplay} from '../lib/projectChildCatalogStore';
import type {ProjectChildCatalogItem} from '../utils/projectChildCatalog';
/** Authoritative, scoped metadata only; offline/unknown never proves global presence or absence. */
export function useVerifiedProjectChildRows(projectId:string|undefined,enabled:boolean){
 const uid=getProjectChildDisplayUid(projectId), scope=JSON.stringify([projectId,uid]);
 const [snapshot,setSnapshot]=useState<{scope:string;rows:ProjectChildCatalogItem[]}|undefined>();
 useEffect(()=>{
  setSnapshot(undefined);
  if(!enabled||!projectId||!uid)return;
  let active=true,unsubscribe:(()=>void)|undefined;
  try{unsubscribe=observeProjectChildDisplay(projectId,uid,(rows,source)=>{if(active)setSnapshot(source==='server'?{scope,rows}:undefined);},()=>{if(active)setSnapshot(undefined);});}catch{setSnapshot(undefined);}
  return ()=>{active=false;unsubscribe?.();};
 },[enabled,projectId,uid,scope]);
 return enabled&&snapshot?.scope===scope?snapshot.rows:undefined;
}
