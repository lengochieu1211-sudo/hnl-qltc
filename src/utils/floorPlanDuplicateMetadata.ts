import type { RoomProgressItem, RoomQuantityFormulaSetting, RoomSubItem } from '../types';
import { resolveHighlightLayerOrder } from './highlightLayerOrder';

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
