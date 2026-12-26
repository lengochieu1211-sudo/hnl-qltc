import type { WorkVolume } from '../types';
import { normalizeUnit, unitKey } from './unitUtils';
import { getWorkVolumeDisplayProgress, type WorkVolumeRoomDetail } from './workVolumeComputation';
import { confirmedProgressPercent } from './progressPercent';

/** Read-only presentation. These values never feed persisted quantities, stock or money. */
const quantity = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0;
export function progressDisplayPair(assigned: number, actual: number) {
  const planned = quantity(assigned);
  const performed = quantity(actual);
  const within = Math.min(planned, performed);
  return {
    assigned: planned,
    actual: performed,
    within,
    remaining: planned - within,
    excess: planned > 0 ? Math.max(0, performed - planned) : 0,
    unplanned: planned === 0 ? performed : 0,
    percent: getWorkVolumeDisplayProgress(planned, performed).percent,
  };
}

export function roomProgressDisplayPair(row: WorkVolumeRoomDetail) {
  return progressDisplayPair(row.progressEquivalentAssigned ?? row.assignedVolume,
    row.weightReason ? 0 : (row.progressEquivalentActual ?? row.actualVolume));
}

/** Total the exact visible rows, including a team's scoped pair. A larger completed
 * row cannot make a different incomplete or unplanned row look complete. */
export function summarizeRoomProgressDisplay(rows: readonly WorkVolumeRoomDetail[]) {
  let assigned = 0, actual = 0, within = 0, remaining = 0, excess = 0, unplanned = 0;
  let physicalAssigned = 0, physicalActual = 0, weightedRows = 0, fallbackRows = 0;
  for (const row of rows) {
    const p = roomProgressDisplayPair(row);
    assigned += p.assigned;
    actual += p.actual;
    within += p.within;
    remaining += p.remaining;
    excess += p.excess;
    unplanned += p.unplanned;
    physicalAssigned += row.assignedVolume;
    physicalActual += row.actualVolume;
    if (row.progressEquivalentActual !== undefined) weightedRows++;
    if (row.weightReason) fallbackRows++;
  }
  return {
    assigned, actual, within, remaining, excess, unplanned, physicalAssigned, physicalActual,
    weightedRows, fallbackRows,
    percent: getWorkVolumeDisplayProgress(assigned, within).percent,
  };
}

export interface ProgressUnitSummary {
  planned: number;
  physicalActual: number;
  equivalentActual: number;
  within: number;
  remaining: number;
  excess: number;
  unplanned: number;
  displayUnit: string;
  hasWeighted: boolean;
  percent: number;
}

export function summarizeWorkVolumeProgress(
  items: readonly WorkVolume[],
  projection: (item: WorkVolume) => { actual: number; weighted: boolean },
) {
  let plannedValue = 0, actualValue = 0, plannedProgressValue = 0, completedProgressValue = 0;
  let plannedItemCount = 0, pricedItemCount = 0;
  const units = new Map<string, ProgressUnitSummary>();
  for (const item of items) {
    // Keep existing actual/plan financial calculations exactly as before.
    plannedValue += (item.planned || 0) * (item.unitPrice || 0);
    actualValue += (item.actual || 0) * (item.unitPrice || 0);
    const projected = projection(item);
    const p = progressDisplayPair(item.planned, projected.actual);
    if (p.assigned > 0) {
      plannedItemCount++;
      if (Number.isFinite(item.unitPrice) && item.unitPrice > 0) {
        pricedItemCount++;
        plannedProgressValue += p.assigned * item.unitPrice;
        completedProgressValue += p.within * item.unitPrice;
      }
    }
    const displayUnit = normalizeUnit(item.unit || 'Đơn vị') || 'Đơn vị';
    const key = unitKey(displayUnit) || 'đơn vị';
    const group = units.get(key) ?? { planned: 0, physicalActual: 0, equivalentActual: 0,
      within: 0, remaining: 0, excess: 0, unplanned: 0, displayUnit, hasWeighted: false, percent: 0 };
    group.planned += p.assigned;
    group.physicalActual += item.actual || 0;
    group.equivalentActual += p.actual;
    group.within += p.within;
    group.remaining += p.remaining;
    group.excess += p.excess;
    group.unplanned += p.unplanned;
    group.hasWeighted ||= projected.weighted;
    units.set(key, group);
  }
  const groups = [...units.values()];
  for (const group of groups) group.percent = getWorkVolumeDisplayProgress(group.planned, group.within).percent;
  // Preserve the existing hierarchy: value-weighted only if all planned work
  // has a positive unit price, otherwise average separate unit ratios (not quantities).
  const mode = plannedItemCount > 0 && pricedItemCount === plannedItemCount && plannedProgressValue > 0
    ? 'value' : 'units';
  const plannedGroups = groups.filter(group => group.planned > 0);
  const percent = mode === 'value'
    ? getWorkVolumeDisplayProgress(plannedProgressValue, completedProgressValue).percent
    : plannedGroups.length
      ? confirmedProgressPercent(plannedGroups.length, plannedGroups.reduce((sum, group) => sum + group.within / group.planned, 0))
      : 0;
  return { plannedValue, actualValue, byUnit: Object.fromEntries(units), percent, plannedItemCount, pricedItemCount, mode };
}


/** Only offer extra information if it changes the value visible at the user's
 * display precision. Never alter, round or persist the source quantity. */
export function progressOriginalQuantityDetail(
  original: number,
  equivalent: number,
  unit: string,
  format: (value: number)=>string,
): string | undefined {
  const shownOriginal=format(original);
  return shownOriginal===format(equivalent)?undefined:'KL gốc: '+shownOriginal+(unit?' '+unit:'');
}
