import type { InventoryItem } from '../types';
import { dateToTimestamp, naturalCompare } from './sortUtils';

export type WarehouseJournalSortKey = 'date' | 'material' | 'location' | 'handler';

/** Sort the full immutable ledger once per sort/data change. Filtering the sorted
 * result preserves the same stable order and avoids re-sorting on each keystroke.
 * Parse each date and resolve each display name at most once per sort.
 * No data mutation or cache shared across projects/accounts. */
export function sortWarehouseJournal(
  inventory: InventoryItem[],
  key: WarehouseJournalSortKey,
  order: 'asc' | 'desc',
  displayName: (item: InventoryItem) => string,
  readCache?: { newestFor: (rows: InventoryItem[]) => InventoryItem[] },
): InventoryItem[] {
  if (readCache && key === 'date' && order === 'desc') return readCache.newestFor(inventory);
  const dates = new Map<string, number>();
  const names = new Map<InventoryItem, string>();
  const dateValue = (date: string) => {
    if (!dates.has(date)) dates.set(date, dateToTimestamp(date));
    return dates.get(date)!;
  };
  const nameValue = (item: InventoryItem) => {
    if (!names.has(item)) names.set(item, displayName(item));
    return names.get(item)!;
  };
  return inventory.slice().sort((a, b) => {
    let result: number;
    switch (key) {
      case 'material': result = naturalCompare(nameValue(a), nameValue(b)); break;
      case 'location': result = naturalCompare(a.location, b.location); break;
      case 'handler': result = naturalCompare(a.handler, b.handler); break;
      case 'date':
      default: result = dateValue(a.date) - dateValue(b.date); break;
    }
    if (order === 'desc') result = -result;
    if (result !== 0) return result;
    return naturalCompare(a.id, b.id);
  });
}
