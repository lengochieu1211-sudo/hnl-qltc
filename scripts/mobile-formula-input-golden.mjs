/** Formula input keyboard / one-line contract + warehouse domain arithmetic.
 * Dependency-free source regression; not a physical keyboard or DOM test. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateWarehouseOrderInput, formatWarehouseOrderEditableNumber, parseOrderWeight, parseOrderQuantity, isWarehouseOrderExpression, loadWarehouseOrderDraft, saveWarehouseOrderDraft, warehouseOrderKey } from '../src/utils/warehouseCatalogOrder.ts';
const read = file => readFileSync(new URL('../'+file, import.meta.url), 'utf8');
const component = name => read('src/components/'+name+'.tsx');
const shared = component('ExpressionDisplayInput');
const math = component('MathNumberInput');
const order = component('WarehouseOrderSheet');
const warehouse = component('WarehouseTab');
const quick = component('QuickEditGridModal');
const norm = component('MaterialNormModal');
const equipment = component('EquipmentCatalogPanel');
assert.match(shared, /inputMode = 'text'/);
assert.match(shared, /type="text"\s+inputMode=\{inputMode\}/);
assert.match(shared, /!focused && calculated !== null/);
assert.match(math, /type="text"\s+inputMode="text"/);
assert.match(order, /type="text" inputMode="text"/);
assert.match(order, /setText\(expression \|\| \(value===null\|\|\(emptyAsBlank&&value===0\)\?'':formatWarehouseOrderEditableNumber\(value,field\)\)\)/);
assert.match(math, /if \(editedRef\.current\) \{ editedRef\.current = false; commit\(\); \}/);
assert.match(order, /const active=editable&&editing;/);
assert.match(order, /\{active \? <>/);
assert.match(order, /if\(raw===original\.trim\(\)\)\{finish\(\);return;\}/);
assert.match(order, /onCommit\(number,isWarehouseOrderExpression\(raw\)\?raw:undefined\)/);
assert.match(order, /aria-invalid=\{error\} value=\{text\}/);
assert.match(order, /data-hnl-order-number-input type="text" inputMode="text" size=\{1\}/);
const orderStyles=read('src/index.css');
assert.match(orderStyles, /grid-template-columns: minmax\(0,\s*1fr\) repeat\(2, var\(--hnl-order-action-size\)\)/);
assert.match(orderStyles, /min-height: var\(--hnl-order-action-size\);\s*height: var\(--hnl-order-action-size\);/);
assert.match(order, /if\(number===null\|\|\(positive&&number<=0\)\)\{setError\(true\);return;\}/);
assert.match(order, /onClick=\{save\}/);
assert.match(order, /onClick=\{finish\}/);
assert.doesNotMatch(order, /onBlur=/, 'losing focus must not update the order');
for (const form of [norm, equipment]) {
  assert.match(form, /evaluateWarehouseOrderInput\(kgPerUnitText\.trim\(\), 'kgPerUnit'\)/);
  assert.match(form, /<ExpressionDisplayInput resolvedValue=\{evaluateWarehouseOrderInput\(kgPerUnitText, 'kgPerUnit'\)\}/);
  assert.match(form, /parsedKgPerUnit === null \|\| parsedKgPerUnit <= 0/);
}
assert.match(warehouse, /<ExpressionDisplayInput resolvedValue=\{evaluateWarehouseOrderInput\(newMaterialKgText, 'kgPerUnit'\)\}/);
assert.equal((warehouse.match(/allowBlankExpression: true, resolveExpression:/g) || []).length, 4);
assert.match(warehouse, /label: 'Số lượng đặt'.*allowExpression: true.*evaluateWarehouseOrderInput\(String\(value \?\? ''\), 'quantity'\)/);
assert.match(quick, /allowBlankExpression\?: boolean/);
assert.match(quick, /String\(value\?\?''\)\.trim\(\)==='' \? !column\.allowBlankExpression : column\.resolveExpression\(value,row\)===null/);
assert.match(quick, /column\.type === 'number' && column\.allowExpression \? \(/);
assert.match(quick, /resolvedValue=\{column\.resolveExpression \? column\.resolveExpression/);
assert.match(quick, /readOnly=\{!editable \|\| \(spreadsheetSelection && editingCellKey !== key\)\}/);
assert.match(warehouse, /orderSync\.setValue\(update\.key, 'quantity', update\.quantity\.value, update\.quantity\.expression\)/);
assert.match(warehouse, /orderSync\.setValue\(update\.key, 'kgPerUnit', update\.weight\.value, update\.weight\.expression\)/);
assert.match(warehouse, /input required inputMode="decimal" value=\{transferEditQuantity\}/);
assert.match(component('FloorMetricCalibration'), /inputMode="decimal"/);
assert.match(component('FloorHighlightDirectDraw'), /inputMode="numeric"/);
assert.match(component('RoomQuantityCalculator'), /inputMode="text"/);
for (const [raw, value] of [['12*5+8',68],['=12*5',60],['(20+10)/2',15],['2×(3+4)',14],['20,000/2',10000],['0',0],['1,5',1.5]]) {
  assert.equal(evaluateWarehouseOrderInput(raw,'quantity'),value,raw);
}
for (const [raw, value] of [['0.030',0.03],['0,030',0.03],['0.030*2',0.06],['=0.001*3',0.003],['2.5*1.2',3],['1.000',1000],['5÷2',2.5]]) {
  assert.equal(evaluateWarehouseOrderInput(raw,'kgPerUnit'),value,raw);
}
for (const raw of ['', '1+', '1/0', 'abc', '2**2', '-1', '1e5', 'alert(1)']) {
  for (const field of ['quantity','kgPerUnit']) assert.equal(evaluateWarehouseOrderInput(raw,field),null,raw);
}
// Already-stored numeric data must round-trip without separator ambiguity or rounding.
for (const field of ['quantity', 'kgPerUnit']) {
  for (const value of [0, 0.03, 0.001, 1.234, 12.345, 123.456, 1234.567, 0.123456789, 1e-9, 1000, 999999999999.125]) {
    assert.equal(evaluateWarehouseOrderInput(formatWarehouseOrderEditableNumber(value, field), field), value, `${field}: ${value}`);
  }
  assert.equal(formatWarehouseOrderEditableNumber(null, field), '');
}
assert.match(norm, /setKgPerUnitText\(formatWarehouseOrderEditableNumber\(norm\.kgPerUnit, 'kgPerUnit'\)\)/);
assert.match(equipment, /setKgPerUnitText\(formatWarehouseOrderEditableNumber\(item\.kgPerUnit, 'kgPerUnit'\)\)/);
assert.match(warehouse, /kgPerUnit: formatWarehouseOrderEditableNumber\(norm\.kgPerUnit, 'kgPerUnit'\)/);
assert.match(warehouse, /quantity: current\.quantityExpression \|\| \(current\.quantity \? formatWarehouseOrderEditableNumber\(current\.quantity, 'quantity', orderEditDecimalSeparator\)/);
assert.equal(parseOrderQuantity('20,000'),20000);
assert.equal(parseOrderWeight('0.030'),0.03);
assert.equal(isWarehouseOrderExpression('12*5+8'),true);
const storage = new Map();
globalThis.localStorage = {getItem: key=>storage.get(key)??null, setItem:(key,value)=>storage.set(key,value)};
const key = warehouseOrderKey('material','Tấm','tấm');
const draft = {[key]:{quantity:68,kgPerUnit:0.06,quantityExpression:'12*5+8',kgPerUnitExpression:'0.030*2'}};
assert.equal(saveWarehouseOrderDraft('formula-project-A',draft),true);
assert.deepEqual(loadWarehouseOrderDraft('formula-project-A'),draft);
assert.deepEqual(loadWarehouseOrderDraft('formula-project-B'),{});
console.log('MOBILE FORMULA INPUT GOLDEN PASS: one-line text input, domain-specific arithmetic, blank/invalid, role guard, saved formula and project-isolated draft (source/model only)');
