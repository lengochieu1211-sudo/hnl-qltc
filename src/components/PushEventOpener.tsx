import React,{useEffect,useRef,useState} from 'react';
import {getCurrentRealFirebaseUser} from '../lib/firebaseBase';
import {pushGatewayConfigured,resolvePushEvent} from '../lib/webPushTransport';
import {nativePushAvailable,nativePushRequest} from '../lib/nativePushBridge';
import {consumePushEvent,parsePushTarget,pushEventId,type PushRouteTab} from '../lib/pushEventRoute';

type Scope={projectId:string;uid:string;tab:string;problem:string|undefined;checklistVisible:boolean};
type Props={uid:string;getScope:()=>Scope;onNavigate:(tab:PushRouteTab)=>void};
const enabled=()=>pushGatewayConfigured()&&location.origin==='https://hnl-qltc-dev.web.app';

/** Opaque click is only a prompt. No automatic project changes, no data writes. */
export function PushEventOpener({uid,getScope,onNavigate}:Props){
  const latest=useRef({getScope,onNavigate});latest.current={getScope,onNavigate};
  const [pending,setPending]=useState<{eventId:string;uid:string}|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  const generation=useRef(0);
  useEffect(()=>{
    ++generation.current;controller.current?.abort();setPending(null);setMessage('');setBusy(false);
    if(!enabled()||!uid)return;
    let active=true,nativeBusy=false;
    const accept=(eventId:string)=>{if(!active||getCurrentRealFirebaseUser()?.uid!==uid)return;controller.current?.abort();++generation.current;setPending({eventId,uid});setMessage('');setBusy(false);};
    const fromUrl=()=>{
      const {eventId,cleaned}=consumePushEvent(new URL(location.href));
      if(cleaned!==null)history.replaceState(history.state,'',cleaned);
      if(eventId)accept(eventId);
    };
    const fromNative=async()=>{
      if(!active||nativeBusy||document.visibilityState!=='visible'||!nativePushAvailable()||getCurrentRealFirebaseUser()?.uid!==uid)return;
      nativeBusy=true;
      try{const r=await nativePushRequest({op:'takeEvent',uid});
        if(r.status==='OK'&&pushEventId(r.data?.eventId))accept(r.data!.eventId);
      }catch{/* local bridge unavailable: no navigation */}finally{nativeBusy=false;}
    };
    fromUrl();void fromNative();
    window.addEventListener('popstate',fromUrl);window.addEventListener('focus',fromNative);
    window.addEventListener('hnl-android-push-event',fromNative);document.addEventListener('visibilitychange',fromNative);
    return ()=>{active=false;++generation.current;controller.current?.abort();window.removeEventListener('popstate',fromUrl);window.removeEventListener('focus',fromNative);window.removeEventListener('hnl-android-push-event',fromNative);document.removeEventListener('visibilitychange',fromNative);};
  },[uid]);
  if(!enabled()||!pending||pending.uid!==uid)return null;
  const dismiss=()=>{++generation.current;controller.current?.abort();setPending(null);setMessage('');setBusy(false);};
  const open=async()=>{
    if(busy||controller.current&&!controller.current.signal.aborted)return;
    const before=latest.current.getScope();
    if(before.uid!==uid||getCurrentRealFirebaseUser()?.uid!==uid)return dismiss();
    if(before.problem){setMessage(before.problem);return;}
    const attempt=++generation.current,abort=new AbortController();controller.current=abort;setBusy(true);setMessage('');
    const timer=window.setTimeout(()=>abort.abort(),15000);
    try{
      const result=parsePushTarget(await resolvePushEvent(uid,pending.eventId,abort.signal));
      if(attempt!==generation.current||abort.signal.aborted||getCurrentRealFirebaseUser()?.uid!==uid)return;
      const after=latest.current.getScope();
      if(after.uid!==uid||after.projectId!==before.projectId||after.tab!==before.tab){setMessage('Tài khoản, công trường hoặc màn hình vừa thay đổi. Hãy thử lại.');return;}
      if(after.problem){setMessage(after.problem);return;}
      if(!result){setMessage('Không xác minh được thông báo.');return;}
      if(result.projectId!==after.projectId){setMessage('Thông báo thuộc công trường khác. Hãy chuyển công trường bằng menu hiện có rồi bấm Mở thông báo lại.');return;}
      if(result.tab==='checklist'&&!after.checklistVisible){setMessage('Mục công việc chưa khả dụng trong công trường này.');return;}
      latest.current.onNavigate(result.tab);dismiss();
    }catch{if(attempt===generation.current)setMessage('Không thể mở thông báo. Dữ liệu có thể không còn hoặc quyền truy cập đã đổi. Hãy thử lại hoặc bỏ qua.');}
    finally{window.clearTimeout(timer);if(controller.current===abort)controller.current=null;if(attempt===generation.current)setBusy(false);}
  };
  return <div data-hnl-push-event-opener className="px-4 py-2 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 text-xs">
    <span role="status">{message||'Có thông báo hệ thống mới.'}</span>
    <button type="button" className="px-3 py-2 font-medium text-blue-700 hover:underline" disabled={busy} onClick={()=>void open()}>{busy?'Đang kiểm tra…':'Mở thông báo'}</button>
    <button type="button" className="px-3 py-2 text-slate-600 hover:underline" onClick={dismiss}>Bỏ qua</button>
  </div>;
}
