import {isValidWeightConfig,type ParentProgressWeightConfig} from './projectChildProgressWeights.ts';
import type { PaymentBackupCell } from '../lib/teamPaymentDraftStore';
import { planMissingChildCatalogRestore, type ChildCatalogBackupProject, type ProjectChildCatalogRate } from './projectChildCatalog.ts';

type RestoreRow={id:string;deleted?:boolean;deletedAt?:number|null;updatedAt?:number;[key:string]:unknown};
const active=(row:RestoreRow)=>row.deleted!==true&&row.deletedAt==null;

/** Mirror full-save timestamp/authoritative scope without mutating Cloud.
 * A tombstone cannot satisfy the active team/parent identity check. */
export function projectedActiveRestoreRows(cloudRows:readonly RestoreRow[], incoming:unknown, authoritative:boolean):RestoreRow[]{
 const result=new Map<string,RestoreRow>();
 const current=new Map(cloudRows.map(row=>[row.id,row]));
 if(!authoritative)for(const row of cloudRows)if(active(row))result.set(row.id,row);
 for(const row of Array.isArray(incoming)?incoming:[]){
  if(!row||typeof row.id!=='string'||!row.id||row.id.includes('/'))continue;
  const old=current.get(row.id);
  if(!authoritative&&old&&Number(old.updatedAt||0)>0&&Number(row.updatedAt||0)<=Number(old.updatedAt||0))continue;
  if(active(row))result.set(row.id,row);
  else result.delete(row.id); // never promise a deleted row as an active dependency
 }
 return [...result.values()];
}

const cellKey=(r:PaymentBackupCell)=>JSON.stringify([r.teamId,r.period,r.key]);
export function planMissingPaymentRows(saved:readonly PaymentBackupCell[],live:readonly PaymentBackupCell[],activeTeamIds:ReadonlySet<string>){
 const liveByKey=new Map(live.map(row=>[cellKey(row),row]));
 const missing=saved.filter(row=>!liveByKey.has(cellKey(row)));
 const missingTeams=[...new Set(missing.filter(row=>!activeTeamIds.has(row.teamId)).map(row=>row.teamId))].sort();
 return {missing,protectedCount:saved.length-missing.length,missingTeams};
}
export function assertPaymentRestoreTeams(plan:ReturnType<typeof planMissingPaymentRows>){
 if(plan.missingTeams.length)throw Error('Không thể phục hồi thanh toán: thiếu đội thi công ID '+plan.missingTeams.join(', ')+'. Chưa ghi các ô thanh toán còn thiếu; hãy đối chiếu đội trong bản sao.');
}

/** One plan drives preview and the eventual missing-only weight write. */
export function planMissingProgressWeightRestore(saved:ChildCatalogBackupProject,live:ChildCatalogBackupProject,
 activeParents:ReadonlySet<string>, additions:ReturnType<typeof planMissingChildCatalogRestore>['additions']){
 const items=[...live.items,...additions];
 const itemNames=new Map(items.map(i=>[i.id,i.name]));
 const oldByParent=new Map((live.progressWeights||[]).map(row=>[row.parentId,row]));
 const savedByParent=new Map((saved.progressWeights||[]).map(row=>[row.parentId,row]));
 const stable=(cfg:ParentProgressWeightConfig|undefined)=>cfg?{revision:cfg.revision,stages:Object.entries(cfg.basisPoints).sort(([a],[b])=>a.localeCompare(b)).map(([id,bp])=>({id,name:itemNames.get(id)||id,bp}))}:undefined;
 return [...new Set([...savedByParent.keys(),...oldByParent.keys()])].sort().map(parentId=>{
  const incoming=savedByParent.get(parentId),current=oldByParent.get(parentId);
  const status=current?'protected':incoming&&activeParents.has(parentId)&&isValidWeightConfig(incoming,parentId,items)?'add':'skip';
  return {parentId,status,saved:stable(incoming),live:stable(current),config:incoming};
 });
}

/** Preserve explicit zero, stop pricing (null), and absent price (undefined). */
export function describeChildRateRestore(saved:ChildCatalogBackupProject,live:ChildCatalogBackupProject,
 activeParents:ReadonlySet<string>,parentNames:ReadonlyMap<string,string>){
 const plan=planMissingChildCatalogRestore(saved,live,activeParents);
 const savedRates=new Map(saved.rates.map(r=>[r.childId,r]));
 const liveRates=new Map(live.rates.map(r=>[r.childId,r]));
 const savedItems=new Map(saved.items.map(i=>[i.id,i]));
 const liveItems=new Map(live.items.map(i=>[i.id,i]));
 const additions=new Set(plan.rates.map(r=>r.childId));
 const ids=new Set([...savedItems.keys(),...liveItems.keys(),...savedRates.keys(),...liveRates.keys()]);
 const value=(r:ProjectChildCatalogRate|undefined)=>r?{amount:r.amount,revision:r.revision,expression:r.expression,expressionPreset:r.expressionPreset}:undefined;
 const rows=[...ids].map(id=>{
   const item=liveItems.get(id)||savedItems.get(id);
   const oldRate=liveRates.get(id),newRate=savedRates.get(id);
   const parentId=item?.parentId||oldRate?.parentId||newRate?.parentId||'';
   const status=oldRate?'protected':additions.has(id)?'add':newRate?'skip':'no-rate';
   return {id,parentId,parentName:parentNames.get(parentId)||parentId,name:item?.name||id,
    unit:item?.unit||oldRate?.unit||newRate?.unit||'',savedName:savedItems.get(id)?.name,liveDisplayUnit:liveItems.get(id)?.displayUnit,saved:value(newRate),live:value(oldRate),status,
    savedItemRevision:savedItems.get(id)?.revision,liveItemRevision:liveItems.get(id)?.revision};
 }).sort((a,b)=>a.parentId.localeCompare(b.parentId)||a.id.localeCompare(b.id));
 const weights=planMissingProgressWeightRestore(saved,live,activeParents,plan.additions).map(({config:_config,...row})=>({...row,parentName:parentNames.get(row.parentId)||row.parentId}));
 return {rows,weights,addCount:plan.rates.length,protectedCount:rows.filter(r=>r.status==='protected').length,skippedCount:rows.filter(r=>r.status==='skip').length};
}
