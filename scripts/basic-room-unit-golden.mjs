import assert from 'node:assert/strict';
import {assertBasicQuantityDraftCurrent,mergeBasicRoomOperationalStages,isBasicChildQuantityLocked} from '../src/utils/roomQuantityFormula.ts';
const old={id:'r',floorId:'f',revision:1,updatedAt:1,subItems:[{id:'s',workVolume:25,volumeUnit:'m²',status:'Chưa làm'}]};
const changed={...old,subItems:[{...old.subItems[0],volumeUnit:'Cái'}]};
assert.doesNotThrow(()=>assertBasicQuantityDraftCurrent(old,old,changed));
assert.throws(()=>assertBasicQuantityDraftCurrent(old,{...old,revision:2},changed));
assert.throws(()=>assertBasicQuantityDraftCurrent(old,{...old,subItems:[{...old.subItems[0],volumeUnit:'m'}]},changed));
for(const inspectionStatus of ['Chưa nghiệm thu','Chưa đạt (Cần sửa)',undefined]){
 const done={...old,subItems:[{...old.subItems[0],status:'Đã hoàn thành',inspectionStatus}]};
 const edited={...done,subItems:[{...done.subItems[0],workVolume:30,volumeUnit:'Cái'}]};
 assert.equal(isBasicChildQuantityLocked(done,done.subItems[0],false),false);
 assert.doesNotThrow(()=>assertBasicQuantityDraftCurrent(done,done,edited));
 assert.equal(isBasicChildQuantityLocked(done,done.subItems[0],true),true);
 assert.throws(()=>assertBasicQuantityDraftCurrent(done,{...done,subItems:[{...done.subItems[0],inspectionStatus:'Đạt nghiệm thu'}]},edited));
 const accepted={...done,subItems:[{...edited.subItems[0],inspectionStatus:'Đạt nghiệm thu'}]};
 assert.doesNotThrow(()=>assertBasicQuantityDraftCurrent(done,done,accepted));
}
const locked={...old,subItems:[{...old.subItems[0],status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu'}]};
assert.throws(()=>assertBasicQuantityDraftCurrent(locked,locked,changed));
assert.equal(isBasicChildQuantityLocked(locked,changed.subItems[0],false),true);
for(const patch of [{positionLocked:true},{inspectionStatus:'Đạt nghiệm thu'}]){
 const r={...old,...patch};assert.equal(isBasicChildQuantityLocked(r,r.subItems[0],false),true);assert.throws(()=>assertBasicQuantityDraftCurrent(r,r,changed));
}
assert.equal(mergeBasicRoomOperationalStages(old.subItems,changed.subItems)[0].volumeUnit,'m²');
const formulaSetting={expression:'KL*2',auto:true,categoryKey:'id:cat',unit:'m²',value:25};
const formulaRoom={...old,quantityFormulaSettings:{'sub:s':formulaSetting}};
const formulaEdit={...formulaRoom,quantityFormulaSettings:{'sub:s':{...formulaSetting,expression:'25',auto:false}}};
assert.doesNotThrow(()=>assertBasicQuantityDraftCurrent(formulaRoom,formulaRoom,formulaEdit));
assert.throws(()=>assertBasicQuantityDraftCurrent(formulaRoom,{...formulaRoom,quantityFormulaSettings:{'sub:s':{...formulaSetting,expression:'KL*3'}}},formulaEdit));
const acceptedFormulaRoom={...formulaRoom,subItems:[{...old.subItems[0],inspectionStatus:'Đạt nghiệm thu'}]};
assert.throws(()=>assertBasicQuantityDraftCurrent(acceptedFormulaRoom,acceptedFormulaRoom,{...acceptedFormulaRoom,quantityFormulaSettings:formulaEdit.quantityFormulaSettings}));
console.log('PASS unit-only stale guard, finalized and editor protection, formula-only stale guard');
