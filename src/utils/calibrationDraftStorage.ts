import type {Point2D} from '../types';
export type CalibrationDraftScope={uid:string;projectId:string;floorId:string};
export type CalibrationDraftRecord={version:1;source:string;points:Point2D[];distance:string;state:'editing'|'submitted';savedAt:number};
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&v.trim()===v;
export function calibrationDraftKey(scope:CalibrationDraftScope|null|undefined):string|null{
 if(!scope||![scope.uid,scope.projectId,scope.floorId].every(validId)||scope.projectId==='default')return null;
 return 'hnl:calibration-draft:v1:'+JSON.stringify([scope.uid,scope.projectId,scope.floorId]);
}
export function parseCalibrationDraft(raw:string|null):CalibrationDraftRecord|null{
 if(!raw||raw.length>8192)return null;
 try{
  const d=JSON.parse(raw);
  if(!d||d.version!==1||typeof d.source!=='string'||!d.source||d.source.length>4096||!Array.isArray(d.points)||d.points.length>2||
   !d.points.every((p:Point2D)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=100&&p.y>=0&&p.y<=100)||
   typeof d.distance!=='string'||d.distance.length>64||!['editing','submitted'].includes(d.state)||!Number.isSafeInteger(d.savedAt)||d.savedAt<0)return null;
  return {version:1,source:d.source,points:d.points.map((p:Point2D)=>({x:p.x,y:p.y})),distance:d.distance,state:d.state,savedAt:d.savedAt};
 }catch{return null;}
}
export function readCalibrationDraft(key:string|null):CalibrationDraftRecord|null{
 if(!key)return null;
 try{return parseCalibrationDraft(localStorage.getItem(key));}catch{return null;}
}
/** No images, credentials, room quantities or queued cloud mutations are stored. */
export function persistCalibrationDraft(key:string|null,record:CalibrationDraftRecord):boolean{
 if(!key)return false;
 try{const raw=JSON.stringify(record);if(!parseCalibrationDraft(raw))return false;
  // A pending submit must not be replaced by a newer image revision or another draft.
  if(readCalibrationDraft(key)?.state==='submitted')return false;
  localStorage.setItem(key,raw);return localStorage.getItem(key)===raw;}catch{return false;}
}
export function clearCalibrationDraft(key:string|null):void{if(key)try{localStorage.removeItem(key);}catch{/* no business data mutation */}}

/** Clear only the exact submitted snapshot acknowledged by this attempt, never a newer draft. */
export function acknowledgeCalibrationDraft(key:string|null,record:CalibrationDraftRecord):boolean{
 if(!key||record.state!=='submitted')return false;
 try{const current=readCalibrationDraft(key);if(!current||JSON.stringify(current)!==JSON.stringify(record))return false;
  localStorage.removeItem(key);return localStorage.getItem(key)===null;}catch{return false;}
}
