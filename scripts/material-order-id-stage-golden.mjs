import assert from 'node:assert/strict';
import {materialOrderStorageKey as key,inspectMaterialOrderIdCatalog as catalog,prepareMaterialOrderIdStage as stage} from '../src/utils/materialOrderIdStage.ts';
import {warehouseOrderKey} from '../src/utils/warehouseCatalogOrder.ts';
import {inspectWarehouseOrderIdentity,orderIdentityReviewFingerprint} from '../src/utils/warehouseOrderIdentityPreview.ts';
let count=0;
function test(name,fn){fn();count++;console.log('PASS',name);}
const norm=(materialName,materialId='MAT-A',unit='Cây',extra={})=>({materialName,materialId,unit,...extra});
const old=warehouseOrderKey('material','Thanh cũ','Cây'), current=warehouseOrderKey('material','Thanh mới','Cây');
const eq=warehouseOrderKey('equipment','Máy khoan','Cái'), date='hnl-warehouse-order-expected-date';
const values={quantity:68,kgPerUnit:0.03,quantityExpression:'=12*5+8',kgPerUnitExpression:'=0,01*3'};
const row=(itemKey,patch={})=>({projectId:'SYNTHETIC',itemKey,...values,expectedDeliveryDate:'',revision:7,updatedAt:10,updatedByUid:'TEST',...patch});
const doc=data=>({id:encodeURIComponent(data.itemKey),data});
function fixture(){
  const source=row(old), c={items:[{key:current,kind:'material',name:'Thanh mới',unit:'Cây',category:'Thử'}],
    norms:[norm('Thanh mới')],equipment:[],vouchers:[norm('Thanh cũ')]};
  const preview=inspectWarehouseOrderIdentity({...c,draft:{[old]:values}})[old];
  return {catalog:c,reviewed:{[old]:orderIdentityReviewFingerprint(source,preview.candidate)},inventory:{projectId:'SYNTHETIC',
    snapshot:{complete:true,fromCache:false,hasPendingWrites:false,docs:[doc(source),doc(row(eq)),doc(row(date,{quantity:0,kgPerUnit:null,quantityExpression:'',kgPerUnitExpression:'',expectedDeliveryDate:'2026-12-20'}))]},
    local:{complete:true,rows:{[old]:{...values},[eq]:{...values}},expectedDate:'2026-12-20',pendingCount:0,conflictCount:0,unimportedLegacyCount:0},
    activeKeys:[current,eq],reviewedRetainedKeys:[old],expectedRetainedCount:1}};
}
test('existing material ID reused exactly',()=>assert.deepEqual(JSON.parse(key('MAT-A')),['material-id','MAT-A']));
test('ID case distinct, no silent normalization',()=>assert.notEqual(key('MAT-A'),key('mat-a')));
test('noncanonical imported ID blocks cutover, never reissues it',()=>assert.equal(key('Mã/Vật tư 01'),null));
test('no overlap with old row key or delivery date',()=>{assert.notEqual(key('MAT-A'),old);assert.notEqual(key('MAT-A'),date);});
test('reject absent/synthetic/whitespace/oversize/control/invalid surrogate ID',()=>{for(const id of ['', 'MAT-LEGACY-xyz',' MAT-A','ắ'.repeat(450),'A\u0000B','\ud800'])assert.equal(key(id),null,id);});
test('one existing ID multiple norm categories gives one row',()=>{const result=catalog([norm('Thanh'),norm('Thanh','MAT-A','Cây',{category:'Khung'})]);assert.equal(result.rows.length,1);assert.equal(result.rows[0].count,2);});
test('same name distinct IDs gives distinct rows',()=>{const result=catalog([norm('Thanh'),norm('Thanh','MAT-B')]);assert.equal(result.rows.length,2);assert.notEqual(result.rows[0].key,result.rows[1].key);});
test('same ID rename preserves order key',()=>assert.equal(catalog([norm('Thanh cũ')]).rows[0].key,catalog([norm('Thanh mới')]).rows[0].key));
test('conflicting active names or units must be reviewed',()=>{for(const other of [norm('Tên khác'),norm('Thanh','MAT-A','m')]){const result=catalog([norm('Thanh'),other]);assert.equal(result.rows.length,0);assert.equal(result.issues[0].code,'CONFLICTING_ACTIVE_MATERIAL_METADATA');}});
test('deleted norm is not active destination',()=>assert.equal(catalog([norm('Thanh','MAT-A','Cây',{deleted:true}),norm('Thanh','MAT-B','Cây',{deletedAt:3})]).rows.length,0));
test('stage exact material row only, leave equipment/date and original untouched',()=>{const f=fixture(),before=JSON.stringify(f),p=stage(f);assert.deepEqual(p.blockers,[]);assert.equal(p.rows.length,1);assert.equal(p.rows[0].materialId,'MAT-A');assert.equal(p.rows[0].destinationKey,key('MAT-A'));assert.equal(p.rows[0].destinationDocumentId,encodeURIComponent(key('MAT-A')));assert.equal(p.rows[0].sourceRevision,7);assert.deepEqual(p.rows[0].values,values);assert.equal(JSON.stringify(f),before);});
function blocked(name,mutate,reason){test(name,()=>{const f=fixture();mutate(f);const p=stage(f);assert.ok(p.blockers.includes(reason),JSON.stringify(p));assert.deepEqual(p.rows,[]);});}
blocked('offline snapshot',f=>f.inventory.snapshot.fromCache=true,'SERVER_SNAPSHOT_REQUIRED');
blocked('pending device edits',f=>f.inventory.local.pendingCount=1,'PENDING_OR_LEGACY_EDITS');
blocked('raw formula mismatch',f=>f.inventory.snapshot.docs[0].data.quantityExpression='=10*5','RAW_VALUE_OR_FORMULA_INVALID');
blocked('stale review revision',f=>f.inventory.snapshot.docs[0].data.revision=8,'REVIEW_REQUIRED_OR_STALE');
blocked('duplicate existing identity evidence',f=>f.catalog.vouchers.push(norm('Thanh cũ','MAT-B')),'UNRESOLVED_IDENTITY');
blocked('invalid master ID prevents staging',f=>f.catalog.norms.push(norm('Khác','MAT-LEGACY-xxx')),'INVALID_ACTIVE_MATERIAL_ID_OR_METADATA');
blocked('existing new-key document prevents blind second staging',f=>f.inventory.snapshot.docs.push(doc(row(key('MAT-A')))),'SOURCE_ID_OR_REVISION_INVALID');
test('persisted historical ID is encoded exactly but fallback catalog is rejected',()=>{
  const id='MAT-LEGACY-aabbccdd';
  assert.deepEqual(JSON.parse(key(id)),['material-id',id]);
  assert.equal(catalog([norm('Thanh',id)]).rows.length,0);
  assert.equal(catalog([norm('Thanh',id)],true).rows[0].materialId,id);
});
test('raw persisted historical evidence maps a renamed row, preserves formula, never reissues ID',()=>{
  const f=fixture(),id='MAT-LEGACY-aabbccdd';
  f.catalog.norms=[norm('Thanh mới',id)];f.catalog.vouchers=[norm('Thanh cũ',id)];
  f.catalog.persistedMaterialIdsVerified=true;
  const preview=inspectWarehouseOrderIdentity({...f.catalog,draft:{[old]:values}})[old];
  assert.equal(preview.status,'candidate');assert.equal(preview.candidate.id,id);
  f.reviewed={[old]:orderIdentityReviewFingerprint(f.inventory.snapshot.docs[0].data,preview.candidate)};
  const p=stage(f);
  assert.deepEqual(p.blockers,[]);assert.equal(p.rows[0].materialId,id);assert.deepEqual(p.rows[0].values,values);
  f.catalog.persistedMaterialIdsVerified=false;
  assert.ok(stage(f).blockers.includes('INVALID_ACTIVE_MATERIAL_ID_OR_METADATA'));
});
test('historical hash collision across distinct active metadata still blocks',()=>{
  const id='MAT-LEGACY-aabbccdd';
  const p=catalog([norm('Thanh A',id),norm('Thanh B',id)],true);
  assert.equal(p.rows.length,0);assert.ok(p.issues.some(i=>i.code==='CONFLICTING_ACTIVE_MATERIAL_METADATA'));
});
console.log('MATERIAL ORDER ID STAGING MODEL: '+count+'/'+count+' PASS; no writer or migration');
