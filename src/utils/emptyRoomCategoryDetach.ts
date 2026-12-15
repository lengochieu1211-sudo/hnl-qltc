import type { RoomProgressItem, WorkVolume } from '../types';

export type EmptyRoomCategoryDetachRequest = {
  roomId: string; floorId: string; category: string; catalogId: string;
  expectedRevision: number; expectedUpdatedAt: number; volumeKeys: string[]; unitKeys: string[];
};
const norm = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase('vi-VN');
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

/** Only explicit, secondary zero-quantity assignments without stages or formulas
 * can be detached. A valid 0 quantity is never removed just by opening the app.
 * Preserve primary/legacy-only rooms, ambiguous identities, locked records,
 * other categories and all history. No network or mutation here. */
export function planEmptyRoomCategoryDetach(room: RoomProgressItem | undefined, catalog: WorkVolume[], category: string) {
  if (!room || room.deletedAt != null || (room as RoomProgressItem & {deleted?: boolean}).deleted === true || room.positionLocked || room.inspectionStatus === 'Đạt nghiệm thu' ||
      !room.id || !room.floorId || !Number.isSafeInteger(room.revision) || Number(room.revision) < 1 ||
      !Number.isSafeInteger(room.updatedAt) || room.updatedAt < 1 || !norm(room.workCategory) ||
      !Array.isArray(room.subItems) || room.subItems.length === 0 || !room.categoryVolumes) return null;
  const active = catalog.filter(v => v.deletedAt == null && (v as WorkVolume & {deleted?: boolean}).deleted !== true);
  const matches = active.filter(v => norm(v.title) === norm(category));
  if (matches.length !== 1) return null;
  const item = matches[0];
  if (!item.id || !norm(item.title)) return null;
  const aliases = new Set([item.id, item.workCategoryId, item.title].map(norm).filter(Boolean));
  const isTarget = (value: unknown) => aliases.has(norm(value));
  if (active.some(v => v !== item && [v.id, v.workCategoryId, v.title].some(isTarget))) return null;
  if (isTarget(room.workCategory) || isTarget(room.workCategoryId)) return null;
  if (room.subItems.some(s => isTarget(s.category || room.workCategory) || isTarget(s.workCategoryId))) return null;
  // Never detach if target has advanced geometry, independent totals, auto-mode or a saved formula.
  // Read optional fields from persisted records without importing DEV-only schema into PROD.
  const rawRoom = room as unknown as Record<string, unknown>;
  const targetKey = (key: string) => /^(id:|legacy:)/.test(key) ? isTarget(key.slice(key.indexOf(':') + 1)) : isTarget(key);
  const protectedMaps = ['categoryHighlightRegions', 'categoryHighlightTotalVolumes',
    'categoryHighlightTotalShapes', 'categoryHighlightShapes', 'categoryHighlightAutoMode'].map(key => rawRoom[key]);
  if (protectedMaps.some(map => map != null && (typeof map !== 'object' || Array.isArray(map) || Object.keys(map).some(targetKey)))) return null;
  if (Object.entries(room.quantityFormulaSettings || {}).some(([id, s]) => {
    return targetKey(String(s?.categoryKey || '')) || (id.startsWith('main:') && targetKey(id.slice(5)));
  })) return null;
  const volumeKeys = Object.keys(room.categoryVolumes).filter(isTarget).sort();
  const unitKeys = Object.keys(room.categoryVolumeUnits || {}).filter(isTarget).sort();
  if (!volumeKeys.length || volumeKeys.some(k => !own(room.categoryVolumes!, k) || room.categoryVolumes![k] !== 0) ||
      [...volumeKeys, ...unitKeys].some(k => ['__proto__', 'constructor', 'prototype'].includes(k))) return null;
  const categoryVolumes = { ...room.categoryVolumes };
  const categoryVolumeUnits = { ...(room.categoryVolumeUnits || {}) };
  for (const key of volumeKeys) delete categoryVolumes[key];
  for (const key of unitKeys) delete categoryVolumeUnits[key];
  const request: EmptyRoomCategoryDetachRequest = {
    roomId: room.id, floorId: room.floorId, category: item.title, catalogId: item.id,
    expectedRevision: Number(room.revision), expectedUpdatedAt: room.updatedAt, volumeKeys, unitKeys,
  };
  return { request, categoryVolumes, categoryVolumeUnits };
}

export function validateEmptyRoomCategoryDetach(room: RoomProgressItem | undefined, catalog: WorkVolume[], request: EmptyRoomCategoryDetachRequest) {
  const plan = planEmptyRoomCategoryDetach(room, catalog, request.category);
  if (!plan || JSON.stringify(plan.request) !== JSON.stringify(request)) throw new Error('Liên kết hoặc phiên bản phòng đã đổi, không đủ điều kiện gỡ an toàn. Tải lại dữ liệu để đối chiếu.');
  return plan;
}
