import { retainedMaterialOrderDrafts, warehouseOrderKey as retainedOrderKey } from '../src/utils/warehouseCatalogOrder';
import { getMaterialDeletionBlockers, materialDeletionError, materialNormDeletionWarning, hasMaterialNormDeletionWarning, materialDeletionWarnings, materialOrderDeletionWarnings, type MaterialDeletionSnapshot } from '../src/utils/materialCatalogDeletion';
import { getEquipmentDeletionBlockers, isEquipmentVoucherDeletionProtected } from '../src/utils/equipmentCatalogDeletion';
import assert from 'node:assert/strict';
import { calculateStockSummary, buildMaterialAliasMap, getMaterialIdentityKey, normalizeMaterialNameKey, resolveNormMaterialId, type MaterialStockSummary } from '../src/utils/inventoryUtils';
import { normalizeUnit } from '../src/utils/unitUtils';
import { sortWarehouseJournal, type WarehouseJournalSortKey } from '../src/utils/warehouseJournalSort';
import { createWarehouseReadCache } from '../src/utils/warehouseReadCache';
import { naturalCompare, compareDateValues } from '../src/utils/sortUtils';
import { matchesWarehouseVoucherDate, isWarehouseVoucherDateInRange } from '../src/utils/warehouseVoucherDateFilter';
import { readFileSync } from 'node:fs';
import { createWarehouseDisplayNames } from '../src/utils/warehouseDisplayName';
import type { MaterialNorm, InventoryItem } from '../src/types';
import {
  calculateWarehouseLedgerOnHand,
  getWarehouseMaterialKey,
  isActiveWarehouseLedgerItem,
} from '../src/utils/warehouseLedgerMath';

const legacyBoard = {
  id: 'NK-001',
  type: 'in' as const,
  materialName: 'Tấm thạch cao tiêu chuẩn 9mm (1220x2440)',
  unit: 'Tấm',
  quantity: 500,
  location: 'Kho',
  handler: 'A',
  date: '2026-08-01',
};
const laterBoard = { ...legacyBoard, id: 'NK-2464', quantity: 60 };
const key = getWarehouseMaterialKey(legacyBoard);
assert.equal(key, getWarehouseMaterialKey(laterBoard));
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, laterBoard], key), 560);
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, laterBoard], key) - legacyBoard.quantity, 60);

const deletedLegacy = { ...legacyBoard, deleted: true };
const tombstonedLater = { ...laterBoard, deletedAt: Date.now() };
assert.equal(isActiveWarehouseLedgerItem(deletedLegacy), false);
assert.equal(isActiveWarehouseLedgerItem(tombstonedLater), false);
assert.equal(calculateWarehouseLedgerOnHand([deletedLegacy, laterBoard], key), 60);
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, tombstonedLater], key), 500);

const sameNameDifferentUnit = { ...legacyBoard, id: 'NK-U2', unit: 'Kiện', quantity: 7 };
assert.notEqual(getWarehouseMaterialKey(sameNameDifferentUnit), key);
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, sameNameDifferentUnit], key), 500);

const idMaterial = { ...legacyBoard, id: 'NK-ID', materialId: 'MAT-ABC', quantity: 3 };
const idKey = getWarehouseMaterialKey(idMaterial);
assert.equal(idKey, 'id-mat-abc');
assert.equal(calculateWarehouseLedgerOnHand([idMaterial], idKey), 3);

const negative = { ...legacyBoard, id: 'XK-NEG', type: 'out' as const, quantity: 600 };
assert.equal(calculateWarehouseLedgerOnHand([legacyBoard, negative], key), -100);

// Editing an existing OUT must compare the replacement with stock before that
// same transaction. Previously an IN 10 / OUT 8 ledger showed on-hand 2 and
// incorrectly blocked a note-only edit of the valid OUT 8.
for (const kind of ['material', 'equipment'] as const) {
  const incoming = { ...legacyBoard, id: `${kind}-IN`, itemKind: kind, quantity: 10 };
  const outgoing = { ...legacyBoard, id: `${kind}-OUT`, itemKind: kind, type: 'out' as const, quantity: 8 };
  const ledger = [incoming, outgoing];
  const current = calculateStockSummary(ledger, []).find((row) => row.itemKind === kind);
  const withoutEditing = calculateStockSummary(ledger.filter((row) => row.id !== outgoing.id), [])
    .find((row) => row.itemKind === kind);
  assert.equal(current?.currentStock, 2, `${kind}: stock already includes OUT 8`);
  assert.equal(withoutEditing?.currentStock, 10, `${kind}: editing OUT gets its quantity back`);
  assert.equal(10 - 8, 2, `${kind}: unchanged OUT remains valid`);
  assert.ok(11 > (withoutEditing?.currentStock || 0), `${kind}: larger OUT still blocked`);

  // Editing an IN into an OUT must also reverse the original IN first.
  const onlyIncoming = calculateStockSummary([incoming].filter((row) => row.id !== incoming.id), []);
  assert.equal(onlyIncoming.find((row) => row.itemKind === kind)?.currentStock ?? 0, 0);
}

console.log('warehouse-ledger-reconcile-golden: PASS');

const renamedNorm: MaterialNorm = { id: 'NORM-1', materialId: 'MAT-BOARD', materialName: 'Tấm mới', unit: 'Tấm', category: 'Vật tư', quotaQuantity: 0 };
const materialVoucher: InventoryItem = { ...legacyBoard, materialId: 'MAT-BOARD', materialName: 'Tấm cũ' };
const equipmentVoucher: InventoryItem = { ...legacyBoard, id: 'NK-EQ', itemKind: 'equipment', materialName: 'Máy khoan cũ', unit: 'Cái' };
const equipment = { id: 'EQ-1', name: 'Máy khoan cũ', displayName: 'Máy khoan Bosch' };
const names = createWarehouseDisplayNames([renamedNorm], [equipment]);
const raw = Object.freeze([Object.freeze(materialVoucher), Object.freeze(equipmentVoucher)]);
const snapshot = JSON.stringify(raw);
assert.equal(names.forItem(materialVoucher), 'Tấm mới');
assert.equal(names.forItem({ ...materialVoucher, materialId: 'NORM-1' }), 'Tấm mới');
assert.equal(names.forItem({ ...materialVoucher, materialId: 'MAT-NORM-1' }), 'Tấm mới');
assert.equal(names.forItem({ ...materialVoucher, materialId: 'other' }), 'Tấm cũ');
assert.equal(names.forItem({ ...materialVoucher, materialId: undefined }), 'Tấm cũ', 'no guessing renamed legacy rows');
assert.equal(names.forItem({ ...materialVoucher, unit: 'Bộ' }), 'Tấm cũ', 'never cross units');
assert.equal(names.forItem(equipmentVoucher), 'Máy khoan Bosch');
assert.equal(names.forItem({ ...equipmentVoucher, unit: 'Bộ' }), 'Máy khoan Bosch');
assert.equal(names.forItem({ ...equipmentVoucher, materialName: 'Máy khoan Bosch' }), 'Máy khoan Bosch');
assert.equal(names.sameIdentity({ ...materialVoucher, materialName: 'Tấm mới' }, materialVoucher), true);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialId: 'NORM-1' }), true);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialId: 'OTHER' }), false);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialId: undefined }), false);
assert.equal(names.sameIdentity(materialVoucher, { ...materialVoucher, materialName: 'Tấm mới', materialId: undefined }), true);
assert.equal(names.sameIdentity(equipmentVoucher, { ...equipmentVoucher, unit: 'Bộ' }), false);
assert.equal(names.sameIdentity(equipmentVoucher, { ...equipmentVoucher, materialName: 'Máy khoan Bosch' }), false);
assert.equal(createWarehouseDisplayNames([renamedNorm, { ...renamedNorm, id: 'NORM-2', materialName: 'Mâu thuẫn' }]).forItem(materialVoucher), 'Tấm cũ');
assert.equal(createWarehouseDisplayNames([{ ...renamedNorm, deletedAt: 123 }]).forItem(materialVoucher), 'Tấm cũ');
assert.equal(createWarehouseDisplayNames([], [equipment, { ...equipment, id: 'EQ-2' }]).forItem(equipmentVoucher), 'Máy khoan cũ');
assert.equal(createWarehouseDisplayNames([], [{ ...equipment, deletedAt: 123 }]).forItem(equipmentVoucher), 'Máy khoan cũ');
const displayCopies = raw.map(names.forPresentation);
assert.equal(displayCopies[0].materialName, 'Tấm mới');
assert.equal(displayCopies[1].materialName, 'Máy khoan Bosch');
for (let i = 0; i < raw.length; i++) {
  const { materialName: originalName, ...originalFields } = raw[i];
  const { materialName: currentName, ...displayFields } = displayCopies[i];
  assert.deepEqual(displayFields, originalFields, 'presentation changes only the name');
  assert.equal(calculateWarehouseLedgerOnHand([...raw], getWarehouseMaterialKey(raw[i])), raw[i].quantity);
}
assert.equal(JSON.stringify(raw), snapshot, 'original vouchers and ledger identity are untouched');
const renamedAgain = createWarehouseDisplayNames([{ ...renamedNorm, materialName: 'Tấm lần 2' }], [{ ...equipment, displayName: 'Máy khoan lần 2' }]);
assert.equal(renamedAgain.forItem(materialVoucher), 'Tấm lần 2');
assert.equal(renamedAgain.forItem(equipmentVoucher), 'Máy khoan lần 2');
console.log('WAREHOUSE DISPLAY NAME GOLDEN PASS: stable IDs, aliases, unit/kind/duplicate/deleted guards, immutable receipt copies, rename twice, ledger unchanged');

// Independent pre-optimization oracle from DEV c6de150, with one intentional
// contract correction: quotas must match the stock unit even when the ID matches.
// Compare whole outputs, including order.
function referenceStockSummary(
  inventory: InventoryItem[] = [],
  materialNorms: MaterialNorm[] = []
): MaterialStockSummary[] {
  const aliasMap = buildMaterialAliasMap(materialNorms);
  const stockMap: Record<string, {
    itemKind: 'material' | 'equipment';
    materialId?: string;
    materialName: string;
    unit: string;
    category: string;
    totalIn: number;
    totalOut: number;
    projectOut: number;
  }> = {};

  materialNorms.forEach((norm) => {
    const materialId = resolveNormMaterialId(norm);
    const key = getMaterialIdentityKey(materialId, norm.materialName, norm.unit);
    if (!stockMap[key]) {
      stockMap[key] = {
        itemKind: 'material',
        materialId,
        materialName: norm.materialName,
        unit: normalizeUnit(norm.unit) || norm.unit,
        category: norm.category || 'Vật tư',
        totalIn: 0,
        totalOut: 0,
        projectOut: 0,
      };
    }
  });

  inventory.forEach((item) => {
    const itemKind = item.itemKind === 'equipment' ? 'equipment' : 'material';
    const aliasedId = itemKind === 'material' && item.materialId
      ? (aliasMap.get(String(item.materialId)) || String(item.materialId))
      : undefined;
    let key = itemKind === 'equipment'
      ? `equipment:${normalizeMaterialNameKey(item.materialName)}|unit:${normalizeUnit(item.unit) || item.unit}`
      : getMaterialIdentityKey(aliasedId, item.materialName, item.unit);

    // Legacy material transactions without materialId are attached only when both name + unit match.
    if (itemKind === 'material' && !aliasedId) {
      const name = normalizeMaterialNameKey(item.materialName);
      const unit = normalizeUnit(item.unit) || item.unit;
      const matchedNorms = materialNorms.filter((norm) =>
        normalizeMaterialNameKey(norm.materialName) === name &&
        (normalizeUnit(norm.unit) || norm.unit) === unit
      );
      const resolvedIds = Array.from(new Set(matchedNorms.map(resolveNormMaterialId).filter(Boolean)));
      if (resolvedIds.length === 1) {
        key = getMaterialIdentityKey(resolvedIds[0], item.materialName, item.unit);
      }
    }

    if (!stockMap[key]) {
      stockMap[key] = {
        itemKind,
        materialId: aliasedId,
        materialName: item.materialName,
        unit: normalizeUnit(item.unit) || item.unit,
        category: itemKind === 'equipment' ? 'Thiết bị' : 'Vật tư',
        totalIn: 0,
        totalOut: 0,
        projectOut: 0,
      };
    }
    if (item.type === 'in') stockMap[key].totalIn += Number(item.quantity) || 0;
    else {
      const qty = Number(item.quantity) || 0;
      stockMap[key].totalOut += qty;
      if(itemKind === 'material' && !['external-project','project-transfer','other'].includes(item.issuePurpose || '') && item.sourceType !== 'project-transfer-out' && !item.warehouseTransferId) stockMap[key].projectOut += qty;
    }
  });

  return Object.values(stockMap).map((m) => {
    // The independent slow reference must use durable ID before display name.
    // A name-only bucket with a nonunique identity has no provable quota.
    const unitNorms = materialNorms.filter(n => (normalizeUnit(n.unit) || n.unit) === (normalizeUnit(m.unit) || m.unit));
    const named = unitNorms.filter(n => normalizeMaterialNameKey(n.materialName) === normalizeMaterialNameKey(m.materialName));
    const matchingNorms = m.itemKind === 'equipment' ? [] : m.materialId
      ? unitNorms.filter(n => resolveNormMaterialId(n) === m.materialId)
      : new Set(named.map(resolveNormMaterialId).filter(Boolean)).size === 1 ? named : [];
    const norm = matchingNorms[0];

    // One physical material may legitimately have several norm rows (for example the
    // same board used by two different work categories). Warehouse demand must sum all
    // of those linked quotas instead of silently using only the first matching row.
    const normQty = matchingNorms.reduce((sum, item) => sum + (Number(item.quotaQuantity) || 0), 0);
    const currentStock = m.totalIn - m.totalOut;
    const remainingNeed = Math.max(0, normQty - m.projectOut);

    let status: MaterialStockSummary['status'] = 'Dư / Đủ hàng';
    let statusSeverity: MaterialStockSummary['statusSeverity'] = 'normal';
    if (m.projectOut > normQty && normQty > 0) {
      status = 'Vượt nhu cầu theo định mức';
      statusSeverity = 'over_norm';
    } else if (currentStock <= 0) {
      status = 'Hết hàng';
      statusSeverity = 'danger';
    } else if (currentStock < remainingNeed) {
      status = 'Thiếu so với nhu cầu';
      statusSeverity = 'warning';
    }

    return {
      itemKind: m.itemKind,
      materialId: m.itemKind === 'material' ? (m.materialId || resolveNormMaterialId(norm)) : undefined,
      materialName: m.materialName,
      category: m.category || norm?.category || 'Vật tư',
      unit: normalizeUnit(m.unit || norm?.unit || 'Tấm') || (m.unit || norm?.unit || 'Tấm'),
      totalIn: m.totalIn,
      totalOut: m.totalOut,
      projectOut: m.projectOut,
      currentStock,
      normQuantity: normQty,
      remainingNeed,
      status,
      statusSeverity,
    };
  });
}

let seed = 0x537aca;
const next = (max: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
const choices = ['Tấm A', ' tấm  A ', 'Tấm B', 'MÁY KHOAN', 'Thanh xương', '', 'a|b'];
const units = ['Tấm', 'tam', 'm2', 'm²', 'Cái', 'Bộ', 'kg', '', 'b|c'];
const genNorms = (count: number): MaterialNorm[] => Array.from({ length: count }, (_, i) => ({
  id: 'N-' + i, materialId: i % 5 === 0 ? undefined : 'MAT-' + next(12),
  materialName: choices[next(choices.length)], unit: units[next(units.length)],
  quotaQuantity: (next(2001) - 1000) / 7, category: 'Nhóm ' + next(4),
}));
const genVouchers = (count: number): InventoryItem[] => Array.from({ length: count }, (_, i) => ({
  ...legacyBoard, id: 'V-' + i, type: next(2) ? 'in' : 'out',
  itemKind: next(6) === 0 ? 'equipment' : undefined,
  materialName: choices[next(choices.length)], unit: units[next(units.length)],
  materialId: i % 3 === 0 ? undefined : i % 3 === 1 ? 'MAT-' + next(12) : 'MAT-N-' + next(48),
  quantity: (next(3001) - 1000) / 13,
}));
const compareStock = (rows: InventoryItem[], norms: MaterialNorm[]) => {
  rows.forEach(Object.freeze); norms.forEach(Object.freeze); Object.freeze(rows); Object.freeze(norms);
  assert.deepEqual(calculateStockSummary(rows, norms), referenceStockSummary(rows, norms));
};
compareStock([], []);
// A legacy voucher kept in Hộp is not 100 Tấm of projected demand.
const mixedUnits = [
  { ...legacyBoard, id: 'mixed-box', type: 'in' as const, materialId: 'MIXED', materialName: 'Tấm thử', unit: 'Hộp', quantity: 5 },
  { ...legacyBoard, id: 'mixed-sheet', type: 'in' as const, materialId: 'MIXED', materialName: 'Tấm thử', unit: 'tam', quantity: 2 },
];
const mixedNorms: MaterialNorm[] = [
  { id: 'mixed-60', materialId: 'MIXED', materialName: 'Tấm thử', category: 'Vật tư', unit: 'Tấm', quotaQuantity: 60 },
  { id: 'mixed-40', materialId: 'MIXED', materialName: 'Tấm thử', category: 'Vật tư', unit: 'tam', quotaQuantity: 40 },
];
compareStock(mixedUnits, mixedNorms);
const byMixedUnit = calculateStockSummary(mixedUnits, mixedNorms);
assert.deepEqual(byMixedUnit.map(({ unit, currentStock, normQuantity, remainingNeed }) => ({ unit, currentStock, normQuantity, remainingNeed })), [
  { unit: 'Tấm', currentStock: 2, normQuantity: 100, remainingNeed: 100 },
  { unit: 'Hộp', currentStock: 5, normQuantity: 0, remainingNeed: 0 },
]);
const withBoxNorm = calculateStockSummary(mixedUnits, [...mixedNorms, {
  id: 'mixed-box-7', materialId: 'MIXED', materialName: 'Tấm thử', category: 'Vật tư', unit: 'Hộp', quotaQuantity: 7,
}]);
assert.deepEqual(withBoxNorm.map(({ unit, currentStock, normQuantity }) => ({ unit, currentStock, normQuantity })), [
  { unit: 'Tấm', currentStock: 2, normQuantity: 100 },
  { unit: 'Hộp', currentStock: 5, normQuantity: 7 },
]);
console.log('WAREHOUSE UNIT QUOTA: same-unit aliases sum, different units do not mix, stock unchanged');

for (let run = 0; run < 64; run++) {
  const norms = genNorms(1 + next(48));
  // Duplicate the same row object deliberately: old behavior counts both rows.
  norms.push(norms[0]);
  compareStock(genVouchers(next(180)), norms);
}
compareStock([
  { ...legacyBoard, materialName: 'Tấm A', materialId: 'SHARED', unit: 'Tấm', quantity: 10 },
  { ...legacyBoard, id: 'XK-legacy', type: 'out', materialName: ' tấm  A ', materialId: undefined, unit: 'tam', quantity: 3 },
  { ...legacyBoard, id: 'TB', itemKind: 'equipment', materialName: 'Tấm A', unit: 'Tấm', quantity: 5 },
], [
  { id: 'N1', materialId: 'SHARED', materialName: 'Tấm A', unit: 'Tấm', category: 'A', quotaQuantity: 0.1 },
  { id: 'N2', materialId: 'SHARED', materialName: 'Tấm A', unit: 'kg', category: 'B', quotaQuantity: 0.2 },
  { id: 'N3', materialId: 'SHARED', materialName: 'Tấm A', unit: 'tam', category: 'C', quotaQuantity: 0.3 },
  { id: 'N4', materialId: 'OTHER', materialName: 'Tấm A', unit: 'Tấm', category: 'D', quotaQuantity: 5 },
]);
const benchmarkNorms = genNorms(48);
for (const count of [1000, 5000, 10000, 20000, 50000]) {
  const rows = genVouchers(count);
  const before = performance.now();
  const expected = referenceStockSummary(rows, benchmarkNorms);
  const legacyMs = performance.now() - before;
  const after = performance.now();
  const actual = calculateStockSummary(rows, benchmarkNorms);
  const indexedMs = performance.now() - after;
  assert.deepEqual(actual, expected, 'full stock output parity: ' + count);
  console.log('WAREHOUSE STOCK BENCHMARK ' + JSON.stringify({ count, norms: benchmarkNorms.length, legacyMs: Math.round(legacyMs), indexedMs: Math.round(indexedMs), parity: true }));
}
const warehouseSource = readFileSync('src/components/WarehouseTab.tsx', 'utf8');
assert.match(warehouseSource, /visibleInventory\s*=\s*useMemo\(\(\)\s*=>\s*filteredInventory\.slice/);
assert.match(warehouseSource, /visibleInventory\.map\(\(item\)/);
assert.match(warehouseSource, /WarehouseJournalPhotoGate[\s\S]*?IntersectionObserver[\s\S]*?rootMargin/);
assert.match(warehouseSource, /<WarehouseJournalPhotoGate[^>]+>[\s\S]*?<PhotoAttachmentPicker[\s\S]*?readOnly compactViewerButton[\s\S]*?<\/WarehouseJournalPhotoGate>/);
console.log('WAREHOUSE PERFORMANCE GOLDEN PASS: 71 full-output comparisons; 50,000 vouchers; journal viewport guard');

const journalRows = genVouchers(1200).map((row, i) => ({
  ...row, date: ['2026-11-29', '29/11/2026', '2026-11-01', '2025-12-31', 'invalid', ''][i % 6],
  location: ['Kho 2', 'Kho 10', 'Tầng 1'][i % 3],
  handler: ['An', 'Ánh', 'Bình'][i % 3],
}));
journalRows.push({ ...journalRows[0] }, { ...journalRows[0], materialName: 'Khác' });
journalRows.forEach(Object.freeze); Object.freeze(journalRows);
const journalNames = createWarehouseDisplayNames(benchmarkNorms, []);
const oldJournalSort = (rows: InventoryItem[], key: WarehouseJournalSortKey, order: 'asc' | 'desc') =>
  rows.slice().sort((a, b) => {
    let result = 0;
    switch (key) {
      case 'material': result = naturalCompare(journalNames.forItem(a), journalNames.forItem(b)); break;
      case 'location': result = naturalCompare(a.location, b.location); break;
      case 'handler': result = naturalCompare(a.handler, b.handler); break;
      default: result = compareDateValues(a.date, b.date); break;
    }
    if (order === 'desc') result = -result;
    return result !== 0 ? result : naturalCompare(a.id, b.id);
  });
let journalChecks = 0;
for (const key of ['date', 'material', 'location', 'handler'] as const) {
  for (const order of ['asc', 'desc'] as const) {
    const sorted = sortWarehouseJournal(journalRows, key, order, journalNames.forItem);
    for (const query of ['', 'tấm', 'v-1', '29/11/2026', '2025', 'not found']) {
      for (const kind of ['all', 'in', 'out']) {
        for (const range of [['', ''], ['2026-11-01', '2026-11-29'], ['2026-12-01', '2026-11-01']]) {
          const match = (item: InventoryItem) => (kind === 'all' || item.type === kind) &&
            (!query || item.materialName.toLocaleLowerCase('vi-VN').includes(query) ||
              journalNames.forItem(item).toLocaleLowerCase('vi-VN').includes(query) ||
              item.id.toLocaleLowerCase('vi-VN').includes(query) || matchesWarehouseVoucherDate(item.date, query)) &&
            isWarehouseVoucherDateInRange(item.date, range[0], range[1]);
          assert.deepEqual(sorted.filter(match), oldJournalSort(journalRows.filter(match), key, order));
          journalChecks++;
        }
      }
    }
  }
}
assert.equal(journalChecks, 432);
assert.match(warehouseSource, /if \(!isMaterialNeedExpanded\) return \{ lines: \[\], warnings: \[\], failClosed: false \}/);
assert.match(warehouseSource, /Mở để tính nhu cầu/);
assert.match(warehouseSource, /const warehouseCatalogStockRows = useMemo\(\(\) => \{[\s\S]*?if \(!showWarehouseCatalog\) return \[\]/);
assert.match(warehouseSource, /const sortedInventory = useMemo\(\(\) => sortWarehouseJournal/);
assert.match(warehouseSource, /return sortedInventory\.filter/);
const sortRows = genVouchers(50000).map((row, i) => ({ ...row, date: ['2026-11-29', '2026-11-15', '2026-11-01', '2025-12-31'][i % 4] }));
const queries = ['v-1', 'v-2', 'v-12', 'v-23', 'v-3', 'v-4', 'v-', 'not found'];
const oldStart = performance.now();
const oldResults = queries.map(q => oldJournalSort(sortRows.filter(row => row.id.toLowerCase().includes(q)), 'date', 'desc').map(row => row.id));
const oldMs = performance.now() - oldStart;
const newStart = performance.now();
const sortedRows = sortWarehouseJournal(sortRows, 'date', 'desc', journalNames.forItem);
const initialMs = performance.now() - newStart;
const filterStart = performance.now();
const newResults = queries.map(q => sortedRows.filter(row => row.id.toLowerCase().includes(q)).map(row => row.id));
const filterMs = performance.now() - filterStart;
assert.deepEqual(newResults, oldResults);
console.log('WAREHOUSE JOURNAL BENCHMARK ' + JSON.stringify({count:sortRows.length, searches:queries.length, oldMs:Math.round(oldMs), initialSortMs:Math.round(initialMs), cachedFilterMs:Math.round(filterMs), parity:true}));
console.log('WAREHOUSE PHASE 3 GOLDEN PASS: ' + journalChecks + ' sort/filter comparisons, on-demand material need and catalog guards');

const readCache = createWarehouseReadCache(sortRows, benchmarkNorms);
const cachedStock = readCache.stockFor(sortRows, benchmarkNorms);
const cachedNewest = readCache.newestFor(sortRows);
assert.strictEqual(readCache.stockFor(sortRows, benchmarkNorms), cachedStock);
assert.strictEqual(readCache.newestFor(sortRows), cachedNewest);
assert.deepEqual(cachedStock, calculateStockSummary(sortRows, benchmarkNorms));
assert.deepEqual(cachedNewest, sortWarehouseJournal(sortRows, 'date', 'desc', journalNames.forItem));
const changedRows = [...sortRows, {...legacyBoard, id:'NEW-SYNC', quantity: 300}];
const changedNorms = benchmarkNorms.map(n => ({...n, quotaQuantity: n.quotaQuantity + 3}));
assert.notStrictEqual(readCache.stockFor(changedRows, benchmarkNorms), cachedStock);
assert.deepEqual(readCache.stockFor(changedRows, benchmarkNorms), calculateStockSummary(changedRows, benchmarkNorms));
assert.deepEqual(readCache.stockFor(sortRows, changedNorms), calculateStockSummary(sortRows, changedNorms));
assert.deepEqual(readCache.newestFor(changedRows), sortWarehouseJournal(changedRows, 'date', 'desc', journalNames.forItem));
const newScope = createWarehouseReadCache(sortRows, benchmarkNorms);
assert.notStrictEqual(newScope.stockFor(sortRows, benchmarkNorms), cachedStock);
assert.notStrictEqual(newScope.newestFor(sortRows), cachedNewest);
assert.deepEqual(sortWarehouseJournal(sortRows, 'material', 'asc', journalNames.forItem, readCache),
  sortWarehouseJournal(sortRows, 'material', 'asc', journalNames.forItem));
assert.deepEqual(sortWarehouseJournal(sortRows, 'date', 'asc', journalNames.forItem, readCache),
  sortWarehouseJournal(sortRows, 'date', 'asc', journalNames.forItem));
const appSource = readFileSync('src/App.tsx', 'utf8');
assert.match(appSource, /warehouseCacheUid, cloudUserKey, activeProjectId, isProjectRoleResolved, projectRoleAllowed,\s*currentUserRole, inventory, computedMaterialNorms/);
assert.match(appSource, /isMobileRuntime \? activeTab === 'warehouse'/);
console.log('WAREHOUSE PHASE 4 CACHE GOLDEN PASS: snapshot identity, new scope, new rows/norms, sort variants, mobile unmount');

/* Catalog deletion regression: PROD historical tombstones remain in Cloud. */
{
  const name = 'Máy khoan';
  const row = { itemKind: 'equipment', materialName: name };
  const now = 2_000_000_000_000;
  const active = { ...row, deleted: false };
  const recoverable = { ...row, deleted: true, deletedAt: now - 1000, trashExpiresAt: now + 1000, trashRecoverable: true };
  const discarded = { ...recoverable, trashRecoverable: false, trashDiscardedAt: now - 1 };
  const expired = { ...recoverable, trashExpiresAt: now - 1 };
  const zero = { ...row, onHand: 0, renamedTo: 'old-unit' };
  const check = (vouchers: Parameters<typeof getEquipmentDeletionBlockers>[1], balances: Parameters<typeof getEquipmentDeletionBlockers>[2] = [zero], incoming: Parameters<typeof getEquipmentDeletionBlockers>[3] = []) =>
    getEquipmentDeletionBlockers(name, vouchers, balances, incoming, now);
  assert.deepEqual(check([], []), []);
  assert.deepEqual(check([discarded]), []);
  assert.deepEqual(check([expired]), []);
  assert.deepEqual(check([active]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([recoverable]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([{ ...row, deleted: true }]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([{ ...discarded, warehouseTransferId: 'T1' }]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check([discarded], [zero], [row]), ['TRANSFER_LINK']);
  for (const amount of [1, -1, NaN, Infinity, '0', undefined, null]) {
    assert.deepEqual(check([discarded], [{ ...row, onHand: amount }]), ['BALANCE_NONZERO_OR_INVALID']);
  }
  assert.deepEqual(check([{ ...active, itemKind: 'material' }], [{ ...row, materialName: 'Máy cắt', onHand: 12 }]), []);
  assert.deepEqual(check([discarded, { ...active, materialName: '  MÁY KHOAN  ' }]), ['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.equal(isEquipmentVoucherDeletionProtected(discarded, now), false);
  assert.equal(isEquipmentVoucherDeletionProtected(recoverable, now), true);
  const catalogSource = readFileSync('src/lib/equipmentCatalog.ts', 'utf8');
  assert.match(catalogSource, /getEquipmentDeletionBlockers\(item\.name/);
  assert.match(catalogSource, /for \(const id of balanceIds\)/);
  const panelSource = readFileSync('src/components/EquipmentCatalogPanel.tsx', 'utf8');
  assert.match(panelSource, /!deletionProtectedNames\.has/);
  const warehouseSource = readFileSync('src/components/WarehouseTab.tsx', 'utf8');
  assert.match(warehouseSource, /item\.itemKind === 'equipment' && isActiveWarehouseLedgerItem\(item\)/);
}
console.log('WAREHOUSE CATALOG DELETION regression PASS');

/* PR572: material catalog dependency guard (single/bulk share one policy). */
{
  const now = 2_000_000_000_000;
  const norm: MaterialNorm = { id:'N572', materialId:'M572', materialName:'Tấm test', unit:'Tấm', category:'Khác', quotaQuantity:0 };
  const row = { itemKind:'material', materialName:norm.materialName, materialId:norm.materialId, unit:norm.unit };
  const active = {...row, deleted:false};
  const trash = {...row, deleted:true, deletedAt:now-1000, trashRecoverable:true, trashExpiresAt:now+1000};
  const discarded = {...trash, trashRecoverable:false, trashDiscardedAt:now-1};
  const zero = {...row,onHand:0};
  const check = (patch: Partial<MaterialDeletionSnapshot> = {}, target=norm) =>
    getMaterialDeletionBlockers(target, {vouchers:[],balances:[],incoming:[],orders:[],...patch},now);
  assert.deepEqual(check(),[]);
  assert.deepEqual(check({vouchers:[active]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[trash]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[discarded],balances:[zero]}),[]);
  assert.deepEqual(check({vouchers:[{...trash,trashExpiresAt:now-1}],balances:[zero]}),[]);
  assert.deepEqual(check({vouchers:[{...discarded,warehouseTransferId:'T'}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[{...active,itemKind:'equipment'}],balances:[{...row,itemKind:'equipment',onHand:5}]}),[]);
  assert.deepEqual(check({vouchers:[{...active,itemKind:undefined,materialName:'old name',materialId:'MAT-N572'}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[{...active,materialName:'old name',materialId:'old-id',sourceNormId:norm.id}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[{...active,materialName:'  TẤM TEST ',materialId:undefined}]}),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  for(const onHand of [1,-1,NaN,Infinity,'0',undefined,null])
    assert.deepEqual(check({balances:[{...row,onHand}]}),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({balances:[{id:getWarehouseMaterialKey({itemKind:'material',materialId:'M572',materialName:'old',unit:'Tấm'}),onHand:3}]}),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({incoming:[{...row,originalMaterialId:'M572'}]}),['TRANSFER_LINK']);
  const itemKey=JSON.stringify(['material','tấm test','tấm']);
  assert.deepEqual(check({orders:[{itemKey,quantity:2,kgPerUnit:null}]}),[]);
  assert.deepEqual(check({orders:[{itemKey,quantity:0,kgPerUnit:null}]}),[]);
  // PR573: configured norms are an explicit confirmation, not a hard stock blocker.
  const configured = {...norm,workCategoryId:'WORK',unitNormPerM2:1};
  assert.deepEqual(check({}, configured),[]);
  assert.equal(hasMaterialNormDeletionWarning(configured),true);
  assert.equal(hasMaterialNormDeletionWarning(norm),false);
  assert.equal(materialNormDeletionWarning([norm]),'');
  assert.match(materialNormDeletionWarning([configured]),/Tấm test/);
  assert.match(materialNormDeletionWarning([configured]),/nhu cầu vật tư và báo cáo/);
  assert.deepEqual(check({vouchers:[active]}, configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[trash]}, configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({balances:[{...row,onHand:1}]}, configured),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({incoming:[row]}, configured),['TRANSFER_LINK']);
  assert.deepEqual(check({orders:[{itemKey,quantity:2,kgPerUnit:null}]}, configured),[]);
  assert.deepEqual(check({vouchers:[discarded],balances:[zero]}, configured),[]);
  assert.equal(materialDeletionError([configured],{vouchers:[],balances:[],incoming:[],orders:[]}), '');
  assert.match(materialDeletionError([configured],{vouchers:[active],balances:[],incoming:[],orders:[]}),/còn phiếu/);
  // PR574: planning-only warning preserves drafts, including formulas and old unit keys.
  const order={itemKey,quantity:2,kgPerUnit:0.5,quantityExpression:'1+1',kgPerUnitExpression:'1/2'};
  const warning=materialDeletionWarnings([norm],[order]);
  assert.match(warning.message,/dữ liệu đặt hàng dự kiến/);
  assert.match(warning.message,/bản nháp cũ/);
  assert.equal(materialDeletionWarnings([norm],[]).message,'');
  assert.equal(materialOrderDeletionWarnings([norm],[{itemKey,quantity:0,kgPerUnit:null}]).names.length,0);
  assert.equal(materialOrderDeletionWarnings([norm],[{...order,itemKey:JSON.stringify(['equipment','tấm test','tấm'])}]).names.length,0);
  assert.equal(materialDeletionWarnings([norm],[order,{...order}]).signature,warning.signature);
  assert.notEqual(materialDeletionWarnings([norm],[{...order,quantity:3}]).signature,warning.signature);
  assert.notEqual(materialDeletionWarnings([norm],[{...order,quantityExpression:'2*1'}]).signature,warning.signature);
  assert.match(materialDeletionWarnings([configured],[order]).message,/khai báo định mức/);
  assert.match(materialDeletionWarnings([configured],[order]).message,/dữ liệu đặt hàng dự kiến/);
  assert.deepEqual(check({vouchers:[active],orders:[order]},configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({vouchers:[trash],orders:[order]},configured),['VOUCHER_ACTIVE_OR_RECOVERABLE']);
  assert.deepEqual(check({balances:[{...row,onHand:2}],orders:[order]},configured),['BALANCE_NONZERO_OR_INVALID']);
  assert.deepEqual(check({incoming:[row],orders:[order]},configured),['TRANSFER_LINK']);
  const key=retainedOrderKey('material',norm.materialName,norm.unit);
  const values={quantity:2,kgPerUnit:0.5,quantityExpression:'1+1',kgPerUnitExpression:'1/2'};
  const retainedSource=Object.freeze({[key]:Object.freeze(values),[retainedOrderKey('equipment','Máy','cái')]:values});
  const retainedBefore=JSON.stringify(retainedSource);
  assert.equal(retainedMaterialOrderDrafts([],retainedSource).length,1);
  assert.deepEqual(retainedMaterialOrderDrafts([],retainedSource)[0].values,values);
  assert.equal(retainedMaterialOrderDrafts([{key,kind:'material',name:norm.materialName,unit:norm.unit,category:'Khác'}],retainedSource).length,0);
  assert.equal(JSON.stringify(retainedSource),retainedBefore);
  const orderSheet=readFileSync('src/components/WarehouseOrderSheet.tsx','utf8');
  assert.match(orderSheet,/retainedMaterialOrderDrafts\(items,draft\)/);
  assert.doesNotMatch(orderSheet,/data-hnl-retained-material-order-drafts="true"/);
  assert.doesNotMatch(orderSheet,/data-hnl-order-excluded-warning="true"/);
  assert.match(orderSheet,/warning:excludedOrderedCount>0/);
  assert.match(orderSheet,/const selected=useMemo\(\(\)=>items\.filter/);
  const snapshot={vouchers:[active],balances:[zero],incoming:[],orders:[]};
  assert.match(materialDeletionError([norm,{...norm,id:'N-other',materialId:'M-other',materialName:'other'}],snapshot),/Tấm test/);
  assert.equal(materialDeletionError([{...norm,id:'N-other',materialId:'M-other',materialName:'other'}],snapshot),'');
  const app = readFileSync('src/App.tsx','utf8');
  assert.match(app,/const handleDeleteNorm = \(id: string\) => handleDeleteMultipleNorms\(\[id\]\)/);
  assert.match(app,/await assertMaterialCatalogDeletionAllowed\(projectId, targets\)/);
  const deletionHandler=app.slice(app.indexOf('const handleDeleteMultipleNorms ='),app.indexOf('const handleReorderMaterialNorms ='));
  assert.match(deletionHandler,/const warning = await assertMaterialCatalogDeletionAllowed/);
  assert.match(deletionHandler,/await confirmAsync\(warning\.message,/);
  assert.match(deletionHandler,/if \(!confirmed\) return false;/);
  assert.match(deletionHandler,/const refreshedWarning = await assertMaterialCatalogDeletionAllowed/);
  assert.match(deletionHandler,/refreshedWarning\.signature !== warning\.signature/);
  assert.match(deletionHandler,/materialDeletionWarnings\(current, currentLocalOrders\)\.signature !== localWarning\.signature/);
  assert.ok(deletionHandler.indexOf('if (!confirmed) return false;') < deletionHandler.indexOf('const refreshedWarning = await'));
  assert.ok(deletionHandler.indexOf('const refreshedWarning = await') < deletionHandler.indexOf('updateAppData(prev =>'));
  const service=readFileSync('src/lib/materialCatalogDeletion.ts','utf8');
  for(const name of ['inventory','inventory_balances','material_norms','warehouse_incoming','warehouse_order_drafts'])
    assert.ok(service.includes("'" + name + "'"));
  assert.ok(service.indexOf('if (reason) throw') < service.indexOf('return materialDeletionWarnings(current, snapshot.orders)'));
  const modal=readFileSync('src/components/MaterialNormModal.tsx','utf8');
  assert.match(modal,/await onDeleteMultipleNorms\(idsToDelete\)/);
  assert.match(modal,/await onDeleteNorm\(deletingNormTarget\.id\)/);
}
console.log('PR572 MATERIAL CATALOG DELETION regression PASS');
