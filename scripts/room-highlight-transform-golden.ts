import './prod-room-formula-transfer-golden';
import fs from 'node:fs';
import {captureScopedUndoStep,applyScopedUndoStep} from '../src/utils/undoRedoScoped';
import {resolveHighlightLayerOrder, moveHighlightLayers, validateHighlightLayerOrder, highlightLayerToken, hitHighlightLayer,remapDuplicatedHighlightOrder} from '../src/utils/highlightLayerOrder';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../src/types';
import { createFloorMetricCalibration } from '../src/utils/floorMetricCalibration';
import { recalculateRoomAfterHighlightChange } from '../src/utils/roomQuantityAutoUpdate';
import {
  getRoomHighlightBounds,
  mirrorRoomHighlight,
  resizeRoomHighlightToBounds,
  rotateRoomHighlight,
  snapRotationDelta,
} from '../src/utils/roomHighlightGeometry';
import { isPointInsideRoom } from '../src/utils/defectLinkageUtils';
import {
  DEFAULT_CAD_ALIGNMENT,
  rebuildCadRoomForAlignment,
  remapPointBetweenCadAlignments,
} from '../src/utils/cadAlignment';

const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const near = (a: number, b: number, tolerance = 0.2) => Math.abs(a - b) <= tolerance;

const base: RoomProgressItem = {
  id: 'ROOM-ROTATE-1', floorId: 'floor-a', floorName: 'Tầng 8', roomName: 'Căn A08',
  x: 20, y: 30, width: 20, height: 10,
  frameStatus: 'Chưa làm', boardStatus: 'Chưa làm', inspectionStatus: 'Chưa nghiệm thu',
  teamId: 'team-1', assignedTeam: 'Đội A', workCategoryId: 'cat-1', workCategory: 'Trần', updatedAt: 1,
};

const rotated = rotateRoomHighlight(base, 37, 1.5);
check(rotated.id === base.id && rotated.floorId === base.floorId && rotated.teamId === base.teamId && rotated.workCategoryId === base.workCategoryId, 'Rotation must preserve authoritative business IDs.');
check(rotated.roomName === base.roomName && rotated.assignedTeam === base.assignedTeam, 'Rotation must preserve room/team labels.');
check(Array.isArray(rotated.points) && rotated.points.length === 4, 'Rotating a rectangle must persist real polygon geometry.');
const baseCenter = getRoomHighlightBounds(base);
const rotatedCenter = getRoomHighlightBounds(rotated);
check(near(baseCenter.cx, rotatedCenter.cx) && near(baseCenter.cy, rotatedCenter.cy), 'Arbitrary rotation must preserve the room center unless canvas-edge fitting is required.');

const quarterTurn = rotateRoomHighlight(base, 90, 1);
check(near(quarterTurn.width, 10) && near(quarterTurn.height, 20), '90-degree rotation must swap rectangle width/height on square geometry.');
check(isPointInsideRoom(30, 35, quarterTurn), 'Hit-test must follow rotated polygon geometry.');

const mirroredTwice = mirrorRoomHighlight(mirrorRoomHighlight(base, 'horizontal'), 'horizontal');
const mirroredBounds = getRoomHighlightBounds(mirroredTwice);
check(near(mirroredBounds.x, base.x) && near(mirroredBounds.y, base.y) && near(mirroredBounds.width, base.width) && near(mirroredBounds.height, base.height), 'Double horizontal mirror must restore original bounds.');

const resized = resizeRoomHighlightToBounds(rotated, { x: 10, y: 12, width: 30, height: 24 });
const resizedBounds = getRoomHighlightBounds(resized);
check(near(resizedBounds.x, 10) && near(resizedBounds.y, 12) && near(resizedBounds.width, 30) && near(resizedBounds.height, 24), 'Polygon resize must transform real points to the requested bounds.');

check(snapRotationDelta(87) === 90 && snapRotationDelta(94) === 90 && snapRotationDelta(82) === 82, 'Rotation handle must softly snap only near 90-degree increments.');

const cadRoom: RoomProgressItem = {
  ...base,
  id: 'ROOM-CAD-1',
  cadSource: {
    format: 'DXF',
    rawPoints: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }],
    extents: { minX: 0, minY: 0, maxX: 400, maxY: 400 },
    layer: 'ROOM',
    source: 'LWPOLYLINE',
  },
};
const alignedCadRoom = rebuildCadRoomForAlignment(cadRoom, { left: 10, top: 20, width: 80, height: 60, rotation: 0 });
check(near(alignedCadRoom.x, 30) && near(alignedCadRoom.y, 50), 'CAD alignment must rebuild room position from immutable rawPoints.');
check(near(alignedCadRoom.width, 40) && near(alignedCadRoom.height, 15), 'CAD alignment must scale room geometry into the target floor-plan rectangle.');
check(alignedCadRoom.id === cadRoom.id && alignedCadRoom.cadSource === cadRoom.cadSource, 'CAD alignment must preserve roomId and immutable CAD source.');
const remappedDefect = remapPointBetweenCadAlignments({ x: 50, y: 50 }, DEFAULT_CAD_ALIGNMENT, { left: 10, top: 20, width: 80, height: 60, rotation: 0 });
check(near(remappedDefect.x, 50) && near(remappedDefect.y, 50), 'Defect point must remap through the same CAD transform.');
const rotatedDefect = remapPointBetweenCadAlignments({ x: 25, y: 50 }, DEFAULT_CAD_ALIGNMENT, { left: 0, top: 0, width: 100, height: 100, rotation: 90 });
check(near(rotatedDefect.x, 50) && near(rotatedDefect.y, 25), 'Defect remap must follow CAD rotation.');

const floorPlanUi = fs.readFileSync('src/components/FloorPlanDefectTab.tsx', 'utf8');
const pdfUi = fs.readFileSync('src/components/ExportPdfModal.tsx', 'utf8');
check(floorPlanUi.includes("handleStartDrag(e, room, 'rotate')"), 'Selected room must expose a draggable rotation handle.');
check(floorPlanUi.includes("applySelectedRoomTransform('rotate90')") && floorPlanUi.includes("applySelectedRoomTransform('rotate180')"), 'Selected room must expose quick 90/180 rotation actions.');
check(floorPlanUi.includes("applySelectedRoomTransform('mirror-horizontal')") && floorPlanUi.includes("applySelectedRoomTransform('mirror-vertical')"), 'Selected room must expose horizontal/vertical mirror actions.');
check(floorPlanUi.includes('rotationPreview?.roomId === room.id'), 'Free rotation must show a live angle badge.');
check(floorPlanUi.includes('preserveValidRoomId: true'), 'Highlight geometry edits must not silently reassign an existing Defect roomId.');
check(pdfUi.includes('<polygon points="${ptsStr}"'), 'PDF export must render persisted polygon geometry after rotation.');
check(floorPlanUi.includes('Căn chỉnh CAD với mặt bằng'), 'Floor-plan UI must expose floor-level CAD alignment for later image/PDF backgrounds.');
check(floorPlanUi.includes('remapPointBetweenCadAlignments'), 'CAD alignment must remap Defect pins together with the CAD layer.');
check(floorPlanUi.includes('cadAlignment'), 'Floor-plan alignment must persist on the FloorPlan record.');

console.log('ROOM HIGHLIGHT TRANSFORM GOLDEN PASS');

 // PROD resize auto-update: use the same persistence representation as the existing room editor.
 const floor: FloorPlan = {id:'floor-a',floorName:'Test',imageUrl:'https://example.invalid/test.png',uploadedAt:'2026-12-09'};
 const calibration = createFloorMetricCalibration(floor,{width:1000,height:500},{x:0,y:0},{x:10,y:0},1);
 if (!calibration) throw new Error('Test calibration missing');
 floor.highlightMetricCalibration = calibration;
 const catalog = [
   {id:'work1',workCategoryId:'cat-1',title:'Trần',floorId:floor.id,unit:'m²'},
   {id:'work2',workCategoryId:'cat-2',title:'Bả sơn',floorId:floor.id,unit:'m²'}
 ] as WorkVolume[];
 const linked: RoomProgressItem = {...base,x:10,y:10,width:40,height:40,volumeUnit:'m²',workVolume:8,
   categoryVolumes:{'Trần':8,'Bả sơn':12},categoryVolumeUnits:{'Trần':'m²','Bả sơn':'m²'},
   subItems:[
     {id:'s1',name:'Tấm',category:'Trần',status:'Chưa làm',workVolume:16},
     {id:'s2',name:'Bả',category:'Bả sơn',status:'Chưa làm',workVolume:24},
     {id:'s3',name:'Sơn',category:'Bả sơn',status:'Chưa làm',workVolume:8},
     {id:'s4',name:'Đã nghiệm thu',category:'Trần',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:8},
     {id:'s5',name:'Nhập tay',category:'Trần',status:'Chưa làm',workVolume:7}
   ],
   quantityFormulaSettings:{
     'main:id:cat-1':{expression:'S',auto:true,categoryKey:'id:cat-1',unit:'m²',value:8},
     'main:id:cat-2':{expression:'S*1.5',auto:true,categoryKey:'id:cat-2',unit:'m²',value:12},
     'sub:s1':{expression:'KL*2',auto:true,categoryKey:'id:cat-1',unit:'m²',value:16},
     'sub:s2':{expression:'KL*2',auto:true,categoryKey:'id:cat-2',unit:'m²',value:24},
     'sub:s3':{expression:'S',auto:true,categoryKey:'id:cat-2',unit:'m²',value:8},
     'sub:s4':{expression:'KL',auto:true,categoryKey:'id:cat-1',unit:'m²',value:8}
   }
 };
 const before = JSON.stringify(linked);
 const geometryEdit = {...linked,width:60};
 const updated = recalculateRoomAfterHighlightChange(linked,geometryEdit,floor,catalog);
 check(updated.workVolume===12 && updated.categoryVolumes?.['Trần']===12 && updated.categoryVolumes?.['Bả sơn']===18,'Both linked main categories must recalculate on resize');
 check(JSON.stringify(updated.subItems?.map(s=>s.workVolume))===JSON.stringify([24,36,12,8,7]),'Linked children must recalculate after main quantities; accepted and manual rows stay fixed');
 check(updated.quantityFormulaSettings?.['sub:s2']?.expression==='KL*2' && updated.quantityFormulaSettings?.['sub:s2']?.value===36,'Keep original formula and update stored result together');
 check(JSON.stringify(linked)===before,'Previous room snapshot must stay immutable');
 const nonGeometryEdit = {...linked,notes:'Test'};
 check(recalculateRoomAfterHighlightChange(linked,nonGeometryEdit,floor,catalog)===nonGeometryEdit,'Do not recalculate unrelated edits');
 const locked = {...linked,positionLocked:true};
 const lockedEdit = {...locked,width:60};
 check(recalculateRoomAfterHighlightChange(locked,lockedEdit,floor,catalog)===lockedEdit,'Do not recalculate locked rooms');
 check(recalculateRoomAfterHighlightChange(linked,geometryEdit,{...floor,imageOfflineStale:true},catalog)===geometryEdit,'Do not recalculate with stale calibration');
 const app = fs.readFileSync('src/App.tsx','utf8');
 check(app.includes('recalculateRoomAfterHighlightChange(existing, candidate, prev.floorPlans.find') &&
   app.includes('recalculateRoomAfterHighlightChange(r, candidate, prev.floorPlans.find'),'Single and batch saves must both connect the geometry recalculation');
 console.log('PROD HIGHLIGHT AUTO RECALC GOLDEN PASS');

const layerA={...base,id:'A',roomName:'A'},layerB={...base,id:'B',roomName:'B'},layerC={...base,id:'C',roomName:'C'},layerD={...base,id:'D',roomName:'D'};
const layers=[layerA,layerB,layerC,layerD];
const layerSnapshot=JSON.stringify(layers);
const ids=(rows:RoomProgressItem[])=>rows.map(r=>r.id).join(',');
check(ids(resolveHighlightLayerOrder(layers,undefined))==='A,B,C,D','Legacy layer order remains unchanged');
check(ids(resolveHighlightLayerOrder(layers,['C','missing','C','A']))==='C,A,B,D','Normalize missing/duplicate IDs and append new rooms');
check(moveHighlightLayers(['A','B','C','D'],['B','D'],'front').join(',')==='A,C,B,D','Bring selected layers to front in relative order');
check(moveHighlightLayers(['A','B','C','D'],['B','D'],'back').join(',')==='B,D,A,C','Send selected layers to back in relative order');
check(moveHighlightLayers(['A','B','C','D'],['B','C'],'forward').join(',')==='A,D,B,C','Move adjacent selected block forward');
check(moveHighlightLayers(['A','B','C','D'],['B','C'],'backward').join(',')==='B,C,A,D','Move adjacent selected block backward');
const layerFloor:FloorPlan={id:base.floorId,floorName:'Test',imageUrl:'',uploadedAt:'',revision:2,highlightLayerOrder:['A','B','C','D']};
const token=highlightLayerToken(layerFloor,layers);
check(validateHighlightLayerOrder(layerFloor,layers,['B','C','A','D'],token),'Valid order should be accepted');
check(!validateHighlightLayerOrder(layerFloor,layers,['B','C','A','A'],token),'Duplicate layer IDs must be rejected');
check(!validateHighlightLayerOrder(layerFloor,layers,['B','C','A','other'],token),'Foreign room IDs must be rejected');
check(!validateHighlightLayerOrder({...layerFloor,revision:3},layers,['B','C','A','D'],token),'Stale layerFloor revision must be rejected');
check(!validateHighlightLayerOrder(layerFloor,layers.slice(1),['B','C','D'],token),'Changed room membership must be rejected');
check(JSON.stringify(layers)===layerSnapshot,'Layer operations must preserve all room data and original order');
check(hitHighlightLayer(layerA,30,35,1000,1000)&&hitHighlightLayer(layerB,30,35,1000,1000),'Overlapping rectangles both selectable');
const line={...layerA,isPolyline:true,points:[{x:20,y:30},{x:40,y:30}]};
check(hitHighlightLayer(line,30,30.5,1000,1000),'Near polyline is selectable');
check(!hitHighlightLayer(line,30,35,1000,1000),'Polyline bounding box must not capture empty space');
const appLayerSource=fs.readFileSync('src/App.tsx','utf8');
check(appLayerSource.includes('validateHighlightLayerOrder(currentFloor, rooms, updates.highlightLayerOrder, expectedPreviewToken)'),'Layer persistence uses stale-token validation');
check(floorPlanUi.includes('layerDisplayRooms.map')&&floorPlanUi.includes('roomColorIndices.get(room.id)'),'Visual layer order must preserve original color index');
check(floorPlanUi.includes('data-hnl-highlight-overlap-picker')&&floorPlanUi.includes('data-hnl-highlight-layer-move'),'Overlap picker and four layer actions are wired');

/** PR567 data safety regressions: first reorder Undo -> merge -> reload -> Redo. */
const legacyFloor={...layerFloor,highlightLayerOrder:undefined};
const reorderedFloor={...layerFloor,highlightLayerOrder:['D','B','A','C']};
const beforeHistory:{floorPlans:FloorPlan[];roomProgressList:RoomProgressItem[]}={floorPlans:[legacyFloor],roomProgressList:layers};
const afterHistory:{floorPlans:FloorPlan[];roomProgressList:RoomProgressItem[]}={floorPlans:[reorderedFloor],roomProgressList:layers};
const history=captureScopedUndoStep(beforeHistory,afterHistory,'fixture-project');
if(!history)throw Error('Expected scoped layer history');
const undone=applyScopedUndoStep(afterHistory,history,'undo','fixture-project');
if(!undone.ok)throw Error('First reorder Undo rejected');
check(JSON.stringify(undone.state.floorPlans[0].highlightLayerOrder)==='[]','Undo must explicitly clear persisted order for merge writes');
const serverAfterUndo={...reorderedFloor,...JSON.parse(JSON.stringify(undone.state.floorPlans[0])),revision:3,updatedAt:30};
check(ids(resolveHighlightLayerOrder(layers,serverAfterUndo.highlightLayerOrder))==='A,B,C,D','Merged/reloaded undo restores legacy order');
const redone=applyScopedUndoStep({floorPlans:[serverAfterUndo],roomProgressList:layers},history,'redo','fixture-project');
check(redone.ok&&redone.state.floorPlans[0].highlightLayerOrder?.join(',')==='D,B,A,C','Redo must accept absent/empty order equivalence');
const remoteFloor={...reorderedFloor,highlightLayerOrder:['C','A','D','B']};
check(!applyScopedUndoStep({floorPlans:[remoteFloor],roomProgressList:layers},history,'undo','fixture-project').ok,'Remote reorder blocks stale Undo');
check(!applyScopedUndoStep(afterHistory,history,'undo','different-project').ok,'Cross-project history must fail');
check(undone.state.roomProgressList===layers&&JSON.stringify(layers)===layerSnapshot,'Undo must not alter room data');
check(remapDuplicatedHighlightOrder(layers,['D','B','A','C','unknown'],{A:'A-new',B:'B-new',C:'C-new',D:'D-new'})?.join(',')==='D-new,B-new,A-new,C-new','Duplicate preserves visual order with new room IDs only');
check(remapDuplicatedHighlightOrder(layers,undefined,{A:'A-new'})===undefined,'Legacy duplicate has no forced order');

check(appLayerSource.includes('remapDuplicatedHighlightOrder(sourceRooms, sourcePlan.highlightLayerOrder, roomIdMap)'),'Duplicate must remap only layer order to clone IDs');
console.log('PROD HIGHLIGHT LAYER + HISTORY GOLDEN PASS');
