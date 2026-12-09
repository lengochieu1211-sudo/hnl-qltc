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
