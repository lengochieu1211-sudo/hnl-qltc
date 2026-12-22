import { useEffect,useRef,useState } from 'react';
import { diffPaymentDraft,getDraftValue,persistPaymentCells,watchProjectPaymentCells,type SavedPaymentCell } from './teamPaymentDraftStore';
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
export function useTeamPaymentDraftSync(scope:string){
  const [drafts,setDrafts]=useState<DraftMap>(()=>new Map());
  const [state,setState]=useState<{scope:string;ready:boolean;error:string}>({scope:'',ready:false,error:''});
  const [saving,setSaving]=useState(false);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const stateRef=useRef(state);stateRef.current=state;
  const draftRef=useRef<DraftMap>(drafts);
  const pendingRef=useRef<string|null>(null);
  const replace=(next:DraftMap)=>{draftRef.current=next;setDrafts(next);};
  useEffect(()=>{
    replace(new Map());pendingRef.current=null;setSaving(false);
    setState({scope,ready:false,error:''});
    if(!scope)return;
    const [project,uid]=JSON.parse(scope) as string[];
    let active=true;
    const error=(e:unknown)=>{if(active&&scopeRef.current===scope)setState({scope,ready:false,error:e instanceof Error?e.message:'Không đọc được thanh toán đã lưu.'});};
    let unsubscribe:(()=>void)|undefined;
    try{unsubscribe=watchProjectPaymentCells(project,uid,rows=>{
      if(!active||scopeRef.current!==scope)return;
      replace(hydrate(rows,draftRef.current,scope));
      setState({scope,ready:true,error:''});
    },error);}catch(e){error(e);}
    return ()=>{active=false;unsubscribe?.();};
  },[scope]);
  const ready=Boolean(scope&&state.scope===scope&&state.ready);
  const change=async(key:string,next:TeamAdvanceDraft,expected:TeamAdvanceDraft):Promise<boolean>=>{
    if(!scope||scopeRef.current!==scope||stateRef.current.scope!==scope||!stateRef.current.ready||pendingRef.current)return false;
    const [project,uid]=JSON.parse(scope) as string[];
    let parts:unknown;
    try{parts=JSON.parse(key);}catch{return false;}
    if(!Array.isArray(parts)||parts.length!==3||parts[0]!==project||parts[1]!==uid||typeof parts[2]!=='string')return false;
    const current=draftRef.current.get(key)??emptyDraft(next.period);
    try{
      const edits=diffPaymentDraft(expected,next);
      if(!edits.length){
        replace(new Map<string,TeamAdvanceDraft>(draftRef.current).set(key,{...current,period:next.period}));
        return true;
      }
      if(edits.some(e=>getDraftValue(current,e.period,e.key)!==e.before))throw Error('Dữ liệu vừa được sửa trên thiết bị khác. Hãy kiểm tra lại.');
      pendingRef.current=scope;setSaving(true);
      await persistPaymentCells(project,uid,parts[2],edits);
      if(scopeRef.current!==scope)return false;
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
      if(scopeRef.current===scope)window.alert('Chưa lưu thanh toán: '+(e instanceof Error?e.message:String(e)));
      return false;
    }finally{
      if(pendingRef.current===scope){pendingRef.current=null;if(scopeRef.current===scope)setSaving(false);}
    }
  };
  return {drafts:ready?drafts:new Map<string,TeamAdvanceDraft>(),ready,saving,error:state.scope===scope?state.error:'',change};
}
