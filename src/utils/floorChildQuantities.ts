import type { RoomProgressItem, RoomSubItem, WorkVolume } from '../types';
import { canonicalWorkCategoryId, workVolumeAppliesToFloor } from './linkageIntegrity';
import {
  buildOperationalFloorCategoryCatalog, isOperationalFloorRecord, resolveOperationalFloorCategoryIdentity,
  resolveOperationalFloorSubCategoryIdentity, type OperationalCategoryIdentity,
} from './operationalFloorCategories';
import { isInheritedChildUnit, normalizeUnit, resolveEffectiveChildUnit, unitKey } from './unitUtils';
import { createProjectChildIdentityResolver } from './projectChildDisplay';
import type { ProjectChildCatalogItem } from './projectChildCatalog';

const compareVi = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
const nameLabel = (name?: string) => String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ');
const normalizedName = (name?: string) => nameLabel(name).toLocaleLowerCase('vi-VN');
const uniqueUnits = (values: Array<string | undefined>) => [...new Map(values.filter(unit => !isInheritedChildUnit(unit)).map(normalizeUnit).filter(Boolean).map(unit => [unitKey(unit), unit])).values()];

function createCatalogById(workVolumes: WorkVolume[]) {
  const index = new Map<string, WorkVolume[]>();
  for (const row of workVolumes) {
    if (!isOperationalFloorRecord(row)) continue;
    const id = canonicalWorkCategoryId(row);
    if (id) index.set(id, [...(index.get(id) || []), row]);
  }
  return index;
}

function effectiveChildUnit(room: RoomProgressItem, stage: RoomSubItem, category: OperationalCategoryIdentity, rows: WorkVolume[], isPrimary: boolean) {
  const explicitUnit = resolveEffectiveChildUnit(stage.volumeUnit);
  if (explicitUnit) return explicitUnit;
  const catalogUnits = rows.filter(row => workVolumeAppliesToFloor(row, room.floorId, room.floorName)).map(row => row.unit);
  const ids = new Set([category.id, ...rows.map(row => row.id)]);
  // An older title can remain as a saved key after renaming the stable primary category.
  const titles = new Set([category.title, isPrimary ? room.workCategory : ''].map(normalizedName).filter(Boolean));
  const savedUnits = Object.entries(room.categoryVolumeUnits || {})
    .filter(([key]) => ids.has(key.trim()) || titles.has(normalizedName(key)))
    .map(([, unit]) => unit);
  // A current catalog unit must not relabel a numeric quantity saved under a different unit.
  const inheritedUnits = uniqueUnits([...catalogUnits, ...savedUnits, isPrimary ? room.volumeUnit : undefined]);
  return inheritedUnits.length === 1 ? inheritedUnits[0] : '';
}

type ChildStageFact = { roomId: string; stageId: string; category: OperationalCategoryIdentity; name: string; unit: string; catalogId?: string; quantity: unknown };

function stageFacts(rooms: RoomProgressItem[], workVolumes: WorkVolume[], allowLegacyFallback: boolean, fixedCatalog?: ReturnType<typeof buildOperationalFloorCategoryCatalog>, catalogRows: readonly ProjectChildCatalogItem[] = []) {
  const resolveDisplay=createProjectChildIdentityResolver(catalogRows);
  const unitsById = createCatalogById(workVolumes);
  const catalogs = new Map<string, ReturnType<typeof buildOperationalFloorCategoryCatalog>>();
  const facts = new Map<string, ChildStageFact>();
  const conflicts = new Map<string, Set<string>>();
  for (const room of rooms) {
    if (!room.id || !isOperationalFloorRecord(room)) continue;
    const floorKey = JSON.stringify([room.floorId, room.floorName]);
    let catalog = fixedCatalog || catalogs.get(floorKey);
    if (!catalog) {
      catalog = buildOperationalFloorCategoryCatalog(workVolumes, room.floorId, room.floorName, allowLegacyFallback);
      catalogs.set(floorKey, catalog);
    }
    const primary = resolveOperationalFloorCategoryIdentity(catalog, room.workCategory, room.workCategoryId);
    for (const stage of room.subItems || []) {
      const category = resolveOperationalFloorSubCategoryIdentity(catalog, room, stage);
      if (!category || !stage.id) continue;
      const unit=effectiveChildUnit(room, stage, category, unitsById.get(category.id) || [], primary?.id === category.id);
      const presentation=resolveDisplay({...stage,volumeUnit:unit},category.id);
      const fact = {
        roomId: room.id, stageId: stage.id, category, name: nameLabel(presentation.name), catalogId:presentation.catalogId,
        unit: presentation.catalogId?presentation.unit:unit,
        quantity: stage.workVolume,
      };
      const key = JSON.stringify([room.id, stage.id]);
      const previous = facts.get(key);
      if (!previous) facts.set(key, fact);
      else if (previous.category.id !== category.id || previous.catalogId!==fact.catalogId || normalizedName(previous.name) !== normalizedName(fact.name) ||
        unitKey(previous.unit) !== unitKey(fact.unit) || !Object.is(previous.quantity, fact.quantity)) {
        const labels = conflicts.get(key) || new Set<string>();
        labels.add(previous.category.title);
        labels.add(category.title);
        conflicts.set(key, labels);
      }
    }
  }
  return { facts: [...facts].filter(([key]) => !conflicts.has(key)).map(([, fact]) => fact), conflicts };
}

export interface FloorChildQuantitySummary {
  rows: Array<{ key: string; name: string; unit: string; quantity: number }>;
  unresolved: number;
  ambiguousCategory: boolean;
}

/** Input must be the card's existing room scope; no percentages, export or storage changes. */
export function buildFloorChildQuantitySummaries(rooms: RoomProgressItem[], workVolumes: WorkVolume[], allowLegacyFallback = false, fixedCatalog?: ReturnType<typeof buildOperationalFloorCategoryCatalog>, catalogRows: readonly ProjectChildCatalogItem[] = []) {
  const { facts, conflicts } = stageFacts(rooms, workVolumes, allowLegacyFallback, fixedCatalog, catalogRows);
  const counts = new Map<string, FloorChildQuantitySummary>();
  const identities = new Map<string, Set<string>>();
  const groups = new Map<string, Map<string, FloorChildQuantitySummary['rows'][number]>>();
  const get = (title: string) => {
    if (!counts.has(title)) counts.set(title, { rows: [], unresolved: 0, ambiguousCategory: false });
    return counts.get(title)!;
  };
  for (const fact of facts) {
    const { title, id } = fact.category;
    const stat = get(title);
    const categories = identities.get(title) || new Set<string>();
    categories.add(id);
    identities.set(title, categories);
    if (!fact.name || !fact.unit || typeof fact.quantity !== 'number' || !Number.isFinite(fact.quantity) || fact.quantity < 0) {
      stat.unresolved++;
      continue;
    }
    const key = fact.catalogId
      ? JSON.stringify([id,'catalog',fact.catalogId,unitKey(fact.unit)])
      : JSON.stringify([id, normalizedName(fact.name), unitKey(fact.unit)]);
    const index = groups.get(title) || new Map();
    const group = index.get(key);
    if (group) group.quantity += fact.quantity;
    else index.set(key, { key, name: fact.name, unit: fact.unit, quantity: fact.quantity });
    groups.set(title, index);
  }
  for (const labels of conflicts.values()) for (const title of labels) get(title).unresolved++;
  for (const [title, stat] of counts) {
    stat.ambiguousCategory = (identities.get(title)?.size || 0) > 1;
    if (!stat.ambiguousCategory) stat.rows = [...(groups.get(title)?.values() || [])].sort((a, b) => compareVi(a.name, b.name) || compareVi(a.unit, b.unit));
  }
  return counts;
}

export function buildProjectChildSuggestions(rooms: RoomProgressItem[], workVolumes: WorkVolume[], currentRoomId?: string, allowLegacyFallback = false) {
  const { facts } = stageFacts(rooms.filter(room => room.id !== currentRoomId), workVolumes, allowLegacyFallback);
  const namesByCategory = new Map<string, Set<string>>();
  const unitsByCategoryAndName = new Map<string, Set<string>>();
  const names = new Map<string, string>();
  const unitsByName = new Map<string, Map<string, string>>();
  for (const fact of facts) {
    const name = normalizedName(fact.name);
    if (!name) continue;
    if (!names.has(name)) names.set(name, fact.name);
    const category = fact.category.id;
    const categoryNames = namesByCategory.get(category) || new Set<string>();
    categoryNames.add(name);
    namesByCategory.set(category, categoryNames);
    if (!fact.unit || fact.unit.length > 24) continue;
    const key = unitKey(fact.unit);
    const childUnits = unitsByName.get(name) || new Map<string, string>();
    childUnits.set(key, fact.unit);
    unitsByName.set(name, childUnits);
    const categoryChild = JSON.stringify([category, name]);
    const categoryUnits = unitsByCategoryAndName.get(categoryChild) || new Set<string>();
    categoryUnits.add(key);
    unitsByCategoryAndName.set(categoryChild, categoryUnits);
  }
  return {
    names: (categoryId?: string) => {
      const preferred = namesByCategory.get(categoryId || '');
      return [...names].sort(([aKey, a], [bKey, b]) => Number(Boolean(preferred?.has(bKey))) - Number(Boolean(preferred?.has(aKey))) || compareVi(a,b)).slice(0, 40).map(([, name]) => name);
    },
    units: (name: string, categoryId?: string) => {
      const key = normalizedName(name);
      const preferred = unitsByCategoryAndName.get(JSON.stringify([categoryId, key]));
      return [...(unitsByName.get(key) || [])].sort(([aKey, a], [bKey, b]) => Number(Boolean(preferred?.has(bKey))) - Number(Boolean(preferred?.has(aKey))) || compareVi(a,b)).slice(0, 20).map(([, unit]) => unit);
    },
  };
}
