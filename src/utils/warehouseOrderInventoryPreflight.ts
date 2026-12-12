import { evaluateWarehouseOrderInput, isWarehouseOrderExpression } from './warehouseCatalogOrder.ts';

/** Read-only candidate. Inputs must come from an independently verified source.
 * No Firebase imports, no normalization, no writes and no migration permission.
 * Snapshot metadata alone cannot prove that every client queue is drained. */
const DATE_KEY = 'hnl-warehouse-order-expected-date';
const FIELDS = ['projectId','itemKey','quantity','kgPerUnit','quantityExpression','kgPerUnitExpression','expectedDeliveryDate','revision','updatedAt','updatedByUid'] as const;
type Row = Record<string, unknown>;
type Doc = { id: string; data: unknown };
export type OrderInventoryInput = {
  projectId: string;
  snapshot: { fromCache: boolean; hasPendingWrites: boolean; complete: boolean; docs: readonly Doc[] };
  local: { complete: boolean; rows: unknown; expectedDate: unknown; pendingCount: number; conflictCount: number; unimportedLegacyCount: number };
  /** Exact keys independently inventoried, not guessed from a historical count. */
  activeKeys: readonly string[];
  reviewedRetainedKeys: readonly string[];
  expectedRetainedCount: number;
};
type Issue = { code: string; key?: string };
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (v: Row, k: string) => Object.prototype.hasOwnProperty.call(v,k);
const numberInRange = (v: unknown, min: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= 1e12;
function validDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  if (v === '') return true;
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(v)) return false;
  const [y,m,d] = v.split('-').map(Number), date = new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m-1 && date.getUTCDate() === d;
}
function legacyKey(v: string): boolean {
  try {
    const t: unknown = JSON.parse(v);
    return Array.isArray(t) && t.length === 3 && ['material','equipment'].includes(t[0]) &&
      typeof t[1] === 'string' && t[1].trim() !== '' && typeof t[2] === 'string' && t[2].trim() !== '';
  } catch { return false; }
}
function physicalKey(v: string): string | null {
  try {
    const id = encodeURIComponent(v);
    return v.length > 0 && v.length <= 500 && new TextEncoder().encode(id).length <= 1500 && !/^__.*__$/.test(id) && id !== '.' && id !== '..' ? id : null;
  } catch { return null; }
}
function values(v: Row, cloud: boolean): readonly unknown[] | null {
  const q = v.quantity, kg = v.kgPerUnit;
  if (!numberInRange(q,0) || (kg !== null && (!numberInRange(kg,0) || kg === 0))) return null;
  const expressions: string[] = [];
  for (const [key,field,n] of [['quantityExpression','quantity',q],['kgPerUnitExpression','kgPerUnit',kg]] as const) {
    const raw = !cloud && !has(v,key) ? '' : v[key];
    if (typeof raw !== 'string' || raw.length > 160) return null;
    if (raw !== '') {
      if (typeof n !== 'number' || !isWarehouseOrderExpression(raw)) return null;
      const calculated = evaluateWarehouseOrderInput(raw,field);
      if (calculated === null || Math.abs(calculated-n) > 1e-8*Math.max(1,Math.abs(n))) return null;
    }
    expressions.push(raw);
  }
  return [q,kg,...expressions];
}
const meaningful = (v: readonly unknown[]) => v[0] !== 0 || v[1] !== null || v[2] !== '' || v[3] !== '';
const same = (a: readonly unknown[],b: readonly unknown[]) => a.length === b.length && a.every((x,i)=>Object.is(x,b[i]));
export function inspectWarehouseOrderRawInventory(input: OrderInventoryInput) {
  const issues: Issue[] = [];
  const issue = (code: string,key?: string) => issues.push(key === undefined ? {code} : {code,key});
  const {projectId,snapshot,local} = input;
  if (!projectId || snapshot.complete !== true || snapshot.fromCache !== false || snapshot.hasPendingWrites !== false) issue('SERVER_SNAPSHOT_REQUIRED');
  if (local.complete !== true || !object(local.rows)) issue('RAW_LOCAL_SNAPSHOT_REQUIRED');
  if ([local.pendingCount,local.conflictCount,local.unimportedLegacyCount].some(x=>x !== 0)) issue('PENDING_OR_LEGACY_EDITS');
  if (!validDate(local.expectedDate)) issue('LOCAL_DATE_INVALID');
  const cloud = new Map<string,readonly unknown[]>(), ids = new Set<string>(), keys = new Set<string>();
  let date: string | undefined;
  for (const doc of snapshot.docs) {
    if (ids.has(doc.id)) {issue('DUPLICATE_DOCUMENT',doc.id); continue;}
    ids.add(doc.id);
    const d = doc.data;
    if (!object(d) || FIELDS.some(k=>!has(d,k)) || Object.keys(d).some(k=>!FIELDS.includes(k as typeof FIELDS[number]))) {issue('RAW_FIELDS_INVALID',doc.id);continue;}
    const key = d.itemKey;
    if (typeof key !== 'string' || (key !== DATE_KEY && !legacyKey(key)) || physicalKey(key) !== doc.id || keys.has(key) || d.projectId !== projectId || !Number.isSafeInteger(d.revision) || Number(d.revision) < 1 || typeof d.updatedAt !== 'number' || !Number.isFinite(d.updatedAt) || d.updatedAt <= 0 || typeof d.updatedByUid !== 'string' || !d.updatedByUid.trim()) {issue('SOURCE_ID_OR_REVISION_INVALID',doc.id);continue;}
    keys.add(key);
    const v = values(d,true);
    if (!v) {issue('RAW_VALUE_OR_FORMULA_INVALID',key);continue;}
    if (!validDate(d.expectedDeliveryDate)) {issue('DATE_INVALID',key);continue;}
    if (key === DATE_KEY) {
      if (meaningful(v)) {issue('DATE_ROW_HAS_ORDER_VALUES',key);continue;}
      date = d.expectedDeliveryDate;
    } else {
      if (d.expectedDeliveryDate !== '') {issue('UNEXPECTED_ROW_DATE',key);continue;}
      cloud.set(key,v);
    }
  }
  if ((date ?? '') !== local.expectedDate) issue('LOCAL_CLOUD_DATE_DIVERGED');
  const localMap = new Map<string,readonly unknown[]>();
  if (object(local.rows)) for (const [key,row] of Object.entries(local.rows)) {
    const v = object(row) ? values(row,false) : null;
    if (!legacyKey(key) || !physicalKey(key) || !v || !object(row) || Object.keys(row).some(k=>!['quantity','kgPerUnit','quantityExpression','kgPerUnitExpression'].includes(k))) {issue('RAW_LOCAL_ROW_INVALID',key);continue;}
    localMap.set(key,v);
  }
  for (const key of new Set([...cloud.keys(),...localMap.keys()])) {
    const a = cloud.get(key), b = localMap.get(key);
    // Missing empty rows still count in the inventory; do not silently claim parity.
    if (!a || !b || !same(a,b)) issue('LOCAL_CLOUD_DIVERGED',key);
  }
  const active = new Set(input.activeKeys), reviewed = new Set(input.reviewedRetainedKeys);
  const retained = [...cloud].filter(([k,v])=>!active.has(k) && meaningful(v)).map(([k])=>k).sort();
  if (active.size !== input.activeKeys.length || reviewed.size !== input.reviewedRetainedKeys.length || [...active,...reviewed].some(k=>!legacyKey(k))) issue('CATALOG_OR_REVIEW_KEYS_INVALID');
  if (!Number.isSafeInteger(input.expectedRetainedCount) || input.expectedRetainedCount < 0 || retained.length !== input.expectedRetainedCount || retained.length !== reviewed.size || retained.some(k=>!reviewed.has(k))) issue('RETAINED_INVENTORY_MISMATCH');
  return { ok: issues.length === 0, issues, cloudDocumentCount:snapshot.docs.length, validOrderRowCount:cloud.size, retainedKeys:retained, dateDocumentPresent:date !== undefined };
}
