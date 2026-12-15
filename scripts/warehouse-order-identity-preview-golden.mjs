import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectWarehouseOrderIdentity } from '../src/utils/warehouseOrderIdentityPreview.ts';
import { warehouseOrderKey, retainedMaterialOrderDrafts, retainedOrderDrafts } from '../src/utils/warehouseCatalogOrder.ts';
const key = (name, unit='Cây', kind='material') => warehouseOrderKey(kind,name,unit);
const norm = (name, id='MAT-A', unit='Cây', extra={}) => ({materialName:name,materialId:id,unit,...extra});
const item = (name,unit='Cây',kind='material',displayName=name) => ({key:key(name,unit,kind),name:displayName,unit,kind,category:'Test'});
const voucher = (name,id='MAT-A',unit='Cây',extra={}) => ({materialName:name,materialId:id,unit,...extra});
const values = Object.freeze({quantity:68,kgPerUnit:3,quantityExpression:'12*5+8',kgPerUnitExpression:'2.5*1.2'});
const old = key('Thanh cũ'), current = key('Thanh mới');
const base = {items:[item('Thanh mới')],norms:[norm('Thanh mới')],equipment:[],vouchers:[voucher('Thanh cũ')],draft:{[old]:values}};
let count=0;
function run(name, patch, expected, candidate, source=old) {
  const input={...base,...patch};const before=JSON.stringify(input);const result=inspectWarehouseOrderIdentity(input)[source];
  assert.equal(result?.status,expected,name);
  if(candidate!==undefined)assert.equal(result?.candidate?.id,candidate,name);
  assert.equal(JSON.stringify(input),before,`${name}: input mutated`);
  count++;
  return result;
}
const match=run('renamed material: history matches stable ID',{},'candidate','MAT-A');
assert.equal(match.candidate.legacyKey,current);assert.equal(match.candidate.identityKey,JSON.stringify(['material','MAT-A']));
assert.equal(match.active,false);assert.equal(match.candidate.name,'Thanh mới');
run('exact current catalog', {draft:{[current]:values}}, 'candidate','MAT-A',current);
run('no evidence for orphan', {vouchers:[]}, 'no-evidence');
run('deleted norm retains old ID evidence', {vouchers:[],norms:[norm('Thanh mới'),norm('Thanh cũ','MAT-A','Cây',{deletedAt:123})]}, 'candidate','MAT-A');
run('deleted norm cannot be an active target', {items:[item('Thanh cũ')],norms:[norm('Thanh cũ','MAT-A','Cây',{deletedAt:123})]}, 'inactive');
run('legacy deleted boolean excludes target', {items:[item('Thanh cũ')],norms:[norm('Thanh cũ','MAT-A','Cây',{deleted:true})]}, 'inactive');
run('name-only historical material lacks ID', {vouchers:[{materialName:'Thanh cũ',unit:'Cây'}]}, 'legacy-id');
run('synthetic legacy hash not a stable identity', {vouchers:[voucher('Thanh cũ','MAT-LEGACY-aabbccdd')]}, 'legacy-id');
run('missing source ID mixed with stable ID', {vouchers:[voucher('Thanh cũ'),{materialName:'Thanh cũ',unit:'Cây'}]}, 'legacy-id');
run('same old name and unit with different IDs', {vouchers:[voucher('Thanh cũ'),voucher('Thanh cũ','MAT-B')]}, 'ambiguous-id');
run('name reuse across IDs', {norms:[norm('Thanh mới'),norm('Thanh cũ','MAT-B','Cây',{deletedAt:123})]}, 'ambiguous-id');
run('one stable ID across multiple norm categories', {norms:[norm('Thanh mới'),norm('Thanh mới')]}, 'candidate','MAT-A');
run('same catalog row is shared by distinct IDs', {norms:[norm('Thanh mới'),norm('Thanh mới','MAT-B')]}, 'ambiguous-target');
run('same stable ID has two active names', {items:[item('Thanh mới'),item('Tên khác')],norms:[norm('Thanh mới'),norm('Tên khác')]}, 'ambiguous-target');
run('unit changed must not copy quantity', {items:[item('Thanh mới','m')],norms:[norm('Thanh mới','MAT-A','m')]}, 'unit-changed','MAT-A');
run('unit aliases are recognized, not converted', {items:[item('Thanh mới','Tấm')],norms:[norm('Thanh mới','MAT-A','Tấm')],vouchers:[voucher('Thanh cũ','MAT-A','tam')],draft:{[key('Thanh cũ','Tấm')]:values}},'candidate','MAT-A',key('Thanh cũ','Tấm'));
run('multiple current units for same ID', {items:[item('Thanh mới'),item('Thanh mới','m')],norms:[norm('Thanh mới'),norm('Thanh mới','MAT-A','m')]},'ambiguous-target');
run('active destination has a draft already', {draft:{[old]:values,[current]:values}},'draft-conflict','MAT-A');
run('active destination draft conflict symmetric', {draft:{[old]:values,[current]:values}},'draft-conflict','MAT-A',current);
run('zero quantity with weight still occupied', {draft:{[old]:values,[current]:{quantity:0,kgPerUnit:3}}},'draft-conflict','MAT-A');
run('empty destination does not double count', {draft:{[old]:values,[current]:{quantity:0,kgPerUnit:null}}},'candidate','MAT-A');
run('two historical aliases target same ID', {vouchers:[voucher('Thanh cũ'),voucher('Thanh rất cũ')],draft:{[old]:values,[key('Thanh rất cũ')]:values}},'draft-conflict','MAT-A');
run('kind isolation: equipment cannot match material by name', {vouchers:[voucher('Thanh cũ','MAT-A','Cây',{itemKind:'equipment'})]},'no-evidence');
run('different ID case is not silently normalized', {vouchers:[voucher('Thanh cũ','mat-a')]},'inactive');
const eq=key('Máy khoan','Cái','equipment'), eqItem=item('Máy khoan','Cái','equipment','Máy khoan Bosch');
const eqBase={items:[eqItem],norms:[],equipment:[{id:'EQ-ABC',name:'Máy khoan',unit:'Cái'}],vouchers:[],draft:{[eq]:values}};
run('equipment uses catalog ID, not display label',{...eqBase},'candidate','EQ-ABC',eq);
assert.equal(inspectWarehouseOrderIdentity(eqBase)[eq].candidate.name,'Máy khoan Bosch');
run('equipment history without master', {...eqBase,equipment:[],vouchers:[{itemKind:'equipment',materialName:'Máy khoan',unit:'Cái'}]}, 'legacy-id',undefined,eq);
run('equipment display label is not identity evidence',{...eqBase,draft:{[key('Máy khoan Bosch','Cái','equipment')]:values}},'no-evidence',undefined,key('Máy khoan Bosch','Cái','equipment'));
run('equipment deleted master cannot target',{...eqBase,equipment:[{...eqBase.equipment[0],deletedAt:123}]},'inactive',undefined,eq);
run('PR579 discarded equipment remains historical evidence only',{...eqBase,equipment:[{...eqBase.equipment[0],deletedAt:123,trashDiscardedAt:456}]},'inactive',undefined,eq);
run('PR579 inconsistent discard marker fails closed even without deletedAt',{...eqBase,equipment:[{...eqBase.equipment[0],deletedAt:null,trashDiscardedAt:456}]},'inactive',undefined,eq);
run('equipment ambiguous name / master IDs',{...eqBase,equipment:[...eqBase.equipment,{id:'EQ-DEF',name:'Máy khoan',unit:'Cái'}]},'ambiguous-id',undefined,eq);
const eqOld=key('Máy khoan','Bộ','equipment');
run('equipment historical unit differs',{...eqBase,vouchers:[{itemKind:'equipment',materialName:'Máy khoan',unit:'Bộ'}],draft:{[eqOld]:values}},'unit-changed','EQ-ABC',eqOld);
const longId='EQ-'+'012345'.repeat(180);
run('long equipment ID stays logical only',{...eqBase,equipment:[{...eqBase.equipment[0],id:longId}]},'candidate',longId,eq);
assert.deepEqual(Object.keys(inspectWarehouseOrderIdentity({...base,draft:{[old]:{quantity:0,kgPerUnit:null},'hnl-warehouse-order-expected-date':values,'malformed':values}})),[]); count++;
assert.equal(retainedMaterialOrderDrafts([], {[old]:values,[eq]:values}).length,1);
assert.equal(retainedOrderDrafts([], {[old]:values,[eq]:values},'equipment')[0].key,eq);
assert.equal(retainedOrderDrafts([eqItem],{[eq]:values},'equipment').length,0); count++;
const src=readFileSync(new URL('../src/components/WarehouseTab.tsx',import.meta.url),'utf8');
const sheet=readFileSync(new URL('../src/components/WarehouseOrderSheet.tsx',import.meta.url),'utf8');
assert.match(src,/equipmentMaster\.filter\(row => row\.projectId === currentProjectId\), vouchers: inventory, draft: orderSync\.draft/);
assert.match(src,/identityPreview=\{orderIdentityPreview\}/);
assert.doesNotMatch(sheet,/data-hnl-order-identity-preview="true"|Dữ liệu đặt hàng đã giữ lại|Đối chiếu ID/);
assert.doesNotMatch(sheet,/data-hnl-order-excluded-warning="true"/);
assert.match(sheet,/data-hnl-order-search-date="true"[^>]*grid-cols-1[^>]*min-\[960px\]:grid-cols-\[minmax\(0,1fr\)_auto\]/);
assert.match(sheet,/const selected=useMemo\(\(\)=>items\.filter/);
assert.match(sheet,/retainedOrderDrafts\(items,draft,'equipment'\)/);
assert.doesNotMatch(readFileSync(new URL('../src/utils/warehouseOrderIdentityPreview.ts',import.meta.url),'utf8'),/\b(?:setDoc|updateDoc|deleteDoc|runTransaction|localStorage|fetch)\s*\(/); count++;
console.log(`WAREHOUSE ORDER IDENTITY PREVIEW GOLDEN PASS: ${count}/${count} cases, read-only; no migration authorized`);

// Dry-run atomic plan: stable identity is independent of name; original values
// are unchanged. No real writer, new Cloud collection, Rules, or migration.
const { planWarehouseOrderIdentityCutover, orderIdentityReviewFingerprint, warehouseOrderIdentityKey } = await import('../src/utils/warehouseOrderIdentityPreview.ts');
const sourceRow = Object.freeze({...values,projectId:'P1',itemKey:old,revision:7,expectedDeliveryDate:''});
const reviewed = {[old]:orderIdentityReviewFingerprint(sourceRow,match.candidate)};
const cutover = {...base,projectId:'P1',sourceRows:[sourceRow],localDraft:{[old]:values},authoritativeSnapshot:true,pendingCount:0,conflictCount:0,unimportedLegacyCount:0,reviewed};
let planCount=0;
const beforePlan=JSON.stringify(cutover);
const plan=planWarehouseOrderIdentityCutover(cutover);
assert.deepEqual(plan.blockers,[]);assert.equal(plan.moves.length,1);
assert.deepEqual(plan.moves[0].values,values);assert.equal(plan.moves[0].sourceRevision,7);
assert.equal(plan.moves[0].identityKey,warehouseOrderIdentityKey('material','MAT-A'));
assert.equal(JSON.stringify(cutover),beforePlan);planCount++;
function blocked(patch,reason){const p=planWarehouseOrderIdentityCutover({...cutover,...patch});assert.ok(p.blockers.includes(reason),reason);assert.deepEqual(p.moves,[],reason);planCount++;}
blocked({authoritativeSnapshot:false},'SERVER_SNAPSHOT_REQUIRED');
blocked({pendingCount:1},'PENDING_OR_LEGACY_EDITS');
blocked({conflictCount:1},'PENDING_OR_LEGACY_EDITS');
blocked({unimportedLegacyCount:1},'PENDING_OR_LEGACY_EDITS');
blocked({projectId:'P2'},'SOURCE_ID_OR_REVISION_INVALID');
blocked({sourceRows:[sourceRow,sourceRow]},'SOURCE_ID_OR_REVISION_INVALID');
blocked({sourceRows:[{...sourceRow,revision:8}]},'REVIEW_REQUIRED_OR_STALE');
blocked({reviewed:{}},'REVIEW_REQUIRED_OR_STALE');
blocked({localDraft:{[old]:{...values,quantity:69}}},'LOCAL_CLOUD_DIVERGED');
blocked({localDraft:{...cutover.localDraft,[key('Bản nháp khác')]:values}},'LOCAL_CLOUD_DIVERGED');
blocked({sourceRows:[{...sourceRow,quantityExpression:'1+1'}]},'SOURCE_ROW_INVALID');
blocked({vouchers:[]},'UNRESOLVED_IDENTITY');
blocked({items:[item('Thanh mới','m')],norms:[norm('Thanh mới','MAT-A','m')]},'UNRESOLVED_IDENTITY');
blocked({items:[item('Thanh mới lần 2')],norms:[norm('Thanh mới lần 2')]},'REVIEW_REQUIRED_OR_STALE');
const date={projectId:'P1',itemKey:'hnl-warehouse-order-expected-date',revision:4,quantity:0,kgPerUnit:null,expectedDeliveryDate:'2026-12-31'};
assert.deepEqual(planWarehouseOrderIdentityCutover({...cutover,sourceRows:[sourceRow,date]}),plan);planCount++;
const secondPreview=inspectWarehouseOrderIdentity({...base,items:[item('Thanh mới lần 2')],norms:[norm('Thanh mới lần 2')]})[old];
assert.equal(secondPreview.candidate.identityKey,match.candidate.identityKey);planCount++;
console.log(`WAREHOUSE ORDER ID CUTOVER MODEL PASS: ${planCount}/${planCount} cases; no Cloud writer`);

// Phase 1 raw inventory preflight is deliberately read-only.
await import('./warehouse-order-raw-inventory-golden.mjs');

// Actual production order columns must use the domain resolver, not a plain text cell.
const orderTabSource=readFileSync(new URL('../src/components/WarehouseTab.tsx',import.meta.url),'utf8');
const orderColumnSource=orderTabSource.slice(orderTabSource.indexOf("if (quickEditMode === 'order-material' || quickEditMode === 'order-equipment') return ["));
for(const field of ['quantity','kgPerUnit']){
  const start=orderColumnSource.indexOf("{ key: '"+field+"'");
  const line=orderColumnSource.slice(start,orderColumnSource.indexOf('\n',start));
  assert.ok(start>=0);
  assert.ok(line.includes("type: 'number'")&&line.includes("allowExpression: true")&&line.includes("resolveExpression: value => evaluateWarehouseOrderInput(String(value ?? ''), '"+field+"')"));
}
