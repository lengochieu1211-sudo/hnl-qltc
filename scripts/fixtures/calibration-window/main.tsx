import React from 'react';
import {createRoot} from 'react-dom/client';
import {FloorMetricCalibration} from '../../../src/components/FloorMetricCalibration';
import {createFloorMetricCalibration} from '../../../src/utils/highlightMetricGeometry';
import type {FloorPlan,RoomProgressItem,WorkVolume} from '../../../src/types';
import '../../../src/index.css';
const floor:FloorPlan={id:'F1',floorName:'Tầng mẫu',imageUrl:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="#eee"/><path d="M0 250H1000M500 0V500" stroke="#888" stroke-width="3"/></svg>'),uploadedAt:'2026-12-23',revision:1,updatedAt:1};
floor.highlightMetricCalibration=createFloorMetricCalibration(floor,{width:1000,height:500},{x:0,y:0},{x:10,y:0},1,10)!;
const work={id:'C1',workCategoryId:'C1',title:'Trần mẫu',floor:floor.floorName,floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:0,status:'Chưa thi công'} as WorkVolume;
const rooms:RoomProgressItem[]=Array.from({length:7},(_,i):RoomProgressItem=>({id:'R'+i,floorId:'F1',floorName:floor.floorName,roomName:'Căn '+(i+1),workCategory:work.title,workCategoryId:work.id,categoryVolumes:{[work.title]:8},categoryVolumeUnits:{[work.title]:'m²'},workVolume:8,volumeUnit:'m²',x:10,y:10,width:40,height:40,points:[],isPolyline:false,revision:1,updatedAt:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Thi công khung',category:work.title,workCategoryId:work.id,status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workVolume:16,volumeUnit:'m²'},{id:'S2',name:'Thi công tấm',category:work.title,workCategoryId:work.id,status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workVolume:8,volumeUnit:'m²'}],quantityFormulaSettings:{'main:id:C1':{expression:'S',auto:true,categoryKey:'id:C1',unit:'m²',value:8},'sub:S1':{expression:'KL*2',auto:true,categoryKey:'id:C1',unit:'m²',value:16},'sub:S2':{expression:'KL',auto:true,categoryKey:'id:C1',unit:'m²',value:8}}}));
function Fixture(){
  const [imageContainer,setImageContainer]=React.useState<HTMLDivElement|null>(null);
  const [ready,setReady]=React.useState(false),[launch,setLaunch]=React.useState<{floorId:string;token:number}|null>(null);
  const fullscreen=new URLSearchParams(location.search).has('fullscreen');
  const [n,advance]=React.useState(0);
  return <div style={{padding:fullscreen?0:'12px'}}>
    {!fullscreen&&<button disabled={!ready} onClick={()=>{advance(n+1);setLaunch({floorId:'F1',token:n+1})}}>Mở đo tỷ lệ</button>}
    <div data-hnl-pc-plan-viewport="true" className="relative overflow-hidden isolate border border-slate-300" style={{width:'100%',height:fullscreen?'100dvh':'min(52dvh, 480px)',minHeight:fullscreen?undefined:320}}>
      {fullscreen&&<div data-hnl-ios-fullscreen-toolbar="true" className="absolute top-0 left-0 z-[80]">
        <button disabled={!ready} data-hnl-metric-calibrate-fullscreen="true" onClick={()=>{advance(n+1);setLaunch({floorId:'F1',token:n+1})}}>Mở đo tỷ lệ</button>
      </div>}
      <div ref={setImageContainer} className="absolute inset-0"><img src={floor.imageUrl} onLoad={()=>setReady(true)} className="w-full h-full"/></div>
      <FloorMetricCalibration floor={floor} imageContainer={imageContainer} rotation={0} zoomScale={1} isFullscreen={fullscreen}
      rooms={rooms} workVolumes={[work]} launch={launch} onLaunchHandled={()=>setLaunch(null)} canSave onSave={()=>{throw Error('unexpected legacy save')}}
      onCommitAdjustment={async req=>{document.body.dataset.commit=JSON.stringify(req);}} objectSnapEnabled={false} objectSnapMidpoints={false} cadGridSnap={false} cadOrtho={false} cadPolar={false}/>
    </div>
  </div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
