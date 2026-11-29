import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {FloorMetricCalibration,type CalibrationSaveResult} from '../../../src/components/FloorMetricCalibration';
import type {FloorPlan} from '../../../src/types';
import '../../../src/index.css';
const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="white"/></svg>');
const floor={id:'F1',floorName:'Tầng 1',imageUrl:image,revision:1,updatedAt:1,uploadedAt:'2026-11-29'} as FloorPlan;
let pending: {resolve:(v:CalibrationSaveResult)=>void,reject:(e:Error)=>void}|null=null;
let calls=0;
function Fixture(){
 const [container,setContainer]=useState<HTMLDivElement|null>(null);
 const [ready,setReady]=useState(false);
 const [launch,setLaunch]=useState(0);
 const [currentFloor,setCurrentFloor]=useState(floor);
 (window as any).fixture={calls:()=>calls,ack:()=>{pending?.resolve({status:'acknowledged'});pending=null;},unconfirmed:()=>{pending?.resolve(undefined);pending=null;},reject:()=>{pending?.reject(new Error('Máy chủ chưa xác nhận'));pending=null;},changeSource:()=>setCurrentFloor(f=>({...f,revision:(f.revision||0)+1}))};
 return <><button id="launch" onClick={()=>setLaunch(i=>i+1)}>Đo tỷ lệ</button><div ref={setContainer} style={{position:'relative',width:'min(100vw,900px)',height:400,background:'#ddd'}}><img src={image} onLoad={()=>setReady(true)} style={{width:'100%',height:'100%'}}/>{ready&&container&&<FloorMetricCalibration floor={currentFloor} imageContainer={container} rotation={0} zoomScale={1} launch={{floorId:'F1',token:launch}} rooms={[]} workVolumes={[]} canSave={true} draftScope={{uid:new URLSearchParams(location.search).get('actor')||'owner',projectId:'fixture-project',floorId:'F1'}} onSave={()=>{calls++;return new Promise<CalibrationSaveResult>((resolve,reject)=>{pending={resolve,reject}})}} objectSnapEnabled={false} objectSnapMidpoints={false} cadGridSnap={false} cadOrtho={false} cadPolar={false}/>}</div></>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
