import React from 'react';
import {createRoot} from 'react-dom/client';
import {GlobalConfirmModal} from '../../../src/components/GlobalConfirmModal';
import {GoogleConfigTab} from '../../../src/components/GoogleConfigTab';
import {ProjectPhotoLibrary} from '../../../src/components/ProjectPhotoLibrary';
import {QuickViewBar,QuickViewSortToolbar} from '../../../src/components/QuickViewSortToolbar';
import {QuickSortBar} from '../../../src/components/QuickSortBar';
import {useViewPreferences} from '../../../src/hooks/useViewPreferences';
import {APP_ENVIRONMENT,FIREBASE_EMULATOR_ENABLED,FIREBASE_EMULATOR_PROJECT_ID,signInWithEmulatorTestAccount} from '../../../src/lib/firebaseBase';
import type {LibraryParents} from '../../../src/utils/projectPhotoLibrary';
import '../../../src/index.css';
if(APP_ENVIRONMENT!=='DEV'||!FIREBASE_EMULATOR_ENABLED||FIREBASE_EMULATOR_PROJECT_ID!=='demo-hnl-qltc-dev')throw Error('Isolated emulator only');
const params=new URLSearchParams(location.search);
if(params.get('dark')==='1')document.documentElement.dataset.hnlTheme='dark';
const role=params.get('role')==='ADMIN'?'ADMIN':params.get('role')==='EDITOR'?'EDITOR':'VIEWER';
const projectId=params.get('project')==='B'?'library-golden-B':params.get('project')==='C'?'library-golden-C':'library-golden-A';
const parents:LibraryParents={
 crewRecords:[{id:'C',date:'2026-12-16',teamName:'Đội 1',leaderName:'Test',workerCount:2,taskDescription:'Khung xương',notes:'Ghi chú đội',floorId:'F'}],
 defects:[{id:'D',floorId:'F2',floorName:'Tầng 2',category:'Khác',x:20,y:20,description:'Sửa lỗi',severity:'Thấp',assignedTo:'Đội 2',status:'Đang sửa',createdAt:'2026-12-16'}],
 inventory:[{id:'I',type:'out',materialName:'Tấm',unit:'tấm',quantity:2,location:'Kho',handler:'Test',date:'2026-12-16',notes:'Phiếu xuất'}],
 floorPlans:[{id:'F',floorName:'Tầng 1',imageUrl:'',uploadedAt:'2026-12-16',imageRevision:1,imageCloudRevision:1,storageProvider:'firestore-fallback',cloudFileId:'firestore:F',imageMimeType:'image/png',imageFileSize:68},{id:'F2',floorName:'Tầng 2',imageUrl:'',uploadedAt:'2026-12-16'}],
};
const root=createRoot(document.getElementById('root')!);
const viewLabels={card:'Thẻ',list:'Danh sách'} as const;
function ViewHarness({scope}:{scope:string}){
 const [count,setCount]=React.useState(5);
 const [mode,setMode]=useViewPreferences<'card'|'list'>('hnl:fixture:view:'+scope,viewLabels,'card');
 const [order,setOrder]=React.useState<'asc'|'desc'>('asc');
 return <main><button onClick={()=>setCount(v=>v===5?6:5)}>Đổi số lượng</button><p data-hnl-fixture-view-mode>{mode}</p><QuickViewSortToolbar itemCount={count}
 view={<QuickViewBar labels={viewLabels} value={mode} onChange={setMode}/>}
 sort={<QuickSortBar itemCount={count} options={[{key:'name',label:'Tên'}]} activeKey="name" order={order} onChange={(_k,o)=>setOrder(o)}/>}/></main>;
}
if(params.get('viewHarness')==='1')root.render(<ViewHarness scope={params.get('scope')==='B'?'B':'A'}/>);
else {
root.render(<p>Đăng nhập kiểm thử</p>);
signInWithEmulatorTestAccount(role).then(user=>root.render(<>{params.get('settings')==='1'?
  <GoogleConfigTab projectName="Dự án thử" setProjectName={()=>{}} contractorName="" setContractorName={()=>{}} inspectorName="" setInspectorName={()=>{}} projectLocation="" setProjectLocation={()=>{}} floorPlans={[...parents.floorPlans]} structureConfig={{enabled:false,label:'Khu',groups:[],defaultGroupId:''}} onSyncAll={async()=>({success:true})} isSyncing={false} fullAppData={parents} driveSyncStatus="idle" driveLastSyncTime={null} autoSyncEnabled={false} setAutoSyncEnabled={()=>{}} onDriveSyncUp={async()=>({success:true})} onDriveSyncDown={async()=>({success:true})} activeProjectId={projectId} userRole={role} roleResolved photoLibraryAccessUid={user.uid} trashReadReady/>
  :<ProjectPhotoLibrary {...parents} userRole={role} floorPlans={projectId==='library-golden-C'?[]:parents.floorPlans} projectId={projectId} accessUid={user.uid} projectName="Dự án thử"/>}<GlobalConfirmModal/></>)).catch(e=>root.render(<p role="alert">{String(e)}</p>));

}
