export type TeamAdvanceDraft = { period: string; amounts: Readonly<Record<string, number>> };
export type TeamAdvanceInput = { period: string; amount?: number };
export const isAdvanceAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 9_999_999_999_999;

export function parseAdvanceAmount(raw: string, preset: 'dot_comma'|'comma_dot' = 'dot_comma'): number | null {
  const input = raw.trim();
  const grouped = preset==='comma_dot' ? /^\d{1,3}(?:,\d{3})+$/ : /^\d{1,3}(?:\.\d{3})+$/;
  if (!/^\d+$/.test(input) && !grouped.test(input)) return null;
  const value = Number(input.replace(preset==='comma_dot' ? /,/g : /\./g,''));
  return isAdvanceAmount(value) ? value : null;
}

export function isAdvancePeriod(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value+'T00:00:00Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10)===value;
}
