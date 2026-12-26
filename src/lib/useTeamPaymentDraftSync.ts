import { useEffect,useRef,useState } from 'react';
import { diffPaymentDraft,getDraftValue,persistPaymentCells,readVerifiedProjectPaymentCells,watchProjectPaymentCells,type SavedPaymentCell } from './teamPaymentDraftStore';
import { teamRateVietnamDate } from '../utils/projectTeamRates';
import type { TeamAdvanceDraft } from '../utils/teamPaymentAdvance';

type DraftMap=ReadonlyMap<string,TeamAdvanceDraft>;
const emptyDraft=(period=teamRateVietnamDate()):TeamAdvanceDraft=>({period,amounts:{}});
const comparable=(d:TeamAdvanceDraft)=>JSON.stringify([Object.entries(d.amounts).sort(),Object.entries(d.cells??{}).filter(([,cells])=>Object.keys(cells).length).sort().map(([period,cells])=>[period,Object.entries(cells).sort()])]);
function hydrate(rows:SavedPaymentCell[],previous:DraftMap,scope:string):DraftMap{
  const [project,uid]=JSON.parse(scope) as string[];
  const map=new Map<string,TeamAdvanceDraft>();
  for(const [key,draft] of previous)map.set(key,emptyDraft(draft.period));
  const periods=new Map<string,string>();
  for(const row of rows){
    const key=JSON.stringify([project,uid,row.teamId]);
    const old=map.get(key)??emptyDraft(row.period);
    if(!periods.has(key)||row.period>periods.get(key)!)periods.set(key,row.period);
    if(row.value===undefined){map.set(key,old);continue;}
    if(row.key==='advance')map.set(key,{...old,amounts:{...old.amounts,[row.period]:Number(row.value)}});
    else map.set(key,{...old,cells:{...old.cells,[row.period]:{...old.cells?.[row.period],[row.key]:row.value}}});
  }
  for(const [key,draft] of map){
    const old=previous.get(key);
    const period=old?.period??periods.get(key)??draft.period;
    map.set(key,{...draft,period,history:old&&comparable(old)===comparable(draft)?old.history:undefined});
  }
  return map;
}
type SyncState={scope:string;ready:boolean;error:string};
const online=()=>typeof navigator==='undefined'||navigator.onLine;
const unconfirmed='Thanh toán chưa được máy chủ xác nhận. Đang chờ đồng bộ…';
const offline='Mất kết nối. Chờ đồng bộ lại thanh toán.';
function scopedTeamId(scope:string,key:string):string|undefined{
  try{
    const [project,uid]=JSON.parse(scope) as string[];
    const parts=JSON.parse(key);
    if(Array.isArray(parts)&&parts.length===3&&parts[0]===project&&parts[1]===uid&&typeof parts[2]==='string'&&parts[2])return parts[2];
  }catch{}
}
export function useTeamPaymentDraftSync(scope:string){
  const [drafts,setDrafts]=useState<DraftMap>(()=>new Map());
  const [state,setState]=useState<SyncState>({scope:'',ready:false,error:''});
  const [saving,setSaving]=useState(false);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const stateRef=useRef(state);
  const draftRef=useRef<DraftMap>(drafts);
  const pendingRef=useRef<object|null>(null);
  const sessionRef=useRef(0);
  const unconfirmedEpoch=useRef(0);
  const editEpoch=useRef(0);
  const retryRef=useRef<(()=>void)|null>(null);
  const replace=(next:DraftMap)=>{draftRef.current=next;setDrafts(next);};
  const status=(next:SyncState)=>{
    // Update the imperative guard synchronously; stale click handlers must not
    // save/export in the window before React commits the next render.
    if(!next.ready)unconfirmedEpoch.current++;
    stateRef.current=next;setState(next);
  };
  useEffect(()=>{
    const session=++sessionRef.current;
    replace(new Map());pendingRef.current=null;setSaving(false);
    status({scope,ready:false,error:''});
    if(!scope)return;
    const [project,uid]=JSON.parse(scope) as string[];
    let generation=0;
    let unsubscribe:(()=>void)|undefined;
    const active=()=>sessionRef.current===session&&scopeRef.current===scope;
    const connect=()=>{
      if(!active())return;
      const currentGeneration=++generation;
      unsubscribe?.();unsubscribe=undefined;
      status({scope,ready:false,error:online()?unconfirmed:offline});
      if(!online())return;
      const current=()=>active()&&currentGeneration===generation;
      const fail=(_e:unknown)=>{if(current())status({scope,ready:false,error:'Không đọc được thanh toán đã lưu. Tải lại phần mềm.'});};
      try{unsubscribe=watchProjectPaymentCells(project,uid,rows=>{
        if(!current()||!online())return;
        replace(hydrate(rows,draftRef.current,scope));
        status({scope,ready:true,error:''});
      },fail,()=>{
        if(current())status({scope,ready:false,error:online()?unconfirmed:offline});
      });}catch(e){fail(e);}
    };
    // Re-subscribe on browser reconnect, never reuse the old confirmed state.
    retryRef.current=connect;
    window.addEventListener('online',connect);
    window.addEventListener('offline',connect);
    connect();
    return ()=>{
      sessionRef.current++;
      generation++;
      retryRef.current=null;
      unsubscribe?.();
      window.removeEventListener('online',connect);
      window.removeEventListener('offline',connect);
    };
  },[scope]);
  const ready=Boolean(scope&&state.scope===scope&&state.ready&&online());
  const currentSession=(session:number)=>scopeRef.current===scope&&sessionRef.current===session&&stateRef.current.scope===scope;
  const canUse=(session:number)=>Boolean(scope&&currentSession(session)&&stateRef.current.ready&&online()&&!pendingRef.current);

  const renderedSession=sessionRef.current;
  const verifyForExport=async(key:string):Promise<TeamAdvanceDraft>=>{
    const session=renderedSession;
    const teamId=scopedTeamId(scope,key);
    if(!teamId||!canUse(session))throw Error('Chưa đồng bộ xong thanh toán. Vui lòng thử lại sau.');
    const [project,uid]=JSON.parse(scope) as string[];
    const unconfirmedAtStart=unconfirmedEpoch.current;
    const editAtStart=editEpoch.current;
    try{
      const rows=await readVerifiedProjectPaymentCells(project,uid);
      if(!canUse(session)||unconfirmedEpoch.current!==unconfirmedAtStart||editEpoch.current!==editAtStart)
        throw Error('Thanh toán vừa thay đổi trạng thái đồng bộ. Xuất lại để kiểm tra.');
      // Use the actual server-read values, retaining the selected period only.
      // Never overwrite a newer realtime snapshot with this one-off read.
      return hydrate(rows,draftRef.current,scope).get(key)??emptyDraft();
    }catch(e){
      if(currentSession(session)&&!pendingRef.current)retryRef.current?.();
      throw e;
    }
  };
  const change=async(key:string,next:TeamAdvanceDraft,expected:TeamAdvanceDraft):Promise<boolean>=>{
    const session=renderedSession;
    if(!canUse(session))return false;
    const [project,uid]=JSON.parse(scope) as string[];
    const teamId=scopedTeamId(scope,key);
    if(!teamId)return false;
    const operation={};
    editEpoch.current++;
    const current=draftRef.current.get(key)??emptyDraft(next.period);
    try{
      const edits=diffPaymentDraft(expected,next);
      if(!edits.length){
        replace(new Map<string,TeamAdvanceDraft>(draftRef.current).set(key,{...current,period:next.period}));
        return true;
      }
      if(edits.some(e=>getDraftValue(current,e.period,e.key)!==e.before))throw Error('Dữ liệu vừa được sửa trên thiết bị khác. Hãy kiểm tra lại.');
      pendingRef.current=operation;setSaving(true);
      await persistPaymentCells(project,uid,teamId,edits);
      if(!currentSession(session))return false;
      let latest=draftRef.current.get(key)??emptyDraft(next.period);
      let conflict=false;
      for(const e of edits){
        const actual=getDraftValue(latest,e.period,e.key);
        if(actual!==e.before&&actual!==e.after){conflict=true;continue;}
        if(e.key==='advance'){
          const amounts={...latest.amounts};if(e.after===undefined)delete amounts[e.period];else amounts[e.period]=Number(e.after);
          latest={...latest,amounts};
        }else{
          const cellMap={...latest.cells?.[e.period]};if(e.after===undefined)delete cellMap[e.key];else cellMap[e.key]=e.after;
          latest={...latest,cells:{...latest.cells,[e.period]:cellMap}};
        }
      }
      replace(new Map<string,TeamAdvanceDraft>(draftRef.current).set(key,{...latest,period:next.period,history:conflict?undefined:next.history}));
      return true;
    }catch(e){
      if(currentSession(session))window.alert('Chưa lưu thanh toán: '+(e instanceof Error?e.message:String(e)));
      return false;
    }finally{
      if(pendingRef.current===operation){pendingRef.current=null;if(currentSession(session))setSaving(false);}
    }
  };
  // Keep the last confirmed draft only inside the same authorized scope;
  // reconnect restores its period/history without presenting it as ready.
  return {drafts:scope&&state.scope===scope?drafts:new Map<string,TeamAdvanceDraft>(),ready,saving:state.scope===scope&&saving,error:state.scope===scope?state.error:'',change,verifyForExport};
}
