import { normalizeMaterialNameKey } from './inventoryUtils';
import { normalizeUnit } from './unitUtils';
import { planMissingEquipmentOrder } from './equipmentRestoreOrder';
import type { EquipmentCatalogRecord } from '../lib/equipmentCatalog';

const identity=(s:unknown)=>normalizeMaterialNameKey(String(s??''));
const unitKey=(s:unknown)=>normalizeUnit(String(s??''))||String(s??'');
type LedgerEntry={itemKind?:unknown;materialName?:unknown;unit?:unknown};

/** Validate the complete missing-only batch before any project/auxiliary write.
 * Keep historical voucher units, even for deleted vouchers; never convert stock. */
export function planEquipmentRestore(saved:readonly EquipmentCatalogRecord[],live:readonly EquipmentCatalogRecord[],
 ledger:readonly LedgerEntry[],balances:readonly LedgerEntry[]){
 const ids=new Set(live.map(r=>r.id));
 const missing=saved.filter(r=>!ids.has(r.id)&&r.deletedAt==null&&r.trashDiscardedAt==null);
 const skippedArchived=saved.filter(r=>!ids.has(r.id)&&(r.deletedAt!=null||r.trashDiscardedAt!=null)).length;
 const units=new Map<string,Set<string>>();
 for(const row of [...ledger,...balances]){
  if(row.itemKind!=='equipment')continue;
  const k=identity(row.materialName);if(!k)continue;
  const set=units.get(k)||new Set<string>();set.add(unitKey(row.unit));units.set(k,set);
 }
 const labels=new Map<string,string>();
 for(const row of live){
  if(row.deletedAt!=null)continue;
  for(const label of [row.name,row.displayName||row.name]){
   const k=identity(label);if(!labels.has(k))labels.set(k,row.id);
  }
 }
 for(const row of missing){
  const name=String(row.name||'').trim(),display=String(row.displayName||name).trim();
  const u=unitKey(String(row.unit||'').trim());
  // The normal writer truncates these fields. Refuse an ambiguous identity instead.
  if(!name||name.length>180||!display||display.length>180||!u||String(row.unit).trim().length>60)
   throw Error('Thiết bị trong bản sao có tên/ĐVT không hợp lệ: '+name);
  for(const label of [name,display]){
   const k=identity(label),holder=labels.get(k);
   if(!k||(holder&&holder!==row.id))throw Error('Thiết bị trong bản sao trùng tên/nhãn hiện hành: '+label);
   if(units.has(k)&&k!==identity(name))throw Error('Tên hiển thị thiết bị trùng phiếu kho khác: '+label);
   labels.set(k,row.id);
  }
  const historical=units.get(identity(name));
  if(historical&&!historical.has(u))throw Error('Thiết bị “'+name+'” không khớp ĐVT lịch sử kho: '+[...historical].join(', '));
 }
 return {missing:planMissingEquipmentOrder(missing,live),protectedCount:saved.filter(r=>ids.has(r.id)).length,skippedArchived};
}
