import type { RoomProgressItem, RoomQuantityFormulaSetting } from '../types';
import { areSameUnit } from './unitUtils';
import { hasLinkedQuantityVariables } from './roomQuantityFormula';

/** Numeric results are authoritative. A mismatched formula is evidence, not permission to recalculate. */
export function isStoredRoomExpression(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.trim().length > 0 && raw.length <= 256 &&
    !/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(raw.trim()) &&
    /[A-Za-z+*/()\-×÷:]/.test(raw);
}
export function inspectRoomFormula(setting: RoomQuantityFormulaSetting | undefined, categoryKey: string, unit: string, actual: number | undefined) {
  if (!setting || !isStoredRoomExpression(setting.expression)) return undefined;
  const reason = setting.categoryKey !== categoryKey ? 'ID hạng mục chưa khớp' :
    !areSameUnit(setting.unit, unit) ? 'Đơn vị chưa khớp' :
    !Number.isFinite(actual) || setting.value !== actual ? 'Khối lượng khác kết quả công thức đã lưu' : '';
  return { expression: setting.expression, auto: setting.auto === true && !reason, conflict: !!reason,
    warning: reason ? reason + '. Công thức gốc vẫn được giữ; đối chiếu trước khi sửa.' : undefined };
}

/** An explicit blank/number replaces a formula with a non-auto marker, never a missing nested key.
 * Firestore merge writes otherwise keep the old expression. No new marker for a plain numeric field. */
export function storeRoomFormulaDraft(settings: Record<string, RoomQuantityFormulaSetting>, id: string, categoryKey: string,
  unit: string, raw: string, actual: number | undefined, measured?: { expression: string; unit: string; value: number }) {
  if (!isStoredRoomExpression(raw)) {
    if (settings[id]) settings[id] = { expression: Number.isFinite(actual) ? String(actual) : '', auto: false, categoryKey, unit, value: Number.isFinite(actual) ? actual! : 0 };
    return;
  }
  if (!measured || measured.expression !== raw || !Number.isFinite(actual) || actual !== measured.value || !areSameUnit(measured.unit,unit)) {
    throw Error('Công thức và kết quả cuối chưa khớp. Hãy đối chiếu và tính lại trước khi lưu.');
  }
  settings[id] = { expression: raw.trim(), auto: hasLinkedQuantityVariables(raw), categoryKey, unit, value: measured.value };
}

/** Only relevant formula-bearing forms need this extra local snapshot guard.
 * Does not replace Firestore Rules/revision checks; does not mutate either snapshot. */
export function assertRoomFormulaSnapshotCurrent(opened: RoomProgressItem | null, latest: RoomProgressItem | undefined,
  edited: Pick<RoomProgressItem,'quantityFormulaSettings'>) {
  if (!opened?.id) return;
  if (![opened.quantityFormulaSettings,latest?.quantityFormulaSettings,edited.quantityFormulaSettings].some(s=>Object.keys(s||{}).length>0)) return;
  const canonical=(r:RoomProgressItem)=>JSON.stringify([
    r.id,r.floorId,r.revision??null,r.updatedAt??null,r.deletedAt??null,r.positionLocked??false,r.inspectionStatus,
    r.workCategoryId,r.workCategory,r.workVolume,r.volumeUnit,
    Object.entries(r.categoryVolumes||{}).sort(([a],[b])=>a.localeCompare(b)),
    Object.entries(r.categoryVolumeUnits||{}).sort(([a],[b])=>a.localeCompare(b)),
    Object.entries(r.quantityFormulaSettings||{}).sort(([a],[b])=>a.localeCompare(b)).map(([id,s])=>[id,s.expression,s.auto,s.categoryKey,s.unit,s.value]),
    (r.subItems||[]).map(s=>[s.id,s.workCategoryId,s.category,s.workVolume,s.volumeUnit,s.status,s.inspectionStatus])
  ]);
  if (!latest || latest.deletedAt || canonical(opened)!==canonical(latest)) throw Error('Phòng hoặc công thức đã thay đổi trên thiết bị khác. Đóng và mở lại phòng trước khi lưu.');
}

/** Move one group's persisted formula bindings without changing values or other groups. */
export function remapRoomCategoryFormulas(settings: Record<string, RoomQuantityFormulaSetting>,
  source: string, target: string, stageIds: string[]): Record<string, RoomQuantityFormulaSetting> {
  if (source===target) return settings;
  if (!source.startsWith('id:') || !target.startsWith('id:')) throw Error('Không xác định duy nhất ID hạng mục.');
  const oldId='main:'+source, newId='main:'+target;
  if (Object.prototype.hasOwnProperty.call(settings,newId)) throw Error('Hạng mục đích đã có công thức lưu. Đối chiếu trước khi đổi.');
  const next={...settings};
  for(const id of [oldId,...stageIds.map(id=>'sub:'+id)]) {
    const saved=settings[id];
    if(!saved) continue;
    if(saved.categoryKey!==source) throw Error('Liên kết công thức cũ chưa khớp ID hạng mục. Cần đối chiếu trước khi đổi.');
    const newSetting={...saved,categoryKey:target};
    if(id===oldId){delete next[oldId];next[newId]=newSetting;}
    else next[id]=newSetting;
  }
  return next;
}

/** Complete category snapshots must not resurrect removed keys on recursive merge.
 * Non-category fields retain their previous recursive merge behavior. */
export function roomCategoryMergePaths(payload: Record<string, unknown>): string[][] {
  const completeMaps=new Set(['categoryVolumes','categoryVolumeUnits','quantityFormulaSettings',
    'categoryHighlightRegions','categoryHighlightTotalVolumes','categoryHighlightTotalShapes',
    'categoryHighlightShapes','categoryHighlightAutoMode']);
  const paths:string[][]=[];
  const visit=(value:unknown,path:string[])=>{
    if(path.length===1 && completeMaps.has(path[0])){paths.push(path);return;}
    if(value!==null && typeof value==='object' && !Array.isArray(value) &&
       (Object.getPrototypeOf(value)===Object.prototype || Object.getPrototypeOf(value)===null)){
      const entries=Object.entries(value);
      if(entries.length){for(const [key,child] of entries)visit(child,[...path,key]);return;}
    }
    paths.push(path);
  };
  for(const [key,value] of Object.entries(payload))visit(value,[key]);
  return paths;
}
