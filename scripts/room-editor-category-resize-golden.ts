import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { FloorPlan, RoomProgressItem, WorkVolume } from '../src/types';
import { createFloorMetricCalibration } from '../src/utils/highlightMetricGeometry.ts';
import { resizeRoomHighlightSide, resizeRoomHighlightToBounds } from '../src/utils/roomHighlightGeometry';
import { recalculateLinkedRoomQuantities, roomCategoryIdForSave, roomFormulaCategoryKey } from '../src/utils/roomQuantityAutoUpdate';
import { remapRoomCategoryFormulas } from '../src/utils/roomFormulaRetention';

const image={width:1000,height:500};
const floor:FloorPlan={id:'F1',floorName:'Tầng 1',imageUrl:'https://example.invalid/floor.png',uploadedAt:'2026-12-13'};
const calibration=createFloorMetricCalibration(floor,image,{x:0,y:0},{x:10,y:0},1);
assert.ok(calibration);floor.highlightMetricCalibration=calibration;
const catalogRow=(id:string,workCategoryId:string,title:string,floorId:string):WorkVolume=>({
  id,workCategoryId,title,floorId,floor:floorId,category:'Trần',unit:'m²',planned:100,actual:0,unitPrice:0,status:'Chưa thi công',
});
const catalog=[catalogRow('other-old','OTHER-OLD','Trần cũ','F2'),catalogRow('other-new','OTHER-NEW','Trần mới','F2'),
  catalogRow('local-old','LOCAL-OLD','Trần cũ','F1'),catalogRow('local-new','LOCAL-NEW','Trần mới','F1')];
const initial:RoomProgressItem={id:'R1',roomName:'P1',floorId:'F1',x:10,y:10,width:40,height:40,
  frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,
  workCategory:'Trần cũ',workCategoryId:'LOCAL-OLD',workVolume:8,volumeUnit:'m²',categoryVolumes:{'Trần cũ':8},categoryVolumeUnits:{'Trần cũ':'m²'},
  subItems:[
    {id:'S1',name:'Khung',category:'Trần cũ',workCategoryId:'LOCAL-OLD',status:'Chưa làm',workVolume:16},
    {id:'S2',name:'Tấm',category:'Trần cũ',workCategoryId:'LOCAL-OLD',status:'Chưa làm',workVolume:24},
    {id:'S3',name:'Chu vi',category:'Trần cũ',workCategoryId:'LOCAL-OLD',status:'Chưa làm',workVolume:12,volumeUnit:'m'},
    {id:'S4',name:'Số cố định',category:'Trần cũ',workCategoryId:'LOCAL-OLD',status:'Chưa làm',workVolume:7},
    {id:'S5',name:'Đã chốt',category:'Trần cũ',workCategoryId:'LOCAL-OLD',status:'Chưa làm',workVolume:8},
  ],quantityFormulaSettings:{
    'main:id:LOCAL-OLD':{expression:'S',auto:true,categoryKey:'id:LOCAL-OLD',unit:'m²',value:8},
    'sub:S1':{expression:'KL*2',auto:true,categoryKey:'id:LOCAL-OLD',unit:'m²',value:16},
    'sub:S2':{expression:'S*3',auto:true,categoryKey:'id:LOCAL-OLD',unit:'m²',value:24},
    'sub:S3':{expression:'P',auto:true,categoryKey:'id:LOCAL-OLD',unit:'m',value:12},
    'sub:S4':{expression:'3+4',auto:false,categoryKey:'id:LOCAL-OLD',unit:'m²',value:7},
    'sub:S5':{expression:'S',auto:true,categoryKey:'id:LOCAL-OLD',unit:'m²',value:8},
  }};
const before=JSON.stringify(initial);
const newName='Trần mới';
const newKey=roomFormulaCategoryKey(newName,catalog,floor.id,newName);
assert.equal(newKey,'id:LOCAL-NEW');
const migrated=remapRoomCategoryFormulas(initial.quantityFormulaSettings!,'id:LOCAL-OLD',newKey,initial.subItems!.map(s=>s.id));
const saved:RoomProgressItem={...initial,workCategory:newName,
  workCategoryId:roomCategoryIdForSave(newName,catalog,floor.id,{category:initial.workCategory,id:initial.workCategoryId}),
  categoryVolumes:{[newName]:8},categoryVolumeUnits:{[newName]:'m²'},quantityFormulaSettings:migrated,
  subItems:initial.subItems!.map(s=>({...s,category:newName,workCategoryId:roomCategoryIdForSave(newName,catalog,floor.id,{category:s.category,id:s.workCategoryId})})),
};
assert.equal(saved.workCategoryId,'LOCAL-NEW');
assert.ok(saved.subItems!.every(s=>s.workCategoryId==='LOCAL-NEW'));
assert.equal(saved.quantityFormulaSettings!['main:id:LOCAL-OLD'],undefined);
assert.equal(saved.quantityFormulaSettings!['main:id:LOCAL-NEW'].expression,'S');
assert.equal(saved.quantityFormulaSettings!['sub:S1'].expression,'KL*2');
assert.equal(JSON.stringify(initial),before);
saved.subItems=saved.subItems!.map(s=>s.id==='S5'?{...s,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu'}:s);
const serialized=JSON.stringify(saved);const reload=JSON.parse(serialized) as RoomProgressItem;
const resized=resizeRoomHighlightToBounds(reload,{x:10,y:10,width:60,height:40});
const calculated=recalculateLinkedRoomQuantities(resized,floor,catalog);
assert.equal(calculated.workVolume,12);
assert.equal(calculated.categoryVolumes?.[newName],12);
assert.deepEqual(calculated.subItems!.map(s=>s.workVolume),[24,36,16,7,8]);
assert.deepEqual(calculated.subItems!.map(s=>s.id),reload.subItems!.map(s=>s.id));
assert.equal(calculated.quantityFormulaSettings!['sub:S1'].value,24);
assert.equal(calculated.quantityFormulaSettings!['sub:S2'].value,36);
assert.equal(calculated.quantityFormulaSettings!['sub:S3'].value,16);
assert.equal(calculated.quantityFormulaSettings!['sub:S1'].expression,'KL*2');
assert.equal(calculated.quantityFormulaSettings!['sub:S5'].value,8);
assert.equal(JSON.stringify(reload),serialized);
assert.equal(recalculateLinkedRoomQuantities(calculated,floor,catalog),calculated);
const shrunk=resizeRoomHighlightSide(calculated,'e',{x:10,y:10,width:40,height:40});
const recalculated=recalculateLinkedRoomQuantities(shrunk,floor,catalog);
assert.equal(recalculated.workVolume,8);
assert.deepEqual(recalculated.subItems!.map(s=>s.workVolume),[16,24,12,7,8]);
const badStage={...resized,subItems:resized.subItems!.map(s=>s.id==='S1'?{...s,workCategoryId:'OTHER-NEW'}:s)};
const blocked=recalculateLinkedRoomQuantities(badStage,floor,catalog);
assert.equal(blocked.workVolume,12);
assert.equal(blocked.subItems![0].workVolume,16);
assert.equal(blocked.quantityFormulaSettings!['sub:S1'].expression,'KL*2');
assert.equal(roomCategoryIdForSave(newName,catalog,floor.id,{category:newName,id:'OTHER-NEW'}),'LOCAL-NEW');
assert.equal(roomCategoryIdForSave(newName,catalog,floor.id,{category:newName,id:'OTHER-NEW',frozen:true}),'OTHER-NEW');
const ambiguous=[...catalog,catalogRow('local-ambiguous','LOCAL-AMBIGUOUS',newName,'F1')];
assert.equal(roomCategoryIdForSave(newName,ambiguous,floor.id),undefined);
assert.equal(roomCategoryIdForSave(newName,ambiguous,floor.id,{category:newName,id:'LOCAL-NEW'}),'LOCAL-NEW');
assert.equal(roomCategoryIdForSave(newName,ambiguous,floor.id,{category:'Trần cũ',id:'LOCAL-OLD'}),undefined);
assert.equal(recalculateLinkedRoomQuantities(resized,floor,ambiguous),resized);
const locked={...resized,positionLocked:true};assert.equal(recalculateLinkedRoomQuantities(locked,floor,catalog),locked);
const accepted={...resized,inspectionStatus:'Đạt nghiệm thu' as const};assert.equal(recalculateLinkedRoomQuantities(accepted,floor,catalog),accepted);
const staleFloor={...floor,imageRevision:99};assert.equal(recalculateLinkedRoomQuantities(resized,staleFloor,catalog),resized);
const modal=fs.readFileSync('src/components/RoomHighlightModal.tsx','utf8');
assert.match(modal,/finalWorkCategoryId = roomCategoryIdForSave\(effectiveWorkCategory,workVolumes,floorId/);
assert.match(modal,/subWorkCategoryId = roomCategoryIdForSave\(sCat,workVolumes,floorId/);
const app=fs.readFileSync('src/App.tsx','utf8');
assert.ok(app.includes('recalculateLinkedRoomQuantities(candidate,prev.floorPlans.find(fp=>fp.id===candidate.floorId),prev.workVolumes)'));
const map=fs.readFileSync('src/components/FloorPlanDefectTab.tsx','utf8');
assert.ok(map.includes('void commitReviewedGeometry(modifiedRooms)')&&map.includes('onCommitRoomQuantityAdjustment({...initial,token:pending.token,projectId:currentProjectId})'));
console.log('PASS room category resize: floor-scoped ID, main S, child KL/S/P, saved/reloaded, shrink/grow, frozen/manual, ambiguity, stale calibration, original data and real save/drag wiring.');
assert.match(modal,/const materialPreviewActive = isOpen && showMaterialEstimates;/);
assert.match(modal,/const roomMaterialNeedResult = React\.useMemo\(\(\) => \{\s*if \(!materialPreviewActive\) return null;/);
assert.match(modal,/if \(!materialPreviewActive \|\| !roomItem\?\.id\) return map;/);
assert.match(modal,/materialPreviewActive \? buildMaterialAliasMap\(materialNorms\) : new Map/);
assert.doesNotMatch(modal,/const stockMap = React\.useMemo/);
assert.match(modal,/if \(isAutoIssuing \|\| !materialPreviewActive \|\| !roomMaterialNeedResult\) return;/);
assert.match(modal,/if \(roomMaterialNeedResult\.failClosed\)/);
assert.match(modal,/\[materialPreviewActive, roomItem, floorId, floorName, roomName, workCategory, categoryVolumes, subItems, workVolume, volumeUnit, assignedTeam, materialNorms, inventory, workVolumes, teams,\s*liveCatalogRows\]/);
assert.match(modal,/computeMaterialNeeds\(\{[\s\S]*?workVolumes, teams,[\s\S]*?scope: \{ roomId: draftRoom.id \}/);
assert.match(modal,/computeMaterialNeeds\(\{[\s\S]*?materialChildCatalog:liveCatalogRows/);
console.log('PASS hidden material preview skips full material/stock calculation; current inputs, team ownership and issue guard retained.');
