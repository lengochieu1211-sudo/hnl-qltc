/** Missing-only metadata restoration; existing rows are never reordered. */
export function planMissingEquipmentOrder<T extends {id:string;order?:number}>(missing:readonly T[],existing:readonly {id:string;order?:unknown;deletedAt?:unknown}[]):Array<T&{restoreOrder?:number}> {
 const occupied=new Set(existing.filter(row=>row.deletedAt==null&&typeof row.order==='number'&&Number.isSafeInteger(row.order)&&row.order>0).map(row=>row.order as number));
 const sorted=[...missing].sort((a,b)=>(a.order??Infinity)-(b.order??Infinity)||a.id.localeCompare(b.id));
 // Preserve relative order among restored rows; choose the first vacant
 // rank at or after the original, never move an existing ranked item.
 const ranks=new Map<string,number>();
 let last=0;
 for(const row of sorted)if(row.order!==undefined){
    let rank=Math.max(last+1,row.order);
    while(occupied.has(rank)&&rank<Number.MAX_SAFE_INTEGER)rank++;
    if(!Number.isSafeInteger(rank)||occupied.has(rank))throw Error('Không còn thứ tự thiết bị hợp lệ.');
    ranks.set(row.id,rank);occupied.add(rank);last=rank;
 }
 return sorted.map(row=>({...row,...(ranks.has(row.id)?{restoreOrder:ranks.get(row.id)}:{})}));
}
