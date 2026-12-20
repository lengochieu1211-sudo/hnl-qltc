import { collection, doc, FieldPath, getDocsFromServer, runTransaction, type Firestore } from 'firebase/firestore';
import { getWarehouseMaterialKey, getWarehouseSignedDelta, isActiveWarehouseLedgerItem, type WarehouseLedgerItem } from '../utils/warehouseLedgerMath';
import { normalizeUnit, areSameUnit } from '../utils/unitUtils';
import { resolveNormMaterialId, normalizeMaterialNameKey } from '../utils/inventoryUtils';

/** JSON restore: keep voucher and affected derived balance in ONE server transaction.
 * Existing inconsistencies are never silently repaired by a JSON import. */
type Row = Record<string, any>;
type Rows = Map<string, Row>;
type RestoreInput = {
  projectId: string; actorUid: string; actorEmail: string; now: number; authoritative: boolean;
  incoming: Row[]; incomingNorms?: Row[]; ledger: Rows; balances: Rows; norms: Rows; deviceId?: string; deviceName?: string;
};
const EPS = 1e-9;
const MAX_WRITES = 400;
const MAX_READS = 1200;
function fail(reason: string, id = ''): never {
  throw new Error('WAREHOUSE_JSON_RESTORE_BLOCKED: ' + reason + (id ? ' [' + id + ']' : '') + '. Đối chiếu kho trước khi nhập JSON; chưa ghi phiếu hoặc số dư kho.');
}
function finite(v: unknown): v is number { return typeof v === 'number' && Number.isFinite(v); }
function active(r: Row | undefined): boolean { return !!r && isActiveWarehouseLedgerItem(r as WarehouseLedgerItem); }
function rawKey(r: Row): string { return r.materialKey || getWarehouseMaterialKey(r as WarehouseLedgerItem); }
function checkId(id: unknown): string {
  if (typeof id !== 'string' || !id.trim() || id.includes('/') || id === '.' || id === '..') fail('ID không hợp lệ');
  return id;
}
function clock(r?: Row): number {
  const n = Number(r?.updatedAt || 0);
  if (!Number.isFinite(n) || n < 0) fail('updatedAt không hợp lệ', r?.id);
  return n;
}
function revision(r?: Row): number {
  const n = Number(r?.revision || 0);
  if (!Number.isInteger(n) || n < 0) fail('revision không hợp lệ', r?.id);
  return n;
}
function stockKind(r: Row) { return r.itemKind === 'equipment' ? 'equipment' : 'material'; }
function sameUnit(a: Row, b: Row) { return areSameUnit(a.unit, b.unit); }
function delta(r: Row) {
  if (!r.materialName?.trim?.() || !r.unit?.trim?.()) fail('Thiếu tên hoặc ĐVT', r.id);
  if (!finite(r.quantity)) fail('Số lượng phải là số hợp lệ', r.id);
  return getWarehouseSignedDelta(r as WarehouseLedgerItem);
}
function cleanTotal(value: number) {
  if (!Number.isFinite(value)) fail('Tổng kho không hợp lệ');
  return Math.abs(value) <= EPS ? 0 : value;
}
function totals(rows: Rows) {
  const result = new Map<string, { total: number; rows: Row[] }>();
  for (const [id,r] of rows) {
    if (!active(r)) continue;
    checkId(id);
    if (r.id !== undefined && r.id !== id) fail('ID phiếu khác ID tài liệu', id);
    const key = checkId(rawKey(r));
    const previous = result.get(key) || { total: 0, rows: [] };
    previous.total += delta(r);
    previous.rows.push(r);
    result.set(key, previous);
  }
  for (const g of result.values()) g.total = cleanTotal(g.total);
  return result;
}
function planCatalog(input: RestoreInput) {
  const final=new Map(input.norms), writes=new Map<string,Row>();
  if (!input.incomingNorms) return {final,writes};
  const seen = new Set<string>();
  for (const n of input.incomingNorms) {
    const id=checkId(n?.id);
    if (seen.has(id)) fail('Trùng ID định mức',id); seen.add(id);
    const current=input.norms.get(id);
    if (!input.authoritative && current && clock(current)>0 && clock(n)<=clock(current)) continue;
    const write={...n,id,deleted:false,deletedAt:null,deletedByUid:null,deletedBy:null,
      revision:Math.max(revision(n),revision(current)+1,1),
      updatedAt:input.authoritative?Math.max(input.now,clock(current)+1,clock(n)):clock(n)||input.now};
    writes.set(id,write);final.set(id,{...current,...write});
  }
  if(input.authoritative) for(const [id,current] of input.norms){
    if(seen.has(id)||current.deleted===true)continue;
    const ts=Math.max(input.now,clock(current)+1);
    const write={id,deleted:true,deletedAt:ts,deletedByUid:input.actorUid,deletedBy:input.actorUid,
      revision:Math.max(revision(current)+1,1),updatedAt:ts,updatedByUid:input.actorUid,
      updatedByEmail:input.actorEmail,updatedByDeviceId:input.deviceId||'',updatedByDeviceName:input.deviceName||''};
    writes.set(id,write);final.set(id,{...current,...write});
  }
  return {final,writes};
}
function identity(catalog: Rows) {
  const norms=[...catalog.values()].filter(active);
  const aliases=new Map<string,Set<string>>();
  const pairIds=new Map<string,Set<string>>();
  const idUnits=new Map<string,Set<string>>();
  const key=(name:string,unit:string)=>JSON.stringify([normalizeMaterialNameKey(name),normalizeUnit(unit)||unit]);
  const add=(m:Map<string,Set<string>>,k:string,v:string)=>{if(!m.has(k))m.set(k,new Set());m.get(k)!.add(v)};
  for(const n of norms){
    const mid=resolveNormMaterialId(n);
    if(!mid||!n.materialName||!n.unit)continue;
    for(const a of [mid,n.materialId,n.id,n.id?'MAT-'+n.id:null].filter(Boolean))add(aliases,String(a),mid);
    add(pairIds,key(n.materialName,n.unit),mid);
    add(idUnits,mid,normalizeUnit(n.unit)||n.unit);
  }
  return (r:Row): Row => {
    if(stockKind(r)==='equipment')return {...r,itemKind:'equipment',materialId:null,unit:normalizeUnit(r.unit)||r.unit};
    const unit=normalizeUnit(r.unit)||r.unit;
    const matching=pairIds.get(key(r.materialName,unit));
    if(matching && matching.size>1)fail('Tên + ĐVT có nhiều materialId',r.id);
    const explicit=r.materialId?String(r.materialId):'';
    const alias=explicit?aliases.get(explicit):undefined;
    if(alias && alias.size>1)fail('Alias vật tư không duy nhất',r.id);
    const mid=explicit?(alias?.size===1?[...alias][0]:explicit):(matching?.size===1?[...matching][0]:'');
    if(!mid||!idUnits.has(mid)||idUnits.get(mid)!.size!==1||!idUnits.get(mid)!.has(unit))fail('Không xác định duy nhất mã vật tư cùng ĐVT',r.id);
    if(matching?.size===1&&!matching.has(mid))fail('Mã vật tư mâu thuẫn tên và ĐVT',r.id);
    return {...r,itemKind:'material',materialId:mid,unit};
  };
}
function stable(value: any): string {
  // Compare the actual Firestore document, including revision/lifecycle, not just qty.
  const normalize=(x:any):any=>{
    if(x===null||typeof x!=='object')return x;
    if(typeof x.toJSON==='function')return normalize(x.toJSON());
    if(Array.isArray(x))return x.map(normalize);
    return Object.fromEntries(Object.keys(x).sort().map(k=>[k,normalize(x[k])]));
  };
  return JSON.stringify(normalize(value));
}
function transferLinked(r?: Row) { return !!r && (!!r.warehouseTransferId || String(r.sourceType||'').startsWith('project-transfer')); }

export function planWarehouseJsonRestore(input: RestoreInput) {
  const {ledger,balances,now,projectId,actorUid,actorEmail,authoritative}=input;
  const {final: catalog,writes: normWrites}=planCatalog(input);
  const canonicalize=identity(catalog);
  const next=new Map(ledger), voucherWrites=new Map<string,Row>(), touched=new Set<string>();
  const seen=new Set<string>();
  for(const incoming of input.incoming){
    const id=checkId(incoming?.id);
    if(seen.has(id))fail('Trùng ID phiếu JSON',id);seen.add(id);
    const old=ledger.get(id);
    if(!authoritative&&old&&clock(old)>0&&clock(incoming)<=clock(old))continue;
    if(transferLinked(old)||transferLinked(incoming)){
      // Existing linked vouchers cannot be rewritten independently of their counterpart.
      // A backup can retain a linked row, but never recreate or change its stock identity.
      if(old&&active(old)&&transferLinked(old)&&transferLinked(incoming)&&old.warehouseTransferId===incoming.warehouseTransferId&&old.sourceType===incoming.sourceType&&old.type===incoming.type&&old.quantity===incoming.quantity&&rawKey(old)===rawKey(incoming)&&sameUnit(old,incoming))continue;
      fail('Phiếu điều chuyển cần khôi phục đồng bộ hai dự án',id);
    }
    const normalized=canonicalize(incoming);
    const key=checkId(getWarehouseMaterialKey(normalized as WarehouseLedgerItem));
    if(incoming.materialKey&&incoming.materialKey!==key&&incoming.materialKey!==getWarehouseMaterialKey(incoming as WarehouseLedgerItem))fail('materialKey JSON mâu thuẫn',id);
    if(old&&active(old)){
      const oldKey=rawKey(old);
      if(oldKey!==getWarehouseMaterialKey(old as WarehouseLedgerItem))fail('Khóa lịch sử khác khóa tính',id);
      if(!sameUnit(old,normalized))fail('Không đổi ĐVT trên phiếu khi khôi phục',id);
      if(oldKey!==key)fail('Không tự chuyển mã vật tư của phiếu đang tồn tại',id);
      touched.add(oldKey);
    }
    // Maintain the existing monotonic room-auto restore behavior.
    const quantity=normalized.sourceType==='room-auto'?Math.max(Number(old?.quantity||0),Number(normalized.quantity||0)):normalized.quantity;
    const write:Row={...normalized,id,materialKey:key,quantity,deleted:false,deletedAt:null,deletedByUid:null,deletedBy:null,
      revision:Math.max(revision(incoming),revision(old)+1,1),updatedAt:Math.max(now,clock(old)+1,clock(incoming))};
    delta(write);
    voucherWrites.set(id,write);
    next.set(id,{...old,...write});
    touched.add(key);
  }
  if(authoritative){
    for(const [id,old] of ledger){
      if(seen.has(id)||!active(old))continue;
      if(transferLinked(old))fail('Không xóa riêng phiếu điều chuyển khi Ghi đè hoàn toàn',id);
      const key=checkId(rawKey(old));touched.add(key);
      const ts=Math.max(now,clock(old)+1);
      const write={id,deleted:true,deletedAt:ts,deletedByUid:actorUid,deletedBy:actorUid,revision:Math.max(revision(old)+1,1),updatedAt:ts,updatedByUid:actorUid,updatedByEmail:actorEmail};
      voucherWrites.set(id,write);next.set(id,{...old,...write});
    }
  }
  // Build totals from actual server ledger and planned final ledger, never the
  // unverified JSON's summary. Validate all keys on full replace, touched keys on merge.
  const before=totals(ledger),after=totals(next);
  const checked=new Set(touched);
  if(authoritative){for(const k of before.keys())checked.add(k);for(const k of after.keys())checked.add(k);for(const [k,b] of balances)if(finite(b.onHand)&&Math.abs(b.onHand)>EPS)checked.add(k)}
  const balanceWrites=new Map<string,Row>();
  for(const key of checked){
    const prior=before.get(key),final=after.get(key),balance=balances.get(key);
    const previous=prior?.total||0, target=final?.total||0;
    if(previous < -EPS || target < -EPS)fail('Tồn kho âm trước hoặc sau khôi phục',key);
    const rows=[...(prior?.rows||[]),...(final?.rows||[])];
    const sample=final?.rows[0]||prior?.rows[0];
    if(!sample) {
      if(!balance||!finite(balance.onHand)||Math.abs(balance.onHand)>EPS)fail('Số dư không có phiếu nguồn',key);
      continue;
    }
    const expected=getWarehouseMaterialKey(canonicalize(sample) as WarehouseLedgerItem);
    if(expected!==key)fail('Phiếu lịch sử không cùng khóa với danh mục',key);
    for(const r of rows){
      if(stockKind(r)!==stockKind(sample)||!sameUnit(r,sample)||getWarehouseMaterialKey(canonicalize(r) as WarehouseLedgerItem)!==key||rawKey(r)!==key)fail('Khóa có mã/ĐVT không thống nhất',key);
    }
    // Reject a separate historical key for the same physical material (rather than
    // copying stock to a new key and risking double credit).
    for(const [other,g] of before){
      if(other===key)continue;
      for(const r of g.rows){
        if(stockKind(r)!==stockKind(sample))continue;
        const sameId=stockKind(sample)==='material'&&!!sample.materialId&&r.materialId===sample.materialId;
        const sameName=normalizeMaterialNameKey(sample.materialName)===normalizeMaterialNameKey(r.materialName)&&sameUnit(r,sample);
        if(sameId||sameName)fail('Có khóa kho lịch sử khác cùng định danh',key);
      }
    }
    for(const [other,b] of balances){
      if(other===key||!finite(b.onHand)||Math.abs(b.onHand)<=EPS||stockKind(b)!==stockKind(sample))continue;
      if((stockKind(sample)==='material'&&!!sample.materialId&&b.materialId===sample.materialId)||(normalizeMaterialNameKey(sample.materialName)===normalizeMaterialNameKey(b.materialName)&&sameUnit(b,sample)))fail('Có số dư khác cùng định danh',key);
    }
    if(balance){
      if(balance.id!==key||balance.projectId!==projectId||balance.renamedTo||!finite(balance.onHand)||balance.onHand < -EPS||!sameUnit(balance,sample)||stockKind(balance)!==stockKind(sample)||!finite(balance.revision)||balance.revision<1)fail('Số dư cũ không hợp lệ hoặc chuyển hướng',key);
      if(stockKind(sample)==='material'&&String(balance.materialId||'')!==String(sample.materialId||''))fail('materialId số dư khác phiếu',key);
      if(Math.abs(balance.onHand-previous)>EPS)fail('Số dư cũ không khớp sổ phiếu; cần audit riêng',key);
    }else if(Math.abs(previous)>EPS)fail('Thiếu bản ghi số dư hiện hữu; cần phục hồi riêng',key);
    if(touched.has(key)){
      balanceWrites.set(key,{id:key,projectId,itemKind:stockKind(sample),materialId:stockKind(sample)==='equipment'?null:sample.materialId||null,materialName:balance?.materialName||sample.materialName,unit:balance?.unit||sample.unit,onHand:cleanTotal(target),revision:Math.max(revision(balance)+1,1),updatedAt:Math.max(now,clock(balance)+1),updatedByUid:actorUid});
    }
  }
  if(voucherWrites.size+balanceWrites.size+normWrites.size>MAX_WRITES)fail('Vượt giới hạn khôi phục kho nguyên tử (400 ghi); cần công cụ khôi phục có kiểm soát');
  return {voucherWrites,balanceWrites,normWrites,checked};
}

export async function restoreWarehouseJsonAtomic(opts: {
  db: Firestore; projectId: string; actorUid: string; actorEmail: string;
  authoritative: boolean; incoming: Row[]; incomingNorms?: Row[]; sanitize: (row: Row)=>Row;
  sanitizeNorm: (row: Row)=>Row; deviceId: string; deviceName: string;
}): Promise<void> {
  const {db,projectId,actorUid,actorEmail,authoritative,sanitize}=opts;
  if(!actorUid)fail('Thiếu phiên đăng nhập đã xác minh');
  const collectionNames=['inventory','inventory_balances','material_norms'] as const;
  const snapshots=await Promise.all(collectionNames.map(c=>getDocsFromServer(collection(db,'projects',projectId,c))));
  const maps=snapshots.map(s=>new Map(s.docs.map(d=>[d.id,d.data() as Row])));
  const [ledger,balances,norms]=maps;
  const input={projectId,actorUid,actorEmail,now:Date.now(),authoritative,incoming:opts.incoming.map(sanitize),incomingNorms:opts.incomingNorms?.map(opts.sanitizeNorm),ledger,balances,norms,deviceId:opts.deviceId,deviceName:opts.deviceName};
  const plan=planWarehouseJsonRestore(input);
  // Each old voucher and catalog row, all old balances, and every potentially new
  // write target are read again inside the transaction. A concurrent normal voucher
  // also increments its balance revision, so changes between snapshot and commit
  // fail closed; do not retry with a stale preview.
  const ids=[
    new Set([...ledger.keys(),...plan.voucherWrites.keys()]),
    new Set([...balances.keys(),...plan.checked,...plan.balanceWrites.keys()]),
    new Set([...norms.keys(),...(opts.incomingNorms||[]).map(n=>checkId(n.id))]),
  ];
  if(ids.reduce((n,s)=>n+s.size,0)>MAX_READS)fail('Vượt giới hạn đọc đối chiếu an toàn (1200)');
  await runTransaction(db,async tx=>{
    for(let i=0;i<collectionNames.length;i++){
      await Promise.all([...ids[i]].map(async id=>{
        const snap=await tx.get(doc(db,'projects',projectId,collectionNames[i],id));
        const expected=maps[i].get(id);
        if(snap.exists()!==!!expected||(snap.exists()&&stable(snap.data())!==stable(expected)))fail('Dữ liệu thay đổi trong lúc khôi phục; tải lại và thử lại',id);
      }));
    }
    for(const [id,w] of plan.voucherWrites)tx.set(doc(db,'projects',projectId,'inventory',id),sanitize(w),{merge:true});
    for(const [id,w] of plan.balanceWrites)tx.set(doc(db,'projects',projectId,'inventory_balances',id),sanitize(w),{merge:true});
    for(const [id,w] of plan.normWrites)tx.set(doc(db,'projects',projectId,'material_norms',id),w,{mergeFields:Object.keys(w).map(key=>new FieldPath(key))});
  },{maxAttempts:1});
}
