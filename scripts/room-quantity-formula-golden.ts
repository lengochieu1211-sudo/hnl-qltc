import assert from 'node:assert/strict';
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
assert.equal(recalculated.subItems?.[1].workVolume,8);
assert.equal(recalculated.subItems?.[2].workVolume,7);
assert.equal(recalculated.quantityFormulaSettings?.['main:id:cat1'].value,12);
assert.equal(recalculated.quantityFormulaSettings?.['sub:sub1'].value,24);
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
assert.deepEqual(preview.changes.map(c=>[c.settingId,c.before,c.after]),[['main:id:cat1',8,32],['sub:sub1',16,64]]);
assert.equal(preview.changedRooms.get(linked.id)?.subItems?.[1].workVolume,8);
assert.equal(preview.changedRooms.get(linked.id)?.subItems?.[2].workVolume,7);
assert.equal(JSON.stringify(linked),linkedSnapshot);
assert.equal(previewFloorCalibrationQuantities(floor,newCalibration,[linked,{...linked,id:'other',floorId:'other'}],catalog)?.token,preview.token);
assert.notEqual(previewFloorCalibrationQuantities(floor,newCalibration,[{...linked,revision:2}],catalog)?.token,preview.token);
assert.notEqual(previewFloorCalibrationQuantities(floor,newCalibration,[manualOverride],catalog)?.token,preview.token);
assert.equal(previewFloorCalibrationQuantities(floor,newCalibration,[{...linked,positionLocked:true}],catalog)?.changes.length,0);
assert.equal(previewFloorCalibrationQuantities({...floor,imageOfflineStale:true},newCalibration,[linked],catalog),null);
assert.equal(previewFloorCalibrationQuantities({...floor,imageRevision:5},newCalibration,[linked],catalog),null);
assert.notEqual(previewFloorCalibrationQuantities({...floor,revision:3},newCalibration,[linked],catalog)?.token,preview.token);
// Local preflight only: never claim that this proves atomic cloud persistence.
for(const count of [0,1,399,400,401]) {
  const many=Array.from({length:count},(_,i)=>({...linked,id:'mass-'+i}));
  const plan=previewFloorCalibrationQuantities(floor,newCalibration,many,catalog);
  assert.ok(plan);
  assert.equal(plan.changedRooms.size,count);
  assert.equal(plan.changes.length,count*2);
  assert.equal(Boolean(plan.blockedReason),count>=400);
}
assert.ok(previewFloorCalibrationQuantities(floor,newCalibration,[linked,{...linked}],catalog)?.blockedReason);
assert.ok(previewFloorCalibrationQuantities(floor,newCalibration,[linked,{...linked,floorId:'other'}],catalog)?.blockedReason);
assert.ok(previewFloorCalibrationQuantities(floor,newCalibration,[{...linked,id:''}],catalog)?.blockedReason);
assert.equal(previewFloorCalibrationQuantities(floor,newCalibration,[linked,{...linked,id:'other',floorId:'other'}],catalog)?.blockedReason,null);
console.log('Calibration local write preflight: PASS (5 size boundaries, 4 ID cases; not remote CAS)');
const appCalibration=fs.readFileSync('src/App.tsx','utf8');
assert.ok(appCalibration.includes('preview.token !== expectedPreviewToken'));
assert.ok(appCalibration.includes('updates.highlightMetricCalibration && preview?.blockedReason'));
assert.ok(appCalibration.includes('preview.changedRooms.get(room.id)'));

assert.equal(recalculateLinkedRoomQuantities(resized,{...floor,imageOfflineStale:true},catalog),resized);
const calibrationUi=fs.readFileSync('src/components/FloorMetricCalibration.tsx','utf8');
assert.match(calibrationUi,/draftSource === sourceRevision/);
assert.match(calibrationUi,/image\.getAttribute\('src'\) === floor\.imageUrl/);
assert.match(calibrationUi,/Khối lượng có công thức liên kết có thể tự cập nhật/);
assert.ok(calibrationUi.includes('data-hnl-calibration-quantity-preview'));
assert.ok(calibrationUi.includes('onSave(floor.id,draft,preview.token)'));
assert.ok(calibrationUi.includes('if (preview.blockedReason)'));
assert.ok(calibrationUi.includes("disabled={!draft || !preview || !!preview.blockedReason || savePhase !== 'idle' || !online}"));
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
assert.match(modal,/auto:hasLinkedQuantityVariables\(raw\),categoryKey/);
assert.doesNotMatch(modal,/toggleQuantityAuto/);
assert.match(modal,/quantityFormulaSettings/);
assert.match(modal,/data-hnl-sub-quantity-group/);
assert.match(modal,/data-hnl-sub-team-group/);
assert.match(ui,/<ExpressionDisplayInput[^>]*title=\{help\}/);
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

// Mobile-only child KL/ĐVT alignment: equal label/field tracks, reserved help
// track and wrapping feedback, without changing fine-pointer PC markup.
const mobileSubQuantityCss=helpCss.slice(helpCss.indexOf('/* Touch-only child quantity columns:'));
assert.ok(mobileSubQuantityCss.startsWith('/* Touch-only child quantity columns:'));
assert.ok(mobileSubQuantityCss.includes('@media (max-width: 1023px) and (pointer: coarse)'));
assert.ok(mobileSubQuantityCss.includes('grid-template-columns: var(--hnl-sub-quantity-label-width) minmax(0, 1fr);'));
assert.ok(mobileSubQuantityCss.includes('grid-template-columns: minmax(0, 1fr) var(--hnl-sub-quantity-help-width);'));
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


// Current EDITOR clients merge by stable stage identity, not stale array replacement.
const {mergeEditorRoomStages}=await import('../src/utils/editorRoomStageMerge');
const editorStages=resized.subItems!;
const editorIncoming=editorStages.map(s=>({...s,status:'Đang làm' as const,workVolume:999999,volumeUnit:'Cái',name:'Không được đổi',category:'Sai',workCategoryId:'wrong',highlightShapes:[]}));
const editorMerged=mergeEditorRoomStages(editorStages,[...editorIncoming.slice().reverse(),{id:'injected',name:'new',status:'Chưa làm'}])!;
assert.deepEqual(editorMerged.map(s=>s.id),editorStages.map(s=>s.id));
for(let i=0;i<editorStages.length;i++){
 const old=editorStages[i],next=editorMerged[i];
 assert.equal(next.workVolume,old.workVolume);assert.equal(next.volumeUnit,old.volumeUnit);assert.equal(next.name,old.name);assert.equal(next.category,old.category);assert.equal(next.workCategoryId,old.workCategoryId);assert.deepEqual(next.highlightShapes,old.highlightShapes);
 assert.equal(next.status,'Đang làm');
}
assert.equal(mergeEditorRoomStages(editorStages,[editorIncoming[0],editorIncoming[0]]),editorStages);
assert.equal(mergeEditorRoomStages(undefined,editorIncoming),undefined);
assert.equal(mergeEditorRoomStages(editorStages,[]),editorStages);
console.log('EDITOR client stage ID / protected-field regression PASS (server enforcement remains separate)');
