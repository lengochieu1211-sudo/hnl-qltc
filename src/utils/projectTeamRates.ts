import { unitKey } from './unitUtils.ts';

export const MAX_TEAM_UNIT_RATE = 1_000_000_000_000;
export const MAX_TEAM_RATE_VERSIONS = 5_000;
const label = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ');

export type TeamRateItem = {
  workCategoryId?: string;
  workCategoryName: string;
  name: string;
  unit: string;
};
export type TeamRateVersion = {
  categoryId: string;
  childName: string;
  unit: string;
  amount: number | null;
  effectiveAtMs: number;
  createdAtMs: number;
  id: string;
};
export type EligibleTeamRateItem = TeamRateItem & { key: string; workCategoryId: string };
/** Never infer a parent from its display name or use a room/team-specific ID. */
export function teamRateKey(categoryId?: string, childName = '', unit = ''): string | undefined {
  const parent = categoryId?.trim();
  const child = label(childName).toLocaleLowerCase('vi-VN');
  const measure = unitKey(unit);
  if (!parent || parent.length > 160 || !child || child.length > 200 || !measure || measure.length > 50) return;
  return JSON.stringify([parent, child, measure]);
}
export function collectTeamRateItems(items: readonly TeamRateItem[]): EligibleTeamRateItem[] {
  const unique = new Map<string, EligibleTeamRateItem>();
  for (const item of items) {
    const key = teamRateKey(item.workCategoryId, item.name, item.unit);
    if (!key || !item.workCategoryId || unique.has(key)) continue;
    unique.set(key, { ...item, name: label(item.name), key, workCategoryId: item.workCategoryId.trim() });
  }
  return [...unique.values()].sort((a,b) => a.workCategoryName.localeCompare(b.workCategoryName,'vi-VN',{numeric:true})
    || a.name.localeCompare(b.name,'vi-VN',{numeric:true}) || a.unit.localeCompare(b.unit,'vi-VN'));
}
export function isTeamUnitRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TEAM_UNIT_RATE;
}
export function teamRateVietnamDate(ms = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year:'numeric',month:'2-digit',day:'2-digit' }).formatToParts(ms);
  const part = (name: string) => parts.find(p => p.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function teamRateDayStart(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const ms = new Date(date + 'T00:00:00+07:00').getTime();
  return Number.isFinite(ms) && teamRateVietnamDate(ms) === date ? ms : NaN;
}
/** As-of selection: only the last eligible immutable revision per identity. */
export function resolveTeamRateVersions(versions: readonly TeamRateVersion[], date: string) {
  const end = teamRateDayStart(date) + 86_400_000;
  const latest = new Map<string, TeamRateVersion>();
  for (const version of versions) {
    const key = teamRateKey(version.categoryId, version.childName, version.unit);
    if (!key || !Number.isFinite(end) || !Number.isFinite(version.effectiveAtMs) || version.effectiveAtMs >= end
      || !Number.isFinite(version.createdAtMs) || (version.amount !== null && !isTeamUnitRate(version.amount))) continue;
    const prev = latest.get(key);
    if (!prev || version.effectiveAtMs > prev.effectiveAtMs ||
      (version.effectiveAtMs === prev.effectiveAtMs && (version.createdAtMs > prev.createdAtMs ||
        (version.createdAtMs === prev.createdAtMs && version.id > prev.id)))) latest.set(key, version);
  }
  return latest;
}
export function selectTeamRates(versions: readonly TeamRateVersion[], date: string): ReadonlyMap<string, number> {
  return new Map([...resolveTeamRateVersions(versions,date)].flatMap(([key,v]) => v.amount === null ? [] : [[key,v.amount] as const]));
}
