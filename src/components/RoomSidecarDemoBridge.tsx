import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDocFromServer, getDocsFromServer } from 'firebase/firestore';
import type { RoomProgressItem } from '../types';
import type { RoomSidecarDefinition, RoomSidecarProgress } from '../utils/roomSidecarProgressSafety';
import { overlayMigratedRoomSubItems } from '../utils/roomSidecarProgressSafety';
import { planDemoRoomSidecarSave } from '../utils/roomSidecarDemoSaveSafety';
import { ROOM_SIDECAR_DEMO_MODE } from '../lib/roomSidecarDemoMode';
import { updateMigratedRoomSubItemsProgressAtomic } from '../lib/roomSidecarProgressCloud';
import { db, firebaseApp, getCurrentRealFirebaseUser, APP_ENVIRONMENT, FIREBASE_EMULATOR_ENABLED, FIREBASE_EMULATOR_PROJECT_ID, FIREBASE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, FIREBASE_AUTH_EMULATOR_PORT } from '../lib/firebase';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { planTrustedStageEdits } from '../utils/trustedStageDemoSave';
import { RoomHighlightModal } from './RoomHighlightModal';

type Props = React.ComponentProps<typeof RoomHighlightModal> & { projectId: string };
type Verified = {
  key: string;
  room: RoomProgressItem;
  progress: RoomSidecarProgress[];
  definitions: RoomSidecarDefinition[];
};

/** Rehearsal only: server verified read, complete overlay, atomic CAS save.
 * A migrated room is never shown for editing from unverified cached legacy data.
 * Other device changes between load/save are rejected by transaction revision checks.
 */
const stageOptIn=String((import.meta as any).env?.VITE_HNL_STAGE_PROOF || '') === 'LOCAL_STAGE_PROOF_ONLY';
const stageSafe=APP_ENVIRONMENT==='DEV' && FIREBASE_EMULATOR_ENABLED &&
  FIREBASE_EMULATOR_PROJECT_ID==='demo-hnl-qltc-stage-tx' &&
  FIREBASE_EMULATOR_HOST==='127.0.0.1' && FIRESTORE_EMULATOR_PORT===8080 && FIREBASE_AUTH_EMULATOR_PORT===9099;
if(stageOptIn && (!stageSafe || ROOM_SIDECAR_DEMO_MODE)) throw Error('STAGE_DEMO_REFUSES_NONLOCAL_OR_CONFLICTING_MODE');
let stageFunctions: ReturnType<typeof getFunctions> | undefined;
function StageProofBridge({projectId,...props}:Props) {
  const roomId=props.roomItem?.id;
  const [loaded,setLoaded]=useState<{key:string;uid:string;room:RoomProgressItem}|null>(null);
  const [error,setError]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const lock=useRef(false);
  const key=JSON.stringify([projectId,roomId]);
  useEffect(()=>{
    let cancelled=false;
    setLoaded(null);setError('');setUncertain(false);
    if(!props.isOpen)return;
    (async()=>{
      try {
        if(!stageSafe || !navigator.onLine)throw Error('STAGE_REQUIRES_ONLINE');
        if(!projectId || !roomId || [projectId,roomId].some(x=>x.trim()!==x || x.includes('/') || x==='.' || x==='..'))throw Error('STAGE_ROOM_REQUIRED');
        const uid=getCurrentRealFirebaseUser()?.uid;
        if(!uid)throw Error('STAGE_AUTH_REQUIRED');
        const snap=await getDocFromServer(doc(db,'projects',projectId,'rooms',roomId));
        const row=snap.data();
        if(!snap.exists() || snap.metadata.fromCache || snap.metadata.hasPendingWrites || !row ||
           row.id!==roomId || row.deleted===true || row.deletedAt!=null || row.subItemProgressMigrated===true ||
           !Object.hasOwn(row,'quantityFormulaSettings') || !Array.isArray(row.subItems) || !row.subItems.length ||
           !Number.isSafeInteger(row.revision) || row.revision<1 || !Number.isSafeInteger(row.updatedAt) ||
           getCurrentRealFirebaseUser()?.uid!==uid)throw Error('STAGE_UNVERIFIED_ROOM');
        if(!cancelled)setLoaded({key,uid,room:{...row,id:roomId} as RoomProgressItem});
      }catch(err){if(!cancelled)setError(err instanceof Error?err.message:String(err));}
    })();
    return ()=>{cancelled=true};
  },[props.isOpen,projectId,roomId,key]);
  if(!props.isOpen)return null;
  const current=loaded?.key===key?loaded:null;
  if(!current || uncertain)return <div role="dialog" aria-label="QA tiến độ phòng" className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/60 p-4">
    <div className="max-w-md rounded-xl bg-white p-5 text-slate-800 shadow-xl">
      <p>{uncertain?'Chưa xác nhận kết quả lưu. Đóng và mở lại từ máy chủ; không lưu lại tự động.':error?'Tạm khóa chỉnh sửa QA: '+error:'Đang đọc phòng từ máy chủ Emulator...'}</p>
      <button type="button" className="mt-4 rounded bg-slate-800 px-4 py-2 text-white" onClick={props.onClose}>Đóng</button>
    </div>
  </div>;
  const save=async(edited:Parameters<Props['onSaveRoom']>[0])=>{
    if(lock.current || !stageSafe || !navigator.onLine || getCurrentRealFirebaseUser()?.uid!==current.uid)throw Error('STAGE_SAVE_UNAVAILABLE');
    if(edited.id!==current.room.id)throw Error('STAGE_IDENTITY_CHANGED');
    const patches=planTrustedStageEdits(current.room,edited.subItems||[],props.teams||[]);
    if(!patches.length)return;
    lock.current=true;
    try{
      if(!stageFunctions){
        stageFunctions=getFunctions(firebaseApp,'asia-southeast1');
        connectFunctionsEmulator(stageFunctions,'127.0.0.1',5001);
      }
      const callable=httpsCallable<unknown,{roomId:string;revision:number;updatedAt:number}>(stageFunctions,'hnlRoomStageProgressProofV1',{timeout:25000});
      const ack=(await callable({projectId,roomId:current.room.id,expectedRevision:current.room.revision,expectedUpdatedAt:current.room.updatedAt,patches})).data;
      if(ack?.roomId!==current.room.id || ack.revision!==(current.room.revision||0)+1 ||
         !Number.isSafeInteger(ack.updatedAt) || ack.updatedAt<=current.room.updatedAt ||
         getCurrentRealFirebaseUser()?.uid!==current.uid)throw Error('STAGE_ACK_UNVERIFIED');
    }catch(err){setUncertain(true);throw err}
    finally{lock.current=false}
  };
  return <RoomHighlightModal {...props} key={key} roomItem={current.room} structureReadOnly trustedStageOnly
    onSaveRoom={save} onAddInventory={undefined} onDeleteRoom={undefined} onStartRedraw2Point={undefined}
    onStartDrawOnMap={undefined} onStartCountOnMap={undefined} onMeasureBasicRoom={undefined}/>;
}
export function RoomSidecarDemoBridge(props:Props){
  if(stageOptIn)return <StageProofBridge {...props}/>;
  return <LegacySidecarBridge {...props}/>;
}
function LegacySidecarBridge({ projectId, ...props }: Props) {
  const migrated = ROOM_SIDECAR_DEMO_MODE && props.isOpen && props.roomItem?.subItemProgressMigrated === true;
  const key = `${projectId}/${props.roomItem?.id || ''}`;
  const [verified, setVerified] = useState<Verified | null>(null);
  const [loadError, setLoadError] = useState('');
  const saveLock = useRef(false);
  const roomId = props.roomItem?.id;
  useEffect(() => {
    let cancelled = false;
    setVerified(null);
    setLoadError('');
    saveLock.current = false;
    if (!migrated || !roomId) return;
    if (!projectId || !projectId.trim() || !roomId.trim() ||
        [projectId,roomId].some(v => v.includes('/') || v === '.' || v === '..')) {
      setLoadError('ROOM_SIDECAR_INVALID_ID');
      return;
    }
    (async () => {
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('ROOM_SIDECAR_REQUIRES_ONLINE');
        const base = ['projects', projectId, 'rooms', roomId] as const;
        const [roomSnap, p, d] = await Promise.all([
          getDocFromServer(doc(db, ...base)),
          getDocsFromServer(collection(db, ...base, 'subitem_progress')),
          getDocsFromServer(collection(db, ...base, 'subitem_definitions')),
        ]);
        if (!roomSnap.exists() || roomSnap.data().subItemProgressMigrated !== true ||
            roomSnap.data().deleted === true || roomSnap.data().deletedAt != null)
          throw new Error('ROOM_SIDECAR_SERVER_MARKER_MISSING');
        const source = { ...roomSnap.data(), id: roomSnap.id } as RoomProgressItem;
        const progress = p.docs.map(row => ({ ...row.data(), id: row.id } as RoomSidecarProgress));
        const definitions = d.docs.map(row => ({ ...row.data(), id:row.id } as RoomSidecarDefinition));
        const room = overlayMigratedRoomSubItems(source, projectId, progress, definitions);
        if (progress.some(row => !Number.isSafeInteger(row.revision) || (row.revision ?? 0) < 1))
          throw new Error('ROOM_SIDECAR_UNVERIFIED_REVISION');
        if (!cancelled) setVerified({key,room,progress,definitions});
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { cancelled = true; };
  }, [migrated, projectId, roomId, key]);

  if (!migrated) return <RoomHighlightModal {...props} />;
  const current = verified?.key === key ? verified : null;
  if (!current) {
    return <div role="dialog" aria-label="Đối chiếu tiến độ Căn / Phòng" className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/60 p-4">
      <div className="max-w-md w-full rounded-xl bg-white p-5 text-sm text-slate-800 shadow-xl">
        <div className="font-bold mb-2">Đang đối chiếu tiến độ từ Firebase Emulator</div>
        <p>{loadError ? `Tạm khóa chỉnh sửa: ${loadError}` : 'Chỉ mở chỉnh sửa khi dữ liệu hạng mục và tiến độ máy chủ đầy đủ, khớp ID.'}</p>
        <button type="button" className="mt-4 rounded-lg bg-slate-800 text-white px-4 py-2" onClick={props.onClose}>Đóng</button>
      </div>
    </div>;
  }
  const save = async (room: Parameters<Props['onSaveRoom']>[0]) => {
    if (saveLock.current) throw new Error('ROOM_SIDECAR_SAVE_IN_PROGRESS');
    saveLock.current = true;
    try {
      const edits = planDemoRoomSidecarSave(current.room, room, current.progress, current.definitions);
      if (edits.length) await updateMigratedRoomSubItemsProgressAtomic(projectId, current.room.id, edits);
      // No optimistic legacy parent write, no direct subItems overwrite.
    } finally {
      saveLock.current = false;
    }
  };
  return <RoomHighlightModal {...props} roomItem={current.room} structureReadOnly onSaveRoom={save} />;
}
