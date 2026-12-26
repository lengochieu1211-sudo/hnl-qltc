import type { RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem, WorkVolume } from '../types';
import { basicFormulaIdentity } from './basicRoomFormulaPersistence.ts';
import { areSameUnit } from './unitUtils.ts';
import { prepareRoomCategoryRebind } from './roomCategoryRebindGuard.ts';

/** Stages are cloned in original sequence. A missing/duplicate old ID is ambiguous:
 * do not attach its expression to a different stage by guessing.
 * Main category keys are unchanged; only valid stage formula keys are remapped. */
export function remapDuplicatedRoomFormulaSettings(
  source: RoomProgressItem,
  clonedStages: readonly RoomSubItem[] | undefined,
): Record<string, RoomQuantityFormulaSetting> | undefined {
  const settings = source.quantityFormulaSettings;
  if (!settings) return undefined;
  const original = source.subItems || [];
  const copies = clonedStages || [];
  const remapped: Record<string, RoomQuantityFormulaSetting> = Object.fromEntries(
    Object.entries(settings).filter(([key]) => !key.startsWith('sub:')),
  );
  if (original.length === copies.length) {
    const counts = new Map<string, number>();
    for (const stage of original) counts.set(stage.id, (counts.get(stage.id) || 0) + 1);
    const newCounts = new Map<string, number>();
    for (const stage of copies) newCounts.set(stage.id, (newCounts.get(stage.id) || 0) + 1);
    for (let i = 0; i < original.length; i++) {
      const oldId = original[i].id, newId = copies[i].id;
      const key = 'sub:' + oldId;
      if (oldId && newId && counts.get(oldId) === 1 && newCounts.get(newId) === 1 && Object.prototype.hasOwnProperty.call(settings, key)) {
        remapped['sub:' + newId] = {...settings[key]};
      }
    }
  }
  return remapped;
}

/** Copy formula metadata without guessing category or stage identity. The caller plans
 * the entire paste before any write. Existing formula-bearing targets are protected
 * until an explicit formula-aware replacement workflow is available. */
export function prepareRoomPasteFormulaFields(
  source: RoomProgressItem,
  clonedStages: readonly RoomSubItem[] | undefined,
  target: RoomProgressItem | undefined,
  targetFloorId: string,
  resolveCategoryId: (category: string, floorId: string) => string | undefined,
): Pick<RoomProgressItem, 'workCategoryId' | 'categoryVolumeUnits' | 'quantityFormulaSettings'> {
  if (Object.keys(target?.quantityFormulaSettings || {}).length) {
    throw Error('Căn đích đã có công thức. Hãy dán thành căn mới để không mất công thức đang lưu.');
  }
  const settings = source.quantityFormulaSettings;
  if (!settings || Object.keys(settings).length === 0) return {};
  if (target?.positionLocked || target?.inspectionStatus === 'Đạt nghiệm thu') {
    throw Error('Căn đích đã khóa hoặc nghiệm thu. Không dán đè công thức.');
  }
  if (source.subItemProgressMigrated || target?.subItemProgressMigrated) {
    throw Error('Căn có dữ liệu tiến độ đã chuyển cấu trúc. Chưa hỗ trợ dán công thức an toàn.');
  }
  if (target?.workCategoryId && !source.workCategoryId) {
    throw Error('Căn nguồn thiếu ID hạng mục chính. Không dán đè vào căn có ID đã xác định.');
  }
  const oldStageIds = new Set((source.subItems || []).map(stage => stage.id));
  const newStageIds = (clonedStages || []).map(stage => stage.id);
  if (newStageIds.some(id => !id || oldStageIds.has(id)) || new Set(newStageIds).size !== newStageIds.length) {
    throw Error('ID công đoạn sao chép không độc lập. Không thể sao chép an toàn.');
  }
  const remapped = remapDuplicatedRoomFormulaSettings(source, clonedStages);
  if (!remapped || Object.keys(remapped).length !== Object.keys(settings).length) {
    throw Error('ID công đoạn có công thức bị thiếu hoặc trùng. Không thể sao chép an toàn.');
  }
  const original = source.subItems || [];
  const categoryNames = [...new Set([source.workCategory, ...Object.keys(source.categoryVolumes || {}),
    ...original.map(stage => stage.category)].filter((name): name is string => Boolean(name)))];
  if (source.floorId !== targetFloorId) {
    for (const [key, setting] of Object.entries(settings)) {
      const identity = setting.categoryKey.startsWith('id:') ? setting.categoryKey.slice(3) : '';
      const stage = key.startsWith('sub:') ? original.find(item => item.id === key.slice(4)) : undefined;
      const names = stage ? [stage.category || source.workCategory || ''] : categoryNames;
      if (!identity || !names.some(name => resolveCategoryId(name, source.floorId) === identity &&
          resolveCategoryId(name, targetFloorId) === identity)) {
        throw Error('Hạng mục công thức không khớp ID ở tầng đích. Hãy đối chiếu danh mục trước khi dán.');
      }
    }
  }
  return {
    ...(source.workCategoryId !== undefined ? { workCategoryId: source.workCategoryId } : {}),
    ...(source.categoryVolumeUnits !== undefined || target?.categoryVolumeUnits !== undefined
      ? { categoryVolumeUnits: { ...source.categoryVolumeUnits } } : {}),
    quantityFormulaSettings: Object.fromEntries(Object.entries(remapped).map(([key, setting]) => [key, { ...setting }])),
  };
}

/** PROD uses its existing basic measurement engine. Rebind only a unique,
 * same-unit, unfrozen group, preserving values and the original expression. */
export function planRoomFormulaCategorySwap(args: {
  opened: RoomProgressItem | null;
  floorId: string;
  primary: string;
  source: string;
  target: string;
  catalog: WorkVolume[];
  stages: RoomSubItem[];
  volumes: Record<string, number>;
  units: Record<string, string>;
  settings: Record<string, RoomQuantityFormulaSetting>;
  activeCategories: string[];
}) {
  const { opened, floorId, primary, source, target, catalog, stages, volumes, units, settings:originalSettings, activeCategories } = args;
  const own = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
  const norm = (v: string) => v.trim().toLocaleLowerCase('vi-VN');
  const from = basicFormulaIdentity(source, catalog, floorId);
  const to = basicFormulaIdentity(target, catalog, floorId);
  if (!from || !to || !areSameUnit(from.unit, to.unit)) throw Error('Hạng mục không rõ ID hoặc khác đơn vị. Chưa chuyển công thức.');
  // PROD's existing save resolves by title; don't allow a different floor's same-name ID.
  for (const [name, identity] of [[source, from], [target, to]] as const) {
    const matches = catalog.filter(v => norm(v.title || '') === norm(name));
    if (!matches.length || matches.some(v => v.deletedAt || 'id:' + (v.workCategoryId || v.id) !== identity.categoryKey)) {
      throw Error('Tên hạng mục trùng hoặc ID chưa thống nhất. Chưa chuyển công thức.');
    }
  }
  if (opened?.positionLocked || opened?.inspectionStatus === 'Đạt nghiệm thu' || opened?.subItemProgressMigrated || opened?.deletedAt) {
    throw Error('Phòng đã khóa, nghiệm thu hoặc chuyển cấu trúc. Chưa chuyển công thức.');
  }
  if (opened?.workCategory && norm(opened.workCategory) === norm(source) && opened.workCategoryId && 'id:' + opened.workCategoryId !== from.categoryKey && !catalog.some(v=>!v.deletedAt && v.id===opened.workCategoryId && 'id:'+(v.workCategoryId||v.id)===from.categoryKey && (v.floorId===floorId||v.floorIds?.includes(floorId)||(!v.floorId&&!v.floorIds?.length)))) {
    throw Error('ID hạng mục chính cũ chưa khớp.');
  }
  const affected = stages.filter(stage => norm(stage.category || primary) === norm(source));
  if(from.categoryKey!==to.categoryKey&&affected.some(stage=>stage.childCatalogId))throw Error('Hạng mục con đã liên kết danh mục. Không chuyển ID con sang hạng mục chính khác.');
  const settings=prepareRoomCategoryRebind({sourceKey:from.categoryKey,targetKey:to.categoryKey,catalog,floorId,stages,affected,opened,settings:originalSettings,sourceVolume:volumes[source],sourceUnit:from.unit});
  const aliases = (name: string, key: string) => new Set([norm(name), norm(key.slice(3)), ...catalog.filter(v => 'id:' + (v.workCategoryId || v.id) === key).flatMap(v => [norm(v.id),norm(v.title || '')])]);
  const oldAliases = aliases(source, from.categoryKey), newAliases = aliases(target, to.categoryKey);
  if (!own(volumes, source) || !Number.isFinite(volumes[source]) || Object.keys(volumes).some(k => k !== source && (oldAliases.has(norm(k)) || newAliases.has(norm(k)))) || Object.keys(units).some(k => k !== source && (oldAliases.has(norm(k)) || newAliases.has(norm(k)))) || activeCategories.some(name => name !== source && newAliases.has(norm(name)))) {
    throw Error('Hạng mục có khóa khối lượng trùng, thiếu hoặc đích đã có dữ liệu.');
  }
  if ((units[source] && !areSameUnit(units[source], from.unit)) || (norm(primary) === norm(source) && opened?.workCategory === source && opened.volumeUnit && !areSameUnit(opened.volumeUnit, from.unit))) throw Error('Đơn vị đã lưu khác danh mục.');
  const affectedIds = new Set(affected.map(stage => 'sub:' + stage.id));
  const next = { ...settings };
  if (from.id !== to.id && own(settings, to.id)) throw Error('Hạng mục đích đã có công thức.');
  for (const [key, setting] of Object.entries(settings)) {
    if (key !== from.id && !affectedIds.has(key)) {
      if (setting.categoryKey === from.categoryKey) throw Error('Công thức cũ có liên kết không rõ.');
      continue;
    }
    const stage = affected.find(item => key === 'sub:' + item.id);
    const expectedValue = stage ? stage.workVolume : volumes[source];
    const expectedUnit = stage?.volumeUnit || from.unit;
    if (setting.categoryKey !== from.categoryKey || !Number.isFinite(expectedValue) || setting.value !== expectedValue || !areSameUnit(setting.unit, expectedUnit)) throw Error('Công thức cũ, đơn vị hoặc kết quả không khớp.');
    if (key === from.id && from.id !== to.id) delete next[key];
    next[key === from.id ? to.id : key] = { ...setting, categoryKey: to.categoryKey };
  }
  const nextVolumes = { ...volumes, [target]: volumes[source] }; delete nextVolumes[source];
  const nextUnits = { ...units, [target]: units[source] || from.unit }; delete nextUnits[source];
  return { settings: next, volumes: nextVolumes, units: nextUnits,
    stages: stages.map(stage => affectedIds.has('sub:' + stage.id) ? { ...stage, category: target, workCategoryId: to.categoryKey.slice(3) } : stage) };
}

/** Only complete room formula snapshots replace their three category maps.
 * Ordinary nested fields keep the existing recursive merge behavior. */
export function roomFormulaMergePaths(payload: Record<string, unknown>): string[][] {
  const complete = new Set(['categoryVolumes', 'categoryVolumeUnits', 'quantityFormulaSettings']);
  const result: string[][] = [];
  const visit = (value: unknown, path: string[]) => {
    if (path.length === 1 && complete.has(path[0])) { result.push(path); return; }
    if (value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
      const entries = Object.entries(value);
      if (entries.length) { for (const [key, child] of entries) visit(child, [...path, key]); return; }
    }
    result.push(path);
  };
  for (const [key, value] of Object.entries(payload)) visit(value, [key]);
  return result;
}
