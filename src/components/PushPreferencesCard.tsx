import React,{useEffect,useMemo,useRef,useState} from 'react';
import {PUSH_GROUPS,pushScopeKey,readPushGroups,writePushGroups,normalizePushGroups,type PushGroup} from '../lib/pushPreferences';
import {firebaseApp,APP_ENVIRONMENT,onAuthUserChanged,getCurrentRealFirebaseUser} from '../lib/firebaseBase';
import {applyWebPush,pushTransportConfigured,suppressLocalPush} from '../lib/webPushTransport';
export function PushPreferencesCard({projectId}:{projectId:string}) {
  const [uid,setUid]=useState(()=>getCurrentRealFirebaseUser()?.uid||'');
  useEffect(()=>onAuthUserChanged(()=>setUid(getCurrentRealFirebaseUser()?.uid||'')),[]);
  const key=useMemo(()=>pushScopeKey(APP_ENVIRONMENT,firebaseApp.options.projectId||'',uid,projectId),[uid,projectId]);
  const active=useRef(key);active.current=key;
  const [loadedKey,setLoadedKey]=useState('');
  const [selection,setSelection]=useState<PushGroup[]>([]);
  const [saved,setSaved]=useState<PushGroup[]>([]);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const groups=readPushGroups(localStorage,key);
    setSelection(groups);setSaved(groups);setBusy(false);setStatus('');setLoadedKey(key);
  },[key]);
  if(!key)return <p className="text-xs text-slate-500">Đăng nhập để cài đặt thông báo hệ thống.</p>;
  if(loadedKey!==key)return <p className="text-xs text-slate-500">Đang tải lựa chọn…</p>;
  const configured=pushTransportConfigured();
  const save=async()=>{
    if(busy)return;
    const selected=normalizePushGroups(selection);
    setBusy(true);setStatus('');
    try{
      // No gateway: save only a draft preference and explicitly state not yet receiving push.
      if(!configured){await suppressLocalPush(uid,projectId,()=>active.current===key && getCurrentRealFirebaseUser()?.uid===uid);if(active.current!==key)return;writePushGroups(localStorage,key,selected);setSaved(selected);setStatus('Đã lưu lựa chọn; chưa kết nối máy chủ thông báo.');return;}
      const result=await applyWebPush(uid,projectId,selected,()=>active.current===key && getCurrentRealFirebaseUser()?.uid===uid);
      if(active.current!==key)return;
      writePushGroups(localStorage,key,selected);setSaved(selected);
      setStatus(result==='enabled'?'Đã bật các mục đã chọn.':'Đã tắt thông báo hệ thống.');
    }catch(e){
      if(active.current!==key)return;
      if(String((e as Error)?.message||'')==='PUSH_LOCAL_OFF_REMOTE_PENDING'){
        writePushGroups(localStorage,key,[]);setSelection([]);setSaved([]);setStatus('Đã tắt trên thiết bị; máy chủ chưa xác nhận. Bấm Lưu lại khi có mạng.');return;
      }
      setStatus(String((e as Error)?.message||'').includes('PUSH_PERMISSION_REQUESTED_RETRY')?'Đã yêu cầu quyền thông báo. Sau khi cấp quyền, bấm Lưu lại.':String((e as Error)?.message||'').includes('PUSH_NATIVE_REQUIRED')?'APK/EXE cần bản hỗ trợ push riêng.': 'Chưa xác nhận được máy chủ. Kiểm tra kết nối và quyền thông báo rồi thử lại.');
    }finally{if(active.current===key)setBusy(false);}
  };
  return <div className="space-y-3" data-hnl-push-preferences>
    <p className="text-xs text-slate-500">{configured?'Chọn mục anh muốn nhận thông báo hệ thống.':'Chọn mục cần nhận; bản DEV chưa cấu hình máy chủ push.'}</p>
    <div className="space-y-1">
      {PUSH_GROUPS.map(([id,label])=><label key={id} className="flex min-h-[40px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200">
        <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={selection.includes(id)} disabled={busy} onChange={e=>setSelection(previous=>normalizePushGroups(e.target.checked?[...previous,id]:previous.filter(x=>x!==id)))}/><span>{label}</span>
      </label>)}
    </div>
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-slate-500">{selection.length?selection.length+' mục đã chọn':'Tắt tất cả'}</span>
      <button type="button" disabled={busy||(!configured&&JSON.stringify(selection)===JSON.stringify(saved))||(configured&&selection.length===0&&saved.length===0&&status==='Đã tắt thông báo hệ thống.')} onClick={save} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">{busy?'Đang lưu…':'Lưu'}</button>
    </div>
    {status&&<p role="status" className="text-xs text-slate-600 dark:text-slate-300">{status}</p>}
  </div>
}
