/** Pure display geometry only. Never resize or rewrite stored image bytes. */
export function fitViewerImage(width: number, height: number, stageWidth: number, stageHeight: number, rotation: number): { width: number; height: number } | null {
  if (![width, height, stageWidth, stageHeight, rotation].every(Number.isFinite) || Math.min(width, height, stageWidth, stageHeight) <= 0) return null;
  const quarterTurn = Math.abs(rotation % 180) === 90;
  const boundWidth = quarterTurn ? height : width;
  const boundHeight = quarterTurn ? width : height;
  const factor = Math.min(stageWidth / boundWidth, stageHeight / boundHeight);
  return { width: width * factor, height: height * factor };
}
