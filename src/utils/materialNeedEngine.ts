import { InventoryItem, MaterialNorm, RoomProgressItem, TeamInfo, WorkVolume } from '../types';
import { areSameUnit, normalizeUnit, resolveEffectiveChildUnit } from './unitUtils';
import { materialChildSelection } from './materialChildSelection';
import { resolveCatalogStage, type ProjectChildCatalogItem } from './projectChildCatalog';
import { buildMaterialAliasMap, getMaterialIdentityKey, normalizeMaterialNameKey, resolveNormMaterialId } from './inventoryUtils';
import { naturalCompare } from './sortUtils';
import {
  isActiveRecord, canonicalNormCategoryIds, buildTeamResolver, resolveTeamId, resolveStageTeamId, isProjectConsumptionOut,
  canonicalWorkCategoryId as canonicalWorkCategoryIdShared,
  getCanonicalRoomCategoryEntries, roomOwnsMainCategory,
  resolveAuthoritativeWorkVolumeRef,
  resolveUniqueMaterialIdentity,
  resolveWorkVolumeRef,
  validateInventoryOutProvenance,
  validateMaterialNormCatalog,
} from './linkageIntegrity';

export interface MaterialNeedWarning {
  code: 'MISSING_NORM' | 'UNIT_MISMATCH' | 'AMBIGUOUS_TEAM' | 'UNALLOCATED_ISSUE' | 'MISSING_LINK' | 'AMBIGUOUS_LINK' | 'AMBIGUOUS_NORM' | 'MIXED_WORK_UNIT';
  message: string;
  roomId?: string;
  floorId?: string;
  teamId?: string;
  workCategoryId?: string;
  /** When present, only this material norm is affected by this warning. */
  normId?: string;
  voucherId?: string;
}

export interface MaterialNeedLine {
  materialKey: string;
  materialId?: string;
  materialName: string;
  category: string;
  unit: string;
  estimatedQty: number;
  estQty: number; // backwards-compatible alias for RoomHighlightModal
  alreadyIssued: number;
  unallocatedIssued: number;
  remainingQty: number;
  stockQty: number;
  deficitQty: number;
  sufficient: boolean;
  sourceNormIds: string[];
  /** Unrounded calculation values. Decisions must use these, not display-rounded fields. */
  rawEstimatedQty: number;
  rawAlreadyIssued: number;
  rawUnallocatedIssued: number;
  rawRemainingQty: number;
  rawStockQty: number;
  rawDeficitQty: number;
  /** Exact norm contributors; UI may show a single factor only when unambiguous. */
  normDetails: Array<{ normId: string; workCategory: string; workCategoryId?: string; factor: number; basisUnit: string }>;
  workCategory?: string;
  unitNormPerM2?: number;
  normBasisUnit?: string;
}

export interface MaterialNeedResult {
  lines: MaterialNeedLine[];
  warnings: MaterialNeedWarning[];
  failClosed: boolean;
}

export interface MaterialNeedScope {
  floorId?: string;
  floorIds?: string[];
  teamId?: string;
  teamIds?: string[];
  roomId?: string;
  roomIds?: string[];
  workCategoryId?: string;
  workCategoryIds?: string[];
}

interface NeedContribution {
  roomId: string;
  floorId: string;
  teamId?: string;
  workCategoryId?: string;
  workCategoryName: string;
  sourceUnit: string;
  parentUnit?: string;
  volume: number;
  normId?: string;
}

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const textKey = (value?: string) => String(value || '').trim().toLocaleLowerCase('vi-VN');
const isActiveLifecycle = <T extends { deletedAt?: number | null }>(item: T): boolean => item.deletedAt === undefined || item.deletedAt === null;
const scopeIds = (single?: string, multiple?: string[]): string[] => Array.from(new Set([...(multiple || []), ...(single ? [single] : [])].map((value) => String(value || '').trim()).filter(Boolean)));
const scopeIncludes = (ids: string[], value?: string): boolean => ids.length === 0 || Boolean(value && ids.includes(value));

type WorkVolumeResolution = { work?: WorkVolume; state: 'resolved' | 'missing' | 'ambiguous' };

const canonicalWorkCategoryId = canonicalWorkCategoryIdShared;

function resolveWorkVolumeStrict(categoryIdOrName: string | undefined, workVolumes: WorkVolume[], floorId?: string, floorName?: string): WorkVolumeResolution {
  const raw = String(categoryIdOrName || '').trim();
  if (!raw) return { state: 'missing' };
  const looksLikeId = workVolumes.some((item) => String(item.id || '').trim() === raw || String(item.workCategoryId || '').trim() === raw);
  const resolution = looksLikeId
    ? resolveAuthoritativeWorkVolumeRef({ workVolumes, workCategoryId: raw, floorId, floorName })
    : resolveWorkVolumeRef({ workVolumes, workCategoryName: raw, floorId, floorName });
  if (resolution.state === 'resolved') return { work: resolution.work, state: 'resolved' };

  // Legacy Room rows can contain floorId but no floorName while older WorkVolume rows
  // scope themselves only by the display floor name. In that specific case, resolve
  // by title only when the ACTIVE catalog has one canonical category identity. This
  // restores deterministic material demand without guessing between duplicate titles.
  if (!looksLikeId && resolution.state === 'floor-mismatch' && !String(floorName || '').trim()) {
    const unscoped = resolveWorkVolumeRef({ workVolumes, workCategoryName: raw });
    if (unscoped.state === 'resolved' && unscoped.work) {
      return { work: unscoped.work, state: 'resolved' };
    }
    if (unscoped.state === 'ambiguous') return { state: 'ambiguous' };
  }

  return { state: resolution.state === 'ambiguous' ? 'ambiguous' : 'missing' };
}

function resolveWorkVolume(categoryIdOrName: string | undefined, workVolumes: WorkVolume[]): WorkVolume | undefined {
  return resolveWorkVolumeStrict(categoryIdOrName, workVolumes).work;
}

function getMaterialRoomCategoryEntries(room: RoomProgressItem, workVolumes: WorkVolume[]) {
  const canonical = getCanonicalRoomCategoryEntries(room, workVolumes);
  // Normal/current records already have full floor context and use the shared canonicalizer.
  if (String(room.floorName || '').trim()) return canonical;

  // Legacy records may keep only floorId while legacy WorkVolume scope is name-only.
  // Recover only identities that resolve uniquely with resolveWorkVolumeStrict(); duplicate
  // same-title categories remain ambiguous/fail-closed. ID-backed entries from the shared
  // canonicalizer always win, so this compatibility path cannot double-count a category.
  const output = new Map(canonical.map((entry) => [entry.workCategoryId, entry] as const));
  const volumes = room.categoryVolumes || {};
  const units = room.categoryVolumeUnits || {};
  const keys = Object.keys(volumes).sort((a, b) => {
    const aIsId = workVolumes.some((work) => a === work.id || a === work.workCategoryId) ? 0 : 1;
    const bIsId = workVolumes.some((work) => b === work.id || b === work.workCategoryId) ? 0 : 1;
    return aIsId - bIsId;
  });

  const addResolved = (rawRef: string, quantity: number, unitHint?: string) => {
    const resolved = resolveWorkVolumeStrict(rawRef, workVolumes, room.floorId, room.floorName);
    if (resolved.state !== 'resolved' || !resolved.work) return;
    const id = canonicalWorkCategoryId(resolved.work);
    if (!id || output.has(id)) return;
    const unit = normalizeUnit(unitHint || resolved.work.unit || room.volumeUnit || '')
      || unitHint || resolved.work.unit || room.volumeUnit || 'm²';
    output.set(id, {
      workCategoryId: id,
      workCategoryName: resolved.work.title,
      unit,
      quantity: Number(quantity) || 0,
      sourceKey: rawRef,
      work: resolved.work,
    });
  };

  keys.forEach((key) => addResolved(key, Number(volumes[key]) || 0, units[key]));
  if (room.workCategoryId || room.workCategory) {
    addResolved(room.workCategoryId || room.workCategory || '', Number(room.workVolume) || 0, room.volumeUnit);
  }
  (room.subItems || []).forEach((item) => {
    const ref = String(item.workCategoryId || item.category || '').trim();
    if (ref) addResolved(ref, 0, item.volumeUnit || room.volumeUnit);
  });

  return Array.from(output.values());
}

function categoryVolumeForRoom(room: RoomProgressItem, categoryIdOrName: string, workVolumes: WorkVolume[]): number {
  const entries = getMaterialRoomCategoryEntries(room, workVolumes);
  const direct = entries.find((entry) => entry.workCategoryId === categoryIdOrName);
  if (direct) return direct.quantity;
  const resolved = resolveWorkVolumeStrict(categoryIdOrName, workVolumes, room.floorId, room.floorName);
  const canonicalId = canonicalWorkCategoryId(resolved.work);
  return entries.find((entry) => entry.workCategoryId === canonicalId)?.quantity || 0;
}

function sourceUnitForRoomCategory(room: RoomProgressItem, categoryIdOrName: string, workVolumes: WorkVolume[]): string {
  const entries = getMaterialRoomCategoryEntries(room, workVolumes);
  const direct = entries.find((entry) => entry.workCategoryId === categoryIdOrName);
  if (direct) return direct.unit;
  const resolved = resolveWorkVolumeStrict(categoryIdOrName, workVolumes, room.floorId, room.floorName);
  const canonicalId = canonicalWorkCategoryId(resolved.work);
  return entries.find((entry) => entry.workCategoryId === canonicalId)?.unit || normalizeUnit(resolved.work?.unit || room.volumeUnit || 'm²') || 'm²';
}

function roomCategories(room: RoomProgressItem, workVolumes: WorkVolume[]): Array<{ id?: string; name: string }> {
  return getMaterialRoomCategoryEntries(room, workVolumes).map((entry) => ({ id: entry.workCategoryId, name: entry.workCategoryName }));
}

/** Resolve stage-to-main links by canonical ID; an invalid explicit ID never
 * binds by title. Unlinked stages belonging to this title block allocation. */
function categoryStages(room: RoomProgressItem, categoryId: string | undefined, categoryName: string, workVolumes: WorkVolume[]) {
  const valid: NonNullable<RoomProgressItem['subItems']> = [];
  const unresolved: NonNullable<RoomProgressItem['subItems']> = [];
  const primary = room.workCategoryId
    ? resolveAuthoritativeWorkVolumeRef({workVolumes,workCategoryId:room.workCategoryId,floorId:room.floorId,floorName:room.floorName})
    : resolveWorkVolumeStrict(room.workCategory,workVolumes,room.floorId,room.floorName);
  for (const stage of room.subItems || []) {
    const ref = stage.workCategoryId || stage.category;
    const resolved = stage.workCategoryId
      ? resolveAuthoritativeWorkVolumeRef({workVolumes,workCategoryId:stage.workCategoryId,floorId:room.floorId,floorName:room.floorName})
      : ref ? resolveWorkVolumeStrict(ref,workVolumes,room.floorId,room.floorName) : primary;
    if (resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === categoryId) valid.push(stage);
    else if (resolved.state !== 'resolved' && (textKey(stage.category) === textKey(categoryName) || (!stage.category && canonicalWorkCategoryId(primary.work) === categoryId))) unresolved.push(stage);
  }
  return {valid,unresolved};
}

function completedMainCategory(room: RoomProgressItem, categoryName: string, stages: NonNullable<RoomProgressItem['subItems']>): boolean {
  if (stages.length > 0) return stages.every(stage=>stage.status==='Đã hoàn thành');
  // Preserve the pre-stage legacy completion convention, never a ratio of stages.
  const name=categoryName.toLocaleLowerCase('vi-VN');
  if (name.includes('khung')||name.includes('xương')) return room.frameStatus==='Đã hoàn thành';
  if (name.includes('tấm')||name.includes('bắn')) return room.boardStatus==='Đã hoàn thành';
  return room.inspectionStatus==='Đạt nghiệm thu';
}

/** Main-only ignores child completion, since explicit [] selects the parent.
 * Existing rooms with children save frameStatus/boardStatus as mirrors of the
 * first two rows (not independent main-category completion). Require the room's
 * explicit overall acceptance; preserve legacy name/status convention only in
 * stage-free rooms. */
function completedExplicitMain(room: RoomProgressItem, categoryName: string): boolean {
  return (room.subItems || []).length > 0
    ? room.inspectionStatus === 'Đạt nghiệm thu'
    : completedMainCategory(room, categoryName, []);
}

function buildContributions(
  rooms: RoomProgressItem[],
  workVolumes: WorkVolume[],
  teams: TeamInfo[],
  scope: MaterialNeedScope,
  warnings: MaterialNeedWarning[],
  materialNorms: MaterialNorm[],
  completedOnly = false,
  materialChildCatalog?: readonly ProjectChildCatalogItem[],
): NeedContribution[] {
  const contributions: NeedContribution[] = [];
  const scopedFloorIds = scopeIds(scope.floorId, scope.floorIds);
  const scopedTeamIds = scopeIds(scope.teamId, scope.teamIds);
  const scopedRoomIds = scopeIds(scope.roomId, scope.roomIds);
  const scopedWorkCategoryIds = scopeIds(scope.workCategoryId, scope.workCategoryIds);
  const hasTeamScope = scopedTeamIds.length > 0;
  const activeTeams = teams.filter(isActiveLifecycle);
  const teamResolver = buildTeamResolver(activeTeams);
  const selectedTeamNameKeys = new Set(
    activeTeams.filter((team) => scopedTeamIds.includes(team.id)).flatMap((team) => [textKey(team.name), textKey(team.leader)]).filter(Boolean)
  );

  rooms.forEach((room) => {
    if (!scopeIncludes(scopedRoomIds, room.id)) return;
    if (!scopeIncludes(scopedFloorIds, room.floorId)) return;
    const cats = roomCategories(room, workVolumes);
    const roomOwnerId = resolveTeamId(room.teamId, room.assignedTeam, teamResolver);
    const allStageIdCounts = new Map<string,number>();
    for(const stage of room.subItems || []) allStageIdCounts.set(stage.id,(allStageIdCounts.get(stage.id)||0)+1);

    cats.forEach((cat) => {
      // Every live material contribution must be provably linked to an ACTIVE WorkVolume.
      // Explicit legacy IDs are authoritative: never fall back by name when an old ID is gone,
      // because a newly-created category may later reuse the same display title. Title matching is
      // allowed only for legacy rows that genuinely have no category ID.
      const resolution = resolveWorkVolumeStrict(cat.id || cat.name, workVolumes, room.floorId, room.floorName);
      const activeWork = resolution.work;
      if (!activeWork) {
        warnings.push({
          code: resolution.state === 'ambiguous' ? 'AMBIGUOUS_LINK' : 'MISSING_LINK',
          roomId: room.id,
          floorId: room.floorId,
          workCategoryId: cat.id,
          message: resolution.state === 'ambiguous'
            ? `Căn ${room.roomName}: liên kết hạng mục ${cat.name} trùng nhiều hạng mục đang hoạt động. Không suy đoán nhu cầu vật tư.`
            : `Căn ${room.roomName}: hạng mục ${cat.name} không còn liên kết hợp lệ với hạng mục thi công đang hoạt động. Không suy đoán nhu cầu vật tư.`,
        });
        return;
      }
      const canonicalCategoryId = canonicalWorkCategoryId(activeWork);
      if (!scopeIncludes(scopedWorkCategoryIds, canonicalCategoryId)) return;
      const categoryRef = canonicalCategoryId || cat.id || cat.name;
      const totalVolume = categoryVolumeForRoom(room, categoryRef, workVolumes);
      if (totalVolume <= 0) return;
      const sourceUnit = sourceUnitForRoomCategory(room, categoryRef, workVolumes);

      const {valid:categorySubs,unresolved:unresolvedSubs}=categoryStages(room,canonicalCategoryId,cat.name,workVolumes);
      // The norm and Room repeating an ID does not prove that it belongs to the
      // current, active project catalog. Undefined is unconfirmed; [] means
      // server-confirmed empty. Physical parent demand is independent of this.
      const subsetCatalogIssue=(ids:readonly string[],stages:typeof categorySubs):string|undefined=>{
        if(materialChildCatalog===undefined)return 'Chưa xác nhận danh mục hạng mục con từ máy chủ';
        const badId=ids.find(id=>{
          const rows=materialChildCatalog.filter(row=>row.id===id);
          return rows.length!==1||rows[0].archived||rows[0].parentId!==canonicalCategoryId||!normalizeUnit(rows[0].unit);
        });
        if(badId)return 'ID danh mục con không còn hợp lệ: '+badId;
        const badStage=stages.find(stage=>resolveCatalogStage(stage,canonicalCategoryId,materialChildCatalog,sourceUnit).state!=='linked');
        return badStage?'ID/ĐVT công đoạn không khớp danh mục: '+badStage.childCatalogId:undefined;
      };
      const base:NeedContribution={roomId:room.id,floorId:room.floorId,workCategoryId:canonicalCategoryId,workCategoryName:cat.name,sourceUnit,parentUnit:activeWork.unit,volume:totalVolume};
      if (!hasTeamScope) {
        // Keep physical demand based on the parent even when allocation is stale.
        if (!completedOnly) contributions.push(base);
        for (const norm of matchingNormsForContribution(base,materialNorms,workVolumes)) {
          const selection=materialChildSelection(norm.workCategoryChildCatalogIdsById,canonicalCategoryId);
          const map=norm.workCategoryChildCatalogIdsById;
          const unknownParent=map&&Object.keys(map).some(id=>!canonicalNormCategoryIds(norm,workVolumes).ids.includes(id));
          if (selection.mode === 'main' && !unknownParent) {
            // Parent-only demand is independent of child IDs, owners and states.
            if (completedOnly && roomOwnsMainCategory(room,canonicalCategoryId,workVolumes) && completedExplicitMain(room,cat.name)) contributions.push({...base,normId:norm.id});
            if (completedOnly && !roomOwnsMainCategory(room,canonicalCategoryId,workVolumes)) {
              warnings.push({code:'AMBIGUOUS_TEAM',roomId:room.id,floorId:room.floorId,workCategoryId:canonicalCategoryId,normId:norm.id,message:`${norm.materialName}: Căn ${room.roomName} chưa xác định được trạng thái riêng của hạng mục chính ${cat.name}. Không suy đoán phần hoàn thành.`});
            }
            continue;
          }
          const stages=selection.mode==='subset'?categorySubs.filter(sub=>!!sub.childCatalogId&&selection.ids.includes(sub.childCatalogId)):categorySubs;
          const catalogIssue=selection.mode==='subset'?subsetCatalogIssue(selection.ids,stages):undefined;
          const invalid=selection.mode==='invalid'||Boolean(unknownParent)||Boolean(catalogIssue)||unresolvedSubs.length>0
            || stages.some(sub=>!sub.id||allStageIdCounts.get(sub.id)!==1)
            ||(selection.mode==='subset'&&(selection.ids.some(id=>!stages.some(sub=>sub.childCatalogId===id))||categorySubs.some(sub=>!sub.childCatalogId)));
          if(invalid){
            warnings.push({code:'AMBIGUOUS_TEAM',roomId:room.id,floorId:room.floorId,workCategoryId:canonicalCategoryId,normId:norm.id,message:`${norm.materialName}: Căn ${room.roomName} có liên kết công đoạn chưa hợp lệ${catalogIssue?' ('+catalogIssue+')':''}. Tổng vật lý giữ theo KL chính; chưa xác định phần hoàn thành/phân bổ.`});
            continue;
          }
          if(completedOnly&&completedMainCategory(room,cat.name,stages))contributions.push({...base,normId:norm.id});
        }
        return;
      }

      const owner = (sub: typeof categorySubs[number]) =>
        resolveStageTeamId(sub,room,teamResolver);
      const selected = (id?:string) => Boolean(id && scopedTeamIds.includes(id) && teamResolver.activeIds.has(id));
      const ambiguousLegacy = (id: string|undefined,name: string|undefined) => !id && Boolean(name && selectedTeamNameKeys.has(textKey(name)) && teamResolver.ambiguousNames.has(textKey(name)));
      const intersectsStages=(stages:typeof categorySubs)=>stages.some(sub=>selected(owner(sub))||ambiguousLegacy(sub.teamId,sub.assignedTeam));
      const anyRoomRelevant=intersectsStages(categorySubs)||intersectsStages(unresolvedSubs)||selected(roomOwnerId)||ambiguousLegacy(room.teamId,room.assignedTeam);
      let evidenceCache:string[]|undefined;
      const parentEvidence=()=>{
        if(evidenceCache)return evidenceCache;
          const groupEntry=getMaterialRoomCategoryEntries(room,workVolumes).find(entry=>entry.workCategoryId===canonicalCategoryId);
          const aliases=new Set([categoryRef,cat.name,activeWork.id,activeWork.workCategoryId,activeWork.title,groupEntry?.sourceKey].filter(Boolean).map(textKey));
          const primary=room.workCategoryId ? canonicalWorkCategoryId(resolveAuthoritativeWorkVolumeRef({workVolumes,workCategoryId:room.workCategoryId,floorId:room.floorId,floorName:room.floorName}).work)===canonicalCategoryId : !!room.workCategory && aliases.has(textKey(room.workCategory));
          const evidence=[activeWork.unit,...Object.entries(room.categoryVolumeUnits||{}).filter(([key])=>aliases.has(textKey(key))).map(([,value])=>value),...(primary?[room.volumeUnit]:[])].map(value=>resolveEffectiveChildUnit(undefined,value)).filter(Boolean);
        return evidenceCache=evidence;
      };
      const matched=matchingNormsForContribution(base,materialNorms,workVolumes);
      // Evaluate ownership for each material, not for the entire parent group:
      // frame and board materials may have different explicit child usage.
      const candidates: Array<MaterialNorm|undefined> = matched.length ? matched.filter(norm=>factorForContribution(base,norm,workVolumes)!==0) : [undefined];
      for(const norm of candidates){
        const selection=materialChildSelection(norm?.workCategoryChildCatalogIdsById,canonicalCategoryId);
        const map=norm?.workCategoryChildCatalogIdsById;
        const unknownParent=map&&Object.keys(map).some(id=>!canonicalNormCategoryIds(norm!,workVolumes).ids.includes(id));
        let stages=categorySubs;
        let invalidSelection=selection.mode==='invalid'||Boolean(unknownParent);
        let catalogIssue:string|undefined;
        if(selection.mode==='subset'){
          stages=categorySubs.filter(sub=>!!sub.childCatalogId&&selection.ids.includes(sub.childCatalogId));
          const present=new Set(stages.map(sub=>sub.childCatalogId));
          // An unlinked legacy stage could belong to the selected child; require
          // stable, authoritative identities instead of guessing from its label.
          catalogIssue=subsetCatalogIssue(selection.ids,stages);
          invalidSelection=invalidSelection||Boolean(catalogIssue)||selection.ids.some(id=>!present.has(id)) || categorySubs.some(sub=>!sub.childCatalogId);
        }
        const label=norm ? `${norm.materialName}: ` : '';
        const warn=(code:MaterialNeedWarning['code'],message:string)=>warnings.push({
          code,roomId:room.id,floorId:room.floorId,teamId:scopedTeamIds.length===1?scopedTeamIds[0]:undefined,
          workCategoryId:canonicalCategoryId,...(norm?{normId:norm.id}:{}),message:`${label}Căn ${room.roomName}: ${message}`,
        });
        if(invalidSelection){
          if(anyRoomRelevant) warn('AMBIGUOUS_TEAM',`Hạng mục ${cat.name} có mục con chưa liên kết ID hoặc lựa chọn không còn hợp lệ${catalogIssue?' ('+catalogIssue+')':''}. Hãy đối chiếu danh mục và căn/phòng; không tự phân bổ vật tư.`);
          continue;
        }
        if (selection.mode === 'main') {
          // A positive parent quantity is represented exactly once. Selecting
          // no children never expands it to all children or guesses their owner.
          if (!roomOwnsMainCategory(room,canonicalCategoryId,workVolumes) || !roomOwnerId || !teamResolver.activeIds.has(roomOwnerId)) {
            if (anyRoomRelevant) warn('AMBIGUOUS_TEAM',`Hạng mục chính ${cat.name} chưa xác định được đội phụ trách riêng. Không tự phân bổ theo hạng mục con.`);
            continue;
          }
          if (!selected(roomOwnerId)) continue;
          const evidence=parentEvidence();
          if(evidence.length===0||evidence.some(unit=>!areSameUnit(unit,sourceUnit))){
            warn('MIXED_WORK_UNIT',`ĐVT hạng mục chính ${cat.name} chưa rõ hoặc không thống nhất. Không suy đoán định mức vật tư theo đội.`);
            continue;
          }
          if (!completedOnly || completedExplicitMain(room,cat.name)) contributions.push({...base,...(norm?{normId:norm.id}:{})});
          continue;
        }
        const owners=stages.length>0?stages.map(owner):[roomOwnerId];
        const intersects=owners.some(selected)||stages.some(sub=>ambiguousLegacy(sub.teamId,sub.assignedTeam))
          ||unresolvedSubs.some(sub=>selected(owner(sub))||ambiguousLegacy(sub.teamId,sub.assignedTeam))
          ||(owners.some(id=>!id||!teamResolver.activeIds.has(id))&&(selected(roomOwnerId)||ambiguousLegacy(room.teamId,room.assignedTeam)));
        if(!intersects) continue;
        const duplicate=stages.some(sub=>!sub.id||allStageIdCounts.get(sub.id)!==1);
        if(owners.length>0&&owners.every(selected)&&!duplicate&&unresolvedSubs.length===0){
          const evidence=parentEvidence();
          if(evidence.length===0||evidence.some(unit=>!areSameUnit(unit,sourceUnit))){
            warn('MIXED_WORK_UNIT',`ĐVT hạng mục chính ${cat.name} chưa rõ hoặc không thống nhất. Không suy đoán định mức vật tư theo đội.`);
            continue;
          }
          if(!completedOnly||completedMainCategory(room,cat.name,stages)) contributions.push({...base,...(norm?{normId:norm.id}:{})});
          continue;
        }
        const matchingSubs=stages.filter(sub=>selected(owner(sub))&&(Number(sub.workVolume)||0)!==0);
        const sourcePhysical=resolveEffectiveChildUnit(undefined,sourceUnit);
        const mixed=matchingSubs.some(sub=>!sourcePhysical||!areSameUnit(resolveEffectiveChildUnit(sub.volumeUnit,sourcePhysical),sourcePhysical));
        warn(mixed?'MIXED_WORK_UNIT':'AMBIGUOUS_TEAM',`Hạng mục ${cat.name} ${duplicate?'có ID công đoạn trùng':unresolvedSubs.length?'có liên kết công đoạn chưa rõ':mixed?'có ĐVT công đoạn không tương thích':'có nhiều đội hoặc công đoạn chưa rõ đội'}; định mức chỉ gán theo KL hạng mục chính. Chưa xác định phân bổ vật tư theo phạm vi đội này, không cộng KL con hay tự chia định mức.`);
      }
    });
  });
  return contributions;
}

export function resolveMaterialAutoIssueOwner(room:RoomProgressItem,norm:MaterialNorm,categoryId:string,workVolumes:WorkVolume[],teams:TeamInfo[],materialChildCatalog?:readonly ProjectChildCatalogItem[]):string|undefined {
  const owners=teams.filter(isActiveLifecycle).filter(team=>buildContributions([room],workVolumes,teams,{teamId:team.id,workCategoryId:categoryId},[],[norm],false,materialChildCatalog).some(c=>c.normId===norm.id&&c.workCategoryId===categoryId&&(factorForContribution(c,norm,workVolumes)??0)>0));
  return owners.length===1?owners[0].id:undefined;
}

function canonicalNormWorkCategoryIds(norm: MaterialNorm, workVolumes: WorkVolume[]): string[] {
  return canonicalNormCategoryIds(norm, workVolumes).ids;
}

function matchingNormsForContribution(c: NeedContribution, norms: MaterialNorm[], workVolumes: WorkVolume[]): MaterialNorm[] {
  return norms.filter((norm) => {
    const scope = canonicalNormCategoryIds(norm, workVolumes);
    // Fail closed even if another reference in the same norm resolves correctly.
    if (scope.unresolved.length > 0) return false;
    const ids = scope.ids;
    if (ids.length > 0) return Boolean(c.workCategoryId && ids.includes(c.workCategoryId));
    const names = norm.workCategories || (norm.workCategory ? [norm.workCategory] : []);
    if (ids.length === 0 && names.length === 0) return true;
    return names.some((name) => {
      const resolved = resolveWorkVolumeStrict(name, workVolumes);
      return resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === c.workCategoryId;
    });
  });
}

function factorForContribution(c: NeedContribution, norm: MaterialNorm, workVolumes: WorkVolume[]): number | null {
  // A category-specific factor is still denominated in the canonical parent
  // physical unit. A legacy room override cannot silently turn m² into m.
  if (c.parentUnit && !areSameUnit(c.parentUnit, c.sourceUnit)) return null;
  const validFactor = (value: unknown): number | null => {
    // Keep legacy numeric strings compatible, but do not interpret missing/blank as zero.
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
  };
  if (c.workCategoryId && norm.workCategoryNormsById && Object.keys(norm.workCategoryNormsById).length > 0) {
    if (norm.workCategoryNormsById[c.workCategoryId] !== undefined) return validFactor(norm.workCategoryNormsById[c.workCategoryId]);
    const legacyEntries = Object.entries(norm.workCategoryNormsById).filter(([ref]) => canonicalWorkCategoryId(resolveWorkVolumeStrict(ref, workVolumes).work) === c.workCategoryId);
    if (legacyEntries.length > 1) return null; // Ambiguous alias: fail closed.
    if (legacyEntries.length === 1) return validFactor(legacyEntries[0][1]);
    // No override for this already matched category: use the compatible default below.
  } else if ((!norm.workCategoryIds || norm.workCategoryIds.length === 0) && !norm.workCategoryId && norm.workCategoryNorms?.[c.workCategoryName] !== undefined) {
    return validFactor(norm.workCategoryNorms[c.workCategoryName]);
  }
  const basis = normalizeUnit(norm.normBasisUnit || 'm²') || 'm²';
  return areSameUnit(basis, c.sourceUnit) ? validFactor(norm.unitNormPerM2) : null;
}

export function computeMaterialNeeds(params: {
  rooms: RoomProgressItem[];
  materialNorms: MaterialNorm[];
  inventory: InventoryItem[];
  workVolumes: WorkVolume[];
  teams?: TeamInfo[];
  /** Server-confirmed, current project member catalog; unconfirmed = undefined. */
  materialChildCatalog?: readonly ProjectChildCatalogItem[];
  scope?: MaterialNeedScope;
  /** Material norm of fully completed main categories only, not weighted progress. */
  completedOnly?: boolean;
}): MaterialNeedResult {
  const { rooms: rawRooms, materialNorms: rawMaterialNorms, inventory: rawInventory, workVolumes: rawWorkVolumes } = params;
  const rooms = rawRooms.filter(isActiveLifecycle);
  const materialNorms = rawMaterialNorms.filter(isActiveLifecycle);
  // Equipment shares the physical warehouse ledger but never participates in material demand,
  // norm allocation or material issue reconciliation. Legacy rows default to material.
  const inventory = rawInventory.filter((item) => isActiveLifecycle(item) && item.itemKind !== 'equipment');
  const workVolumes = rawWorkVolumes.filter(isActiveLifecycle);
  const teams = (params.teams || []).filter(isActiveLifecycle);
  const teamResolver = buildTeamResolver(teams);
  const scope = params.scope || {};
  const warnings: MaterialNeedWarning[] = [];
  const normIntegrity = validateMaterialNormCatalog(materialNorms, workVolumes);
  normIntegrity.forEach((issue) => {
    warnings.push({
      code: issue.code === 'MIXED_WORK_UNIT' ? 'MIXED_WORK_UNIT' : issue.code === 'AMBIGUOUS_NORM' ? 'AMBIGUOUS_NORM' : 'MISSING_LINK',
      workCategoryId: issue.workCategoryIds?.length === 1 ? issue.workCategoryIds[0] : undefined,
      message: issue.message,
    });
  });
  // An orphaned/ambiguous reference must never fall through to a generic unit-based norm.
  // Keep the original IDs untouched so ADMIN can repair the link deliberately.
  const blockedNormIds = new Set(normIntegrity.filter((issue) => issue.code === 'AMBIGUOUS_NORM' || issue.code === 'MIXED_WORK_UNIT' || issue.code === 'ORPHAN_CATEGORY').flatMap((issue) => issue.normIds));

  scopeIds(scope.roomId, scope.roomIds).forEach((roomId) => {
    if (!rooms.some((room) => room.id === roomId)) {
      warnings.push({ code: 'MISSING_LINK', roomId, message: `Căn đã chọn (${roomId}) không còn tồn tại/hoạt động. Không mở rộng phạm vi sang căn khác.` });
    }
  });
  scopeIds(scope.workCategoryId, scope.workCategoryIds).forEach((workCategoryId) => {
    const resolution = resolveWorkVolumeStrict(workCategoryId, workVolumes);
    if (resolution.state !== 'resolved') {
      warnings.push({
        code: resolution.state === 'ambiguous' ? 'AMBIGUOUS_LINK' : 'MISSING_LINK',
        workCategoryId,
        message: resolution.state === 'ambiguous'
          ? `Hạng mục đã chọn (${workCategoryId}) đang liên kết mơ hồ. Không suy đoán phạm vi vật tư.`
          : `Hạng mục đã chọn (${workCategoryId}) không còn tồn tại/hoạt động. Không mở rộng phạm vi vật tư.`,
      });
    }
  });

  rooms.forEach((room) => { if (!scopeIncludes(scopeIds(scope.roomId, scope.roomIds), room.id) || !scopeIncludes(scopeIds(scope.floorId, scope.floorIds), room.floorId)) return; Object.keys(room.categoryVolumes || {}).forEach((raw) => { const authoritativeRefs = [room.workCategoryId, ...(room.subItems || []).map((item) => item.workCategoryId)].filter(Boolean) as string[]; const hasAuthoritativeMatch = authoritativeRefs.some((ref) => { const resolved = resolveWorkVolumeStrict(ref, workVolumes); return resolved.state === 'resolved' && textKey(resolved.work?.title) === textKey(raw); }); if (hasAuthoritativeMatch || workVolumes.some((work) => String(work.id || '').trim() === raw || String(work.workCategoryId || '').trim() === raw)) return; const titleMatches = workVolumes.filter((work) => textKey(work.title) === textKey(raw)); const ids = new Set(titleMatches.map((work) => canonicalWorkCategoryId(work)).filter(Boolean)); if (ids.size > 1 && !warnings.some((warning) => warning.code === 'AMBIGUOUS_LINK' && warning.roomId === room.id && warning.message.includes(raw))) warnings.push({ code: 'AMBIGUOUS_LINK', roomId: room.id, floorId: room.floorId, message: `Căn ${room.roomName}: liên kết hạng mục ${raw} trùng nhiều hạng mục đang hoạt động. Không suy đoán nhu cầu vật tư.` }); }); });
  const contributions = buildContributions(rooms, workVolumes, teams, scope, warnings, materialNorms.filter(norm=>!blockedNormIds.has(norm.id)), params.completedOnly === true,params.materialChildCatalog);
  const aliasMap = buildMaterialAliasMap(materialNorms);
  const canonicalKey = (materialId?: string, materialName?: string, unit?: string) => {
    const resolved = materialId ? (aliasMap.get(String(materialId)) || String(materialId)) : undefined;
    return getMaterialIdentityKey(resolved, materialName, unit);
  };

  const eligibleIssueScopes = new Map<string, NeedContribution[]>();
  const demand = new Map<string, { materialId?: string; materialName: string; category: string; unit: string; qty: number; normIds: Set<string>; normDetails: Map<string, { normId: string; workCategory: string; workCategoryId?: string; factor: number; basisUnit: string }> }>();
  contributions.forEach((c) => {
    const norms = matchingNormsForContribution(c, materialNorms.filter((norm) => !blockedNormIds.has(norm.id) && (!c.normId || c.normId===norm.id)), workVolumes);
    let usable = 0;
    norms.forEach((norm) => {
      const factor = factorForContribution(c, norm, workVolumes);
      if (factor === null) return;
      usable++;
      if (factor === 0) return; // Valid explicit zero, not a missing/incompatible norm.
      const materialId = resolveNormMaterialId(norm);
      const key = canonicalKey(materialId, norm.materialName, norm.unit);
      const existing = demand.get(key) || { materialId, materialName: norm.materialName, category: norm.category || 'Vật tư', unit: normalizeUnit(norm.unit) || norm.unit, qty: 0, normIds: new Set<string>(), normDetails: new Map<string, { normId: string; workCategory: string; workCategoryId?: string; factor: number; basisUnit: string }>() };
      existing.qty += c.volume * factor;
      const eligible=eligibleIssueScopes.get(key)||[];
      eligible.push({...c,normId:norm.id});
      eligibleIssueScopes.set(key,eligible);
      existing.normIds.add(norm.id);
      existing.normDetails.set(`${norm.id}|${c.workCategoryId || c.workCategoryName}`, { normId: norm.id, workCategory: c.workCategoryName, workCategoryId: c.workCategoryId, factor, basisUnit: c.sourceUnit });
      demand.set(key, existing);
    });
    if (usable === 0) {
      const hasMatchedNorm = norms.length > 0;
      warnings.push({
        code: hasMatchedNorm ? 'UNIT_MISMATCH' : 'MISSING_NORM',
        roomId: c.roomId,
        floorId: c.floorId,
        teamId: c.teamId,
        workCategoryId: c.workCategoryId,
        ...(c.normId?{normId:c.normId}:{}),
        message: hasMatchedNorm
          ? `Hạng mục ${c.workCategoryName} (${c.sourceUnit}) không có hệ số định mức tương thích. Không suy đoán vật tư.`
          : `Hạng mục ${c.workCategoryName} chưa có định mức vật tư. Không suy đoán vật tư.`,
      });
    }
  });

  const stock = new Map<string, number>();
  inventory.forEach((tx) => {
    let key = canonicalKey(tx.materialId, tx.materialName, tx.unit);
    if (!tx.materialId) {
      const material = resolveUniqueMaterialIdentity({ materialName: tx.materialName, unit: tx.unit, materialNorms });
      if (material.state === 'resolved') key = canonicalKey(material.materialId, tx.materialName, tx.unit);
    }
    stock.set(key, (stock.get(key) || 0) + (tx.type === 'in' ? 1 : -1) * (Number(tx.quantity) || 0));
  });

  const issued = new Map<string, number>();
  const unallocated = new Map<string, number>();
  const scopedFloorIds = scopeIds(scope.floorId, scope.floorIds);
  const scopedTeamIds = scopeIds(scope.teamId, scope.teamIds);
  const scopedRoomIds = scopeIds(scope.roomId, scope.roomIds);
  const scopedWorkCategoryIds = scopeIds(scope.workCategoryId, scope.workCategoryIds);
  const hasTeamScope = scopedTeamIds.length > 0;
  const hasWorkCategoryScope = scopedWorkCategoryIds.length > 0;

  const resolveTxWorkCategoryScope = (tx: InventoryItem): 'inside' | 'outside' | 'ambiguous' => {
    if (!hasWorkCategoryScope) return 'inside';

    const explicitRef = String(tx.sourceWorkCategoryId || '').trim();
    if (explicitRef) {
      const work = resolveWorkVolume(explicitRef, workVolumes);
      const canonicalId = work?.workCategoryId || work?.id || explicitRef;
      return scopedWorkCategoryIds.includes(canonicalId) ? 'inside' : 'outside';
    }

    const sourceNormId = String(tx.sourceNormId || '').trim();
    if (sourceNormId) {
      const sourceNorm = materialNorms.find((norm) => norm.id === sourceNormId);
      if (sourceNorm) {
        const ids = Array.from(new Set(
          [...(sourceNorm.workCategoryIds || []), ...(sourceNorm.workCategoryId ? [sourceNorm.workCategoryId] : [])]
            .map((id) => {
              const work = resolveWorkVolumeStrict(id, workVolumes).work;
              return canonicalWorkCategoryId(work);
            })
            .filter(Boolean),
        ));
        if (ids.length > 0) {
          const matched = ids.filter((id) => scopedWorkCategoryIds.includes(id));
          if (matched.length === ids.length) return 'inside';
          if (matched.length === 0) return 'outside';
          return 'ambiguous';
        }
      }
    }

    if (tx.sourceRoomId) {
      const room = rooms.find((item) => item.id === tx.sourceRoomId);
      if (room) {
        const ids = Array.from(new Set(roomCategories(room, workVolumes)
          .map((cat) => {
            const work = cat.id ? resolveWorkVolume(cat.id, workVolumes) : resolveWorkVolume(cat.name, workVolumes);
            return work?.workCategoryId || work?.id;
          })
          .filter(Boolean) as string[]));
        if (ids.length > 0) {
          const matched = ids.filter((id) => scopedWorkCategoryIds.includes(id));
          if (matched.length === ids.length) return 'inside';
          if (matched.length === 0) return 'outside';
        }
      }
    }

    return 'ambiguous';
  };

  inventory.forEach((tx) => {
    if (!isProjectConsumptionOut(tx)) return;
    // A voucher with a known active room outside the requested room filter
    // cannot affect this scope, even when its other provenance is inconsistent.
    if (scopedRoomIds.length > 0 && tx.sourceRoomId && !scopedRoomIds.includes(tx.sourceRoomId)
      && rooms.some(room => room.id === tx.sourceRoomId && isActiveRecord(room))) return;
    // A proven active source room determines the physical floor, even if the
    // voucher claims a contradictory floor. Preserve project/actual-floor
    // warnings, and keep global stock accounting unchanged.
    const knownRoom = tx.sourceRoomId ? rooms.find(room => room.id === tx.sourceRoomId && isActiveRecord(room)) : undefined;
    if (scopedFloorIds.length && knownRoom?.floorId && !scopedFloorIds.includes(knownRoom.floorId)) return;

    let key = canonicalKey(tx.materialId, tx.materialName, tx.unit);
    if (!tx.materialId) {
      const material = resolveUniqueMaterialIdentity({ materialName: tx.materialName, unit: tx.unit, materialNorms });
      if (material.state === 'resolved') key = canonicalKey(material.materialId, tx.materialName, tx.unit);
    }
    const hasExplicitChildScope=materialNorms.some(n=>canonicalKey(resolveNormMaterialId(n),n.materialName,n.unit)===key
      && n.workCategoryChildCatalogIdsById && Object.keys(n.workCategoryChildCatalogIdsById).length>0
      && (!tx.sourceNormId||tx.sourceNormId===n.id));
    if (!demand.has(key) && !(hasTeamScope && hasExplicitChildScope && tx.sourceRoomId && tx.sourceTeamId && scopedTeamIds.includes(tx.sourceTeamId)
      && scopeIncludes(scopedRoomIds,tx.sourceRoomId) && scopeIncludes(scopedFloorIds,tx.sourceFloorId||rooms.find(r=>r.id===tx.sourceRoomId)?.floorId))) return;
    const qty = Number(tx.quantity) || 0;

    const provenance = validateInventoryOutProvenance({ tx, rooms, workVolumes, materialNorms, teams });
    const provenanceNorm = provenance.normId ? materialNorms.find(n=>n.id===provenance.normId) : undefined;
    const mainOnly = !!provenanceNorm && !!provenance.workCategoryId && materialChildSelection(provenanceNorm.workCategoryChildCatalogIdsById, provenance.workCategoryId).mode === 'main';
    if (provenance.state === 'resolved' && !mainOnly && !provenance.teamId && tx.sourceTeamId !== '' && provenance.room) {
      const ids = new Set<string>(); let unclear = false;
      const collect = (idValue?:string,nameValue?:string) => {
        if (!idValue && !nameValue) return;
        const id=resolveTeamId(idValue,nameValue,teamResolver);
        if(id && teamResolver.activeIds.has(id)) ids.add(id); else unclear=true;
      };
      collect(provenance.room.teamId,provenance.room.assignedTeam);
      (provenance.room.subItems||[]).forEach(item=>collect(item.teamId,item.assignedTeam));
      if(!unclear&&ids.size===1) provenance.teamId=Array.from(ids)[0];
    }
    const categoryAmbiguousButMaterialAllocatable =
      (provenance.state === 'ambiguous' && provenance.ambiguityAt === 'workCategory')
      || (provenance.state === 'resolved' && !provenance.workCategoryId);
    if (provenance.state === 'resolved') {
      if (scopedFloorIds.length && provenance.floorId && !scopedFloorIds.includes(provenance.floorId)) return;
      if (hasWorkCategoryScope && provenance.workCategoryId && !scopedWorkCategoryIds.includes(provenance.workCategoryId)) return;
      if (hasTeamScope && provenance.teamId && !scopedTeamIds.includes(provenance.teamId)) return;
    }
    if (provenance.state !== 'resolved' && !categoryAmbiguousButMaterialAllocatable) {
      unallocated.set(key, (unallocated.get(key) || 0) + qty);
      warnings.push({
        code: 'UNALLOCATED_ISSUE', voucherId: tx.id,
        roomId: tx.sourceRoomId,
        floorId: tx.sourceFloorId,
        teamId: tx.sourceTeamId,
        workCategoryId: tx.sourceWorkCategoryId,
        message: `Phiếu ${tx.id} có provenance OUT ${provenance.state}: ${provenance.reason || 'không chứng minh được liên kết nguồn'}. Không trừ vào nhu cầu.`,
      });
      return;
    }
    if (categoryAmbiguousButMaterialAllocatable) {
      // The material/room/floor provenance is still usable for a material-total view,
      // but the category allocation is not. Keep the amount visible as unallocated so
      // category/team scoped views remain fail-closed while project/floor/room material
      // totals can still subtract the physical OUT exactly once.
      unallocated.set(key, (unallocated.get(key) || 0) + qty);
      warnings.push({
        code: 'UNALLOCATED_ISSUE', voucherId: tx.id,
        roomId: tx.sourceRoomId,
        floorId: provenance.floorId || tx.sourceFloorId,
        teamId: tx.sourceTeamId,
        message: `Phiếu ${tx.id} chưa có/suy ra duy nhất hạng mục nguồn. Chỉ tính vào tổng vật tư khi phạm vi không lọc theo hạng mục/đội.`,
      });
      if (hasWorkCategoryScope || hasTeamScope) return;
    }
    const sourceRoom = provenance.room;

    if (scopedRoomIds.length > 0) {
      if (tx.sourceRoomId && !scopedRoomIds.includes(tx.sourceRoomId)) return;
      if (!tx.sourceRoomId) {
        unallocated.set(key, (unallocated.get(key) || 0) + qty);
        warnings.push({ code: 'UNALLOCATED_ISSUE', voucherId: tx.id, floorId: tx.sourceFloorId, message: `Phiếu ${tx.id} chưa có sourceRoomId để chứng minh thuộc căn đã chọn. Không trừ vào nhu cầu căn.` });
        return;
      }
    }

    if (scopedFloorIds.length > 0) {
      const resolvedFloorId = String(provenance.floorId || '').trim();
      if (resolvedFloorId && !scopedFloorIds.includes(resolvedFloorId)) return;
      if (!resolvedFloorId) {
        unallocated.set(key, (unallocated.get(key) || 0) + qty);
        warnings.push({ code: 'UNALLOCATED_ISSUE', voucherId: tx.id, roomId: tx.sourceRoomId, message: `Phiếu ${tx.id} chưa có sourceFloorId/sourceRoomId đủ rõ để chứng minh thuộc tầng đã chọn. Không trừ vào nhu cầu tầng.` });
        return;
      }
    }

    const workCategoryScopeState = hasWorkCategoryScope
      ? (provenance.workCategoryId ? (scopedWorkCategoryIds.includes(provenance.workCategoryId) ? 'inside' : 'outside') : 'ambiguous')
      : 'inside';
    if (workCategoryScopeState === 'outside') return;
    if (workCategoryScopeState === 'ambiguous') {
      unallocated.set(key, (unallocated.get(key) || 0) + qty);
      warnings.push({
        code: 'UNALLOCATED_ISSUE', voucherId: tx.id,
        roomId: tx.sourceRoomId,
        floorId: tx.sourceFloorId,
        workCategoryId: scopedWorkCategoryIds.length === 1 ? scopedWorkCategoryIds[0] : undefined,
        message: `Phiếu ${tx.id} chưa có sourceWorkCategoryId/sourceNormId đủ rõ để chứng minh thuộc hạng mục thi công đã chọn. Không trừ vào nhu cầu hạng mục.`,
      });
      return;
    }

    if (hasTeamScope) {
      if (provenance.teamId && scopedTeamIds.includes(provenance.teamId)) {
        const blocked = warnings.some(w => (w.code === 'AMBIGUOUS_TEAM' || w.code === 'MIXED_WORK_UNIT') && w.roomId
          && (!w.normId || demand.get(key)?.normIds.has(w.normId) || materialNorms.some(n=>n.id===w.normId && canonicalKey(resolveNormMaterialId(n),n.materialName,n.unit)===key))
          && (!tx.sourceRoomId || w.roomId === tx.sourceRoomId)
          && (!provenance.workCategoryId || !w.workCategoryId || w.workCategoryId === provenance.workCategoryId));
        const scopedNorm=provenance.normId?materialNorms.find(n=>n.id===provenance.normId):undefined;
        const uniqueOwner=sourceRoom&&scopedNorm&&provenance.workCategoryId&&hasExplicitChildScope?resolveMaterialAutoIssueOwner(sourceRoom,scopedNorm,provenance.workCategoryId,workVolumes,teams,params.materialChildCatalog):undefined;
        const wrongRoomScope=hasExplicitChildScope && !!tx.sourceRoomId && ((uniqueOwner&&uniqueOwner!==provenance.teamId)||!(eligibleIssueScopes.get(key)||[]).some(c=>
          c.roomId===tx.sourceRoomId && (!provenance.workCategoryId||c.workCategoryId===provenance.workCategoryId)
          && (!provenance.normId||c.normId===provenance.normId)));
        // Current allocation is not proof of historical OUT; retain the voucher
        // in the physical ledger, but never offset another room's planned need.
        if (blocked || wrongRoomScope) {
          unallocated.set(key,(unallocated.get(key)||0)+qty);
          warnings.push({code:'UNALLOCATED_ISSUE',voucherId:tx.id,roomId:tx.sourceRoomId,floorId:provenance.floorId,teamId:provenance.teamId,workCategoryId:provenance.workCategoryId,message:`Phiếu ${tx.id} thuộc phạm vi chưa xác định phân bổ vật tư. Không trừ vào nhu cầu của hạng mục khác.`});
        } else issued.set(key, (issued.get(key) || 0) + qty);
      }
      else if (provenance.teamId) return;
      else {
        unallocated.set(key, (unallocated.get(key) || 0) + qty);
        warnings.push({ code: 'UNALLOCATED_ISSUE', voucherId: tx.id, roomId: tx.sourceRoomId, floorId: provenance.floorId, teamId: scopedTeamIds.length === 1 ? scopedTeamIds[0] : undefined, message: `Phiếu ${tx.id} không suy ra duy nhất đội nguồn. Không trừ vào nhu cầu đội.` });
      }
      return;
    }

    // No team filter: every OUT transaction that is proven inside the selected
    // floor/room/work-category scope belongs to that material need. This also
    // fixes whole-project summaries, which must subtract project-wide issued qty.
    issued.set(key, (issued.get(key) || 0) + qty);
  });

  const lines = Array.from(demand.entries()).map(([materialKey, item]) => {
    const rawEstimatedQty = Number(item.qty) || 0;
    const rawAlreadyIssued = Number(issued.get(materialKey) || 0);
    const rawUnallocatedIssued = Number(unallocated.get(materialKey) || 0);
    const rawRemainingQty = Math.max(0, rawEstimatedQty - rawAlreadyIssued);
    const rawStockQty = Number(stock.get(materialKey) || 0);
    const rawDeficitQty = Math.max(0, rawRemainingQty - rawStockQty);
    const estimatedQty = round2(rawEstimatedQty);
    const alreadyIssued = round2(rawAlreadyIssued);
    const unallocatedIssued = round2(rawUnallocatedIssued);
    const remainingQty = round2(rawRemainingQty);
    const stockQty = round2(rawStockQty);
    const deficitQty = round2(rawDeficitQty);
    return {
      materialKey,
      materialId: item.materialId,
      materialName: item.materialName,
      category: item.category,
      unit: item.unit,
      estimatedQty,
      estQty: estimatedQty,
      alreadyIssued,
      unallocatedIssued,
      remainingQty,
      stockQty,
      deficitQty,
      sufficient: rawStockQty + 1e-9 >= rawRemainingQty,
      rawEstimatedQty,
      rawAlreadyIssued,
      rawUnallocatedIssued,
      rawRemainingQty,
      rawStockQty,
      rawDeficitQty,
      sourceNormIds: Array.from(item.normIds),
      normDetails: Array.from(item.normDetails.values()),
      ...(item.normDetails.size === 1 ? (() => {
        const only = Array.from(item.normDetails.values())[0];
        return { workCategory: only.workCategory, unitNormPerM2: only.factor, normBasisUnit: only.basisUnit };
      })() : {}),
    } satisfies MaterialNeedLine;
  }).sort((a, b) => naturalCompare(a.category, b.category) || naturalCompare(a.materialName, b.materialName) || naturalCompare(a.materialKey, b.materialKey));

  return { lines, warnings, failClosed: warnings.length > 0 };
}
