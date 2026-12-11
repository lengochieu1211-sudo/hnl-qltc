/** Search presentation only. Never use these lossy strings as data IDs, keys or joins. */
export function normalizeDisplaySearch(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('vi-VN').replace(/đ/g, 'd').trim().replace(/\s+/g, ' ');
}

export function displaySearchTokens(query: unknown): string[] {
  const normalized = normalizeDisplaySearch(query);
  return normalized ? [...new Set(normalized.split(' '))] : [];
}

/** Every token must occur in at least one visible field; order is immaterial.
 * Keep punctuation, digits and original values intact. No fuzzy auto-selection. */
export function matchesDisplaySearch(tokens: readonly string[], ...fields: unknown[]): boolean {
  if (tokens.length === 0) return true;
  const normalized = fields.map(normalizeDisplaySearch);
  return tokens.every(token => normalized.some(value => value.includes(token)));
}
