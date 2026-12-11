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
  return tokens.every(token => normalized.some(value => {
    // Multi-word group labels and floor numbers must not match a letter
    // buried in another word, or "2" in "20". Keep single-token partial search.
    if (tokens.length > 1 && (/^[a-z0-9]$/.test(token) || /^\d+$/.test(token))) {
      return value.split(/[^\p{L}\p{N}]+/u).includes(token);
    }
    return value.includes(token);
  }));
}

/** Preserve the original OR-across-fields semantics for ledger searches.
 * "tam nhom A" must not find group B just because its location is "Kho A". */
export function matchesDisplaySearchWithinField(tokens: readonly string[], ...fields: unknown[]): boolean {
  return tokens.length === 0 || fields.some(field => matchesDisplaySearch(tokens, field));
}
