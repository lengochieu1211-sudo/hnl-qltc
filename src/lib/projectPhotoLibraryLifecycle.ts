// Online-only library mutations. Firestore is authoritative; never enqueue a local
// tombstone, write a parent record, or physically delete a binary.
import { collection, doc, getDocFromServer, getDocsFromServer, runTransaction } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser, saveProjectAuditLog, fetchProjectUserRoleFromCloud } from './firebase';
import { normalizeTrashSettings } from './trash';
import { verifyBinaryObjectReady } from './binaryStorage';
import { getDeviceId, getDeviceName } from '../utils/deviceIdentity';
import { getProjectPhotos, isPhotoSharedCloudReady, mergeCloudPhotoMetadata, type PhotoAttachment } from '../utils/photoStorage';
import { libraryParentCollection, photoTrashRecoverable, type LibraryRow, type LibraryMutation } from '../utils/projectPhotoLibrary';

function matchesVersion(photo: PhotoAttachment, expected: LibraryRow['photo']) {
  return photo.id === expected.id && photo.projectId === expected.projectId &&
    photo.entityType === expected.entityType && photo.entityId === expected.entityId &&
    photo.category === expected.category && Number(photo.revision || 0) === Number(expected.revision || 0) &&
    Number(photo.updatedAt || 0) === Number(expected.updatedAt || 0) &&
    Boolean(photo.deleted || photo.deletedAt) === Boolean(expected.deleted || expected.deletedAt);
}
async function verifyRetainedBinary(projectId:string, photo:PhotoAttachment) {
  const provider=String(photo.storageProvider || '');
  const path=String(photo.storagePath || '');
  if (provider==='r2' || provider==='firebase-storage') {
    // Never probe a pointer that is not scoped to this exact project and attachment.
    const parts=path.split('/');
    if (parts.length!==7 || parts[0]!=='projects' || parts[1]!==projectId || parts[2]!=='media' ||
        parts[3]!==photo.entityType || parts[4]!==photo.entityId ||
        !(parts[5]===photo.id || parts[5].startsWith(photo.id+'--')) || !/^original\.[a-z0-9]+$/i.test(parts[6]))return false;
    return verifyBinaryObjectReady(provider,path,Number(photo.fileSize || 0) || undefined,photo.storageMd5Hash || undefined);
  }
  const count=Number(photo.chunkCount || 0);
  if (Number.isSafeInteger(count) && count>0 && count<=500) {
    const chunks=await getDocsFromServer(collection(db,'projects',projectId,'photos',photo.id,'chunks'));
    const indexes=chunks.docs.map(d=>Number(d.data().index)).sort((a,b)=>a-b);
    return indexes.length===count && indexes.every((v,i)=>v===i) &&
      chunks.docs.every(d=>!d.metadata.hasPendingWrites && d.data().data?.toUint8Array?.().byteLength>0);
  }
  return false;
}

export async function mutateLibraryPhoto(projectId:string, uid:string, row:LibraryRow, operation:LibraryMutation, active:()=>boolean):Promise<PhotoAttachment> {
  const ensure=()=>{
    const user=getCurrentRealFirebaseUser();
    if(!navigator.onLine || !active() || !user || user.isAnonymous || user.uid!==uid)throw Error('Phiên truy cập đã thay đổi hoặc mất mạng.');
    return user;
  };
  const parentCollection=libraryParentCollection(row);
  if(!parentCollection || row.photo.projectId!==projectId)throw Error('Ảnh không thuộc phạm vi thao tác.');
  const actor=ensure();
  if(operation!=='delete'){
    const role=await fetchProjectUserRoleFromCloud(projectId,actor);
    if(!role.allowed||!role.isCloudSynced||role.verification!=='verified'||role.role!=='ADMIN')throw Error('Chỉ ADMIN đã xác minh được thao tác Thùng rác.');
  }
  const ref=doc(db,'projects',projectId,'photos',row.photo.id);
  const parentRef=doc(db,'projects',projectId,parentCollection,row.photo.entityId);
  const local=(await getProjectPhotos(projectId,true)).find(p=>p.id===row.photo.id);
  if(local && (local.binaryUploadState==='pending' || Number(local.updatedAt||0)>Number(row.photo.updatedAt||0)))throw Error('Ảnh có thay đổi chưa đồng bộ. Hãy đồng bộ rồi thử lại.');
  ensure();
  if(operation==='restore') {
    const snap=await getDocFromServer(ref);ensure();
    if(!snap.exists()||snap.metadata.hasPendingWrites||!matchesVersion(snap.data() as PhotoAttachment,row.photo)||!photoTrashRecoverable(snap.data() as PhotoAttachment))throw Error('Ảnh đã thay đổi. Hãy tải lại thư viện.');
    if(!await verifyRetainedBinary(projectId,snap.data() as PhotoAttachment))throw Error('Chưa xác minh được tệp ảnh còn lưu trên Cloud.');
    ensure();
  }
  const result=await runTransaction(db,async transaction=>{
    ensure();
    const snap=await transaction.get(ref);
    const parent=operation==='purge'?null:await transaction.get(parentRef);
    const settings=operation==='delete'?await transaction.get(doc(db,'projects',projectId,'settings','shared')):null;
    const user=ensure();
    if(!snap.exists()||snap.metadata.hasPendingWrites||!matchesVersion(snap.data() as PhotoAttachment,row.photo))throw Error('Ảnh đã thay đổi. Hãy tải lại thư viện.');
    const photo=snap.data() as PhotoAttachment;
    if(operation!=='purge' && (!parent?.exists()||parent.metadata.hasPendingWrites||parent.data().deleted||parent.data().deletedAt!=null||
       (parent.data().id && parent.data().id!==row.photo.entityId)))throw Error('Bản ghi gốc không còn hiệu lực.');
    const deleted=Boolean(photo.deleted || photo.deletedAt);
    if(operation==='delete' ? (deleted || !isPhotoSharedCloudReady(photo) || photo.binaryUploadState==='deleted') : !photoTrashRecoverable(photo))throw Error('Trạng thái ảnh đã thay đổi.');
    const now=Math.max(Date.now(),Number(photo.updatedAt||0)+1);
    // Discard in the same version-checked transaction, without deleting a shared
    // object or its parent. Strip recovery pointers so previous library versions
    // cannot restore by probing the retained binary. Preserve them in an audit
    // field for a future verified storage cleanup.
    const trashSettings=normalizeTrashSettings(settings?.data()?.trash);
    const patch=operation==='purge'?{
      trashDiscardedAt:now,trashDiscardedByUid:uid,
      trashDiscardedBinary:{storageProvider:photo.storageProvider||'',storagePath:photo.storagePath||'',thumbnailPath:photo.thumbnailPath||'',cloudFileId:photo.cloudFileId||'',cloudUrl:photo.cloudUrl||'',chunkCount:photo.chunkCount||0},
      storagePath:'',thumbnailPath:'',cloudFileId:'',cloudUrl:'',chunkCount:0,
      binaryUploadState:'deleted',revision:Math.max(1,Number(photo.revision||0)+1),updatedAt:now,updatedByUid:uid,updatedByEmail:user.email||'',
    }:{
      photoTrashExpiresAt:operation==='delete'?now+(trashSettings.enabled?trashSettings.retentionDays:0)*86400000:null,
      ...(operation==='delete'&&!trashSettings.enabled?{trashDiscardedAt:now,trashDiscardedByUid:uid}:{}),
      deleted:operation==='delete',deletedAt:operation==='delete'?now:null,
      deletedByUid:operation==='delete'?uid:null,deletedBy:operation==='delete'?uid:null,
      binaryUploadState:operation==='delete'?'deleted':'ready',
      revision:Math.max(1,Number(photo.revision||0)+1),updatedAt:now,
      updatedByUid:uid,updatedByEmail:user.email||'',updatedByDeviceId:getDeviceId(),updatedByDeviceName:getDeviceName(),
    };
    ensure();transaction.update(ref,patch);
    return {...photo,...patch};
  });
  // Cached metadata is a projection of the committed server result, not a second
  // deletion path. The existing realtime subscription also reconciles other devices.
  if(active() && getCurrentRealFirebaseUser()?.uid===uid) {
    await mergeCloudPhotoMetadata(projectId,[result],[result]).catch(()=>{});
    if(active() && getCurrentRealFirebaseUser()?.uid===uid)void saveProjectAuditLog(projectId,{action:'PHOTO_CHANGE',description:(operation==='delete'?'Xóa':operation==='purge'?'Dọn khỏi Thùng rác':'Khôi phục')+' ảnh '+result.id+' · '+result.entityType+' · '+result.entityId,module:'photo-library'}).catch(()=>{});
  }
  return result;
}
