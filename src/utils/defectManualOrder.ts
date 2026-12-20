import type { DefectItem } from '../types';
export type DefectOrderKey = 'all' | DefectItem['status'];
const keys = ['all', 'Mới phát hiện', 'Đang sửa', 'Đã khắc phục', 'Đã nghiệm thu'];
export type DefectOrderRequest = { projectId: string; floorId: string; scope: DefectOrderKey; expected: string; floorIds: string[]; ids: string[] };
export function isOrderableDefect(d: DefectItem) {
  const legacy = d as DefectItem & {deleted?: boolean; deletedAt?: unknown};
  return legacy.deleted !== true && !legacy.deletedAt;
}
function rank(d: DefectItem) {
  const value = d.manualOrderRank;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : Infinity;
}
export function hasManualDefectOrder(rows: DefectItem[]) {
  return rows.some(row => rank(row) !== Infinity);
}
export function sortDefectsManually(rows: DefectItem[]) {
  return [...rows].sort((a,b) => rank(a) - rank(b));
}
export function defectOrderSignature(rows: DefectItem[]) {
  return JSON.stringify(rows.map(row => [row.id, row.status, rank(row)]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
}
export function applyDefectManualOrder(rows: DefectItem[], request: DefectOrderRequest) {
  const {floorId, scope, ids, floorIds, expected} = request;
  if (!floorId || !keys.includes(scope) || ids.length < 2 || new Set(ids).size !== ids.length
    || new Set(floorIds).size !== floorIds.length) return rows;
  const scoped = rows.filter(row => row.floorId === floorId && isOrderableDefect(row));
  if (scoped.length !== floorIds.length || defectOrderSignature(scoped) !== expected) return rows;
  const byId = new Map(scoped.map(row => [row.id,row]));
  if (floorIds.some(id => !byId.has(id)) || byId.size !== scoped.length) return rows;
  const visible = new Set(scoped.filter(row => scope === 'all' || row.status === scope).map(row => row.id));
  if (visible.size !== ids.length || ids.some(id => !visible.has(id))) return rows;
  let index = 0;
  const ranks = new Map(floorIds.map((id,i) => [visible.has(id) ? ids[index++] : id,i]));
  return rows.map(row => {
    if (!isOrderableDefect(row) || row.floorId !== floorId || !ranks.has(row.id)) return row;
    const next = ranks.get(row.id)!;
    return rank(row) === next ? row : {...row, manualOrderRank:next};
  });
}
