import type { WorkVolumeTeamFilter } from './workVolumeTeamScope';
import type { RoomProgressItem, RoomSubItem, WorkVolume } from '../types';
import {
  buildOperationalFloorCategoryCatalog,
  isOperationalFloorRecord,
  resolveOperationalFloorCategory,
  resolveOperationalFloorSubCategory,
  resolveOperationalRoomCategoryKey,
} from './operationalFloorCategories';
import { normalizeLinkText, canonicalWorkCategoryId, workVolumeAppliesToFloor } from './linkageIntegrity';
import { formatDecimal } from './numberUtils';

type Quantity = { value: number | undefined; unit: string };
type MainQuantity = Quantity & { category: string };
type SubQuantity = Quantity & { category: string; categoryId?: string; sub: RoomSubItem };
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const clean = (value?: unknown): string => String(value ?? '').trim();

/** Read-only projection for human-readable reports; no writes or recalculation.
 * The editable Khoi_Luong_HNL sheet retains its independent import contract. */
export function buildRoomReportDetails(room: RoomProgressItem, workVolumes: WorkVolume[], floorName = room.floorName) {
  const catalog = buildOperationalFloorCategoryCatalog(workVolumes, room.floorId, floorName, true);
  const active = workVolumes.filter(isOperationalFloorRecord);
  const primary = resolveOperationalFloorCategory(catalog, room.workCategory, room.workCategoryId);
  const resolveKey = (key: string) => resolveOperationalRoomCategoryKey(catalog, room, key);
  const exactWork = (id?: string) => id ? active.filter(w => w.id === id || w.workCategoryId === id) : [];
  const unitOf = (items: WorkVolume[]) => {
    const units = Array.from(new Set(items.map(w => clean(w.unit)).filter(Boolean)));
    return units.length === 1 ? units[0] : '';
  };
  const unitFor = (category: string, rawKey?: string, refId?: string): string => {
    const direct = clean(rawKey && room.categoryVolumeUnits?.[rawKey]) || clean(refId && room.categoryVolumeUnits?.[refId]);
    if (direct) return direct;
    const exact = exactWork(refId || rawKey);
    const named = active.filter(w => normalizeLinkText(w.title) === normalizeLinkText(category) &&
      workVolumeAppliesToFloor(w, room.floorId, floorName));
    // Persisted unit aliases belong to this category, never to another category in the room.
    const saved = Array.from(new Set(Object.entries(room.categoryVolumeUnits || {})
      .filter(([key]) => resolveKey(key) === category)
      .map(([, unit]) => clean(unit)).filter(Boolean)));
    if (saved.length === 1) return saved[0];
    return unitOf(exact.length ? exact : named) || (category === primary ? clean(room.volumeUnit) : '');
  };
  const categoryNames = new Set<string>();
  const mains = new Map<string, MainQuantity & { explicit: boolean }>();
  for (const [key, value] of Object.entries(room.categoryVolumes || {})) {
    const category = resolveKey(key);
    if (!category) continue;
    categoryNames.add(category);
    if (!finite(value)) continue;
    const explicitMatches = exactWork(key);
    const titleMatches = active.filter(w => normalizeLinkText(w.title) === normalizeLinkText(category) &&
      workVolumeAppliesToFloor(w, room.floorId, floorName));
    const rawName = normalizeLinkText(key);
    // A legacy title may have been renamed, or may have the same display name
    // as a different work item on this floor. Prefer the durable reference for
    // this exact raw key, not just the canonical display title.
    const relatedIds = Array.from(new Set([
      ...(normalizeLinkText(room.workCategory) === rawName ? [room.workCategoryId] : []),
      ...(room.subItems || []).filter(s => normalizeLinkText(s.category || room.workCategory) === rawName)
        .map(s => s.workCategoryId),
    ].flatMap(ref => exactWork(ref).map(canonicalWorkCategoryId)).filter(Boolean)));
    const explicitIds = Array.from(new Set(explicitMatches.map(canonicalWorkCategoryId).filter(Boolean)));
    const titleIds = Array.from(new Set(titleMatches.map(canonicalWorkCategoryId).filter(Boolean)));
    const id = explicitIds.length === 1 ? explicitIds[0] : relatedIds.length === 1 ? relatedIds[0] :
      titleIds.length === 1 ? titleIds[0] : '';
    const identity = id || ('title:' + category);
    const explicit = explicitMatches.length > 0;
    if (!mains.has(identity) || (explicit && !mains.get(identity)!.explicit)) {
      mains.set(identity, { category, value, unit: unitFor(category,key,id), explicit });
    }
  }
  if (primary) categoryNames.add(primary);
  // The legacy room-level number is fallback only, not an additional total.
  if (finite(room.workVolume) && mains.size === 0 &&
      (primary || workVolumes.length === 0)) {
    const category = primary || 'Khối lượng Căn / Phòng';
    mains.set('fallback', { category, value: room.workVolume, unit: clean(room.volumeUnit) || unitFor(category,undefined,room.workCategoryId), explicit:false });
  }
  const subs: SubQuantity[] = [];
  for (const sub of room.subItems || []) {
    const category = resolveOperationalFloorSubCategory(catalog, room, sub) ||
      (workVolumes.length === 0 ? 'Chưa xác định hạng mục' : null);
    if (!category) continue;
    categoryNames.add(category);
    const inherits = !clean(sub.category) || normalizeLinkText(sub.category) === normalizeLinkText(room.workCategory);
    const ref = sub.workCategoryId || (inherits ? room.workCategoryId : undefined);
    const directMatches = exactWork(ref || sub.category);
    const candidates = directMatches.length ? directMatches : active.filter(w =>
      normalizeLinkText(w.title) === normalizeLinkText(category) && workVolumeAppliesToFloor(w,room.floorId,floorName));
    const ids = Array.from(new Set(candidates.map(canonicalWorkCategoryId).filter(Boolean)));
    const categoryId = ids.length === 1 ? ids[0] : undefined;
    const ownUnit = clean(sub.volumeUnit);
    const explicitUnit = ownUnit && !['theo chính','__main__'].includes(ownUnit.toLocaleLowerCase('vi-VN')) ? ownUnit : '';
    subs.push({ sub, category, categoryId, value: finite(sub.workVolume) ? sub.workVolume : undefined,
      unit: explicitUnit || unitFor(category, sub.category || undefined, ref) ||
        (workVolumes.length === 0 && inherits ? clean(room.volumeUnit) : '') });
  }
  return { categoryNames: [...categoryNames], mainQuantities: [...mains.values()].map(({explicit,...row}) => row), subs };
}

/** Zero is a real stored quantity; missing quantity and missing unit are explicit. */
export function formatRoomReportQuantity(quantity: Quantity): string {
  if (quantity.value === undefined) return '—';
  return `${formatDecimal(quantity.value)} ${quantity.unit || '(chưa rõ ĐVT)'}`;
}
export function formatRoomReportSubSummary(room: RoomProgressItem, workVolumes: WorkVolume[], floorName?: string): string {
  return buildRoomReportDetails(room, workVolumes, floorName).subs.map(row =>
    `${row.sub.name || 'Hạng mục'}: ${formatRoomReportQuantity(row)} · ${row.sub.status || row.sub.inspectionStatus || 'Chưa làm'}`).join('; ');
}


/** Scope child display to the parent WorkVolume and the same optional single-team
 * filter used by the existing detail breakdown. Never convert or sum stage units. */
export function getRoomReportCategorySubQuantities(
  room: RoomProgressItem, catalog: WorkVolume[], work: WorkVolume, floorName?: string,
  teamFilter?: WorkVolumeTeamFilter,
  details = buildRoomReportDetails(room,catalog,floorName),
) {
  const id = canonicalWorkCategoryId(work);
  const predicate = typeof teamFilter === 'function' ? teamFilter : undefined;
  const original = typeof teamFilter === 'function' ? undefined : teamFilter;
  const names = [original?.name, original?.leader].map(normalizeLinkText).filter(Boolean);
  return details.subs.filter(({categoryId,sub}) =>
    Boolean(id && categoryId === id) && (predicate ? predicate(sub.teamId, sub.assignedTeam) : !original?.id && names.length === 0 ||
      Boolean(original?.id && sub.teamId === original.id) ||
      Boolean(clean(sub.assignedTeam) && names.includes(normalizeLinkText(sub.assignedTeam)))));
}
