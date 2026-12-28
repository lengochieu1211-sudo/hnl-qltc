import type {PushMutationIntent} from './pushReceiptPlan';
const allowed=new Set(['crew_records','floor_plans','rooms','defects','checklist']);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,150}$/.test(v)&&v!=='.'&&v!=='..';
type Entry={projectId:string;actorUid:string;collection:string;recordId:string;revision:number;intent:PushMutationIntent;rememberedAt:number};
export interface PushIntentScope{projectId:string;actorUid:string;entries:ReadonlyMap<string,{revision:number;intent:PushMutationIntent}>}
const key=(collection:string,recordId:string)=>JSON.stringify([collection,recordId]);
const scopeKey=(projectId:string,actorUid:string,collection:string,recordId:string)=>JSON.stringify([projectId,actorUid,collection,recordId]);
export class PushIntentRegistry{
  private entries=new Map<string,Entry>();
  remember(input:Omit<Entry,'rememberedAt'>,now=Date.now()){
    const {projectId,actorUid,collection,recordId,revision,intent}=input;
    if(!id(projectId)||!id(actorUid)||!id(recordId)||!allowed.has(collection)||!Number.isSafeInteger(revision)||revision<1||
      !['USER_CREATE','USER_UPDATE'].includes(intent))return;
    // Exact stamped revision only. A later implicit restore/import/undo cannot inherit intent.
    const k=scopeKey(projectId,actorUid,collection,recordId),old=this.entries.get(k);
    if(old&&old.revision>revision)return;
    this.entries.delete(k);this.entries.set(k,{...input,rememberedAt:now});
    // No data snapshots or personal fields. Scope/mutation metadata is memory-only and bounded.
    for(const [k,v] of this.entries){if(now-v.rememberedAt>6*3600000)this.entries.delete(k);}
    while(this.entries.size>512){const first=this.entries.keys().next().value;if(first===undefined)break;this.entries.delete(first);}
  }
  collect(projectId:string,actorUid:string,diffs:Record<string,unknown[]>,now=Date.now()):PushIntentScope{
    const result=new Map<string,{revision:number;intent:PushMutationIntent}>();
    for(const [collection,items] of Object.entries(diffs)){
      if(!allowed.has(collection)||!Array.isArray(items))continue;
      for(const raw of items){
        if(!raw||typeof raw!=='object')continue;
        const row=raw as {id?:unknown;revision?:unknown;updatedByUid?:unknown};
        if(!id(row.id)||row.updatedByUid!==actorUid)continue;
        const saved=this.entries.get(scopeKey(projectId,actorUid,collection,row.id));
        if(saved&&now-saved.rememberedAt<=6*3600000&&saved.revision===row.revision)result.set(key(collection,row.id),{revision:saved.revision,intent:saved.intent});
      }
    }
    return {projectId,actorUid,entries:result};
  }
  clear(){this.entries.clear();}
}
export function lookupPushIntent(scope:PushIntentScope|undefined,projectId:string,actorUid:string,collection:string,recordId:string,revision:number):PushMutationIntent|undefined{
  if(!scope||scope.projectId!==projectId||scope.actorUid!==actorUid)return undefined;
  const e=scope.entries.get(key(collection,recordId));
  return e?.revision===revision?e.intent:undefined;
}
// Exact Firestore merge field paths; empty maps/arrays are whole replacement.
const plain=(v:any):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
export function defaultMergeFieldPaths(payload:Record<string,unknown>):string[][]{
  const paths:string[][]=[];
  const visit=(value:unknown,path:string[])=>{
    if(plain(value)&&Object.keys(value).length){for(const [k,v] of Object.entries(value))visit(v,[...path,k]);}
    else paths.push(path);
  };
  for(const [k,v] of Object.entries(payload))visit(v,[k]);
  return paths;
}
export function projectAfterMerge(before:Record<string,unknown>|null,payload:Record<string,unknown>,fields=defaultMergeFieldPaths(payload)):Record<string,unknown>{
  const result:Record<string,unknown>={...(before||{})};
  for(const path of fields){
    if(!path.length||path.some(k=>k==='__proto__'||k==='prototype'||k==='constructor'))continue;
    let input:any=payload,out:any=result;
    for(let i=0;i<path.length-1;i++){const k=path[i];input=input?.[k];out[k]=plain(out[k])?{...out[k]}:{};out=out[k];}
    const end=path[path.length-1];
    if(input&&Object.hasOwn(input,end))out[end]=input[end];
  }
  return result;
}
