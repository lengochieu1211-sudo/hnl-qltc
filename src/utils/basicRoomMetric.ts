import type { FloorPlan, Point2D, RoomProgressItem } from '../types';
import { getValidFloorMetricCalibration } from './floorMetricCalibration.ts';
import { evaluateRoomQuantityFormula, type QuantityVariables } from './roomQuantityFormula.ts';
import { normalizeUnit, areSameUnit } from './unitUtils.ts';

export type BasicRoomMetricSource = 'area' | 'perimeter' | 'linear';
export type BasicMetricResult = {valid:true;value:number;unit:'m'|'m²'} | {valid:false;reason:string};
const bad = (reason:string) => ({valid:false as const,reason});
const EPS=1e-7;
const same=(a:Point2D,b:Point2D)=>Math.abs(a.x-b.x)<EPS&&Math.abs(a.y-b.y)<EPS;
const cross=(a:Point2D,b:Point2D,c:Point2D)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const inside=(p:Point2D)=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x<=100+EPS&&p.y<=100+EPS;
const on=(a:Point2D,b:Point2D,p:Point2D)=>Math.abs(cross(a,b,p))<EPS&&p.x>=Math.min(a.x,b.x)-EPS&&p.x<=Math.max(a.x,b.x)+EPS&&p.y>=Math.min(a.y,b.y)-EPS&&p.y<=Math.max(a.y,b.y)+EPS;
function intersects(a:Point2D,b:Point2D,c:Point2D,d:Point2D){
 const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);
 return ((x>EPS&&y< -EPS||x< -EPS&&y>EPS)&&(z>EPS&&w< -EPS||z< -EPS&&w>EPS))||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
/** Basic only: saved closed room boundary or explicit open path. No advanced shapes. */
export function measureBasicRoomQuantity(floor:FloorPlan,room:RoomProgressItem,image:{width:number;height:number},source:BasicRoomMetricSource):BasicMetricResult{
 if(room.floorId!==floor.id||room.deletedAt!=null||room.positionLocked||room.inspectionStatus==='Đạt nghiệm thu')return bad('Phòng đã khóa, đã chốt hoặc khác mặt bằng.');
 const calibration=getValidFloorMetricCalibration(floor,image);if(calibration.valid===false)return calibration;
 if(room.isPolyline&&source!=='linear')return bad('Tuyến hở chỉ hỗ trợ chiều dài L.');
 if(!room.isPolyline&&(![room.x,room.y,room.width,room.height].every(Number.isFinite)||room.width<=0||room.height<=0||room.x<0||room.y<0||room.x+room.width>100+EPS||room.y+room.height>100+EPS))return bad('Biên phòng không hợp lệ.');
 const raw=room.points?.length?room.points:room.isPolyline?[]:[{x:room.x,y:room.y},{x:room.x+room.width,y:room.y},{x:room.x+room.width,y:room.y+room.height},{x:room.x,y:room.y+room.height}];
 if(raw.length>129||!raw.every(inside))return bad('Biên phòng hoặc tuyến đo không hợp lệ.');
 const pts:Point2D[]=[];for(const p of raw){if(!pts.length||!same(pts[pts.length-1],p))pts.push(p);}
 if(room.isPolyline){if(pts.length<2||pts.length>128||same(pts[0],pts[pts.length-1]))return bad('Cần tuyến hở có hai điểm khác nhau.');}
 else {
  if(pts.length>3&&same(pts[0],pts[pts.length-1]))pts.pop();
  if(pts.length<3||pts.length>128||pts.some(p=>p.x<room.x-EPS||p.y<room.y-EPS||p.x>room.x+room.width+EPS||p.y>room.y+room.height+EPS))return bad('Biên khép kín không hợp lệ.');
  for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
   if(j===i+1||(i===0&&j===pts.length-1))continue;
   if(intersects(pts[i],pts[(i+1)%pts.length],pts[j],pts[(j+1)%pts.length]))return bad('Biên phòng tự giao nhau.');
  }
 }
 const scale=calibration.value.metresPerPixel;
 const pixelDistance=(a:Point2D,b:Point2D)=>Math.hypot((a.x-b.x)*image.width/100,(a.y-b.y)*image.height/100);
 const area=room.isPolyline?0:Math.abs(pts.reduce((s,p,i)=>{const n=pts[(i+1)%pts.length];return s+p.x*n.y-n.x*p.y;},0))*image.width*image.height/20000;
 if(!room.isPolyline&&(!Number.isFinite(area)||area<=0))return bad('Diện tích biên phòng không hợp lệ.');
 if(source==='area'){
  const value=area*scale*scale;return Number.isFinite(value)&&value>0?{valid:true,value,unit:'m²'}:bad('Diện tích không hợp lệ.');
 }
 let length=0;for(let i=1;i<pts.length;i++)length+=pixelDistance(pts[i-1],pts[i]);if(!room.isPolyline)length+=pixelDistance(pts[pts.length-1],pts[0]);
 const value=length*scale;return length>=2&&Number.isFinite(value)&&value>0?{valid:true,value,unit:'m'}:bad('Đoạn đo quá ngắn hoặc không hợp lệ.');
}

export const normalizeBasicFormula=(raw:string)=>raw.trim().replace(/^=/,'').replace(/[xX]/g,'*').replace(/:/g,'/');
export const basicFormulaNames=(raw:string):string[]=>normalizeBasicFormula(raw).toUpperCase().match(/[A-Z]+/g)||[];
/** DEV-equivalent S/P/L semantics; explicit formulas may include unit conversion factors. */
export function evaluateBasicMeasuredFormula(raw:string,unit:string,measure:(source:BasicRoomMetricSource)=>BasicMetricResult,parent?:number){
 const expression=normalizeBasicFormula(raw),names=basicFormulaNames(raw),upper=expression.toUpperCase();
 const vars:QuantityVariables={};const u=normalizeUnit(unit);
 if(upper==='S'&&!areSameUnit(u,'m²'))return bad('S là diện tích m²; cần công thức quy đổi nếu dùng ĐVT khác.');
 if((upper==='P'||upper==='L')&&!['m','md'].includes(u.toLowerCase()))return bad('P/L là chiều dài m hoặc md; cần công thức quy đổi nếu dùng ĐVT khác.');
 for(const [name,source] of [['S','area'],['P','perimeter'],['L','linear']] as const){
  if(!names.includes(name))continue;
  const result=measure(source);if(result.valid===false)return result;vars[name]=result.value;
 }
 if(names.includes('KL')){if(typeof parent!=='number'||!Number.isFinite(parent)||parent<0)return bad('Chưa có KL chính hợp lệ.');vars.KL=parent;}
 const result=evaluateRoomQuantityFormula(expression,vars);if(result.valid===false)return result;
 const value=names.length?Math.round(result.value*100)/100:result.value;
 return Number.isFinite(value)?{valid:true as const,value}:bad('Kết quả vượt giới hạn.');
}
