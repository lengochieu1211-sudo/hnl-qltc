import type { FloorPlan, FloorMetricCalibration, Point2D } from '../types';

type ImageDimensions = { width: number; height: number };
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inFloor = (p: Point2D): boolean => !!p && finite(p.x) && finite(p.y) && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;

/** Stable enough to detect a changed binary without embedding data: URLs in Firestore. */
export function floorMetricSourceKey(floor: FloorPlan): string {
  const durableSource = floor.imageAssetId || floor.storagePath || floor.cloudFileId || floor.driveFileId;
  const identity = [floor.id, floor.imageRevision ?? '', floor.imageAssetId ?? '', floor.cloudFileId ?? '',
    floor.storagePath ?? '', floor.driveFileId ?? '', floor.uploadedAt ?? '', durableSource ? '' : (floor.imageUrl ?? '')].join('|');
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) {
    hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
  }
  return `${floor.id}:${identity.length}:${(hash >>> 0).toString(16)}`;
}

const pointDistancePx = (a: Point2D, b: Point2D, image: ImageDimensions) =>
  Math.hypot((b.x - a.x) * image.width / 100, (b.y - a.y) * image.height / 100);

export function createFloorMetricCalibration(
  floor: FloorPlan, image: ImageDimensions, first: Point2D, second: Point2D, actualMetres: number,
  now = Date.now(),
): FloorMetricCalibration | null {
  if (floor.deletedAt != null || floor.imageOfflineStale || !finite(now) || now <= 0 || !floor.id || !floor.imageUrl || !Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) ||
    image.width <= 1 || image.height <= 1 || !inFloor(first) || !inFloor(second) ||
    !finite(actualMetres) || actualMetres <= 0 || actualMetres > 1_000_000) return null;
  const measuredPx = pointDistancePx(first, second, image);
  if (measuredPx < 2) return null;
  return {
    floorId: floor.id, sourceKey: floorMetricSourceKey(floor), sourceWidthPx: image.width,
    sourceHeightPx: image.height, first: { ...first }, second: { ...second },
    actualMetres, metresPerPixel: actualMetres / measuredPx, updatedAt: now,
  };
}

/** Fail closed for replaced photos, changed revisions and incompatible source dimensions. */
export function getValidFloorMetricCalibration(
  floor: FloorPlan, image: ImageDimensions,
): { valid: true; value: FloorMetricCalibration } | { valid: false; reason: string } {
  if (floor.imageOfflineStale) return { valid: false, reason: 'Ảnh mặt bằng offline đã lỗi thời; cần đồng bộ đúng ảnh trước khi đo.' };
  const c = floor.highlightMetricCalibration;
  if (!c) return { valid: false, reason: 'Mặt bằng chưa hiệu chuẩn tỷ lệ.' };
  if (c.floorId !== floor.id || c.sourceKey !== floorMetricSourceKey(floor) ||
    c.sourceWidthPx !== image.width || c.sourceHeightPx !== image.height) {
    return { valid: false, reason: 'Ảnh mặt bằng đã thay đổi hoặc kích thước nguồn khác; cần hiệu chuẩn lại.' };
  }
  const same = createFloorMetricCalibration(floor, image, c.first, c.second, c.actualMetres, c.updatedAt);
  if (!same || !finite(c.metresPerPixel) || Math.abs(c.metresPerPixel / same.metresPerPixel - 1) > 1e-8) {
    return { valid: false, reason: 'Dữ liệu hiệu chuẩn không hợp lệ; cần hiệu chuẩn lại.' };
  }
  return { valid: true, value: c };
}


export const mapCalibrationPointerToFloor = (
  clientX: number, clientY: number,
  bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  rotation: number,
): { x: number; y: number } => {
  let x = (clientX - bounds.left) / Math.max(1, bounds.width);
  let y = (clientY - bounds.top) / Math.max(1, bounds.height);
  if (rotation === 90) [x, y] = [y, 1 - x];
  else if (rotation === 180) [x, y] = [1 - x, 1 - y];
  else if (rotation === 270) [x, y] = [1 - y, x];
  return { x: x * 100, y: y * 100 };
};

/** Local preflight token; not a server-side transaction or a replacement for old-client protection. */
export function floorCalibrationDraftToken(floor: FloorPlan): string {
  const c = floor.highlightMetricCalibration;
  return JSON.stringify([floorMetricSourceKey(floor), floor.revision ?? null, floor.updatedAt ?? null,
    floor.imageOfflineStale === true, floor.deletedAt ?? null, c ? [c.floorId,c.sourceKey,c.sourceWidthPx,c.sourceHeightPx,
      c.first?.x,c.first?.y,c.second?.x,c.second?.y,c.actualMetres,c.metresPerPixel,c.updatedAt] : null]);
}
/** Keep all other floor fields intact; never modify rooms, quantities, IDs, or images. */
export function applyFloorMetricCalibration(floor: FloorPlan, calibration: FloorMetricCalibration, expectedToken: string): FloorPlan | null {
  if (floor.deletedAt != null || floorCalibrationDraftToken(floor) !== expectedToken) return null;
  const candidate = { ...floor, highlightMetricCalibration: calibration };
  return getValidFloorMetricCalibration(candidate, {width:calibration.sourceWidthPx,height:calibration.sourceHeightPx}).valid ? candidate : null;
}
