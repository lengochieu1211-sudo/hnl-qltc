import React from 'react';
import { createRoot } from 'react-dom/client';
import { FloorPlanDefectTab } from '../../../src/components/FloorPlanDefectTab';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';
import '../../../src/styles/desktopWorkspace.css';
import '../../../src/styles/desktopWorkspaceDeep.css';
import '../../../src/styles/desktopWorkspaceCompact.css';
import '../../../src/styles/desktopWorkspacePro.css';
import '../../../src/styles/desktopWorkspaceGeminiModules.css';
const plan:FloorPlan={id:'F1',floorName:'Tầng kiểm thử',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="#f8fafc"/><path d="M80 45H920V430H80ZM80 230H920M400 45V430M710 45V430" fill="none" stroke="#64748b" stroke-width="4"/><text x="130" y="190" fill="#475569" font-size="22">KHU A · MẶT BẰNG MẪU</text></svg>'),uploadedAt:'2026-12-15'};
const first:WorkVolume={id:'C1',workCategoryId:'C1',title:'Hạng mục đang dùng',floor:'Tầng kiểm thử',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const old:WorkVolume={...first,id:'C2',workCategoryId:'C2',title:'Hạng mục sẽ xóa'};
const room:RoomProgressItem={id:'R1',floorId:'F1',floorName:'Tầng kiểm thử',roomName:'Phòng đang dùng',workCategory:first.title,workCategoryId:first.id,categoryVolumes:{[first.title]:25,[old.title]:0},categoryVolumeUnits:{[first.title]:'m²',[old.title]:'m²'},workVolume:25,volumeUnit:'m²',x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Công đoạn còn dùng',category:first.title,workCategoryId:first.id,status:'Chưa làm',workVolume:25,volumeUnit:'m²'},{id:'S2',name:'Công đoạn sẽ xóa',category:old.title,workCategoryId:old.id,status:'Chưa làm',workVolume:0,volumeUnit:'m²'}]};
const second={...room,id:'R2',roomName:'Phòng sẽ xóa',x:45,workCategory:old.title,workCategoryId:old.id,categoryVolumes:{[old.title]:10},subItems:[{...room.subItems![1],id:'S3'}]};
const forbidden=()=>{document.body.dataset.fixtureUnexpectedWrite='true';throw Error('Business write forbidden')};
const floors=[plan];
function Fixture(){
 const [mode,setMode]=React.useState(0);
 const catalog=mode===0?[first,old]:mode===1?[first,{...old,deletedAt:2}]:mode===2?[]:[first,old];
 const rooms=[room,mode===1||mode===2?{...second,deletedAt:2}:second,{...second,id:'LEGACY',roomName:'Phòng xóa cũ',deleted:true}];
 return <><button data-testid="deleted" onClick={()=>setMode(1)}>Test delete</button><button data-testid="empty" onClick={()=>setMode(2)}>Test empty</button><button data-testid="restore" onClick={()=>setMode(3)}>Test restore</button><FloorPlanDefectTab projectId="fixture-active-floor-no-cloud" isActive roleResolved userRole="ADMIN" floorPlans={floors} roomProgressList={rooms} defects={[]} workVolumes={catalog} onAddFloorPlan={forbidden} onUpdateFloorPlan={forbidden} onAddDefect={forbidden} onUpdateDefectStatus={forbidden} onDeleteDefect={forbidden} onSaveRoomProgress={forbidden} onDeleteRoomProgress={forbidden}/></>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
