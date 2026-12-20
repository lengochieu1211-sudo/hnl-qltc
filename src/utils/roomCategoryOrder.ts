/** Category rank owns presentation only, not child arrays or quantity records. */
const legacyKey = (name: string) => 'legacy:' + name;

export function roomCategoryOrderKeys(
  categories: readonly string[], resolveKey: (title: string) => string,
): string[] {
  const resolved = categories.map(resolveKey);
  const counts = new Map<string, number>();
  resolved.forEach(key => counts.set(key, (counts.get(key) || 0) + 1));
  // Never give two distinct visible groups the same rank token.
  return resolved.map((key, i) => key && counts.get(key) === 1 ? key : legacyKey(categories[i]));
}

export function orderRoomCategories(
  categories: readonly string[], stored: unknown, resolveKey: (title: string) => string,
): string[] {
  const titles = [...new Set(categories)];
  if (!Array.isArray(stored) || stored.length === 0) return titles;
  const byKey = new Map(roomCategoryOrderKeys(titles, resolveKey).map((key, index) => [key, titles[index]]));
  // A title-only historical rank can survive if its catalog identity later loads.
  const legacyByKey = new Map(titles.map(title => [legacyKey(title), title]));
  const seen = new Set<string>();
  for (const key of stored) {
    if (typeof key !== 'string') continue;
    const title = byKey.get(key) ?? legacyByKey.get(key);
    if (title !== undefined) seen.add(title);
  }
  titles.forEach(title => seen.add(title));
  return [...seen];
}


/** Project child rank without changing legacy positional status fields or dropping duplicates. */
export function orderRoomChildren<T extends { id: string }>(items: readonly T[], stored: unknown): T[] {
  if (!Array.isArray(stored) || stored.length === 0) return [...items];
  const counts = new Map<string, number>();
  items.forEach(({id}) => counts.set(id, (counts.get(id) || 0) + 1));
  const ranks = new Map<string, number>();
  for (const id of stored) {
    if (typeof id === 'string' && counts.get(id) === 1 && !ranks.has(id)) ranks.set(id, ranks.size);
  }
  return [...items].sort((a, b) => (ranks.get(a.id) ?? ranks.size) - (ranks.get(b.id) ?? ranks.size));
}
