import React from 'react';
import { createRoot } from 'react-dom/client';
import { RoomHighlightModal } from '../../../src/components/RoomHighlightModal';
import type { RoomProgressItem, WorkVolume } from '../../../src/types';
import '../../../src/index.css';
import '../../../src/styles/desktopWorkspace.css';
import '../../../src/styles/desktopWorkspaceDeep.css';
import '../../../src/styles/desktopWorkspaceCompact.css';
import '../../../src/styles/desktopWorkspacePro.css';
import '../../../src/styles/desktopWorkspaceGeminiModules.css';
const category='Trần kiểm thử';
const work={id:'CAT',workCategoryId:'CAT',title:category,floorId:'F',floorIds:['F'],floor:'Tầng 1',category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'} as WorkVolume;
const room={id:'R',roomName:'Phòng kiểm thử',floorId:'F',floorName:'Tầng 1',workCategory:category,workCategoryId:'CAT',workVolume:25,volumeUnit:'m²',categoryVolumes:{[category]:25},categoryVolumeUnits:{[category]:'m²'},x:10,y:10,width:20,height:20,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',
subItems:[{id:'S1',name:'Khung thử',category,workCategoryId:'CAT',workVolume:50,volumeUnit:'bộ',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu'},{id:'S2',name:'Đã chốt',category,workCategoryId:'CAT',workVolume:8,volumeUnit:'bộ',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu'}],
quantityFormulaSettings:{'main:id:CAT':{expression:'S',value:25,unit:'m²',categoryKey:'id:CAT',auto:true},'sub:S1':{expression:'KL*2',value:50,unit:'bộ',categoryKey:'id:CAT',auto:true}}} as RoomProgressItem;
createRoot(document.getElementById('root')!).render(<RoomHighlightModal isOpen roomItem={room} floorId="F" floorName="Tầng 1" workVolumes={[work]} onClose={()=>{}} onSaveRoom={()=>{document.body.dataset.unexpectedWrite='true';throw Error('Fixture must not save');}} onMeasureBasicRoom={(_room,unit)=>({valid:true,value:unit==='m²'?25:20,unit:unit==='m²'?'m²':'m'})}/>);
