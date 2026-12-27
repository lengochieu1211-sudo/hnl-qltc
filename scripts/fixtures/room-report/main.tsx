import React from 'react';
import { createRoot } from 'react-dom/client';
import { ExportPdfModal } from '../../../src/components/ExportPdfModal';
import { plan,catalog,room,polygon } from './data';
import {buildWeightConfig} from '../../../src/utils/projectChildProgressWeights';
import type {ChildCatalogBackupProject,ProjectChildCatalogItem} from '../../../src/utils/projectChildCatalog';
import '../../../src/index.css';
const withCatalog=new URLSearchParams(location.search).has('catalog');
const viewer=new URLSearchParams(location.search).has('viewer');
const childItems:ProjectChildCatalogItem[]=[
 {id:'C1',parentId:'CAT',name:'Ty trần',originName:'Ty trần',unit:'bộ',archived:false,revision:1},
 {id:'C2',parentId:'CAT',name:'Tấm 0',originName:'Tấm 0',unit:'cái',archived:false,revision:1},
 {id:'C6',parentId:'CAT',name:'Tên <kiểm tra>',originName:'Tên <kiểm tra>',unit:'m²',archived:false,revision:1},
 {id:'C3',parentId:'LEN',name:'Len viền',originName:'Len viền',unit:'m',archived:false,revision:1},
 {id:'C4',parentId:'LEN',name:'Chưa nhập KL',originName:'Chưa nhập KL',unit:'m',archived:false,revision:1},
];
const configs=[buildWeightConfig('CAT',{C1:'33.33',C2:'33.33',C6:'33.34'},childItems,0)!,buildWeightConfig('LEN',{C3:'40',C4:'60'},childItems,0)!];
const verified:ChildCatalogBackupProject={projectId:'report-fixture',items:childItems,rates:[
 {childId:'C1',parentId:'CAT',unit:'bộ',amount:13000,revision:1},
 {childId:'C2',parentId:'CAT',unit:'cái',amount:0,revision:1},
],progressWeights:configs};
const linked={...room,subItems:room.subItems?.map(sub=>sub.id==='S5'?sub:{...sub,childCatalogId:'C'+sub.id.slice(1)})};
createRoot(document.getElementById('root')!).render(<ExportPdfModal isOpen onClose={()=>{}} projectName="Fixture" userRole={viewer?'VIEWER':'ADMIN'} defects={[]} checklist={[]} floorPlans={[plan]} roomProgressList={[withCatalog?linked:room,polygon]} workVolumes={catalog}
  activeProjectId={withCatalog?'report-fixture':undefined}
  progressWeights={withCatalog?{catalog:childItems,configs:new Map(configs.map(cfg=>[cfg.parentId,cfg]))}:undefined}
  loadChildReportCatalog={withCatalog?async()=>verified:undefined}/>);
