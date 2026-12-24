import { InventoryItem, MaterialNorm } from '../types';
import { parseExcelNumber } from './numberUtils';
import { normalizeUnit } from './unitUtils';
import { createEntityId } from './idUtils';
import { toLocalDateInputValue } from './dateFormatter';



export function normalizeMaterialNameKey(value?: string): string {
  return String(value || '').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g, ' ');
}

/**
 * Resolve one stable material ID without confusing MaterialNorm.id (the norm row)
 * with materialId (the material identity). Legacy norms get a deterministic alias.
 */
export function resolveLegacyMaterialId(materialName?: string, unit?: string): string | undefined {
  const name = normalizeMaterialNameKey(materialName);
  const normalizedUnit = normalizeUnit(unit || '') || String(unit || '').trim().toLocaleLowerCase('vi-VN');
  if (!name || !normalizedUnit) return undefined;
  const input = `${name}|${normalizedUnit}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `MAT-LEGACY-${hash.toString(16).padStart(8, '0')}`;
}

export function resolveNormMaterialId(norm?: Partial<MaterialNorm> | null): string | undefined {
  if (!norm) return undefined;
  if (norm.materialId) return String(norm.materialId);
  // Legacy material identity is Name + Unit, never the norm-row ID. This lets one
  // physical material aggregate across several disjoint category norms.
  return resolveLegacyMaterialId(norm.materialName, norm.unit);
}

export function getMaterialIdentityKey(materialId?: string, materialName?: string, unit?: string): string {
  const normalizedUnit = normalizeUnit(unit || '') || String(unit || '').trim().toLocaleLowerCase('vi-VN');
  if (materialId) return `id:${String(materialId)}|unit:${normalizedUnit}`;
  const name = normalizeMaterialNameKey(materialName);
  return `name:${name}|unit:${normalizedUnit}`;
}

export function buildMaterialAliasMap(materialNorms: MaterialNorm[] = []): Map<string, string> {
  const aliases = new Map<string, string>();
  const candidates = new Map<string, Set<string>>();
  // Actual material IDs always win. Never let a legacy row ID overwrite one.
  for (const norm of materialNorms) {
    const resolved = resolveNormMaterialId(norm);
    if (!resolved) continue;
    aliases.set(resolved, resolved);
    for (const alias of norm.id ? [String(norm.id), `MAT-${String(norm.id)}`] : []) {
      const ids = candidates.get(alias) || new Set<string>();
      ids.add(resolved); candidates.set(alias, ids);
    }
  }
  for (const [alias, ids] of candidates) {
    if (!aliases.has(alias) && ids.size === 1) aliases.set(alias, [...ids][0]);
  }
  return aliases;
}

/** Transfers and external issues affect physical stock only. */
export function isProjectConsumptionOut(tx: InventoryItem): boolean {
  return tx.type === 'out' && !['external-project','project-transfer','other'].includes(tx.issuePurpose || '')
    && tx.sourceType !== 'project-transfer-out' && !tx.warehouseTransferId;
}

export interface MaterialStockSummary {
  itemKind: 'material' | 'equipment';
  materialId?: string;
  materialName: string;
  category: string;
  unit: string;
  totalIn: number;
  totalOut: number;
  /** Project consumption only; physical totalOut includes transfers/other. */
  projectOut: number;
  currentStock: number;
  normQuantity: number;
  remainingNeed: number;
  status: 'Dư / Đủ hàng' | 'Thiếu so với nhu cầu' | 'Vượt nhu cầu theo định mức' | 'Hết hàng';
  statusSeverity: 'normal' | 'warning' | 'danger' | 'over_norm';
}

/**
 * Single unified stock calculation function used across UI and Excel exports.
 */
export function calculateStockSummary(
  inventory: InventoryItem[] = [],
  materialNorms: MaterialNorm[] = []
): MaterialStockSummary[] {
  const aliasMap = buildMaterialAliasMap(materialNorms);
  // Index the original norm rows, not just their material IDs: duplicate norm
  // rows and source order are meaningful for the existing quota/alias semantics.
  type NormGroup = { indices: number[]; resolvedIds: Set<string> };
  const byNameUnit = new Map<string, Map<string, NormGroup>>();
  const byMaterialIdUnit = new Map<string, Map<string, number[]>>();
  materialNorms.forEach((norm, index) => {
    const name = normalizeMaterialNameKey(norm.materialName);
    const unit = normalizeUnit(norm.unit) || norm.unit;
    let units = byNameUnit.get(name);
    if (!units) { units = new Map(); byNameUnit.set(name, units); }
    let group = units.get(unit);
    if (!group) { group = { indices: [], resolvedIds: new Set() }; units.set(unit, group); }
    group.indices.push(index);
    const id = resolveNormMaterialId(norm);
    if (id) {
      group.resolvedIds.add(id);
      let units = byMaterialIdUnit.get(id);
      if (!units) { units = new Map(); byMaterialIdUnit.set(id, units); }
      let indices = units.get(unit);
      if (!indices) { indices = []; units.set(unit, indices); }
      indices.push(index);
    }
  });
  const findNormGroup = (name: string, unit: string) =>
    byNameUnit.get(normalizeMaterialNameKey(name))?.get(normalizeUnit(unit) || unit);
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
      const resolvedIds = findNormGroup(item.materialName, item.unit)?.resolvedIds;
      if (resolvedIds?.size === 1) {
        key = getMaterialIdentityKey(resolvedIds.values().next().value, item.materialName, item.unit);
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
      if(itemKind === 'material' && isProjectConsumptionOut(item)) stockMap[key].projectOut += qty;
    }
  });

  return Object.values(stockMap).map((m) => {
    // An ID alone cannot move a quota between different units; no conversion
    // is implied by this summary. Keep alias, matching order and ledger totals.
    const matchingIndices = m.itemKind === 'equipment' ? [] : m.materialId
      ? (byMaterialIdUnit.get(m.materialId)?.get(normalizeUnit(m.unit) || m.unit) || [])
      : (() => {
          const group = findNormGroup(m.materialName, m.unit);
          // A name-only ledger row may join only one proven material identity.
          return group?.resolvedIds.size === 1 ? group.indices : [];
        })();
    const matchingNorms = matchingIndices.map(index => materialNorms[index]);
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

/**
 * Standardized parser for Inventory Transactions from Excel rows.
 */
export function parseInventoryExcel(rows: any[]): Partial<InventoryItem>[] {
  const result: Partial<InventoryItem>[] = [];
  if (!Array.isArray(rows)) return result;

  rows.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;
    const materialName = r['Tên Vật Tư / Thiết Bị'] || r['Tên Vật Tư'] || r['Tên vật tư'] || r['Tên Thiết Bị'] || r['Tên thiết bị'] || r['Vật tư'] || r['Thiết bị'] || r['materialName'] || r['Material Name'] || '';
    const rawItemKind = String(r['Loại Hàng'] || r['Loại hàng'] || r['itemKind'] || '').trim().toLocaleLowerCase('vi-VN');
    const itemKind: 'material' | 'equipment' = rawItemKind.includes('thiết') || rawItemKind === 'equipment' ? 'equipment' : 'material';
    if (!materialName || String(materialName).trim() === '' || String(materialName).trim().startsWith('---')) return;

    const rawType = String(r['Loại Phiếu'] || r['Loại phiếu'] || r['type'] || r['Loại'] || '').toLowerCase();
    const type: 'in' | 'out' = rawType.includes('xuất') || rawType.includes('out') ? 'out' : 'in';

    const rawQty = r['Số Lượng'] || r['Số lượng'] || r['quantity'] || r['SL'] || 0;
    const quantity = Math.abs(parseExcelNumber(rawQty));

    const unit = String(r['Đơn Vị Tính'] || r['Đơn vị tính'] || r['ĐVT'] || r['unit'] || 'Tấm').trim();
    const location = String(r['Vị Trí Lưu Kho / Hạng Mục'] || r['Vị trí'] || r['location'] || r['Kho'] || 'Kho chính').trim();
    const handler = String(r['Người Thực Hiện'] || r['Người nhận/giao'] || r['handler'] || '-').trim();
    const dateStr = String(r['Ngày Lập Phiếu'] || r['Ngày'] || r['date'] || toLocalDateInputValue(new Date())).trim();
    const id = r['Mã Phiếu'] || r['__recordId'] || r['id'] || createEntityId('INV');
    const materialId = r['__materialId'] || r['materialId'] || undefined;

    result.push({
      id: String(id),
      itemKind,
      materialId: itemKind === 'material' && materialId ? String(materialId) : undefined,
      materialName: String(materialName).trim(),
      type,
      quantity,
      unit,
      location,
      handler,
      date: dateStr,
      notes: r['Ghi Chú'] || r['Ghi chú'] || r['notes'] || '',
      sourceType: r['__sourceType'] || r['sourceType'] || undefined,
      sourceRoomId: r['__sourceRoomId'] || r['sourceRoomId'] || undefined,
      sourceFloorId: r['__sourceFloorId'] || r['sourceFloorId'] || undefined,
      sourceTeamId: r['__sourceTeamId'] || r['sourceTeamId'] || undefined,
      sourceWorkCategoryId: itemKind === 'material' ? (r['__sourceWorkCategoryId'] || r['sourceWorkCategoryId'] || undefined) : undefined,
      sourceNormId: itemKind === 'material' ? (r['__sourceNormId'] || r['sourceNormId'] || undefined) : undefined,
      sourceIssueKey: r['__sourceIssueKey'] || r['sourceIssueKey'] || undefined
    });
  });

  return result;
}

/**
 * Standardized parser for Material Norms from Excel rows.
 */
export function parseMaterialNormExcel(rows: any[]): Partial<MaterialNorm>[] {
  const result: Partial<MaterialNorm>[] = [];
  if (!Array.isArray(rows)) return result;

  rows.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;
    const materialName = r['Tên Vật Tư'] || r['Tên vật tư'] || r['materialName'] || '';
    if (!materialName || String(materialName).trim() === '' || String(materialName).trim().startsWith('---')) return;

    const rawQuota = r['Số Lượng Định Mức'] || r['Số lượng định mức'] || r['quotaQuantity'] || 0;
    const quotaQuantity = parseExcelNumber(rawQuota);

    const rawUnitNorm = r['Định Mức Tiêu Hao (1m2)'] || r['unitNormPerM2'] || 0;
    const unitNormPerM2 = parseExcelNumber(rawUnitNorm);

    const category = String(r['Phân Loại'] || r['Phân loại'] || r['category'] || 'Thạch cao').trim();
    const workCatStr = String(r['Tên Hạng Mục Thi Công'] || r['Hạng mục'] || r['workCategory'] || '').trim();
    const unit = String(r['Đơn Vị Tính'] || r['ĐVT'] || r['unit'] || 'Tấm').trim();
    const notes = String(r['Ghi Chú'] || r['Ghi chú'] || r['notes'] || '').trim();
    const id = r['__normId'] || r['id'] || createEntityId('NORM');
    const materialId = r['__materialId'] || r['materialId'] || undefined;

    result.push({
      id: String(id),
      materialId: materialId ? String(materialId) : resolveLegacyMaterialId(String(materialName).trim(), unit),
      materialName: String(materialName).trim(),
      category,
      workCategory: workCatStr,
      unit,
      quotaQuantity,
      unitNormPerM2,
      normBasisUnit: r['ĐVT Khối Lượng Nguồn'] || r['Đơn Vị Khối Lượng Nguồn'] || r['normBasisUnit'] || undefined,
      notes
    });
  });

  return result;
}

