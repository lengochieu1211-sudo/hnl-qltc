import type { RoomProgressItem } from '../types';

/**
 * Quick Edit and legacy room Excel currently accept numeric snapshots, not
 * room formula expressions. Refuse incompatible changes before saving any
 * rows; allow unrelated notes/status/team edits without touching the formula.
 * The full formula-aware editor remains Room Highlight.
 */
export function assertRoomFormulaSnapshotSafe(previous: RoomProgressItem | undefined, next: RoomProgressItem): void {
  if (!previous?.quantityFormulaSettings || !Object.keys(previous.quantityFormulaSettings).length) return;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const blocked = () => { throw new Error('Căn / Phòng “' + previous.roomName + '” có công thức khối lượng đã lưu. Hãy sửa khối lượng, đơn vị, hạng mục hoặc hình học trong Sửa nghiệm thu Highlight để giữ đúng liên kết công thức.'); };
  // Geometry or parent identity changes affect S/L/P/KL. Do not make a silent
  // numeric override or produce mismatched formula metadata in these editors.
  for (const key of ['floorId','workCategory','workCategoryId','workVolume','volumeUnit','categoryVolumes','categoryVolumeUnits','x','y','width','height','points','isPolyline'] as const) {
    if (!same(previous[key], next[key])) blocked();
  }
  const nextSub = new Map((next.subItems || []).map(item => [item.id, item]));
  for (const item of previous.subItems || []) {
    if (!previous.quantityFormulaSettings['sub:' + item.id]) continue;
    const updated = nextSub.get(item.id);
    if (!updated || !same(item.workVolume, updated.workVolume) || !same(item.volumeUnit, updated.volumeUnit) ||
        !same(item.category, updated.category) || !same(item.workCategoryId, updated.workCategoryId)) blocked();
  }
}
