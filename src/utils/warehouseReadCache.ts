import type { InventoryItem, MaterialNorm } from '../types';
import { calculateStockSummary, type MaterialStockSummary } from './inventoryUtils';
import { sortWarehouseJournal } from './warehouseJournalSort';

/** A single App-owned, lazy, read-only cache for one immutable ledger snapshot.
 * No global cache, disk writes, subscriptions, or additional network reads.
 * Discard this instance on account/project/role or source-reference changes.
 * Never reuse it for edit previews, material-name sorting, or another snapshot. */
export function createWarehouseReadCache(inventory: InventoryItem[], norms: MaterialNorm[]) {
  let stock: MaterialStockSummary[] | undefined;
  let newest: InventoryItem[] | undefined;
  return {
    stockFor(rows: InventoryItem[], materialNorms: MaterialNorm[]) {
      if (rows !== inventory || materialNorms !== norms) return calculateStockSummary(rows, materialNorms);
      return stock ??= calculateStockSummary(inventory, norms);
    },
    newestFor(rows: InventoryItem[]) {
      if (rows !== inventory) return sortWarehouseJournal(rows, 'date', 'desc', item => item.materialName);
      return newest ??= sortWarehouseJournal(inventory, 'date', 'desc', item => item.materialName);
    },
  };
}
export type WarehouseReadCache = ReturnType<typeof createWarehouseReadCache>;
