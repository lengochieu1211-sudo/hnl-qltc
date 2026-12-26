import assert from 'node:assert/strict';
import {parseProgressPercentage,buildWeightConfig,isValidWeightConfig,calculateWeightedRoomProgress} from '../src/utils/projectChildProgressWeights.ts';
import type {ProjectChildCatalogItem} from '../src/utils/projectChildCatalog.ts';
import type {RoomSubItem,WorkVolume,RoomProgressItem} from '../src/types.ts';
import {computeWorkVolumeDetailBreakdown,computeDerivedWorkVolumes,getWorkVolumeDisplayProgress} from '../src/utils/workVolumeComputation';
import {progressDisplayPair,roomProgressDisplayPair,summarizeRoomProgressDisplay,summarizeWorkVolumeProgress,progressOriginalQuantityDetail} from '../src/utils/workVolumeProgressDisplay';
const first:ProjectChildCatalogItem={id:'frame',parentId:'P',name:'Khung',originName:'Khung',unit:'m²',archived:false,revision:1};
const second:ProjectChildCatalogItem={id:'board',parentId:'P',name:'Tấm',originName:'Tấm',unit:'m',archived:false,revision:1};
const catalog=[first,second];
const a={id:'a',childCatalogId:'frame',name:'Khung',volumeUnit:'m²',status:'Đã hoàn thành',workVolume:100,teamId:'A',inspectionStatus:'Chưa nghiệm thu'} as RoomSubItem;
const b={id:'b',childCatalogId:'board',name:'Tấm',volumeUnit:'m',status:'Đang làm',workVolume:500,teamId:'B'} as RoomSubItem;
const valid=buildWeightConfig('P',{frame:'40',board:'60'},catalog,0)!;
assert.deepEqual(valid,{parentId:'P',revision:1,basisPoints:{frame:4000,board:6000}});
assert.equal(parseProgressPercentage('12,34'),1234);
assert.equal(parseProgressPercentage('12.34'),1234);
for(const x of ['0','-1','1e2','100.01','10.001','', 'NaN'])assert.equal(parseProgressPercentage(x),null);
assert.equal(buildWeightConfig('P',{frame:'39',board:'60'},catalog,0),null);
assert.equal(buildWeightConfig('P',{frame:'40',board:'60',bad:'1'},catalog,0),null);
assert.equal(buildWeightConfig('P',{frame:'40'},catalog,0),null);
assert.equal(isValidWeightConfig(valid,'OTHER',catalog),false);
assert.equal(isValidWeightConfig(valid,'P',[...catalog,{...first,id:'extra'}]),false);
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',catalog,[a,b],'m²'),{mode:'weighted',assignedBasisPoints:10000,completedBasisPoints:4000,percent:40});
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',catalog,[a,b],'m²',s=>s.teamId==='A'),{mode:'weighted',assignedBasisPoints:4000,completedBasisPoints:4000,percent:100});
assert.equal(calculateWeightedRoomProgress(valid,'P',catalog,[a,b],'m²',s=>s.teamId==='B').mode,'weighted');
assert.equal(calculateWeightedRoomProgress(valid,'P',catalog,[a],'m²').mode,'legacy');
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',catalog,[a,{...b,childCatalogId:undefined}],'m²'),{mode:'legacy',reason:'unlinked-stage'});
const approvedCatalog=[{...first,legacyDisplayApproved:true},{...second,legacyDisplayApproved:true}];
const oldA={...a,childCatalogId:undefined}, oldB={...b,childCatalogId:undefined};
const legacySnapshot=JSON.stringify([oldA,oldB]);
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',approvedCatalog,[oldA,oldB],'m²'),{mode:'weighted',assignedBasisPoints:10000,completedBasisPoints:4000,percent:40});
assert.equal(JSON.stringify([oldA,oldB]),legacySnapshot);
for(const bad of [{...oldA,name:'khác'},{...oldA,volumeUnit:'m'},{...oldA,childCatalogId:'STALE'}])assert.deepEqual(calculateWeightedRoomProgress(valid,'P',approvedCatalog,[bad,oldB],'m²'),{mode:'legacy',reason:'unlinked-stage'});
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',[{...first,legacyDisplayApproved:true},{...second,originName:'Khung',unit:'m²',legacyDisplayApproved:true}],[oldA,oldB],'m²'),{mode:'legacy',reason:'unlinked-stage'});
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',approvedCatalog,[oldA,a,oldB],'m²'),{mode:'legacy',reason:'duplicate-stage'});
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',catalog,[a,a,b],'m²'),{mode:'legacy',reason:'duplicate-stage'});
assert.deepEqual(calculateWeightedRoomProgress(undefined,'P',catalog,[a,b],'m²'),{mode:'legacy',reason:'not-configured'});
assert.deepEqual(calculateWeightedRoomProgress(valid,'P',catalog,[a,{...b,status:'Đã hoàn thành'}],'m²'),{mode:'weighted',assignedBasisPoints:10000,completedBasisPoints:10000,percent:100});
assert.equal(a.workVolume,100); assert.equal(b.workVolume,500);
assert.equal(a.inspectionStatus,'Chưa nghiệm thu');
console.log('PASS child-progress-weight golden: exact 100, decimal locale, no zero, no normalization, mixed units, team scope, completion independent of acceptance, immutable quantities.');

const parent:WorkVolume={id:'P',workCategoryId:'P',title:'Trần',floor:'F1',floorId:'F1',floorIds:['F1'],category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:1000,status:'Chưa thi công'};
const room:RoomProgressItem={id:'R1',floorId:'F1',floorName:'F1',roomName:'R1',categoryVolumes:{P:100},x:0,y:0,width:1,height:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,volumeUnit:'m²',subItems:[{...a,category:'Trần',workCategoryId:'P'},{...b,category:'Trần',workCategoryId:'P'}]};
const legacy=computeWorkVolumeDetailBreakdown(parent,[parent],[room]);
const weighted=computeWorkVolumeDetailBreakdown(parent,[parent],[room],[],undefined,{catalog,configs:new Map([['P',valid]])});
assert.equal(legacy.totalActual,50);
assert.equal(weighted.totalActual,legacy.totalActual,'financial legacy quantity unchanged');
assert.equal(weighted.totalProgressEquivalentActual,40);
assert.equal(weighted.totalProgressEquivalentAssigned,100);
assert.equal(weighted.rows[0].progressPercent,40);
assert.equal(computeDerivedWorkVolumes([parent],[room])[0].actual,50);
const teamWeighted=computeWorkVolumeDetailBreakdown(parent,[parent],[room],[],id=>id==='A',{catalog,configs:new Map([['P',valid]])});
assert.equal(teamWeighted.totalProgressEquivalentActual,40);
assert.equal(teamWeighted.totalProgressEquivalentAssigned,40);
assert.equal(teamWeighted.rows[0].progressPercent,100);
const broken=computeWorkVolumeDetailBreakdown(parent,[parent],[{...room,subItems:[{...room.subItems![0],childCatalogId:undefined},room.subItems![1]]}],[],undefined,{catalog,configs:new Map([['P',valid]])});
assert.equal(broken.totalProgressEquivalentActual,50);
assert.equal(broken.rows[0].weightReason,'unlinked-stage');
assert.equal(broken.fallbackRows,1);
assert.equal(broken.weightedRows,0);
const approvedLegacy=computeWorkVolumeDetailBreakdown(parent,[parent],[{...room,subItems:[{...room.subItems![0],childCatalogId:undefined},{...room.subItems![1],childCatalogId:undefined}]}],[],undefined,{catalog:approvedCatalog,configs:new Map([['P',valid]])});
assert.equal(approvedLegacy.totalActual,legacy.totalActual);
assert.equal(approvedLegacy.totalProgressEquivalentActual,40);
assert.equal(approvedLegacy.weightedRows,1);
console.log('PASS approved exact legacy alias read-only progress; stale/ambiguous/unapproved aliases denied, physical unchanged.');
console.log('PASS actual integration: parent 40% vs legacy 50%, old financial quantity retained, team 40/40 not 100 physical, unlinked fallback flagged.');
import * as XLSX from 'xlsx';
import {exportAllToExcelBase64} from '../src/utils/excelExport';
import {readChildCatalogBackupProject} from '../src/utils/projectChildCatalog';
const backed={projectId:'project',items:catalog,rates:[],progressWeights:[valid]};
const raw=(p:unknown)=>({projectChildCatalogBackup:{schemaVersion:1,projects:[p]}});
assert.deepEqual(readChildCatalogBackupProject(raw(backed),'project'),backed);
assert.throws(()=>readChildCatalogBackupProject(raw({...backed,progressWeights:[{...valid,basisPoints:{frame:4000,board:5000}}]}),'project'));
assert.throws(()=>readChildCatalogBackupProject(raw({...backed,progressWeights:[valid,valid]}),'project'));
assert.equal(readChildCatalogBackupProject(raw(backed),'other'),undefined);
const excel=exportAllToExcelBase64({
 projectName:'Weight Golden',inventory:[],materialNorms:[],workVolumes:[{...parent,actual:50}],roomProgressList:[room],defects:[],checklist:[],floorPlans:[],canViewFinancials:true,
 progressWeights:{catalog,configs:new Map([['P',valid]])},
 selectedModules:{inventory:false,workVolumes:true,floorPlan:false,checklist:false,crew:false}
});
const wb=XLSX.read(excel,{type:'base64',cellFormula:true});
const ws=wb.Sheets['Khối Lượng Thi Công'];
assert(ws);
const hdr=(name:string)=>{const max=XLSX.utils.decode_range(ws['!ref']||'A1:A1').e.c;for(let c=0;c<=max;c++)if(ws[XLSX.utils.encode_cell({r:0,c})]?.v===name)return XLSX.utils.encode_col(c);throw Error('header missing '+name);};
const physical=hdr('Khối lượng thực hiện (chỉ xem - không nhập lại)')+'2';
const weightedCell=hdr('KL quy đổi tiến độ')+'2';
const priceCell=hdr('Đơn Giá (VNĐ)')+'2';
const plannedCell=hdr('Khối lượng kế hoạch')+'2';
const progressCell=hdr('Tiến Độ (%)')+'2';
const amountCell=hdr('Thành Tiền (VNĐ)')+'2';
assert.equal(ws[physical].v,50);
assert.equal(ws[weightedCell].v,40);
assert.equal(ws[progressCell].v,40);
assert.equal(ws[progressCell].f,`IF(${plannedCell}>0,MIN(100,ROUND(${weightedCell}/${plannedCell}*100,0)),0)`);
assert.equal(ws[amountCell].f,`${physical}*${priceCell}`);
assert.equal(ws[amountCell].v,50000);
console.log('PASS weighted Excel readback preserves financial formula, separate progress cell; backup v1 optional weights validated.');

const eightCatalog=Array.from({length:8},(_,i)=>({...first,id:'stage-'+i}));
assert.ok(buildWeightConfig('P',Object.fromEntries(eightCatalog.map(c=>[c.id,'12.5'])),eightCatalog,0));
const nine=[...eightCatalog,{...first,id:'extra'}];
assert.equal(buildWeightConfig('P',Object.fromEntries(nine.map((c,i)=>[c.id,i===8?'12':'11'])),nine,0),null);
console.log('PASS 8-stage supported limit; 9 stages rejected (never truncated).');
for(const [planned,expectedPercent,expectedStatus] of [[45,89,'Đang thi công'],[30,100,'Đã hoàn thành']] as const){
 const source={...parent,planned};const derived=computeDerivedWorkVolumes([source],[room])[0];
 const weightedWorkbook=exportAllToExcelBase64({projectName:'Weight status golden',inventory:[],materialNorms:[],workVolumes:[derived],roomProgressList:[room],defects:[],checklist:[],floorPlans:[],canViewFinancials:true,progressWeights:{catalog,configs:new Map([['P',valid]])},selectedModules:{inventory:false,workVolumes:true,floorPlan:false,checklist:false,crew:false}});
 const sheet=XLSX.read(weightedWorkbook,{type:'base64'}).Sheets['Khối Lượng Thi Công'];
 const exported=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet)[0];
 assert.equal(exported['Tiến Độ (%)'],expectedPercent);assert.equal(exported['Trạng Thái'],expectedStatus);
 assert.equal(exported['Thành Tiền (VNĐ)'],50000);
}
console.log('PASS weighted Excel status/percent consistent with UI, overrun cap without changing financial amount.');


// Reported quantity example and distinct planned/assigned denominators.
// Configured stage weights represent completion states, not a raw sum or ratio of mixed child units.
const reportedParent={...parent,planned:2272.76};
const reportedConfig=buildWeightConfig('P',{frame:'70',board:'30'},catalog,0)!;
const reportedRoom={...room,categoryVolumes:{P:2272.76}};
const reportContext={catalog,configs:new Map([['P',reportedConfig]])};
const reported=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom],[],undefined,reportContext);
assert.equal(reported.totalProgressEquivalentAssigned,2272.76);
assert.ok(Math.abs(reported.totalProgressEquivalentActual!-1590.932)<1e-9);
assert.equal(reported.totalProgressEquivalentActual!.toFixed(2),'1590.93');
assert.equal(reported.rows[0].progressPercent,70);
assert.equal(getWorkVolumeDisplayProgress(reportedParent.planned,reported.totalProgressEquivalentActual!).percent,70);
const changedChildQty={...reportedRoom,subItems:reportedRoom.subItems!.map((s,i)=>({...s,workVolume:i?10000:1}))};
const changed=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[changedChildQty],[],undefined,reportContext);
assert.equal(changed.totalProgressEquivalentActual,reported.totalProgressEquivalentActual);
assert.equal(changed.totalActual,computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[changedChildQty]).totalActual);
const largerPlan={...reportedParent,planned:3000};
const unequal=computeWorkVolumeDetailBreakdown(largerPlan,[largerPlan],[reportedRoom],[],undefined,reportContext);
assert.equal(unequal.rows[0].progressPercent,70);
assert.equal(getWorkVolumeDisplayProgress(largerPlan.planned,unequal.totalProgressEquivalentActual!).percent,53);
const fallbackRoom={...reportedRoom,id:'R2',roomName:'R2',categoryVolumes:{P:100},subItems:[{...reportedRoom.subItems![0],childCatalogId:'STALE'},{...reportedRoom.subItems![1]}]};
const fallbackOnly=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[fallbackRoom],[],undefined,reportContext);
const aggregate=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom,fallbackRoom],[],undefined,reportContext);
assert.equal(aggregate.weightedRows,1);
assert.equal(aggregate.fallbackRows,1);
assert.equal(fallbackOnly.rows[0].weightReason,'unlinked-stage');
assert.equal(fallbackOnly.totalProgressEquivalentActual,fallbackOnly.totalActual);
assert.equal(aggregate.totalProgressEquivalentActual,reported.totalProgressEquivalentActual!+fallbackOnly.totalActual);
assert.equal(aggregate.totalProgressEquivalentAssigned,reported.totalProgressEquivalentAssigned!+fallbackOnly.totalAssigned);
assert.equal(aggregate.totalActual,computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom,fallbackRoom]).totalActual);
console.log('PASS reported 1590.93 / 2272.76 = 70%, mixed child units and quantities not summed, assigned vs planned context, aggregate with explicit fallback, physical/financial unchanged.');

// Additional display-only audit: zero/over-planned, invalid config, legacy quantity
// ratios only when units match, and disjoint team allocations sum to parent quantity.
assert.equal(getWorkVolumeDisplayProgress(0,1590.932).percent,0);
assert.equal(getWorkVolumeDisplayProgress(1000,1590.932).percent,100);
const invalidCtx={catalog,configs:new Map([['P',{...reportedConfig,basisPoints:{frame:7000,board:2000}}]])};
const invalid=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom],[],undefined,invalidCtx);
assert.equal(invalid.fallbackRows,1);assert.equal(invalid.weightedRows,0);
assert.equal(invalid.rows[0].weightReason,'catalog-changed');
assert.equal(invalid.totalProgressEquivalentActual,invalid.totalActual);
const noConfig=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom],[],undefined,{catalog,configs:new Map()});
assert.equal(noConfig.totalProgressEquivalentActual,undefined);
assert.equal(noConfig.totalActual,invalid.totalActual);
const missing=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[{...reportedRoom,subItems:[reportedRoom.subItems![0]]}],[],undefined,reportContext);
assert.equal(missing.rows[0].weightReason,'missing-stage');assert.equal(missing.fallbackRows,1);
const sameUnitLegacy={...room,subItems:[{...room.subItems![0],workVolume:20},{...room.subItems![1],volumeUnit:'m²',workVolume:80}]};
assert.equal(computeWorkVolumeDetailBreakdown(parent,[parent],[sameUnitLegacy]).totalActual,20);
const mixedUnitLegacy={...sameUnitLegacy,subItems:[sameUnitLegacy.subItems[0],{...sameUnitLegacy.subItems[1],volumeUnit:'m'}]};
assert.equal(computeWorkVolumeDetailBreakdown(parent,[parent],[mixedUnitLegacy]).totalActual,50);
const reportedA=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom],[],id=>id==='A',reportContext);
const reportedB=computeWorkVolumeDetailBreakdown(reportedParent,[reportedParent],[reportedRoom],[],id=>id==='B',reportContext);
assert.ok(Math.abs(reportedA.totalProgressEquivalentAssigned!+reportedB.totalProgressEquivalentAssigned!-2272.76)<1e-9);
assert.ok(Math.abs(reportedA.totalProgressEquivalentActual!-1590.932)<1e-9);
assert.equal(reportedB.totalProgressEquivalentActual,0);
assert.equal(reportedA.rows[0].progressPercent,100);assert.equal(reportedB.rows[0].progressPercent,0);
console.log('PASS extended audit: zero/over-plan display; invalid and missing config fallback; same-unit ratio vs mixed-unit legacy; disjoint teams add to assigned quantity, no double count.');

// Progress presentation totals cap each plan while retaining the actual monetary source.
const a120={...parent,id:'a120',planned:100,actual:120,unit:'m²',unitPrice:1000};
const b0={...a120,id:'b0',actual:0};
const unplanned={...a120,id:'unplanned',planned:0,actual:50};
const rawProjection=(item:WorkVolume)=>({actual:item.actual,weighted:false});
const totalsCap=summarizeWorkVolumeProgress([a120,b0,unplanned],rawProjection);
const u=Object.values(totalsCap.byUnit)[0];
assert.deepEqual([u.planned,u.within,u.remaining,u.excess,u.unplanned,u.equivalentActual,u.percent], [200,100,100,20,50,170,50]);
assert.equal(totalsCap.percent,50);assert.equal(totalsCap.actualValue,170000);
assert.equal(summarizeWorkVolumeProgress([a120,b0,unplanned],i=>({actual:i.id==='a120'?70:i.actual,weighted:i.id==='a120'})).actualValue,170000);
assert.equal(summarizeWorkVolumeProgress([a120,{...b0,unit:'m',unitPrice:0},{...unplanned,unit:'kg'}],rawProjection).percent,50);
assert.equal(progressDisplayPair(0,50).unplanned,50);
const pairA=roomProgressDisplayPair(reportedA.rows[0]),pairB=roomProgressDisplayPair(reportedB.rows[0]);
assert.equal(pairA.percent,100);assert.equal(pairB.percent,0);
const scoped=summarizeRoomProgressDisplay([...reportedA.rows,...reportedB.rows]);
assert.ok(Math.abs(scoped.assigned-2272.76)<1e-9);assert.ok(Math.abs(scoped.actual-1590.932)<1e-9);assert.equal(scoped.percent,70);
const filtered=summarizeRoomProgressDisplay([{...reported.rows[0],progressEquivalentAssigned:100,progressEquivalentActual:70},{...reported.rows[0],progressEquivalentAssigned:300,progressEquivalentActual:0}]);
assert.equal(filtered.percent,18);assert.equal(filtered.within,70);assert.equal(filtered.remaining,330);
assert.equal(summarizeRoomProgressDisplay(aggregate.rows).fallbackRows,1);
console.log('PASS read-only progress display: capped contribution per parent; unplanned separate; no mixed-unit sum; monetary values unchanged; room/team weighted denominator and filtered weighted total.');


// Tooltip is optional presentation: only show a genuinely different original at current display precision.
const vi=(n:number)=>n.toLocaleString('vi-VN',{maximumFractionDigits:2});
const en=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
assert.equal(progressOriginalQuantityDetail(1136.38,1590.932,'m²',vi),'KL gốc: 1.136,38 m²');
assert.equal(progressOriginalQuantityDetail(1136.38,1590.932,'m²',en),'KL gốc: 1,136.38 m²');
assert.equal(progressOriginalQuantityDetail(100.001,100.004,'m²',vi),undefined);
assert.equal(progressOriginalQuantityDetail(0,0,'m²',en),undefined);
assert.equal(progressOriginalQuantityDetail(100.004,100.006,'m²',en),'KL gốc: 100 m²');
console.log('PASS concise original tooltip in Vi/En number formatting, equal displayed values do not create trigger.');
