import type { CrewRecord } from '../types';

export interface CrewShiftCounts {
  morning: number;
  afternoon: number;
  evening: number;
}

const safeCount = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Resolve per-shift headcount while preserving legacy CrewRecord behavior.
 * New records store morningCount/afternoonCount/eveningCount explicitly.
 * Legacy records only have workerCount + shift, so we derive equivalent counts.
 */
export function getCrewShiftCounts(record: Pick<CrewRecord, 'workerCount' | 'workersInside' | 'workersOutside' | 'shift' | 'morningCount' | 'afternoonCount' | 'eveningCount'>): CrewShiftCounts {
  const hasExplicitShiftCounts = record.morningCount !== undefined
    || record.afternoonCount !== undefined
    || record.eveningCount !== undefined;

  if (hasExplicitShiftCounts) {
    return {
      morning: safeCount(record.morningCount),
      afternoon: safeCount(record.afternoonCount),
      evening: safeCount(record.eveningCount),
    };
  }

  const legacyCount = safeCount(record.workerCount)
    || (safeCount(record.workersInside) + safeCount(record.workersOutside));
  const raw = String(record.shift || '').trim().toLowerCase();

  if (!raw || raw === 'default' || raw.includes('hành chính')) {
    return { morning: legacyCount, afternoon: legacyCount, evening: 0 };
  }
  if (raw.includes('nghỉ')) {
    return { morning: 0, afternoon: 0, evening: 0 };
  }

  const morning = raw.includes('sáng') ? legacyCount : 0;
  const afternoon = raw.includes('chiều') ? legacyCount : 0;
  const evening = (raw.includes('tối') || raw.includes('tăng ca')) ? legacyCount : 0;

  // Unknown legacy free text historically counted as one standard day.
  if (morning === 0 && afternoon === 0 && evening === 0) {
    return { morning: legacyCount, afternoon: legacyCount, evening: 0 };
  }
  return { morning, afternoon, evening };
}

export function getCrewDailyHeadcount(record: Pick<CrewRecord, 'workerCount' | 'workersInside' | 'workersOutside' | 'shift' | 'morningCount' | 'afternoonCount' | 'eveningCount'>): number {
  const counts = getCrewShiftCounts(record);
  return Math.max(counts.morning, counts.afternoon, counts.evening, 0);
}

/** Half-day accounting used by existing productivity statistics. */
export function getCrewMandays(record: Pick<CrewRecord, 'workerCount' | 'workersInside' | 'workersOutside' | 'shift' | 'morningCount' | 'afternoonCount' | 'eveningCount'>): number {
  const counts = getCrewShiftCounts(record);
  return counts.morning * 0.5 + counts.afternoon * 0.5 + counts.evening * 0.5;
}

/**
 * Converts a saved shift label into an equivalent work-day factor.
 * Kept for legacy callers. Morning = 0.5, afternoon = 0.5, evening/overtime = 0.5.
 */
export function getShiftDayFactor(shift?: string): number {
  const raw = String(shift || '').trim().toLowerCase();
  if (!raw || raw === 'default' || raw.includes('hành chính')) return 1;
  if (raw.includes('nghỉ')) return 0;

  let factor = 0;
  if (raw.includes('sáng')) factor += 0.5;
  if (raw.includes('chiều')) factor += 0.5;
  if (raw.includes('tối') || raw.includes('tăng ca')) factor += 0.5;
  return factor > 0 ? factor : 1;
}

type CrewDailyIdentityRecord = Pick<CrewRecord, 'id' | 'date' | 'teamId' | 'teamName'>;

/** Match a legacy name only if the active directory has one stable ID and
 * there is an ID-backed witness in the same day and structure scope.
 * Never displace an explicit ID or bind an ambiguous label to a crew. */
export function buildCrewDailyIdentityResolver<T extends CrewDailyIdentityRecord>(
  records: readonly T[],
  teams: ReadonlyArray<{ id?: string; name?: string; deletedAt?: unknown }>,
  scopeOf: (record: T) => string | undefined,
): (record: T) => string {
  const normalize = (value?: string) => String(value || '').trim().toLocaleLowerCase('vi-VN');
  const idsByName = new Map<string, Set<string>>();
  for (const team of teams) {
    if (team.deletedAt != null) continue;
    const id = String(team.id || '').trim();
    const name = normalize(team.name);
    if (!id || !name) continue;
    const ids = idsByName.get(name) || new Set<string>();
    ids.add(id);
    idsByName.set(name, ids);
  }
  const witnessed = new Set<string>();
  const observedIdsByName = new Map<string, Set<string>>();
  for (const record of records) {
    const id = String(record.teamId || '').trim();
    const scope = scopeOf(record);
    if (!id || !record.date || scope === undefined) continue;
    witnessed.add(JSON.stringify([record.date, scope, id]));
    const name = normalize(record.teamName);
    if (!name) continue;
    const key = JSON.stringify([record.date, scope, name]);
    const observedIds = observedIdsByName.get(key) || new Set<string>();
    observedIds.add(id);
    observedIdsByName.set(key, observedIds);
  }
  return (record) => {
    const id = String(record.teamId || '').trim();
    if (id) return `id:${id}`;
    const name = normalize(record.teamName);
    const scope = scopeOf(record);
    const directoryIds = idsByName.get(name);
    if (record.date && scope !== undefined && directoryIds?.size === 1) {
      const candidate = [...directoryIds][0];
      const observed = observedIdsByName.get(JSON.stringify([record.date, scope, name]));
      if ((!observed?.size || (observed.size === 1 && observed.has(candidate))) &&
          witnessed.has(JSON.stringify([record.date, scope, candidate]))) {
        return `id:${candidate}`;
      }
    }
    return name ? `name:${name}` : `record:${record.id}`;
  };
}
