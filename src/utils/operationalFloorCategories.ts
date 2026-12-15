import type { RoomProgressItem, RoomSubItem, WorkVolume } from '../types';
import { canonicalWorkCategoryId, normalizeLinkText, workVolumeAppliesToFloor } from './linkageIntegrity';

// Display projection only: never mutate room data, delete a link, or write to Cloud.
export const isOperationalFloorRecord = (record: { deletedAt?: unknown }): boolean =>
  record.deletedAt == null && (record as { deleted?: boolean }).deleted !== true;

type Entry = { id: string; title: string };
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

export function resolveOperationalFloorCategory(catalog: Catalog, rawName?: string | null, rawId?: string | null): string | null {
  const id = clean(rawId);
  const name = clean(rawName);
  if (!catalog.hasCatalog) return name || null;
  // An explicit missing/deleted ID must never bind to a different same-name category.
  if (id) return catalog.byId.get(id)?.title ?? null;
  if (!name) return null;
  if (catalog.knownIds.has(name)) return catalog.byId.get(name)?.title ?? null;
  return catalog.byName.get(normalizeLinkText(name))?.title ?? null;
}

function subReference(room: RoomProgressItem, sub: RoomSubItem) {
  const label = clean(sub.category) || room.workCategory;
  const inherits = !clean(sub.category) || normalizeLinkText(sub.category) === normalizeLinkText(room.workCategory);
  return { label, id: clean(sub.workCategoryId) || (inherits ? clean(room.workCategoryId) : '') };
}

export function resolveOperationalFloorSubCategory(catalog: Catalog, room: RoomProgressItem, sub: RoomSubItem): string | null {
  const { label, id } = subReference(room, sub);
  return resolveOperationalFloorCategory(catalog, label, id);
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
  if (active.every((room, index) => room.id === ids[index])) return current;
  let index = 0;
  return current.map(room => room.floorId === floorId && isOperationalFloorRecord(room) ? byId.get(ids[index++])! : room);
}
