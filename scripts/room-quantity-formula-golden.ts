import assert from 'node:assert/strict';
import './room-paste-formula-golden';
import { computeWorkVolumeDetailBreakdown } from '../src/utils/workVolumeComputation';
import { remapRoomCategoryFormulas, roomCategoryMergePaths } from '../src/utils/roomFormulaRetention';
import { planRoomMainCategoryChange, validateRoomMainCategoryChange, canChangeRoomMainCategory, resolveQuickCategoryRecord } from '../src/utils/roomMainCategoryChange';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../src/types';
import { createFloorMetricCalibration } from '../src/utils/highlightMetricGeometry.ts';
import { measureBasicRoomQuantitySource } from '../src/utils/roomHighlightBasicMetric.ts';
import { evaluateRoomQuantityFormula, hasLinkedQuantityVariables } from '../src/utils/roomQuantityFormula.ts';
import { recalculateLinkedRoomQuantities, previewFloorCalibrationQuantities } from '../src/utils/roomQuantityAutoUpdate';
import fs from 'node:fs';

for(const raw of ['S','L*2','KL*0,5','(S+P)*2','s','p','l','kl']) assert.equal(hasLinkedQuantityVariables(raw),true,raw);
for(const raw of ['','100','1,25','2*3','2x3','2X3','(2+3)*4','NaN','FOO']) assert.equal(hasLinkedQuantityVariables(raw),false,raw);
const vars = { S: 20, P: 18, L: 12, KL: 100 };
const cases: [string, number][] = [
  ['S*1.05',21], ['P*2,8',50.4], ['L*2.8',33.6], ['KL*2',200],
  ['S+P*0.3',25.4], ['(S+P)*2',76], ['s × 2',40], ['KL÷4',25],
  ['2+3*4',14], ['20-5-2',13], ['20/5/2',2], ['2*(-3+5)',4],
  ['S-S',0], ['.5*KL',50], ['+S',20],
];
for (const [expression, expected] of cases) {
  const result = evaluateRoomQuantityFormula(expression, vars);
  assert.equal(result.valid, true, expression);
  if (result.valid) assert.ok(Math.abs(result.value - expected) < 1e-9, expression);
}
for (const expression of ['', ' ', 'S/0', 'S-100', 'S*', 'S1.05', '2(3)', '(S', 'S)', '1,2.3', '1 2', 'P**2', 'S;alert(1)', 'Infinity', 'NaN', 'A+1', '('.repeat(33)+'1'+')'.repeat(33), '1'.repeat(257)]) {
  assert.equal(evaluateRoomQuantityFormula(expression, vars).valid,false,expression);
}
assert.equal(evaluateRoomQuantityFormula('KL*2', {S:20}).valid,false);
assert.equal(evaluateRoomQuantityFormula('S', {S:NaN}).valid,false);
assert.equal(evaluateRoomQuantityFormula('S', {S:Infinity}).valid,false);
assert.equal(evaluateRoomQuantityFormula('L', {L:-1}).valid,false);
assert.equal(evaluateRoomQuantityFormula('S*2', {S:Number.MAX_VALUE}).valid,false);
assert.deepEqual(evaluateRoomQuantityFormula('KL', {KL:0}),{valid:true,value:0});
console.log('Room quantity formula: PASS (' + (cases.length + 24) + ' cases)');

const image = {width:1000,height:500};
const floor: FloorPlan = {id:'test-floor',floorName:'Test',imageUrl:'https://example.invalid/test.png',uploadedAt:'2026-11-25'};
const calibration = createFloorMetricCalibration(floor,image,{x:0,y:0},{x:10,y:0},1);
assert.ok(calibration);
floor.highlightMetricCalibration = calibration;
const room: RoomProgressItem = {
  id:'room',floorId:floor.id,roomName:'Test',x:10,y:10,width:40,height:40,
  frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1
};
const measure = (source: 'area'|'perimeter'|'length'|'linear', candidate = room, sourceFloor = floor) =>
  measureBasicRoomQuantitySource({source,room:candidate,floor:sourceFloor,image});
const expectedMetric = (result: ReturnType<typeof measure>, expected:number) => {
  assert.equal(result.valid,true);
  if(result.valid) assert.ok(Math.abs(result.value-expected)<1e-8);
};
expectedMetric(measure('area'),8);
expectedMetric(measure('perimeter'),12);
assert.equal(measure('length').valid,false);
const line = {...room,isPolyline:true,points:[{x:10,y:10},{x:50,y:10},{x:50,y:50}]};
expectedMetric(measure('length',line),6);
assert.equal(measure('area',line).valid,false);
assert.equal(measure('perimeter',line).valid,false);
assert.equal(measure('length',{...line,positionLocked:true}).valid,false);
assert.equal(measure('length',{...line,inspectionStatus:'Đạt nghiệm thu'}).valid,false);
assert.equal(measure('length',{...line,points:[{x:0,y:0},{x:10,y:10},{x:0,y:0}]}).valid,false);
assert.equal(measure('length',{...line,points:[{x:0,y:0},{x:120,y:10}]}).valid,false);
assert.equal(measure('length',line,{...floor,imageRevision:2}).valid,false);
assert.equal(measure('length',line,{...floor,highlightMetricCalibration:undefined}).valid,false);
expectedMetric(measure('linear'),12);
expectedMetric(measure('linear',line),6);
assert.equal(measure('linear',{...line,positionLocked:true}).valid,false);
assert.equal(measure('linear',line,{...floor,imageRevision:2}).valid,false);
const staleFloor = {...floor,imageOfflineStale:true};
assert.equal(createFloorMetricCalibration(staleFloor,image,{x:0,y:0},{x:10,y:0},1),null);
assert.equal(measure('area',room,staleFloor).valid,false);
assert.equal(measure('perimeter',room,staleFloor).valid,false);
assert.equal(measure('length',line,staleFloor).valid,false);
expectedMetric(measure('area',room,{...staleFloor,imageOfflineStale:false}),8);
console.log('Explicit basic quantity measurement: PASS (21 cases, stale source + reconnect)');

const catalog = [{id:'work1',workCategoryId:'cat1',title:'Trần',floorId:floor.id,unit:'m²'}] as WorkVolume[];
const linked:RoomProgressItem={...room,workCategory:'Trần',workCategoryId:'cat1',workVolume:8,volumeUnit:'m²',categoryVolumes:{'Trần':8},categoryVolumeUnits:{'Trần':'m²'},
 subItems:[
  {id:'sub1',name:'Tấm',category:'Trần',status:'Chưa làm',workVolume:16},
  {id:'sub2',name:'Khung',category:'Trần',status:'Đã hoàn thành',workVolume:8},
  {id:'sub3',name:'Nhập tay',category:'Trần',status:'Chưa làm',workVolume:7},
 ],
 quantityFormulaSettings:{
  'main:id:cat1':{expression:'S',auto:true,categoryKey:'id:cat1',unit:'m²',value:8},
  'sub:sub1':{expression:'KL*2',auto:true,categoryKey:'id:cat1',unit:'m²',value:16},
  'sub:sub2':{expression:'KL',auto:true,categoryKey:'id:cat1',unit:'m²',value:8},
  'sub:sub3':{expression:'S',auto:false,categoryKey:'id:cat1',unit:'m²',value:7},
 }};
const resized={...linked,width:60};
const recalculated=recalculateLinkedRoomQuantities(resized,floor,catalog);
assert.equal(recalculated.categoryVolumes?.['Trần'],12);
assert.equal(recalculated.workVolume,12);
assert.equal(recalculated.subItems?.[0].workVolume,24);
assert.equal(recalculated.subItems?.[1].workVolume,12,'Completed but not accepted follows formula');
assert.equal(recalculated.subItems?.[2].workVolume,7);
assert.equal(recalculated.quantityFormulaSettings?.['main:id:cat1'].value,12);
assert.equal(recalculated.quantityFormulaSettings?.['sub:sub1'].value,24);
for (const inherited of ['', 'Theo chính', 'Theo hạng mục chính', 'THEO CHÍNH']) {
  const inheritedRoom={...resized,subItems:resized.subItems!.map((stage,i)=>i===0?{...stage,volumeUnit:inherited}:stage)};
  const result=recalculateLinkedRoomQuantities(inheritedRoom,floor,catalog);
  assert.equal(result.subItems?.[0].workVolume,24,inherited);
  assert.equal(result.subItems?.[0].volumeUnit,inherited,'saved selector remains intact');
  assert.equal(result.quantityFormulaSettings?.['sub:sub1'].expression,'KL*2');
  assert.equal(result.quantityFormulaSettings?.['sub:sub1'].unit,'m²');
  assert.equal(inheritedRoom.subItems![0].workVolume,16,'input immutable');
}
const conflictingInherited={...resized,subItems:resized.subItems!.map((stage,i)=>i===0?{...stage,volumeUnit:'Theo chính'}:stage),
  quantityFormulaSettings:{...resized.quantityFormulaSettings!,'sub:sub1':{...resized.quantityFormulaSettings!['sub:sub1'],unit:'Cái'}}};
assert.equal(recalculateLinkedRoomQuantities(conflictingInherited,floor,catalog).subItems?.[0].workVolume,16,'physical unit conflict does not rebind formula');
assert.equal(linked.workVolume,8);
assert.equal(linked.subItems?.[0].workVolume,16);
assert.equal(recalculateLinkedRoomQuantities(recalculated,floor,catalog),recalculated);
const locked={...resized,positionLocked:true};
assert.equal(recalculateLinkedRoomQuantities(locked,floor,catalog),locked);
const accepted={...resized,inspectionStatus:'Đạt nghiệm thu' as const};
assert.equal(recalculateLinkedRoomQuantities(accepted,floor,catalog),accepted);
assert.equal(recalculateLinkedRoomQuantities(resized,{...floor,imageRevision:5},catalog),resized);
const manualOverride={...resized,categoryVolumes:{'Trần':99},workVolume:99};
assert.equal(recalculateLinkedRoomQuantities(manualOverride,floor,catalog),manualOverride);
const duplicate={...resized,categoryVolumes:{'Trần':8,cat1:8}};
assert.equal(recalculateLinkedRoomQuantities(duplicate,floor,catalog),duplicate);
assert.equal(recalculateLinkedRoomQuantities(resized,floor,[...catalog,{...catalog[0],id:'work2',workCategoryId:'cat2'}]),resized);
const newCalibration=createFloorMetricCalibration(floor,image,{x:0,y:0},{x:10,y:0},2);
assert.ok(newCalibration);
const recalibrated=recalculateLinkedRoomQuantities(linked,{...floor,highlightMetricCalibration:newCalibration},catalog);
assert.equal(recalibrated.workVolume,32);
assert.equal(recalibrated.subItems?.[0].workVolume,64);
const linkedSnapshot=JSON.stringify(linked);
const preview=previewFloorCalibrationQuantities(floor,newCalibration,[linked],catalog);
assert.ok(preview);
assert.equal(preview.changedRooms.size,1);
assert.deepEqual(preview.changes.map(c=>[c.settingId,c.before,c.after]),[['main:id:cat1',8,32],['sub:sub1',16,64],['sub:sub2',8,32]]);
assert.equal(preview.changedRooms.get(linked.id)?.subItems?.[1].workVolume,32);
assert.equal(preview.changedRooms.get(linked.id)?.subItems?.[2].workVolume,7);
assert.equal(JSON.stringify(linked),linkedSnapshot);
assert.equal(previewFloorCalibrationQuantities(floor,newCalibration,[linked,{...linked,id:'other',floorId:'other'}],catalog)?.token,preview.token);
assert.notEqual(previewFloorCalibrationQuantities(floor,newCalibration,[{...linked,revision:2}],catalog)?.token,preview.token);
assert.notEqual(previewFloorCalibrationQuantities(floor,newCalibration,[manualOverride],catalog)?.token,preview.token);
assert.equal(previewFloorCalibrationQuantities(floor,newCalibration,[{...linked,positionLocked:true}],catalog)?.changes.length,0);
assert.equal(previewFloorCalibrationQuantities({...floor,imageOfflineStale:true},newCalibration,[linked],catalog),null);
assert.equal(previewFloorCalibrationQuantities({...floor,imageRevision:5},newCalibration,[linked],catalog),null);
assert.notEqual(previewFloorCalibrationQuantities({...floor,revision:3},newCalibration,[linked],catalog)?.token,preview.token);
const appCalibration=fs.readFileSync('src/App.tsx','utf8');
assert.ok(appCalibration.includes('preview.token !== expectedPreviewToken'));
assert.ok(appCalibration.includes('preview.changedRooms.get(room.id)'));

assert.equal(recalculateLinkedRoomQuantities(resized,{...floor,imageOfflineStale:true},catalog),resized);
const calibrationUi=fs.readFileSync('src/components/FloorMetricCalibration.tsx','utf8');
assert.match(calibrationUi,/draftSource === sourceRevision/);
assert.match(calibrationUi,/image\.getAttribute\('src'\) === floor\.imageUrl/);
assert.match(calibrationUi,/Khối lượng có công thức liên kết có thể tự cập nhật/);
assert.ok(calibrationUi.includes('data-hnl-calibration-quantity-preview'));
assert.ok(calibrationUi.includes('onSave(floor.id,draft,preview.token)'));
assert.doesNotMatch(calibrationUi,/Không thay đổi khối lượng đã nhập/);
const mdLinked: RoomProgressItem={...room,workCategory:'Trần',workCategoryId:'cat1',workVolume:12,volumeUnit:'md',categoryVolumes:{'Trần':12},categoryVolumeUnits:{'Trần':'md'},quantityFormulaSettings:{'main:id:cat1':{expression:'L',auto:true,categoryKey:'id:cat1',unit:'md',value:12}}};
const mdUpdated=recalculateLinkedRoomQuantities({...mdLinked,width:60},floor,[{...catalog[0],unit:'md'}]);
assert.equal(mdUpdated.workVolume,16);
assert.equal(mdUpdated.volumeUnit,'md');
assert.equal(mdUpdated.quantityFormulaSettings?.['main:id:cat1'].unit,'md');
const ui=fs.readFileSync('src/components/RoomQuantityCalculator.tsx','utf8');
const modal=fs.readFileSync('src/components/RoomHighlightModal.tsx','utf8');
assert.match(ui,/ExpressionDisplayInput/);
assert.doesNotMatch(ui,/<select/);
assert.match(ui,/resolvedValue=/);
assert.doesNotMatch(ui,/type="checkbox"|onToggleAuto|Tính lại/);
assert.match(modal,/const auto = hasLinkedQuantityVariables\(raw\)/);
const retention=fs.readFileSync('src/utils/roomFormulaRetention.ts','utf8');
assert.match(modal,/storeRoomFormulaDraft\(quantityFormulaSettings,id,formulaCategoryKey\(cat\),unit,draft.raw,actual,ref\)/);
assert.match(retention,/auto: hasLinkedQuantityVariables\(raw\), categoryKey/);
assert.match(retention,/actual !== measured.value/);
assert.match(retention,/auto: false, categoryKey/);
assert.doesNotMatch(modal,/toggleQuantityAuto/);
assert.match(modal,/quantityFormulaSettings/);
assert.match(modal,/data-hnl-sub-quantity-group/);
assert.match(modal,/data-hnl-sub-team-group/);
assert.match(ui,/<ExpressionDisplayInput[^>]*title=\{storedFormula\?'Công thức: '\+raw\+' · '\+\(formulaWarning\|\|help\):help\}/);
assert.match(ui,/data-hnl-formula-retained="true"/);
assert.match(ui,/hnl-quantity-touch-help inline-flex/);
assert.match(ui,/hnl-quantity-touch-help-note basis-full/);
assert.match(ui,/data-hnl-ui-only="true" title=\{help\}/);
const helpCss=fs.readFileSync('src/index.css','utf8');
assert.match(helpCss,/@media \(hover: hover\) and \(pointer: fine\) \{\s*\[data-hnl-quantity-calculator\] \.hnl-quantity-touch-help,\s*\[data-hnl-quantity-calculator\] \.hnl-quantity-touch-help-note \{ display: none !important; \}/);
assert.match(ui,/KL: Khối lượng hạng mục chính/);
assert.doesNotMatch(ui,/Nhấn vào KL để sửa công thức/);
assert.doesNotMatch(modal,/📐 \{getBasicMeasureUnit\(catName\)/u);
assert.match(ui,/aria-expanded=\{showHelp\}/);
assert.match(ui,/\{showHelp && <span role="note"/);
assert.doesNotMatch(ui,/<span className="basis-full text-slate-500">S:/);
assert.match(ui,/\{unit && <span/);
assert.match(modal,/\(ADVANCED_HIGHLIGHT_ENABLED \|\| structureReadOnly\) && <div/);
assert.match(modal,/!ADVANCED_HIGHLIGHT_ENABLED && !structureReadOnly && <div data-hnl-subitem-editable-quantity/);
assert.match(modal,/unit=\{getBasicMeasureUnit\(catName\) \|\| getCategorySourceUnit\(catName\)\}/);

console.log('Room linked quantity auto-update and UI source Golden PASS');

const highlightCss=fs.readFileSync('src/index.css','utf8');
const floorUi=fs.readFileSync('src/components/FloorPlanDefectTab.tsx','utf8');
assert.match(highlightCss,/html :is\(\[data-hnl-workspace-module="floorplan"\], \[data-hnl-pc-v32-window="room-editor"\]\) select/);
assert.match(highlightCss,/data-hnl-map-tools-collapsible[^\n]*summary::-webkit-details-marker/);
for(const state of ['showColorPicker','showAdvancedHighlights','showMaterialEstimates','showDimensionSettings']) {
  assert.ok(modal.includes('data-open={'+state+'}'));
  assert.ok(modal.includes('aria-expanded={'+state+'}'));
}
for(const state of ['showFloorProgressPanel','roomExpanded','showHighlightColorLegend','showFullscreenDisplaySettings','!isCurrentGroupCollapsed']) {
  assert.ok(floorUi.includes('data-open={'+state+'}'));
  assert.ok(floorUi.includes('aria-expanded={'+state+'}'));
}
console.log('Scoped Highlight compact and nested disclosure Golden PASS');

const pcRoomCss=fs.readFileSync('src/index.css','utf8');
const pcRoomBlock=pcRoomCss.slice(pcRoomCss.indexOf('/* Compact PC room editor:'));
assert.ok(pcRoomBlock.includes('@media (min-width: 1024px) and (hover: hover) and (pointer: fine)'));
assert.ok(pcRoomBlock.includes('[data-hnl-pc-v32-window="room-editor"] [data-hnl-pc-v32-region="room-form"]'));
assert.ok(pcRoomBlock.includes('font-size: 11px !important'));
assert.ok(pcRoomBlock.includes('min-height: var(--hnl-room-control-min-height, 30px) !important'));
assert.ok(pcRoomBlock.includes('--hnl-room-control-min-height: 48px'));
assert.ok(pcRoomBlock.includes(':not([type="range"])'));
const pinUi=fs.readFileSync('src/components/SecurityModal.tsx','utf8');
assert.ok(!pinUi.includes('PIN được lưu theo dạng bảo mật một chiều. Không có mã PIN chung hoặc PIN đặc biệt để mở khóa.'));
assert.ok(pinUi.includes('<span>Quên PIN? Đặt lại bằng Google</span>'));

const conflictingStage={...resized,subItems:resized.subItems?.map(s=>s.id==='sub1'?{...s,workCategoryId:'other-cat'}:s)};
assert.equal(recalculateLinkedRoomQuantities(conflictingStage,floor,catalog).subItems?.[0].workVolume,16,'explicit different ID must not recalculate by title');

 // Explicit primary ID and existing official quantity mirror are authoritative.
const primaryConflict:RoomProgressItem={...resized,workCategoryId:'other-cat',categoryVolumes:{cat1:8},categoryVolumeUnits:{cat1:'m²'}};
assert.equal(recalculateLinkedRoomQuantities(primaryConflict,floor,catalog),primaryConflict,'ID storage alias must not bypass conflicting primary identity');
const mirrorConflict:RoomProgressItem={...resized,workVolume:99};
assert.equal(recalculateLinkedRoomQuantities(mirrorConflict,floor,catalog),mirrorConflict,'must preserve manually changed primary mirror and linked children');
const mirrorUnitConflict:RoomProgressItem={...resized,volumeUnit:'m'};
assert.equal(recalculateLinkedRoomQuantities(mirrorUnitConflict,floor,catalog),mirrorUnitConflict,'must preserve conflicting primary unit');
const idStorage:RoomProgressItem={...resized,categoryVolumes:{cat1:8},categoryVolumeUnits:{cat1:'m²'}};
const idStorageUpdated=recalculateLinkedRoomQuantities(idStorage,floor,catalog);
assert.equal(idStorageUpdated.workVolume,12);
assert.equal(idStorageUpdated.categoryVolumes?.cat1,12);
assert.equal(idStorageUpdated.subItems?.[0].workVolume,24);
assert.equal(previewFloorCalibrationQuantities(floor,newCalibration,[mirrorConflict,primaryConflict],catalog)?.changes.length,0);
console.log('Primary identity / quantity mirror fail-closed Golden PASS');

// Independent groups must keep calculating while the implicated primary group
// is frozen in its entirety. This exercises a real multi-category room.
const independentCatalog:WorkVolume[]=[...catalog,
  {...catalog[0],id:'work-wall',workCategoryId:'cat-wall',title:'Vách'},
  {...catalog[0],id:'work-other',workCategoryId:'cat-other',title:'Khác'}
];
const multi:RoomProgressItem={
  ...resized,
  categoryVolumes:{'Trần':8,'Vách':16,'Khác':8},
  categoryVolumeUnits:{'Trần':'m²','Vách':'m²','Khác':'m²'},
  subItems:[...(resized.subItems||[]),
    {id:'wall-auto',name:'Tấm vách',category:'Vách',workCategoryId:'cat-wall',status:'Chưa làm',workVolume:32},
    {id:'wall-manual',name:'Nhập tay',category:'Vách',status:'Chưa làm',workVolume:7},
    {id:'wall-accepted',name:'Đã nghiệm thu',category:'Vách',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:16},
    {id:'other-auto',name:'Khác',category:'Khác',status:'Chưa làm',workVolume:16}
  ],
  quantityFormulaSettings:{
    ...resized.quantityFormulaSettings,
    'main:id:cat-wall':{expression:'S*2',auto:true,categoryKey:'id:cat-wall',unit:'m²',value:16},
    'main:id:cat-other':{expression:'S',auto:true,categoryKey:'id:cat-other',unit:'m²',value:8},
    'sub:wall-auto':{expression:'KL*2',auto:true,categoryKey:'id:cat-wall',unit:'m²',value:32},
    'sub:wall-manual':{expression:'S',auto:false,categoryKey:'id:cat-wall',unit:'m²',value:7},
    'sub:wall-accepted':{expression:'KL',auto:true,categoryKey:'id:cat-wall',unit:'m²',value:16},
    'sub:other-auto':{expression:'KL*2',auto:true,categoryKey:'id:cat-other',unit:'m²',value:16},
  }
};
const subValue=(candidate:RoomProgressItem,id:string)=>candidate.subItems?.find(s=>s.id===id)?.workVolume;
const multiSnapshot=JSON.stringify(multi);
const validMulti=recalculateLinkedRoomQuantities(multi,floor,independentCatalog);
assert.deepEqual(validMulti.categoryVolumes,{'Trần':12,'Vách':24,'Khác':12});
assert.equal(validMulti.workVolume,12);
assert.equal(subValue(validMulti,'sub1'),24);
assert.equal(subValue(validMulti,'wall-auto'),48);
assert.equal(subValue(validMulti,'other-auto'),24);
assert.equal(subValue(validMulti,'wall-manual'),7);
assert.equal(subValue(validMulti,'wall-accepted'),16);
for(const [label,input,expectedPrimaryKey] of [
  ['mirror value mismatch',{...multi,workVolume:99},'Trần'],
  ['mirror unit mismatch',{...multi,volumeUnit:'m'},'Trần'],
  ['ID alias with mismatched mirror',{...multi,workVolume:99,categoryVolumes:{cat1:8,'Vách':16,'Khác':8},categoryVolumeUnits:{cat1:'m²','Vách':'m²','Khác':'m²'}},'cat1'],
  ['unknown explicit ID',{...multi,workCategoryId:'unknown-id'},'Trần'],
  ['missing primary title resolution',{...multi,workCategory:'Tên cũ không khớp'},'Trần'],
  ['duplicate primary storage aliases',{...multi,categoryVolumes:{...multi.categoryVolumes,cat1:8}},'Trần'],
] as const){
  const updated=recalculateLinkedRoomQuantities(input,floor,independentCatalog);
  assert.equal(updated.workVolume,input.workVolume,label);
  assert.equal(updated.categoryVolumes?.[expectedPrimaryKey],8,label);
  assert.equal(updated.quantityFormulaSettings?.['main:id:cat1'].value,8,label);
  assert.equal(subValue(updated,'sub1'),16,label);
  assert.equal(updated.categoryVolumes?.['Vách'],24,label);
  assert.equal(subValue(updated,'wall-auto'),48,label);
  assert.equal(updated.categoryVolumes?.['Khác'],12,label);
  assert.equal(subValue(updated,'other-auto'),24,label);
  assert.equal(subValue(updated,'wall-manual'),7,label);
  assert.equal(subValue(updated,'wall-accepted'),16,label);
  assert.equal(recalculateLinkedRoomQuantities(updated,floor,independentCatalog),updated,label+' idempotent');
}
// A title/ID contradiction implicates BOTH groups, even though both have
// separately valid storage keys. Only the third independent group may update.
const contradictory={...multi,workCategoryId:'cat-wall'};
const isolated=recalculateLinkedRoomQuantities(contradictory,floor,independentCatalog);
assert.deepEqual(isolated.categoryVolumes,{'Trần':8,'Vách':16,'Khác':12});
assert.equal(isolated.workVolume,8);
assert.equal(subValue(isolated,'sub1'),16);
assert.equal(subValue(isolated,'wall-auto'),32);
assert.equal(subValue(isolated,'other-auto'),24);
// A shared legacy title must not let an ID-based alias bypass the freeze.
const ambiguousTitleCatalog=[...independentCatalog,{...independentCatalog[1],title:'Trần'}];
const ambiguousTitle=recalculateLinkedRoomQuantities(multi,floor,ambiguousTitleCatalog);
assert.deepEqual(ambiguousTitle.categoryVolumes,{'Trần':8,'Vách':16,'Khác':12});
assert.equal(subValue(ambiguousTitle,'wall-auto'),32);
const staleMulti={...floor,imageOfflineStale:true};
assert.equal(recalculateLinkedRoomQuantities(contradictory,staleMulti,independentCatalog),contradictory);
assert.equal(JSON.stringify(multi),multiSnapshot);
const isolatedPreview=previewFloorCalibrationQuantities(floor,newCalibration,[{...multi,workVolume:99}],independentCatalog);
assert.ok(isolatedPreview);
assert.deepEqual(isolatedPreview.changes.map(c=>c.settingId),['main:id:cat-other','main:id:cat-wall','sub:other-auto','sub:wall-auto']);
assert.equal(isolatedPreview.changedRooms.get(multi.id)?.workVolume,99);
assert.equal(isolatedPreview.changedRooms.get(multi.id)?.categoryVolumes?.['Trần'],8);
console.log('INDEPENDENT QUANTITY GROUP CONFLICT ISOLATION GOLDEN PASS');


// Mobile-only child KL/ĐVT alignment: equal label/field tracks, reserved help
// track and wrapping feedback, without changing fine-pointer PC markup.
const mobileSubQuantityCss=helpCss.slice(helpCss.indexOf('/* Touch-only child quantity columns:'));
assert.ok(mobileSubQuantityCss.startsWith('/* Touch-only child quantity columns:'));
assert.ok(mobileSubQuantityCss.includes('@media (max-width: 1023px) and (pointer: coarse)'));
assert.ok(mobileSubQuantityCss.includes('grid-template-columns: var(--hnl-sub-quantity-label-width) minmax(0, 1fr);'));
assert.ok(mobileSubQuantityCss.includes('grid-template-columns: minmax(0, 1fr) var(--hnl-sub-quantity-help-width);'));
assert.ok(mobileSubQuantityCss.includes('grid-template-columns: minmax(0, 1fr) fit-content(35%) var(--hnl-sub-quantity-help-width);'));
assert.ok(mobileSubQuantityCss.includes('grid-template-columns: var(--hnl-sub-quantity-label-width) minmax(0, 1fr) var(--hnl-sub-quantity-help-width);'));
assert.match(mobileSubQuantityCss,/select\[data-hnl-sub-count-unit="true"\] \{\s*grid-column: 2;\s*margin-left: 0;\s*width: 100%;\s*min-width: 0;/);
assert.ok(mobileSubQuantityCss.includes('grid-column: 1 / -1;'));
assert.ok(modal.includes('data-hnl-sub-unit-spacing="true"'));
console.log('Mobile child quantity column alignment source Golden PASS');

// PC child quantity columns use a single field track: no empty touch-help column.
const pcSubQuantityCss=helpCss.slice(helpCss.indexOf('/* Fine-pointer PC child quantity columns:'));
assert.ok(pcSubQuantityCss.startsWith('/* Fine-pointer PC child quantity columns:'));
assert.ok(pcSubQuantityCss.includes('@media (hover: hover) and (pointer: fine)'));
assert.ok(pcSubQuantityCss.includes('grid-template-columns: var(--hnl-pc-sub-quantity-label-width) minmax(0, 1fr);'));
assert.ok(pcSubQuantityCss.includes('grid-template-columns: minmax(0, 1fr);'));
assert.ok(pcSubQuantityCss.includes('grid-template-columns: minmax(0, 1fr) fit-content(35%);'));
assert.ok(pcSubQuantityCss.includes('--hnl-pc-sub-quantity-field-width: 160px;'));
assert.ok(pcSubQuantityCss.includes('--hnl-pc-sub-quantity-field-height: 30px;'));
assert.ok(pcSubQuantityCss.includes('max-width: calc(var(--hnl-pc-sub-quantity-label-width) + var(--hnl-pc-sub-quantity-column-gap) + var(--hnl-pc-sub-quantity-field-width));'));
assert.match(pcSubQuantityCss,/\> span:first-child \{\s*display: flex;\s*align-items: center;\s*align-self: start;\s*min-height: var\(--hnl-pc-sub-quantity-field-height\);\s*padding-block: 0;/);
assert.match(pcSubQuantityCss,/box-sizing: border-box;\s*height: var\(--hnl-pc-sub-quantity-field-height\);\s*min-height: var\(--hnl-pc-sub-quantity-field-height\);/);
assert.ok(pcSubQuantityCss.includes('> label { align-items: center; }'));
assert.ok(!pcSubQuantityCss.includes('max-width: 24rem;'));
assert.ok(!pcSubQuantityCss.includes('padding-block-start: .25rem;'));
assert.ok(pcSubQuantityCss.includes('grid-column: 2;\n    margin-left: 0;'));
assert.ok(!pcSubQuantityCss.includes('hnl-quantity-touch-help'));
assert.ok(pcSubQuantityCss.includes('grid-column: 1 / -1;'));
console.log('PC child quantity column alignment source Golden PASS');


// PR569: one unstarted category, exact ID, same unit and whole-map replacement.
const sourceCategoryRoom:RoomProgressItem={...linked,revision:7,updatedAt:70,
  subItems:[{...linked.subItems![0],workCategoryId:'cat1'}],
  quantityFormulaSettings:{'main:id:cat1':linked.quantityFormulaSettings!['main:id:cat1'],'sub:sub1':linked.quantityFormulaSettings!['sub:sub1']},
  categoryHighlightRegions:{'Trần':{x:10,y:10,width:20,height:20}},
  categoryHighlightTotalVolumes:{'Trần':8},categoryHighlightAutoMode:{'Trần':false}};
const targetCategory:WorkVolume={...catalog[0],id:'work-wall',workCategoryId:'cat-wall',title:'Vách'};
const reclassCatalog=[...catalog,targetCategory];
const originalRoomJson=JSON.stringify(sourceCategoryRoom);
const categoryPlan=planRoomMainCategoryChange(sourceCategoryRoom,reclassCatalog,'Vách');
assert.equal(categoryPlan.patch.workCategoryId,'cat-wall');
assert.equal(categoryPlan.patch.workCategory,'Vách');
assert.deepEqual(categoryPlan.patch.categoryVolumes,{'Vách':8});
assert.deepEqual(categoryPlan.patch.categoryVolumeUnits,{'Vách':'m²'});
assert.deepEqual(categoryPlan.patch.categoryHighlightRegions,{'Vách':sourceCategoryRoom.categoryHighlightRegions!['Trần']});
assert.deepEqual(categoryPlan.patch.categoryHighlightTotalVolumes,{'Vách':8});
assert.equal(categoryPlan.patch.subItems?.[0].id,'sub1');
assert.equal(categoryPlan.patch.subItems?.[0].workCategoryId,'cat-wall');
assert.equal(categoryPlan.patch.subItems?.[0].workVolume,16);
assert.equal(categoryPlan.patch.quantityFormulaSettings?.['main:id:cat-wall'].expression,'S');
assert.equal(categoryPlan.patch.quantityFormulaSettings?.['sub:sub1'].expression,'KL*2');
assert.equal(categoryPlan.patch.quantityFormulaSettings?.['sub:sub1'].categoryKey,'id:cat-wall');
assert.equal(categoryPlan.patch.quantityFormulaSettings?.['main:id:cat1'],undefined);
assert.equal(categoryPlan.patch.id,undefined);
assert.equal(categoryPlan.patch.x,undefined);
assert.equal(categoryPlan.patch.workVolume,undefined);
const reclass={...sourceCategoryRoom,...categoryPlan.patch};
assert.equal(reclass.id,sourceCategoryRoom.id);
assert.equal(reclass.workVolume,8);
assert.equal(JSON.stringify(sourceCategoryRoom),originalRoomJson);
assert.deepEqual(validateRoomMainCategoryChange(sourceCategoryRoom,reclassCatalog,categoryPlan.request).patch,categoryPlan.patch);
const resizedReclass=recalculateLinkedRoomQuantities({...reclass,width:60},floor,reclassCatalog);
assert.equal(resizedReclass.workVolume,12);
assert.equal(resizedReclass.subItems?.[0].workVolume,24);
assert.throws(()=>validateRoomMainCategoryChange({...sourceCategoryRoom,revision:8},reclassCatalog,categoryPlan.request));
assert.throws(()=>validateRoomMainCategoryChange(sourceCategoryRoom,[catalog[0],{...targetCategory,revision:2}],categoryPlan.request));
assert.throws(()=>planRoomMainCategoryChange(sourceCategoryRoom,[catalog[0],{...targetCategory,unit:'m'}],'Vách'));
assert.throws(()=>planRoomMainCategoryChange(sourceCategoryRoom,[catalog[0],{...targetCategory,floorId:'other',floorIds:['other']}],'Vách'));
assert.throws(()=>planRoomMainCategoryChange({...sourceCategoryRoom,categoryVolumes:{'Trần':8,'Vách':5}},reclassCatalog,'Vách'));
assert.throws(()=>planRoomMainCategoryChange({...sourceCategoryRoom,workCategoryId:'wrong'},reclassCatalog,'Vách'));
assert.throws(()=>planRoomMainCategoryChange({...sourceCategoryRoom,workVolume:99},reclassCatalog,'Vách'));
assert.throws(()=>planRoomMainCategoryChange({...sourceCategoryRoom,positionLocked:true},reclassCatalog,'Vách'));
assert.throws(()=>planRoomMainCategoryChange({...sourceCategoryRoom,frameStatus:'Đang làm'},reclassCatalog,'Vách'));
assert.throws(()=>planRoomMainCategoryChange({...sourceCategoryRoom,subItems:[{...sourceCategoryRoom.subItems![0],status:'Đã hoàn thành'}]},reclassCatalog,'Vách'));
assert.throws(()=>planRoomMainCategoryChange(sourceCategoryRoom,[...reclassCatalog,{...targetCategory,id:'duplicate',workCategoryId:'duplicate'}],'Vách'));
assert.equal(canChangeRoomMainCategory({...sourceCategoryRoom,revision:undefined}),false);
assert.match(floorUi,/await onChangeRoomMainCategories\(requests\)/);
assert.match(appCalibration,/await commitRoomMainCategoryChanges\(projectId,requests\)/);
const categoryCloud=fs.readFileSync('src/lib/firebaseBase.ts','utf8');
assert.match(categoryCloud,/validateRoomMainCategoryChange\(room,latest,requests\[i\]\)/);
assert.match(categoryCloud,/tx\.update\(roomRefs\[i\],sanitizePayloadForCloud/);
const otherFloorRows=reclassCatalog.map(v=>({...v,id:'other-'+v.id,workCategoryId:'other-'+(v.workCategoryId||v.id),floorId:'F2',floorIds:['F2']}));
const scopedCatalog=[...otherFloorRows,...reclassCatalog];
const scopedPlan=planRoomMainCategoryChange(sourceCategoryRoom,scopedCatalog,'Vách');
assert.deepEqual(scopedPlan,categoryPlan);
assert.deepEqual(validateRoomMainCategoryChange(sourceCategoryRoom,scopedCatalog,scopedPlan.request).patch,scopedPlan.patch);
const scopedResized=recalculateLinkedRoomQuantities({...sourceCategoryRoom,...scopedPlan.patch,width:60},floor,scopedCatalog);
assert.equal(scopedResized.workVolume,12);assert.equal(scopedResized.subItems?.[0].workVolume,24);
assert.equal(resolveQuickCategoryRecord(otherFloorRows,sourceCategoryRoom.floorId,'Vách'),undefined);
assert.equal(resolveQuickCategoryRecord(scopedCatalog,sourceCategoryRoom.floorId,'Vách')?.id,targetCategory.id);
assert.throws(()=>planRoomMainCategoryChange(sourceCategoryRoom,[...scopedCatalog,{...targetCategory,id:'dup-local',workCategoryId:'dup-local'}],'Vách'));
assert.throws(()=>planRoomMainCategoryChange(sourceCategoryRoom,[...scopedCatalog,{...otherFloorRows[0],id:targetCategory.id}],'Vách'));
console.log('QUICK MAIN CATEGORY SAME-UNIT CHANGE GOLDEN PASS');
console.log('QUICK GRID FLOOR-SCOPED CATEGORY + RESIZE PASS');

const editorBindings={...sourceCategoryRoom.quantityFormulaSettings!,
  'main:id:independent':{expression:'2.5*8',auto:false,categoryKey:'id:independent',unit:'m²',value:20}};
const editorMoved=remapRoomCategoryFormulas(editorBindings,'id:cat1','id:cat-wall',['sub1']);
assert.equal(editorMoved['main:id:cat1'],undefined);
assert.equal(editorMoved['main:id:cat-wall'].expression,'S');
assert.equal(editorMoved['sub:sub1'].expression,'KL*2');
assert.equal(editorMoved['sub:sub1'].categoryKey,'id:cat-wall');
assert.equal(editorMoved['main:id:independent'],editorBindings['main:id:independent']);
assert.deepEqual(remapRoomCategoryFormulas(editorMoved,'id:cat-wall','id:cat1',['sub1']),editorBindings);
assert.equal(editorBindings['main:id:cat1'].expression,'S');
assert.throws(()=>remapRoomCategoryFormulas(editorBindings,'id:cat1','id:independent',['sub1']));
assert.throws(()=>remapRoomCategoryFormulas(editorBindings,'id:cat1','legacy:Vách',['sub1']));
assert.throws(()=>remapRoomCategoryFormulas({...editorBindings,'sub:sub1':{...editorBindings['sub:sub1'],categoryKey:'id:wrong'}},'id:cat1','id:cat-wall',['sub1']));
const numericExpression={...editorBindings,'main:id:cat1':{...editorBindings['main:id:cat1'],expression:'2*4',auto:false}};
assert.equal(remapRoomCategoryFormulas(numericExpression,'id:cat1','id:cat-wall',['sub1'])['main:id:cat-wall'].expression,'2*4');
assert.deepEqual(roomCategoryMergePaths({id:'room',categoryVolumes:{'Vách':8},quantityFormulaSettings:editorMoved,
  categoryHighlightRegions:{},unrelated:{nested:{value:1}},subItems:[{id:'sub1'}]}),
  [['id'],['categoryVolumes'],['quantityFormulaSettings'],['categoryHighlightRegions'],['unrelated','nested','value'],['subItems']]);
assert.match(modal,/setRemappedFormulaSettings\(remapRoomCategoryFormulas/);
assert.match(modal,/remappedFormulaSettings \?\? roomItem\?\.quantityFormulaSettings/);
assert.match(categoryCloud,/roomCategoryMergePaths\(payload\)\.map/);
console.log('Room editor category formula rebind and whole category map merge Golden PASS');

// A formula-free editor submit also replaces category maps. Simulate the
// recursive merge of the previous writer and the top-level category masks of
// the centralized writer: the old A contribution must disappear after reload.
const noFormulaRoom = { ...sourceCategoryRoom, quantityFormulaSettings: undefined };
const noFormulaPatch = planRoomMainCategoryChange(noFormulaRoom, reclassCatalog, 'Vách').patch;
assert.equal(Object.hasOwn(noFormulaPatch, 'quantityFormulaSettings'), false);
const legacyReloaded = { ...noFormulaRoom, ...noFormulaPatch,
  categoryVolumes: { ...noFormulaRoom.categoryVolumes, ...noFormulaPatch.categoryVolumes },
  categoryVolumeUnits: { ...noFormulaRoom.categoryVolumeUnits, ...noFormulaPatch.categoryVolumeUnits },
};
const totalsForRoom = (room: RoomProgressItem) => reclassCatalog.map(work =>
  computeWorkVolumeDetailBreakdown(work, reclassCatalog, [room]).totalAssigned);
assert.deepEqual(totalsForRoom(legacyReloaded), [8, 8], 'Legacy recursive merge double-counts the old category');
assert.deepEqual(roomCategoryMergePaths({
  ...noFormulaPatch, unrelated: { notes: { selected: true, other: false } },
}).filter(path => ['categoryVolumes', 'categoryVolumeUnits', 'unrelated'].includes(path[0])), [
  ['categoryVolumes'], ['categoryVolumeUnits'], ['unrelated', 'notes', 'selected'], ['unrelated', 'notes', 'other'],
]);
const fixedReloaded = { ...noFormulaRoom, ...noFormulaPatch };
assert.deepEqual(totalsForRoom(fixedReloaded), [0, 8]);
assert.equal(fixedReloaded.subItems?.[0].id, sourceCategoryRoom.subItems?.[0].id);
assert.match(categoryCloud, /if \(subcollection === 'rooms'\) \{\s*return \{ mergeFields: roomCategoryMergePaths/,
  'Room category masks must apply even when the room has no formula map');
console.log('Room category without formulas: old total 0, new total 8, other nested maps keep recursive merge');


// PR591 follow-up: geometry and preview regression.
import './room-editor-category-resize-golden';

import { prepareRoomCategoryRebind } from '../src/utils/roomCategoryRebindGuard';
const completedStage={...sourceCategoryRoom.subItems![0],status:'Đã hoàn thành' as const,inspectionStatus:'Chưa nghiệm thu' as const,workCategoryId:'legacy-row'};
const completedSource={...sourceCategoryRoom,subItems:[completedStage]};
const completedCatalog=reclassCatalog.map(v=>(v.workCategoryId||v.id)==='cat1'?{...v,id:'legacy-row',workCategoryId:'cat1'}:v);
const legacySettings={...editorBindings,'sub:sub1':{...editorBindings['sub:sub1'],categoryKey:'id:legacy-row'}};
const completedArgs={sourceKey:'id:cat1',targetKey:'id:cat-wall',catalog:completedCatalog,floorId:sourceCategoryRoom.floorId,stages:[completedStage],affected:[completedStage],opened:completedSource,settings:legacySettings,sourceVolume:8,sourceUnit:'m²'};
const completedChecked=prepareRoomCategoryRebind(completedArgs);
assert.equal(completedChecked['sub:sub1'].categoryKey,'id:cat1');
assert.equal(completedChecked['sub:sub1'].expression,legacySettings['sub:sub1'].expression);
assert.equal(remapRoomCategoryFormulas(completedChecked,'id:cat1','id:cat-wall',['sub1'])['sub:sub1'].categoryKey,'id:cat-wall');
assert.equal(completedChecked['main:id:independent'],editorBindings['main:id:independent']);
assert.equal(legacySettings['sub:sub1'].categoryKey,'id:legacy-row');
assert.throws(()=>prepareRoomCategoryRebind({...completedArgs,affected:[{...completedStage,inspectionStatus:'Đạt nghiệm thu'}]}),/nghiệm thu/);
assert.throws(()=>prepareRoomCategoryRebind({...completedArgs,opened:{...completedSource,subItems:[{...completedStage,inspectionStatus:'Đạt nghiệm thu'}]}}),/nghiệm thu/);
assert.throws(()=>prepareRoomCategoryRebind({...completedArgs,affected:[{...completedStage,workVolume:999}]}),/giữ nguyên/);
assert.throws(()=>prepareRoomCategoryRebind({...completedArgs,affected:[{...completedStage,workCategoryId:'unknown'}]}),/không khớp/);
assert.throws(()=>prepareRoomCategoryRebind({...completedArgs,stages:[completedStage,completedStage]}),/trùng ID/);
assert.throws(()=>prepareRoomCategoryRebind({...completedArgs,settings:{...legacySettings,'sub:sub1':{...legacySettings['sub:sub1'],value:999}}}),/KL\/ĐVT/);
const legacyMain={...legacySettings,'main:id:legacy-row':{...legacySettings['main:id:cat1'],categoryKey:'id:legacy-row'}};
delete (legacyMain as Record<string,unknown>)['main:id:cat1'];
const normalizedMain=prepareRoomCategoryRebind({...completedArgs,settings:legacyMain});
assert.equal(normalizedMain['main:id:cat1'].expression,editorBindings['main:id:cat1'].expression);
assert.equal(normalizedMain['main:id:legacy-row'],undefined);
assert.equal(completedStage.status,'Đã hoàn thành');
assert.equal(completedStage.workVolume,sourceCategoryRoom.subItems![0].workVolume);
console.log('Completed unaccepted category rebind and legacy alias: 15 assertions PASS');

// A stable child ID cannot survive a parent category move unchanged.
const sourceWithChildCatalog={...sourceCategoryRoom,subItems:[{...sourceCategoryRoom.subItems![0],childCatalogId:'child-A'}]};
assert.throws(()=>planRoomMainCategoryChange(sourceWithChildCatalog,reclassCatalog,'Vách'),/liên kết/);
console.log('PASS parent reassignment refuses a linked child before orphaning the ID');
