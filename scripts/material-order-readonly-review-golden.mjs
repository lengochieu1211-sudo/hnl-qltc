import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {warehouseOrderKey} from '../src/utils/warehouseCatalogOrder.ts';
import {buildMaterialOrderReadOnlyReview as review} from '../src/utils/materialOrderReadOnlyReview.ts';
const pid='SYNTHETIC',id='MAT-LEGACY-aabbccdd';
const key=(name,unit='Cây')=>warehouseOrderKey('material',name,unit);
const evidence=(name,materialId=id,unit='Cây',extra={})=>({id:'N-'+name,data:{materialName:name,materialId,unit,...extra}});
const order=(name,patch={})=>{const itemKey=key(name);return {id:encodeURIComponent(itemKey),data:{projectId:pid,itemKey,quantity:68,kgPerUnit:0.03,quantityExpression:'=12*5+8',kgPerUnitExpression:'=0,01*3',expectedDeliveryDate:'',revision:7,...patch}};};
let count=0;
function test(name,fn){fn();count++;console.log('PASS',name);}
test('stored historical ID accepted, rename and both expressions preserved exactly',()=>{
 const input=[order('Thanh cũ')],before=JSON.stringify(input);
 const out=review(pid,input,[evidence('Thanh mới')],[evidence('Thanh cũ')]);
 assert.equal(out.matched,1);assert.equal(out.retained,1);assert.equal(out.rows[0].preview.candidate.id,id);
 assert.equal(out.rows[0].values.quantityExpression,'=12*5+8');assert.equal(out.rows[0].values.kgPerUnitExpression,'=0,01*3');
 assert.equal(JSON.stringify(input),before);
});
test('missing raw ID never inferred',()=>{const n=evidence('Thanh cũ');delete n.data.materialId;const out=review(pid,[order('Thanh cũ')],[n],[]);assert.equal(out.matched,0);assert.equal(out.rows[0].candidateIds.length,0);});
test('conflicting two old rows targeting same ID not merged',()=>{const out=review(pid,[order('Thanh cũ'),order('Thanh mới')],[evidence('Thanh mới')],[evidence('Thanh cũ')]);assert.equal(out.matched,0);assert.equal(out.rows.length,2);assert.ok(out.rows.every(x=>x.preview.status==='draft-conflict'));});
test('ambiguous old name shows both candidate IDs',()=>{const out=review(pid,[order('Thanh cũ')],[evidence('Thanh cũ'),evidence('Thanh khác','MAT-B')],[evidence('Thanh cũ','MAT-B')]);assert.equal(out.rows[0].preview.status,'ambiguous-id');assert.deepEqual(out.rows[0].candidateIds,['MAT-B',id]);});
test('invalid source formula or foreign project never reported as candidate',()=>{const out=review(pid,[order('Thanh cũ',{quantityExpression:'=2'}),order('Khác',{projectId:'OTHER'})],[evidence('Thanh cũ')],[]);assert.equal(out.rows.length,0);assert.equal(out.issues.length,2);});
test('unmatched historical row preserved as visible review row',()=>{const out=review(pid,[order('Không còn')],[],[]);assert.equal(out.rows.length,1);assert.equal(out.retained,1);assert.equal(out.rows[0].preview.status,'no-evidence');assert.equal(out.rows[0].values.quantity,68);});
const ui=readFileSync(new URL('../src/components/MaterialOrderReadOnlyReview.tsx',import.meta.url),'utf8');
const model=readFileSync(new URL('../src/utils/materialOrderReadOnlyReview.ts',import.meta.url),'utf8');
assert.match(ui,/getDocsFromServer/);assert.match(ui,/generation\.current!==request/);
assert.match(ui,/metadata\.fromCache\|\|s\.metadata\.hasPendingWrites/);
assert.doesNotMatch(ui+model,/\b(?:setDoc|updateDoc|deleteDoc|writeBatch|runTransaction|localStorage)\s*\(/);
const sheet=readFileSync(new URL('../src/components/WarehouseOrderSheet.tsx',import.meta.url),'utf8');
assert.doesNotMatch(sheet,/MaterialOrderReadOnlyReview|data-hnl-retained-material-order-drafts|Dữ liệu đặt hàng đã giữ lại/);
assert.match(sheet,/retainedMaterialOrderDrafts\(items,draft\)\.filter\(row=>row.values.quantity>0\)/);
assert.doesNotMatch(sheet,/data-hnl-order-excluded-warning="true"/);
assert.match(sheet,/warning:excludedOrderedCount>0/);
assert.match(sheet,/data-hnl-order-search-date="true"[^>]*grid-cols-1[^>]*min-\[960px\]:grid-cols-\[minmax\(0,1fr\)_auto\]/);
assert.match(sheet,/data-hnl-order-search-date="true"[\s\S]*?type="search"[\s\S]*?type="date"/);
assert.match(ui,/sameValues\(row.values,cloud.values\)/);
assert.match(ui,/retainedRows.map\(row=>/);
assert.match(ui,/Dữ liệu máy khác Cloud/);
console.log('MATERIAL ORDER READ-ONLY REVIEW '+count+'/'+count+' PASS; source guard PASS; no writes');

// Actual production order columns must use the domain resolver, not a plain text cell.
const orderTabSource=readFileSync(new URL('../src/components/WarehouseTab.tsx',import.meta.url),'utf8');
const orderColumnSource=orderTabSource.slice(orderTabSource.indexOf("if (quickEditMode === 'order-material' || quickEditMode === 'order-equipment') return ["));
for(const field of ['quantity','kgPerUnit']){
  const start=orderColumnSource.indexOf("{ key: '"+field+"'");
  const line=orderColumnSource.slice(start,orderColumnSource.indexOf('\n',start));
  assert.ok(start>=0);
  assert.ok(line.includes("type: 'number'")&&line.includes("allowExpression: true")&&line.includes("resolveExpression: value => evaluateWarehouseOrderInput(String(value ?? ''), '"+field+"')"));
}
