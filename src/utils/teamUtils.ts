import { TeamInfo, RoomProgressItem, DefectItem, CrewRecord, FloorPlan, TeamRoomDetail, RoomSubItem, WorkVolume } from '../types';
import { normalizeUnit, isInheritedChildUnit, resolveEffectiveChildUnit, unitKey } from './unitUtils';
import { getCrewShiftCounts } from './crewUtils';
import { makeTeamRateStageRef, type TeamRateItem } from './projectTeamRates';
import { calculateWeightedRoomProgress } from './projectChildProgressWeights';
import type { ProjectProgressWeightContext } from './workVolumeComputation';
import { confirmedProgressPercent } from './progressPercent';
import { isActiveRecord, canonicalWorkCategoryId, getCanonicalRoomCategoryEntries, resolveAuthoritativeWorkVolumeRef, resolveWorkVolumeRef, buildTeamResolver, resolveTeamId, resolveStageTeamId } from './linkageIntegrity';

/**
 * Unified helper to get effective weight or volume of a subitem across the whole system.
 * Priority: workVolume (>0) -> progressWeight (>0) -> 1
 */
export function getSubItemEffectiveWeight(s: Partial<RoomSubItem> | any): number {
  if (!s) return 1;
  if (typeof s.workVolume === 'number' && !isNaN(s.workVolume) && s.workVolume > 0) {
    return s.workVolume;
  }
  if (typeof s.progressWeight === 'number' && !isNaN(s.progressWeight) && s.progressWeight > 0) {
    return s.progressWeight;
  }
  return 1;
}

/**
 * Pick one progress-weight system for a whole sibling group. Never mix m²/m with
 * percentage weights in the same calculation.
 */
export function getSubItemGroupWeightMode(items: Array<Partial<RoomSubItem> | any>, parentUnit?: string): 'workVolume' | 'progressWeight' | 'equal' {
  const list = (items || []).filter(Boolean);
  if (list.length === 0) return 'equal';
  const units = new Set(list.map(s => unitKey(resolveEffectiveChildUnit(s.volumeUnit, parentUnit))));
  if (units.size === 1 && !units.has('') && list.every((s) => typeof s.workVolume === 'number' && Number.isFinite(s.workVolume) && s.workVolume > 0)) return 'workVolume';
  if (list.every((s) => typeof s.progressWeight === 'number' && Number.isFinite(s.progressWeight) && s.progressWeight > 0)) return 'progressWeight';
  return 'equal';
}

export function getSubItemGroupWeight(items: Array<Partial<RoomSubItem> | any>, item: Partial<RoomSubItem> | any, parentUnit?: string): number {
  const mode = getSubItemGroupWeightMode(items, parentUnit);
  if (mode === 'workVolume') return Number(item?.workVolume || 0);
  if (mode === 'progressWeight') return Number(item?.progressWeight || 0);
  return 1;
}

/**
 * Unified matching for team identity.
 * Prioritizes assignedTeamId === team.id, with fallback to exact team name/leader matching.
 * Strictly avoids partial substring matching (e.g., 'Đội A' will NOT match 'Đội A1').
 */
export function getRoomCategoryUnit(room: RoomProgressItem, categoryName: string): string {
  const explicit = room.categoryVolumeUnits?.[categoryName];
  if (explicit) return normalizeUnit(explicit) || explicit;
  const categorySubs = room.subItems?.filter((s) => (s.category || room.workCategory) === categoryName) || [];
  const units = Array.from(new Set(categorySubs.map((s) => normalizeUnit(s.volumeUnit || '')).filter(Boolean)));
  if (units.length === 1) return units[0];
  return normalizeUnit(room.volumeUnit || 'm²') || 'm²';
}

export function isTeamMatch(assignedName?: string, team?: TeamInfo | null, assignedTeamId?: string): boolean {
  if (!team) return false;
  if (assignedTeamId) return Boolean(team.id && assignedTeamId === team.id);
  if (!assignedName) return false;
  const a = assignedName.trim().toLowerCase();
  const b = team.name.trim().toLowerCase();
  const leader = team.leader ? team.leader.trim().toLowerCase() : '';
  
  if (a === b) return true;
  if (leader && a === leader) return true;
  return false;
}

/** Canonical category allocation for one team in one room. */
interface TeamCategoryAssignment {
  workCategoryId?: string;
  name: string;
  unit: string;
  totalVolume: number;
  allSubItems: RoomSubItem[];
  teamSubItems: RoomSubItem[];
  isMain: boolean;
}

function getRoomTeamCategoryInputs(
  room: RoomProgressItem,
  workVolumes: WorkVolume[],
  resolvedFloorName?: string,
) {
  // Legacy Room records often keep only floorId while FloorPlan owns the display name.
  // Name-only legacy work-category references still need the resolved floor name so a
  // valid `Tầng 1` link is not misclassified as floor-mismatch and silently dropped
  // from team statistics/export. Durable IDs remain authoritative as before.
  const floorName = room.floorName || resolvedFloorName || '';
  const roomForResolution = room.floorName || !floorName ? room : { ...room, floorName };

  const belongsToCategory = (sub: RoomSubItem, categoryId: string | undefined, categoryName: string): boolean => {
    if (workVolumes.length > 0) {
      if (sub.workCategoryId) {
        const resolved = resolveAuthoritativeWorkVolumeRef({ workVolumes, workCategoryId: sub.workCategoryId, floorId: room.floorId, floorName });
        return resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === categoryId;
      }
      if (!sub.category && room.workCategoryId) {
        const primary = resolveAuthoritativeWorkVolumeRef({ workVolumes, workCategoryId: room.workCategoryId, floorId: room.floorId, floorName });
        return primary.state === 'resolved' && canonicalWorkCategoryId(primary.work) === categoryId;
      }
      const legacyName = sub.category || (!sub.category && !room.workCategoryId ? room.workCategory : undefined);
      if (!legacyName) return false;
      const resolved = resolveWorkVolumeRef({ workVolumes, workCategoryName: legacyName, floorId: room.floorId, floorName });
      return resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === categoryId;
    }
    return (sub.category || room.workCategory) === categoryName;
  };

  const baseCategories: Array<{ id?: string; name: string; unit: string; quantity: number }> = workVolumes.length > 0
    ? getCanonicalRoomCategoryEntries(roomForResolution, workVolumes).map((entry) => ({
        id: entry.workCategoryId,
        name: entry.workCategoryName,
        unit: normalizeUnit(entry.unit) || entry.unit,
        quantity: Number(entry.quantity) || 0,
      }))
    : (() => {
        const names = new Set<string>();
        Object.keys(room.categoryVolumes || {}).forEach((name) => names.add(name));
        if (room.workCategory) names.add(room.workCategory);
        return Array.from(names).map((name) => ({
          id: room.workCategory === name ? room.workCategoryId : undefined,
          name,
          unit: getRoomCategoryUnit(room, name),
          quantity: Number(room.categoryVolumes?.[name] ?? (room.workCategory === name ? room.workVolume : 0)) || 0,
        }));
      })();

  return baseCategories.map(category=>({
    category,
    allSubItems: (room.subItems || []).filter(sub=>belongsToCategory(sub, category.id, category.name)),
  }));
}

/** Project rate catalog is independent of team assignments and active floor filters. */
export function getProjectTeamRateItems(rooms: RoomProgressItem[], workVolumes: WorkVolume[], floorPlans: FloorPlan[]): TeamRateItem[] {
  const floorNames = new Map(floorPlans.filter(isActiveRecord).map(floor=>[floor.id,floor.floorName]));
  return rooms.filter(isActiveRecord).flatMap(room=>
    getRoomTeamCategoryInputs(room, workVolumes, floorNames.get(room.floorId)).flatMap(({category,allSubItems})=>
      allSubItems.map(sub=>({
        workCategoryId:category.id, workCategoryName:category.name, name:sub.name,
        unit:resolveEffectiveChildUnit(sub.volumeUnit,resolveEffectiveChildUnit(category.unit,room.volumeUnit)),
        stageRef:makeTeamRateStageRef(room.id,sub.id),
      }))));
}

function getTeamCategoryAssignments(
  room: RoomProgressItem,
  team: TeamInfo,
  workVolumes: WorkVolume[] = [],
  resolvedFloorName?: string,
  resolver = buildTeamResolver([team]),
): TeamCategoryAssignment[] {
  const isMain = resolveTeamId(room.teamId, room.assignedTeam, resolver) === team.id;
  return getRoomTeamCategoryInputs(room, workVolumes, resolvedFloorName).flatMap(({category,allSubItems})=>{
    const teamSubItems = allSubItems.filter((sub) =>
      resolveStageTeamId(sub, room, resolver) === team.id,
    );
    if (allSubItems.length > 0) {
      if (teamSubItems.length === 0) return [];
    } else if (!isMain) {
      return [];
    }
    return [{
      workCategoryId: category.id,
      name: category.name,
      unit: category.unit,
      totalVolume: Math.max(0, category.quantity),
      allSubItems,
      teamSubItems,
      isMain,
    }];
  });
}

/**
 * Display helper. Canonical stats use getTeamCategoryAssignments so equal names with
 * different IDs/units cannot be merged accidentally.
 */
export function getTeamCategoriesForRoom(
  room: RoomProgressItem,
  team: TeamInfo,
  workVolumes: WorkVolume[] = [],
  resolvedFloorName?: string,
): Set<string> {
  return new Set(getTeamCategoryAssignments(room, team, workVolumes, resolvedFloorName).map((item) => item.name));
}

export interface TeamCategoryBreakdown {
  categoryName: string;
  workCategoryId?: string;
  unit: string;
  assignedVol: number;
  /** Construction-complete volume regardless of inspection result. */
  constructedVol: number;
  /** Backwards-compatible inspected/accepted completion volume. */
  completedVol: number;
  completedFrameVol: number;
  completedBoardVol: number;
  inspectedVol: number;
}

export interface FloorGroupDetail {
  floorKey: string;
  floorId?: string;
  floorName: string;
  rooms: RoomProgressItem[];
  totalVol: number;
  doneConstructedVol: number;
  doneFrameVol: number;
  doneBoardVol: number;
  doneInspectedVol: number;
  doneRooms: number;
  categoryVolumes: Record<string, number>;
  categoryDetails: Record<
    string,
    {
      categoryName?: string;
      workCategoryId?: string;
      unit: string;
      totalVol: number;
      doneConstructedVol: number;
      doneFrameVol: number;
      doneBoardVol: number;
      doneInspectedVol: number;
    }
  >;
}

/** Read-only per-stage quantities; never used in parent allocation or aggregate totals. */
export interface TeamSubItemDetail {
  roomId: string;
  roomName: string;
  floorId: string;
  floorName: string;
  teamId: string;
  teamName: string;
  workCategoryId?: string;
  workCategoryName: string;
  parentUnit: string;
  legacyPaymentParentUnit?: string;
  legacyPaymentUnit?: string;
  subItemId: string;
  name: string;
  quantity: number | null;
  unit: string;
  status: RoomSubItem['status'];
  inspectionStatus: NonNullable<RoomSubItem['inspectionStatus']>;
  targetDate: string;
}

export interface TeamStatistics {
  team: TeamInfo;
  teamRooms: RoomProgressItem[];
  teamDefects: DefectItem[];
  teamLogs: CrewRecord[];
  integrityWarnings: string[];
  /** Only populated in the opt-in, read-only construction-progress projection. */
  progressWarnings?: string[];
  totalTeamVol: number;
  volumeByUnit: Record<string, number>;
  completedVolumeByUnit: Record<string, number>;
  completedFrameVol: number;
  completedBoardVol: number;
  inspectedVol: number;
  totalMandays: number;
  daysWorked: number;
  avgWorkers: number;
  maxWorkers: number;
  minWorkers: number;
  totalDefectsCount: number;
  openDefectsCount: number;
  resolvedDefectsCount: number;
  closedDefectsCount: number;
  completedRoomsCount: number;
  totalAssignedRoomsCount: number;
  categoryBreakdown: TeamCategoryBreakdown[];
  floorGroupMap: Record<string, FloorGroupDetail>;
  teamRoomDetails: TeamRoomDetail[];
  teamSubItemDetails?: TeamSubItemDetail[];
}

// A duplicated/missing stage identity cannot form a defensible progress or payment allocation.
function invalidStageIds(room: RoomProgressItem): Set<string> {
  const counts = new Map<string, number>();
  for (const stage of room.subItems || []) {
    const id = String(stage.id || '');
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return new Set([...counts].filter(([id, count]) => !id.trim() || count > 1).map(([id]) => id));
}
export function teamCategoryKey(category: {workCategoryId?:string; categoryName:string; unit:string}): string {
  return JSON.stringify([category.workCategoryId ? ['id',category.workCategoryId] : ['name',category.categoryName.trim().toLocaleLowerCase('vi-VN')], unitKey(category.unit)]);
}

export function isTeamWorkCompletedInRoom(
  room: RoomProgressItem,
  team: TeamInfo,
  workVolumes: WorkVolume[] = [],
  resolvedFloorName?: string,
  resolver = buildTeamResolver([team]),
): boolean {
  const assignments = getTeamCategoryAssignments(room, team, workVolumes, resolvedFloorName, resolver);
  if (assignments.length === 0) return false;
  const invalid = invalidStageIds(room);
  return assignments.every((assignment) => {
    if (assignment.allSubItems.some(sub => invalid.has(String(sub.id || '')))) return false;
    if (assignment.allSubItems.length > 0) {
      return assignment.teamSubItems.length > 0 && assignment.teamSubItems.every(
        (sub) => sub.status === 'Đã hoàn thành' && sub.inspectionStatus === 'Đạt nghiệm thu',
      );
    }
    return assignment.isMain && room.inspectionStatus === 'Đạt nghiệm thu';
  });
}

/** Single source for Crew UI, Excel and deterministic AI team statistics. */
export function calculateTeamStatistics(params: {
  teams: TeamInfo[];
  roomProgressList: RoomProgressItem[];
  defects: DefectItem[];
  crewRecords: CrewRecord[];
  floorPlans?: FloorPlan[];
  workVolumes?: WorkVolume[];
  constructionProgressWeights?: ProjectProgressWeightContext;
}): Record<string, TeamStatistics> {
  const { teams, roomProgressList = [], defects = [], crewRecords = [], floorPlans = [], workVolumes = [] } = params;
  const statsMap: Record<string, TeamStatistics> = {};
  const floorNameById = new Map(
    floorPlans
      .filter((floor) => floor.deletedAt === undefined || floor.deletedAt === null)
      .map((floor) => [floor.id, floor.floorName] as const),
  );
  const resolvedRoomFloorName = (room: RoomProgressItem): string =>
    room.floorName || floorNameById.get(room.floorId) || '';

  const resolver = buildTeamResolver(teams);
  teams.forEach((team) => {
    const activeRooms = roomProgressList.filter((room) => room.deletedAt === undefined || room.deletedAt === null);
    const assignmentsByRoom = new Map<string, TeamCategoryAssignment[]>();
    activeRooms.forEach((room) => {
      const assignments = getTeamCategoryAssignments(room, team, workVolumes, resolvedRoomFloorName(room), resolver);
      if (assignments.length > 0) assignmentsByRoom.set(room.id, assignments);
    });
    const teamRooms = activeRooms.filter((room) => assignmentsByRoom.has(room.id));
    const teamDefects = defects.filter((defect) => isActiveRecord(defect) && !defect.archivedAt && resolveTeamId(defect.teamId, defect.assignedTo, resolver) === team.id);
    const teamLogs = crewRecords.filter((log) => isActiveRecord(log) && resolveTeamId(log.teamId, log.teamName, resolver) === team.id);

    let totalTeamVol = 0;
    let completedFrameVol = 0;
    let completedBoardVol = 0;
    let inspectedVol = 0;
    const volumeByUnit: Record<string, number> = {};
    const completedVolumeByUnit: Record<string, number> = {};
    const floorGroupMap: Record<string, FloorGroupDetail> = {};
    const teamRoomDetails: TeamRoomDetail[] = [];
    const teamSubItemDetails: TeamSubItemDetail[] = [];
    const integrityWarnings: string[] = [];
    const progressWarnings: string[] = [];
    const unverifiedRooms = new Set<string>();

    teamRooms.forEach((room) => {
      const fp = floorPlans.find((floor) => floor.id === room.floorId);
      const floorName = fp?.floorName || room.floorName || 'Mặt bằng';
      // An ID is authoritative, including when two floors share a display name.
      // Legacy rows without IDs retain their old grouping without merging into an ID.
      const floorKey = JSON.stringify(room.floorId ? ['id',room.floorId] : ['name',floorName.trim().toLocaleLowerCase('vi-VN')]);
      if (!floorGroupMap[floorKey]) {
        floorGroupMap[floorKey] = {
          floorKey, floorId: room.floorId,
          floorName,
          rooms: [],
          totalVol: 0,
          doneConstructedVol: 0,
          doneFrameVol: 0,
          doneBoardVol: 0,
          doneInspectedVol: 0,
          doneRooms: 0,
          categoryVolumes: {},
          categoryDetails: {},
        };
      }
      floorGroupMap[floorKey].rooms.push(room);

      let roomAssigned = 0;
      let roomConstructed = 0;
      let roomFrame = 0;
      let roomBoard = 0;
      let roomInspected = 0;
      const assignments = assignmentsByRoom.get(room.id) || [];
      const invalid = invalidStageIds(room);
      const seenStageIds = new Set<string>();

      assignments.forEach((assignment) => {
        const { allSubItems, teamSubItems } = assignment;
        const invalidGroup = allSubItems.some(sub => invalid.has(String(sub.id || '')));
        if (invalidGroup) {
          integrityWarnings.push(floorName + ' / ' + room.roomName + ' / ' + assignment.name + ': ID công đoạn trùng hoặc thiếu; cần đối chiếu. Chưa tính KL chính và thanh toán cho nhóm này.');
        }
        const catTotal = Math.max(0, Number(assignment.totalVolume) || 0);
        const priorParentUnit = normalizeUnit(assignment.unit || '') || assignment.unit || 'm²';
        const unit = resolveEffectiveChildUnit(priorParentUnit,room.volumeUnit);
        // Reuse canonical category assignment, but fail closed on conflicting
        // explicit team IDs, ambiguous legacy names or duplicate stage IDs.
        for (const sub of teamSubItems) {
          const ownerId = resolveStageTeamId(sub, room, resolver);
          if (ownerId !== team.id || !sub.id || invalid.has(sub.id) || seenStageIds.has(sub.id)) continue;
          seenStageIds.add(sub.id);
          const quantity = typeof sub.workVolume === 'number' && Number.isFinite(sub.workVolume) && sub.workVolume >= 0 ? sub.workVolume : null;
          const priorChildUnit = normalizeUnit(sub.volumeUnit) || priorParentUnit;
          teamSubItemDetails.push({
            roomId: room.id, roomName: room.roomName, floorId: room.floorId || fp?.id || '', floorName,
            teamId: team.id, teamName: team.name,
            workCategoryId: assignment.workCategoryId, workCategoryName: assignment.name, parentUnit: unit,
            subItemId: sub.id, name: sub.name, quantity, unit: resolveEffectiveChildUnit(sub.volumeUnit,unit),
            ...(isInheritedChildUnit(priorParentUnit)?{legacyPaymentParentUnit:priorParentUnit}:{}),
            ...(isInheritedChildUnit(priorChildUnit)?{legacyPaymentUnit:priorChildUnit}:{}),
            status: sub.status || 'Chưa làm', inspectionStatus: sub.inspectionStatus || 'Chưa nghiệm thu', targetDate: sub.targetDate || '',
          });
        }
        // Valid stage rows remain visible as physical records for investigation;
        // no group-level weighted allocation is safe until all IDs are repaired.
        if (invalidGroup) return;
        let assigned = assignment.isMain ? catTotal : 0;
        if (allSubItems.length > 0) {
          const totalWeight = allSubItems.reduce((sum, sub) => sum + getSubItemGroupWeight(allSubItems, sub, unit), 0);
          const teamWeight = teamSubItems.reduce((sum, sub) => sum + getSubItemGroupWeight(allSubItems, sub, unit), 0);
          assigned = totalWeight > 0 ? catTotal * (teamWeight / totalWeight) : 0;
        }

        let constructed = 0;
        let frame = 0;
        let board = 0;
        let inspected = 0;
        if (allSubItems.length > 0 && teamSubItems.length > 0) {
          const totalWeight = allSubItems.reduce((sum, sub) => sum + getSubItemGroupWeight(allSubItems, sub, unit), 0);
          const doneWeight = (predicate: (sub: RoomSubItem) => boolean) => teamSubItems
            .filter(predicate)
            .reduce((sum, sub) => sum + getSubItemGroupWeight(allSubItems, sub, unit), 0);
          constructed = totalWeight > 0 ? catTotal * (doneWeight((sub) => sub.status === 'Đã hoàn thành') / totalWeight) : 0;
          inspected = totalWeight > 0 ? catTotal * (doneWeight((sub) => sub.status === 'Đã hoàn thành' && sub.inspectionStatus === 'Đạt nghiệm thu') / totalWeight) : 0;
          frame = totalWeight > 0 ? catTotal * (doneWeight((sub) => sub.name.toLocaleLowerCase('vi-VN').includes('khung') && sub.status === 'Đã hoàn thành') / totalWeight) : 0;
          board = totalWeight > 0 ? catTotal * (doneWeight((sub) => (sub.name.toLocaleLowerCase('vi-VN').includes('tấm') || sub.name.toLocaleLowerCase('vi-VN').includes('bắn')) && sub.status === 'Đã hoàn thành') / totalWeight) : 0;
        } else if (assignment.isMain) {
          const title = assignment.name.toLocaleLowerCase('vi-VN');
          if (title.includes('khung') || title.includes('xương')) constructed = room.frameStatus === 'Đã hoàn thành' ? assigned : 0;
          else if (title.includes('tấm') || title.includes('bắn')) constructed = room.boardStatus === 'Đã hoàn thành' ? assigned : 0;
          else constructed = room.inspectionStatus === 'Đạt nghiệm thu' ? assigned : 0;
          inspected = room.inspectionStatus === 'Đạt nghiệm thu' ? assigned : 0;
          frame = room.frameStatus === 'Đã hoàn thành' ? assigned : 0;
          board = room.boardStatus === 'Đã hoàn thành' ? assigned : 0;
        }
        // Opt-in presentation projection. Existing callers (stock, payment,
        // AI, persistence) still receive exactly their original calculations.
        const weightContext=params.constructionProgressWeights;
        const parentId=assignment.workCategoryId;
        const config=parentId?weightContext?.configs.get(parentId):undefined;
        if(config&&weightContext&&parentId){
          const owns=(sub:RoomSubItem)=>resolveStageTeamId(sub,room,resolver)===team.id;
          const completed=(sub:RoomSubItem)=>sub.status==='Đã hoàn thành';
          const projected=calculateWeightedRoomProgress(config,parentId,weightContext.catalog,allSubItems,unit,owns);
          if(projected.mode==='weighted'){
            assigned=catTotal*(projected.assignedBasisPoints/10000);
            constructed=catTotal*(projected.completedBasisPoints/10000);
            const quantityFor=(predicate:(sub:RoomSubItem)=>boolean)=>{
              const result=calculateWeightedRoomProgress(config,parentId,weightContext.catalog,allSubItems,unit,owns,predicate);
              return result.mode==='weighted'?catTotal*(result.completedBasisPoints/10000):0;
            };
            inspected=quantityFor(sub=>completed(sub)&&sub.inspectionStatus==='Đạt nghiệm thu');
            frame=quantityFor(sub=>completed(sub)&&sub.name.toLocaleLowerCase('vi-VN').includes('khung'));
            board=quantityFor(sub=>completed(sub)&&(sub.name.toLocaleLowerCase('vi-VN').includes('tấm')||sub.name.toLocaleLowerCase('vi-VN').includes('bắn')));
          }else{
            // Unknown configured group: never present legacy completion as
            // verified. Preserve the old assigned quantity for reconciliation.
            constructed=inspected=frame=board=0;
            unverifiedRooms.add(room.id);
            progressWarnings.push(floorName+' / '+room.roomName+' / '+assignment.name+': Chưa đối chiếu tỷ trọng.');
          }
        }

        // Never let progress exceed the exact team allocation for this category.
        constructed = Math.min(assigned, constructed);
        inspected = Math.min(assigned, inspected);
        frame = Math.min(assigned, frame);
        board = Math.min(assigned, board);

        roomAssigned += assigned;
        roomConstructed += constructed;
        roomFrame += frame;
        roomBoard += board;
        roomInspected += inspected;
        volumeByUnit[unit] = (volumeByUnit[unit] || 0) + assigned;
        completedVolumeByUnit[unit] = (completedVolumeByUnit[unit] || 0) + inspected;

        const categoryKey = teamCategoryKey({workCategoryId:assignment.workCategoryId, categoryName:assignment.name, unit});
        floorGroupMap[floorKey].categoryVolumes[categoryKey] = (floorGroupMap[floorKey].categoryVolumes[categoryKey] || 0) + assigned;
        if (!floorGroupMap[floorKey].categoryDetails[categoryKey]) {
          floorGroupMap[floorKey].categoryDetails[categoryKey] = {
            categoryName: assignment.name,
            workCategoryId: assignment.workCategoryId,
            unit,
            totalVol: 0,
            doneConstructedVol: 0,
            doneFrameVol: 0,
            doneBoardVol: 0,
            doneInspectedVol: 0,
          };
        }
        const detail = floorGroupMap[floorKey].categoryDetails[categoryKey];
        detail.totalVol += assigned;
        detail.doneConstructedVol += constructed;
        detail.doneFrameVol += frame;
        detail.doneBoardVol += board;
        detail.doneInspectedVol += inspected;

        const aggregateWorkStatus = (items: RoomSubItem[], fallback: any) => {
          if (items.length === 0) return fallback;
          if (items.every((sub) => sub.status === 'Đã hoàn thành')) return 'Đã hoàn thành';
          if (items.some((sub) => sub.status === 'Đang làm' || sub.status === 'Đã hoàn thành')) return 'Đang làm';
          return 'Chưa làm';
        };
        const aggregateInspectionStatus = (items: RoomSubItem[], fallback: any) => {
          if (items.length === 0) return fallback;
          if (items.some((sub) => sub.inspectionStatus === 'Chưa đạt (Cần sửa)')) return 'Chưa đạt (Cần sửa)';
          if (items.every((sub) => sub.status === 'Đã hoàn thành' && sub.inspectionStatus === 'Đạt nghiệm thu')) return 'Đạt nghiệm thu';
          return 'Chưa nghiệm thu';
        };
        const teamFrameSubs = teamSubItems.filter((sub) => sub.name.toLocaleLowerCase('vi-VN').includes('khung'));
        const teamBoardSubs = teamSubItems.filter((sub) => sub.name.toLocaleLowerCase('vi-VN').includes('tấm') || sub.name.toLocaleLowerCase('vi-VN').includes('bắn'));
        teamRoomDetails.push({
          roomId: room.id,
          roomName: room.roomName,
          floorId: room.floorId || fp?.id || '',
          floorName,
          workCategoryId: assignment.workCategoryId,
          workCategoryName: assignment.name,
          unit,
          teamId: team.id,
          teamName: team.name,
          assignedVolume: assigned,
          constructedVolume: constructed,
          frameVolume: frame,
          boardVolume: board,
          inspectedVolume: inspected,
          progress: params.constructionProgressWeights ? confirmedProgressPercent(assigned,inspected) : assigned > 0 ? Math.min(100, Math.round((inspected / assigned) * 100)) : 0,
          frameStatus: aggregateWorkStatus(teamFrameSubs, room.frameStatus),
          boardStatus: aggregateWorkStatus(teamBoardSubs, room.boardStatus),
          inspectionStatus: aggregateInspectionStatus(teamSubItems, room.inspectionStatus),
          targetDate: room.targetBoardDate || room.targetFrameDate || '',
          notes: room.notes,
        });
      });

      floorGroupMap[floorKey].totalVol += roomAssigned;
      floorGroupMap[floorKey].doneConstructedVol += roomConstructed;
      floorGroupMap[floorKey].doneFrameVol += roomFrame;
      floorGroupMap[floorKey].doneBoardVol += roomBoard;
      floorGroupMap[floorKey].doneInspectedVol += roomInspected;
      if (!unverifiedRooms.has(room.id)&&isTeamWorkCompletedInRoom(room, team, workVolumes, floorName, resolver)) floorGroupMap[floorKey].doneRooms += 1;
      totalTeamVol += roomAssigned;
      completedFrameVol += roomFrame;
      completedBoardVol += roomBoard;
      inspectedVol += roomInspected;
    });

    const categoryBreakdownMap = new Map<string, TeamCategoryBreakdown>();
    Object.values(floorGroupMap).forEach((floor) => {
      Object.entries(floor.categoryDetails).forEach(([key, detail]) => {
        const existing = categoryBreakdownMap.get(key) || {
          categoryName: detail.categoryName || key,
          workCategoryId: detail.workCategoryId,
          unit: detail.unit || 'm²',
          assignedVol: 0,
          constructedVol: 0,
          completedVol: 0,
          completedFrameVol: 0,
          completedBoardVol: 0,
          inspectedVol: 0,
        };
        existing.assignedVol += detail.totalVol;
        existing.constructedVol += detail.doneConstructedVol;
        existing.completedVol += detail.doneInspectedVol;
        existing.completedFrameVol += detail.doneFrameVol;
        existing.completedBoardVol += detail.doneBoardVol;
        existing.inspectedVol += detail.doneInspectedVol;
        categoryBreakdownMap.set(key, existing);
      });
    });
    const categoryBreakdown = Array.from(categoryBreakdownMap.values());

    const totalDefectsCount = teamDefects.length;
    const openDefectsCount = teamDefects.filter((defect) => defect.status === 'Mới phát hiện' || defect.status === 'Đang sửa').length;
    const resolvedDefectsCount = teamDefects.filter((defect) => defect.status === 'Đã khắc phục').length;
    const closedDefectsCount = teamDefects.filter((defect) => defect.status === 'Đã nghiệm thu').length;

    const dateShiftMaxMap: Record<string, { workerCount: number; factor: number; date: string }> = {};
    teamLogs.forEach((log) => {
      const counts = getCrewShiftCounts(log);
      ([['morning', counts.morning], ['afternoon', counts.afternoon], ['evening', counts.evening]] as const).forEach(([shift, count]) => {
        if (count <= 0) return;
        const key = `${log.date}_${shift}`;
        const existing = dateShiftMaxMap[key];
        if (!existing || count > existing.workerCount) dateShiftMaxMap[key] = { workerCount: count, factor: 0.5, date: log.date };
      });
    });
    const dailyMandayMap: Record<string, number> = {};
    const dailyHeadcountMap: Record<string, number> = {};
    Object.values(dateShiftMaxMap).forEach(({ workerCount, factor, date }) => {
      dailyMandayMap[date] = (dailyMandayMap[date] || 0) + workerCount * factor;
      dailyHeadcountMap[date] = Math.max(dailyHeadcountMap[date] || 0, workerCount);
    });
    const totalMandays = Math.round(Object.values(dailyMandayMap).reduce((sum, value) => sum + value, 0) * 100) / 100;
    const dailyCounts = Object.values(dailyHeadcountMap).filter((value) => value > 0);
    const daysWorked = Object.keys(dailyMandayMap).length;
    const avgWorkers = dailyCounts.length ? Math.round((dailyCounts.reduce((sum, value) => sum + value, 0) / dailyCounts.length) * 10) / 10 : 0;
    const maxWorkers = dailyCounts.length ? Math.max(...dailyCounts) : 0;
    const minWorkers = dailyCounts.length ? Math.min(...dailyCounts) : 0;
    const completedRoomsCount = teamRooms.filter((room) =>
      !unverifiedRooms.has(room.id)&&isTeamWorkCompletedInRoom(room, team, workVolumes, resolvedRoomFloorName(room), resolver),
    ).length;

    statsMap[team.id] = {
      team,
      teamRooms,
      teamDefects, teamLogs, integrityWarnings,
      ...(params.constructionProgressWeights?{progressWarnings}:{}),
      totalTeamVol,
      volumeByUnit,
      completedVolumeByUnit,
      completedFrameVol,
      completedBoardVol,
      inspectedVol,
      totalMandays,
      daysWorked,
      avgWorkers,
      maxWorkers,
      minWorkers,
      totalDefectsCount,
      openDefectsCount,
      resolvedDefectsCount,
      closedDefectsCount,
      completedRoomsCount,
      totalAssignedRoomsCount: teamRooms.length,
      categoryBreakdown,
      floorGroupMap,
      teamRoomDetails,
      teamSubItemDetails,
    };
  });

  return statsMap;
}


