import React from 'react';
import {createRoot} from 'react-dom/client';
import {ProjectPhotoLibrary} from '../../../src/components/ProjectPhotoLibrary';
import {APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID,signInWithEmulatorTestAccount} from '../../../src/lib/firebaseBase';
import type {LibraryParents} from '../../../src/utils/projectPhotoLibrary';
import '../../../src/index.css';
if(APP_ENVIRONMENT!=='DEV'||!FIREBASE_EMULATOR_ENABLED||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev')throw Error('Isolated emulator only');
const params=new URLSearchParams(location.search);
if(params.get('dark')==='1')document.documentElement.dataset.hnlTheme='dark';
const role=params.get('role')==='EDITOR'?'EDITOR':'VIEWER';
const projectId=params.get('project')==='B'?'library-golden-B':params.get('project')==='C'?'library-golden-C':'library-golden-A';
const parents:LibraryParents={
 crewRecords:[{id:'C',date:'2026-12-16',teamName:'Đội 1',leaderName:'Test',workerCount:2,taskDescription:'Khung xương',notes:'Ghi chú đội',floorId:'F'}],
 defects:[{id:'D',floorId:'F',floorName:'Tầng 1',category:'Khác',x:20,y:20,description:'Sửa lỗi',severity:'Thấp',assignedTo:'Đội 2',status:'Đang sửa',createdAt:'2026-12-16'}],
 inventory:[{id:'I',type:'out',materialName:'Tấm',unit:'tấm',quantity:2,location:'Kho',handler:'Test',date:'2026-12-16',notes:'Phiếu xuất'}],
 floorPlans:[{id:'F',floorName:'Tầng 1',imageUrl:'',uploadedAt:'2026-12-16',imageRevision:1,imageCloudRevision:1,storageProvider:'firestore-fallback',cloudFileId:'firestore:F',imageMimeType:'image/png',imageFileSize:68}],
};
const root=createRoot(document.getElementById('root')!);
root.render(<p>Đăng nhập kiểm thử</p>);
signInWithEmulatorTestAccount(role).then(user=>root.render(<ProjectPhotoLibrary {...parents} floorPlans={projectId==='library-golden-C'?[]:parents.floorPlans} projectId={projectId} accessUid={user.uid} projectName="Dự án thử"/>)).catch(e=>root.render(<p role="alert">{String(e)}</p>));
