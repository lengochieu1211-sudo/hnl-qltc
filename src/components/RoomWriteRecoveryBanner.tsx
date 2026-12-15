import React,{useEffect,useState,useRef} from 'react';
import {getCurrentRealFirebaseUser} from '../lib/firebase';
import {listRoomWriteRecovery,ROOM_RECOVERY_CHANGED} from '../utils/roomWriteRecovery';
export function RoomWriteRecoveryBanner({projectId,uid}:{projectId:string;uid:string;key?:string}){
  const [count,setCount]=useState(0);
  const [error,setError]=useState('');
  const live=useRef(true);
  useEffect(()=>{
    live.current=true;let active=true,epoch=0;
    const refresh=async()=>{
      const current=++epoch;
      if(getCurrentRealFirebaseUser()?.uid!==uid){setCount(0);return;}
      try{
        const rows=await listRoomWriteRecovery({projectId,uid});
        if(active&&current===epoch&&getCurrentRealFirebaseUser()?.uid===uid){setCount(rows.length);setError('');}
      }catch{if(active&&current===epoch)setError('Không đọc được bản phục hồi trên thiết bị.');}
    };
    void refresh();window.addEventListener(ROOM_RECOVERY_CHANGED,refresh);window.addEventListener('focus',refresh);
    return ()=>{active=false;live.current=false;window.removeEventListener(ROOM_RECOVERY_CHANGED,refresh);window.removeEventListener('focus',refresh);};
  },[projectId,uid]);
  if(getCurrentRealFirebaseUser()?.uid!==uid||(!count&&!error))return null;
  const exportRecovery=async()=>{
    if(getCurrentRealFirebaseUser()?.uid!==uid)return;
    try{
      const rows=await listRoomWriteRecovery({projectId,uid});
      if(!live.current||getCurrentRealFirebaseUser()?.uid!==uid||!rows.length)return;
      const url=URL.createObjectURL(new Blob([JSON.stringify({format:'HNL_ROOM_RECOVERY_EXPORT_V1',projectId,uid,entries:rows},null,2)],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='HNL-QLTC-phuc-hoi-'+Date.now()+'.json';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{if(live.current)setError('Không xuất được bản phục hồi. Dữ liệu trên máy chưa bị xóa.');}
  };
  return <div className="border-b border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2" role="status" data-hnl-room-recovery>
    <span>{error||count+' nhóm chỉnh sửa chưa xác nhận. Bản phục hồi nằm trên thiết bị; không tự ghi đè Cloud.'}</span>
    {count>0&&<button type="button" className="rounded border border-amber-500 px-2 py-1 font-semibold" onClick={()=>void exportRecovery()}>Xuất bản phục hồi JSON</button>}
  </div>;
}
