import type { RoomProgressItem, RoomSubItem, WorkVolume } from '../types';
import { canonicalWorkCategoryId, normalizeLinkText, workVolumeAppliesToFloor } from './linkageIntegrity';

// Display projection only: never mutate room data, delete a link, or write to Cloud.
export const isOperationalFloorRecord = (record: { deletedAt?: unknown }): boolean =>
  record.deletedAt == null && (record as { deleted?: boolean }).deleted !== true;

export type OperationalCategoryIdentity = { id: string; title: string };
type Entry = OperationalCategoryIdentity;
type Index = Map<string, Entry | null>;
type Catalog = { byId: Index; byName: Index; knownIds: Set<string>; hasCatalog: boolean };
const clean = (value?: unknown): string => String(value ?? '').trim();

function add(index: Index, key: string, entry: Entry) {
  if (!key) return;
  if (!index.has(key)) index.set(key, entry);
  else if (index.get(key)?.id !== entry.id) index.set(key, null);
}

export function buildOperationalFloorCategoryCatalog(
  workVolumes: WorkVolume[], floorId?: string, floorName?: string, allowLegacyFallback = false,
): Catalog {
  const byId: Index = new Map();
  const byName: Index = new Map();
  const knownIds = new Set<string>();
  for (const work of workVolumes) {
    const aliases = [clean(work.id), clean(work.workCategoryId)].filter(Boolean);
    aliases.forEach(id => knownIds.add(id));
    if (!isOperationalFloorRecord(work)) continue;
    const entry = { id: canonicalWorkCategoryId(work), title: clean(work.title) };
    if (!entry.id || !entry.title) continue;
    // Keep a valid durable link even if floor metadata is stale, as in linkageIntegrity.
    aliases.forEach(id => add(byId, id, entry));
    // Only name-only legacy references are constrained by the current floor.
    if ((!floorId && !floorName) || workVolumeAppliesToFloor(work, floorId, floorName)) {
      add(byName, normalizeLinkText(entry.title), entry);
    }
  }
  return { byId, byName, knownIds, hasCatalog: !allowLegacyFallback || workVolumes.length > 0 };
}

export function resolveOperationalFloorCategoryIdentity(catalog: Catalog, rawName?: string | null, rawId?: string | null): OperationalCategoryIdentity | null {
  const id = clean(rawId);
  const name = clean(rawName);
  if (!catalog.hasCatalog) return name ? { id: id ? 'legacy-id:' + id : 'legacy-name:' + normalizeLinkText(name), title: name } : null;
  // An explicit missing/deleted ID must never bind to a different same-name category.
  if (id) return catalog.byId.get(id) ?? null;
  if (!name) return null;
  if (catalog.knownIds.has(name)) return catalog.byId.get(name) ?? null;
  return catalog.byName.get(normalizeLinkText(name)) ?? null;
}

export function resolveOperationalFloorCategory(catalog: Catalog, rawName?: string | null, rawId?: string | null): string | null {
  return resolveOperationalFloorCategoryIdentity(catalog, rawName, rawId)?.title ?? null;
}

function subReference(room: RoomProgressItem, sub: RoomSubItem) {
  const label = clean(sub.category) || room.workCategory;
  const inherits = !clean(sub.category) || normalizeLinkText(sub.category) === normalizeLinkText(room.workCategory);
  return { label, id: clean(sub.workCategoryId) || (inherits ? clean(room.workCategoryId) : '') };
}

export function resolveOperationalFloorSubCategoryIdentity(catalog: Catalog, room: RoomProgressItem, sub: RoomSubItem): OperationalCategoryIdentity | null {
  const { label, id } = subReference(room, sub);
  return resolveOperationalFloorCategoryIdentity(catalog, label, id);
}

export function resolveOperationalFloorSubCategory(catalog: Catalog, room: RoomProgressItem, sub: RoomSubItem): string | null {
  return resolveOperationalFloorSubCategoryIdentity(catalog, room, sub)?.title ?? null;
}

export function resolveOperationalRoomCategoryKey(catalog: Catalog, room: RoomProgressItem, rawKey: string): string | null {
  const key = clean(rawKey);
  if (!catalog.hasCatalog || catalog.knownIds.has(key)) return resolveOperationalFloorCategory(catalog, key);
  // A legacy title-key can still carry the durable ID on the primary room or a stage.
  // Never reinterpret an old linked quantity as a new category sharing its title.
  const normalized = normalizeLinkText(key);
  const refs = new Set<string>();
  const collect = (label: unknown, id: unknown) => {
    const ref = clean(id);
    if (ref && normalizeLinkText(label) === normalized) refs.add(ref);
  };
  collect(room.workCategory, room.workCategoryId);
  (room.subItems || []).forEach(sub => {
    const ref = subReference(room, sub);
    collect(ref.label, ref.id);
  });
  if (refs.size) {
    const entries = [...refs].map(id => catalog.byId.get(id));
    if (entries.some(entry => !entry) || new Set(entries.map(entry => entry?.id)).size !== 1) return null;
    return entries[0]?.title ?? null;
  }
  return resolveOperationalFloorCategory(catalog, key);
}

/** Ranked rooms retain their manual order across unordered Cloud snapshots.
 * Unranked legacy/new rooms stay in their received relative order, after ranked rooms. */
export function sortOperationalFloorRoomOrder(rooms: readonly RoomProgressItem[]): RoomProgressItem[] {
  const rank = (room: RoomProgressItem) =>
    typeof room.order === 'number' && Number.isFinite(room.order) ? room.order : Number.POSITIVE_INFINITY;
  return [...rooms].sort((a, b) => {
    const left = rank(a), right = rank(b);
    if (left !== right) return left < right ? -1 : 1;
    // Stable tie-break for duplicate persisted ranks (e.g. restoring an older room).
    return Number.isFinite(left) ? a.id.localeCompare(b.id) : 0;
  });
}

/**
 * A floor UI now supplies active rows only. Reorder IDs, never replace the
 * authoritative current records or remove historical rows. A concurrent
 * create/delete/restore invalidates the requested membership and is a no-op.
 */
export function mergeOperationalFloorRoomOrder(current: RoomProgressItem[], requested: RoomProgressItem[]): RoomProgressItem[] {
  const floorId = requested[0]?.floorId;
  if (!floorId || requested.some(room => room.floorId !== floorId || !isOperationalFloorRecord(room))) return current;
  const active = current.filter(room => room.floorId === floorId && isOperationalFloorRecord(room));
  const byId = new Map(active.map(room => [room.id, room]));
  const ids = requested.map(room => room.id);
  if (byId.size !== active.length || ids.length !== active.length || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id))) return current;
  if (sortOperationalFloorRoomOrder(active).every((room, index) => room.id === ids[index])) return current;
  let index = 0;
  return current.map(room => {
    if (room.floorId !== floorId || !isOperationalFloorRecord(room)) return room;
    const record = byId.get(ids[index])!;
    const order = ++index;
    return record.order === order ? record : { ...record, order };
  });
}
