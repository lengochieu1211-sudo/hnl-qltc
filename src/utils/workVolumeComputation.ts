import type { FloorPlan, RoomProgressItem, RoomSubItem, WorkVolume } from '../types';
import { getSubItemGroupWeight } from './teamUtils';
import {calculateWeightedRoomProgress,type ParentProgressWeightConfig,type RoomWeightedProgress} from './projectChildProgressWeights';
import type {ProjectChildCatalogItem} from './projectChildCatalog';
import { confirmedProgressPercent } from './progressPercent';
export type ProjectProgressWeightContext={catalog:readonly ProjectChildCatalogItem[];configs:ReadonlyMap<string,ParentProgressWeightConfig>};
/** Display-only progress; never use this value to calculate money or physical quantities. */
export function getWorkVolumeDisplayProgress(planned:number,actual:number) {
  const safeActual=Number.isFinite(actual)?Math.max(0,actual):0;
  const safePlanned=Number.isFinite(planned)?Math.max(0,planned):0;
  const percent=confirmedProgressPercent(safePlanned,safeActual);
  const status:WorkVolume['status']=safeActual>0?(safePlanned>0&&safeActual>=safePlanned?'Đã hoàn thành':'Đang thi công'):'Chưa thi công';
  return {percent,status};
}

import { resolveEffectiveChildUnit } from './unitUtils';
import {
  canonicalWorkCategoryId,
  getCanonicalRoomCategoryEntries,
  resolveAuthoritativeWorkVolumeRef,
  resolveWorkVolumeRef,
} from './linkageIntegrity';

function roomFloorName(room: RoomProgressItem, floorPlans: FloorPlan[]): string {
  return room.floorName || floorPlans.find((floor) => floor.id === room.floorId)?.floorName || '';
}

function subItemBelongsToCategory(
  sub: RoomSubItem,
  room: RoomProgressItem,
  categoryId: string,
  workVolumes: WorkVolume[],
  floorName: string,
): boolean {
  if (sub.workCategoryId) {
    const resolved = resolveAuthoritativeWorkVolumeRef({
      workVolumes,
      workCategoryId: sub.workCategoryId,
      floorId: room.floorId,
      floorName,
    });
    return resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === categoryId;
  }
  const legacyName = sub.category || (!sub.category && room.workCategoryId ? undefined : room.workCategory);
  if (!legacyName) return false;
  const resolved = resolveWorkVolumeRef({
    workVolumes,
    workCategoryName: legacyName,
    floorId: room.floorId,
    floorName,
  });
  return resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === categoryId;
}


export interface WorkVolumeRoomDetail {
  roomId: string;
  roomName: string;
  floorId: string;
  floorName: string;
  assignedVolume: number;
  actualVolume: number;
  progressPercent: number;
  teamIds: string[];
  teamNames: string[];
  hasDetailedStages: boolean;
  progressEquivalentAssigned?: number;
  progressEquivalentActual?: number;
  weightReason?: Extract<RoomWeightedProgress,{mode:'legacy'}>['reason'];
}

export interface WorkVolumeDetailBreakdown {
  workVolumeId: string;
  workCategoryId: string;
  rows: WorkVolumeRoomDetail[];
  totalAssigned: number;
  totalActual: number;
  totalProgressEquivalentActual?: number;
  totalProgressEquivalentAssigned?: number;
  weightedRows?: number;
  fallbackRows?: number;
}

export function buildWorkVolumeSelectedTeamMatcher(
  rooms: RoomProgressItem[],
  selectedNames: readonly string[],
): ((id?: string, name?: string) => boolean) | undefined {
  if (!selectedNames.length) return undefined;
  const normalize = (value?: string) => String(value || '').trim().toLocaleLowerCase('vi-VN');
  const byName = new Map<string, Set<string>>();
  const add = (id?: string, name?: string) => {
    const label = normalize(name);
    const key = String(id || '').trim();
    if (!label || !key) return;
    if (!byName.has(label)) byName.set(label, new Set());
    byName.get(label)!.add(key);
  };
  for (const room of rooms) {
    if (room.deletedAt != null) continue;
    add(room.teamId, room.assignedTeam);
    for (const stage of room.subItems || []) add(stage.teamId, stage.assignedTeam);
  }
  const ids = new Set<string>();
  const legacy = new Set<string>();
  for (const name of selectedNames.map(normalize).filter(Boolean)) {
    const evidence = byName.get(name);
    if (!evidence?.size) legacy.add(name);
    else if (evidence.size === 1) ids.add([...evidence][0]);
    // Neither bind a shared label to an arbitrary ID nor attach an ID-less
    // historical record to a physical crew solely because labels coincide.
  }
  return (id, name) => {
    const key = String(id || '').trim();
    return key ? ids.has(key) : legacy.has(normalize(name));
  };
}

export function computeWorkVolumeDetailBreakdown(
  item: WorkVolume,
  workVolumes: WorkVolume[],
  rooms: RoomProgressItem[],
  floorPlans: FloorPlan[] = [],
  teamFilter?: { id?: string; name?: string; leader?: string } | ((id?: string, name?: string) => boolean),
  progressWeights?:ProjectProgressWeightContext,
): WorkVolumeDetailBreakdown {
  const categoryId = canonicalWorkCategoryId(item);
  if (!categoryId) {
    return { workVolumeId: item.id, workCategoryId: '', rows: [], totalAssigned: 0, totalActual: 0 };
  }

  const activeRooms = rooms.filter((room) => room.deletedAt === undefined || room.deletedAt === null);
  const rows: WorkVolumeRoomDetail[] = [];
  const originalTeamFilter = typeof teamFilter === 'function' ? undefined : teamFilter;
  const normalizedTeamName = String(originalTeamFilter?.name || '').trim().toLocaleLowerCase('vi-VN');
  const normalizedLeaderName = String(originalTeamFilter?.leader || '').trim().toLocaleLowerCase('vi-VN');
  const matchesTeam = (teamId?: string, teamName?: string): boolean => {
    if (typeof teamFilter === 'function') return teamFilter(teamId, teamName);
    if (!originalTeamFilter?.id && !normalizedTeamName && !normalizedLeaderName) return true;
    if (originalTeamFilter?.id && teamId === originalTeamFilter.id) return true;
    const normalized = String(teamName || '').trim().toLocaleLowerCase('vi-VN');
    return Boolean(normalized && (normalized === normalizedTeamName || normalized === normalizedLeaderName));
  };

  activeRooms.forEach((room) => {
    const floorName = roomFloorName(room, floorPlans);
    const categoryEntry = getCanonicalRoomCategoryEntries(room, workVolumes)
      .find((entry) => entry.workCategoryId === categoryId);
    if (!categoryEntry) return;

    const assignedVolume = Math.max(0, Number(categoryEntry.quantity) || 0);
    const parentUnit = resolveEffectiveChildUnit(categoryEntry.unit || 'm²', room.volumeUnit);
    const categorySubItems = (room.subItems || []).filter((sub) =>
      subItemBelongsToCategory(sub, room, categoryId, workVolumes, floorName),
    );

    if (typeof teamFilter === 'function' && !(categorySubItems.length
      ? categorySubItems.some((sub) => matchesTeam(sub.teamId, sub.assignedTeam))
      : matchesTeam(room.teamId, room.assignedTeam))) return;
    let scopedAssignedVolume = assignedVolume;
    let actualVolume = 0;
    if (assignedVolume > 0 && categorySubItems.length > 0) {
      const totalWeight = categorySubItems.reduce(
        (sum, sub) => sum + getSubItemGroupWeight(categorySubItems, sub, parentUnit),
        0,
      );
      const scopedSubItems = teamFilter
        ? categorySubItems.filter((sub) => matchesTeam(sub.teamId, sub.assignedTeam))
        : categorySubItems;
      if (teamFilter && scopedSubItems.length === 0) return;
      const scopedWeight = scopedSubItems.reduce((sum, sub) => sum + getSubItemGroupWeight(categorySubItems, sub, parentUnit), 0);
      const completedWeight = scopedSubItems.reduce((sum, sub) => {
        if (sub.status !== 'Đã hoàn thành') return sum;
        return sum + getSubItemGroupWeight(categorySubItems, sub, parentUnit);
      }, 0);
      scopedAssignedVolume = totalWeight > 0 ? assignedVolume * Math.min(1, scopedWeight / totalWeight) : 0;
      actualVolume = totalWeight > 0 ? assignedVolume * Math.min(1, completedWeight / totalWeight) : 0;
    } else if (assignedVolume > 0) {
      if (teamFilter && !matchesTeam(room.teamId, room.assignedTeam)) return;
      const title = String(item.title || '').toLocaleLowerCase('vi-VN');
      const isFrame = title.includes('khung') || title.includes('xương');
      const isBoard = title.includes('tấm');
      if (isFrame) {
        if (room.frameStatus === 'Đã hoàn thành') actualVolume = assignedVolume;
      } else if (isBoard) {
        if (room.boardStatus === 'Đã hoàn thành') actualVolume = assignedVolume;
      } else if (room.inspectionStatus === 'Đạt nghiệm thu') {
        actualVolume = assignedVolume;
      }
    }

    const teamIds = Array.from(new Set([
      room.teamId,
      ...categorySubItems.map((sub) => sub.teamId),
    ].map((value) => String(value || '').trim()).filter(Boolean)));
    const teamNames = Array.from(new Set([
      room.assignedTeam,
      ...categorySubItems.map((sub) => sub.assignedTeam),
    ].map((value) => String(value || '').trim()).filter(Boolean)));

    const roundedAssigned = Math.round(scopedAssignedVolume * 100) / 100;
    const roundedActual = Math.round(actualVolume * 100) / 100;
    const config=progressWeights?.configs.get(categoryId);
    const weighted=config&&progressWeights&&calculateWeightedRoomProgress(config,categoryId,progressWeights.catalog,categorySubItems,parentUnit,teamFilter?stage=>matchesTeam(stage.teamId,stage.assignedTeam):undefined);
    const displayAssigned=weighted?.mode==='weighted'?assignedVolume*(weighted.assignedBasisPoints/10000):roundedAssigned;
    const displayActual=weighted?.mode==='weighted'?assignedVolume*(weighted.completedBasisPoints/10000):weighted?.mode==='legacy'?0:roundedActual;
    rows.push({
      ...(weighted?.mode==='weighted'?{progressEquivalentAssigned:displayAssigned,progressEquivalentActual:displayActual}:weighted?.mode==='legacy'?{weightReason:weighted.reason}:{}),
      roomId: room.id,
      roomName: room.roomName || room.id,
      floorId: room.floorId,
      floorName: floorName || room.floorId || 'Mặt bằng',
      assignedVolume: roundedAssigned,
      actualVolume: roundedActual,
      progressPercent: confirmedProgressPercent(displayAssigned,displayActual),
      teamIds,
      teamNames,
      hasDetailedStages: categorySubItems.length > 0,
    });
  });

  return {
    workVolumeId: item.id,
    workCategoryId: categoryId,
    rows,
    totalAssigned: Math.round(rows.reduce((sum, row) => sum + row.assignedVolume, 0) * 100) / 100,
    totalActual: Math.round(rows.reduce((sum, row) => sum + row.actualVolume, 0) * 100) / 100,
    ...(progressWeights?.configs.has(categoryId)?{
      totalProgressEquivalentAssigned:rows.reduce((sum,row)=>sum+(row.progressEquivalentAssigned??row.assignedVolume),0),
      totalProgressEquivalentActual:rows.reduce((sum,row)=>sum+(row.weightReason?0:(row.progressEquivalentActual??row.actualVolume)),0),
      weightedRows:rows.filter(row=>row.progressEquivalentActual!==undefined).length,
      fallbackRows:rows.filter(row=>row.weightReason!==undefined).length,
    }:{}),
  };
}

/**
 * Compute actual/status from Room/Stage data while keeping the WorkVolume catalog as
 * the master for planned/floor/category identity. planned=0 is a valid master value.
 */
export function computeDerivedWorkVolumes(
  workVolumes: WorkVolume[],
  rooms: RoomProgressItem[],
  floorPlans: FloorPlan[] = [],
): WorkVolume[] {
  return workVolumes.map((item) => {
    const categoryId = canonicalWorkCategoryId(item);
    if (!categoryId) return { ...item, actual: 0, status: 'Chưa thi công' };

    const detail = computeWorkVolumeDetailBreakdown(item, workVolumes, rooms, floorPlans);
    const actual = detail.rows.length > 0 ? detail.totalActual : 0;
    const planned = Number.isFinite(Number(item.planned)) ? Number(item.planned) : 0;
    const status: WorkVolume['status'] = actual > 0
      ? (planned > 0 && actual + 1e-9 >= planned ? 'Đã hoàn thành' : 'Đang thi công')
      : 'Chưa thi công';

    return { ...item, planned, actual, status };
  });
}
