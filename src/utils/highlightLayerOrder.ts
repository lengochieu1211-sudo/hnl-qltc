import type { FloorPlan, RoomProgressItem } from '../types';
import { isPointInsideRoom } from './defectLinkageUtils';

export type HighlightLayerMove = 'front' | 'forward' | 'backward' | 'back';

/** Back-to-front visual order; legacy floors retain their existing room order. */
export function resolveHighlightLayerOrder<T extends Pick<RoomProgressItem, 'id'>>(rooms: readonly T[], saved: unknown): T[] {
  const byId = new Map(rooms.map(room => [room.id, room]));
  const result: T[] = [];
  if (Array.isArray(saved)) {
    for (const id of saved) {
      if (typeof id !== 'string') continue;
      const room = byId.get(id);
      if (room) { result.push(room); byId.delete(id); }
    }
  }
  for (const room of rooms) {
    if (byId.has(room.id)) { result.push(room); byId.delete(room.id); }
  }
  return result;
}

export function moveHighlightLayers(order: readonly string[], selectedIds: readonly string[], move: HighlightLayerMove): string[] {
  const selected = new Set(selectedIds);
  if (move === 'front') return [...order.filter(id => !selected.has(id)), ...order.filter(id => selected.has(id))];
  if (move === 'back') return [...order.filter(id => selected.has(id)), ...order.filter(id => !selected.has(id))];
  const result = [...order];
  if (move === 'forward') {
    for (let i = result.length - 2; i >= 0; i--) {
      if (selected.has(result[i]) && !selected.has(result[i + 1])) [result[i], result[i + 1]] = [result[i + 1], result[i]];
    }
  } else {
    for (let i = 1; i < result.length; i++) {
      if (selected.has(result[i]) && !selected.has(result[i - 1])) [result[i], result[i - 1]] = [result[i - 1], result[i]];
    }
  }
  return result;
}

/** Local stale-snapshot token, not a replacement for cloud revision checks. */
export function highlightLayerToken(floor: FloorPlan, rooms: readonly RoomProgressItem[]): string {
  return JSON.stringify([floor.id, floor.revision ?? null, floor.updatedAt ?? null,
    resolveHighlightLayerOrder(rooms, floor.highlightLayerOrder).map(room => room.id)]);
}

export function validateHighlightLayerOrder(floor: FloorPlan, rooms: readonly RoomProgressItem[], next: unknown, expectedToken?: string): next is string[] {
  if (floor.deletedAt != null || !expectedToken || highlightLayerToken(floor, rooms) !== expectedToken ||
      !Array.isArray(next) || next.length !== rooms.length) return false;
  const ids = new Set(rooms.map(room => room.id));
  return ids.size === rooms.length && new Set(next).size === next.length && next.every(id => typeof id === 'string' && ids.has(id));
}

/** Overlap menu: closed geometry uses polygon/rectangle; open lines use screen-scaled segment tolerance. */
export function hitHighlightLayer(room: RoomProgressItem, x: number, y: number, width: number, height: number): boolean {
  if (!room.isPolyline) return isPointInsideRoom(x, y, room);
  if (!room.points || room.points.length < 2 || !(width > 0 && height > 0)) return false;
  const px = x * width / 100, py = y * height / 100;
  for (let i = 1; i < room.points.length; i++) {
    const a = room.points[i - 1], b = room.points[i];
    const ax = a.x * width / 100, ay = a.y * height / 100;
    const dx = (b.x - a.x) * width / 100, dy = (b.y - a.y) * height / 100;
    const d = dx * dx + dy * dy;
    const t = d > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / d)) : 0;
    if (Math.hypot(px - ax - dx * t, py - ay - dy * t) <= 8) return true;
  }
  return false;
}

/** Preserve visual stacking for newly cloned rooms; never reference the source floor's IDs. */
export function remapDuplicatedHighlightOrder(
  rooms: readonly RoomProgressItem[],
  saved: unknown,
  roomIdMap: Readonly<Record<string, string>>,
): string[] | undefined {
  if (!Array.isArray(saved) || saved.length === 0) return undefined;
  return resolveHighlightLayerOrder(rooms, saved)
    .filter(room => room.deletedAt == null)
    .flatMap(room => Object.prototype.hasOwnProperty.call(roomIdMap, room.id) && roomIdMap[room.id] ? [roomIdMap[room.id]] : []);
}

