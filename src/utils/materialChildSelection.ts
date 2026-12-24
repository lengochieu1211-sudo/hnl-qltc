/** Parent-based material scope, never a multiplier. Missing key means dynamic
 * all; [] means parent only; a nonempty list is a stable explicit subset. */
export type MaterialChildSelectionMap=Record<string,string[]>;
const validId=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=160&&x!=='.'&&x!=='..'&&!/[\/\u0000-\u001f]/u.test(x)&&!['__proto__','constructor','prototype'].includes(x);
export function materialChildSelection(map:unknown,parentId:string|undefined):{mode:'all'|'main'|'subset'|'invalid';ids:string[]}{
 if(map===undefined||map===null)return {mode:'all',ids:[]};
 if(!map||typeof map!=='object'||Array.isArray(map))return{mode:'invalid',ids:[]};
 if(!parentId||!Object.prototype.hasOwnProperty.call(map,parentId))return{mode:'all',ids:[]};
 const ids=(map as Record<string,unknown>)[parentId];
 if(!Array.isArray(ids)||ids.length>256||ids.some(id=>!validId(id))||new Set(ids).size!==ids.length)return{mode:'invalid',ids:[]};
 return {mode:ids.length===0?'main':'subset',ids:[...ids]};
}
export function toggleMaterialChildSelection(map:MaterialChildSelectionMap,parentId:string,childId:string,availableIds:readonly string[],checked:boolean):MaterialChildSelectionMap{
 if(!validId(parentId)||!validId(childId)||!availableIds.includes(childId))return map;
 const choice=materialChildSelection(map,parentId);
 if(choice.mode==='invalid')return map;
 const chosen=new Set(choice.mode==='all'?availableIds:choice.ids);
 if(checked)chosen.add(childId);else chosen.delete(childId);
 const next={...map};
 if(chosen.size===availableIds.length&&availableIds.every(id=>chosen.has(id)))delete next[parentId];
 else next[parentId]=[...chosen].sort();
 return next;
}
/** Retain only currently selected parents; stale child IDs stay explicit and
 * fail closed rather than silently expanding a material to all children. */
export function pruneMaterialChildSelection(map:MaterialChildSelectionMap,parentIds:readonly string[]):MaterialChildSelectionMap{
 if(!map||typeof map!=='object'||Array.isArray(map))throw Error('Invalid child allocation map');
 return Object.fromEntries(Object.entries(map).filter(([id])=>validId(id)&&parentIds.includes(id)));
}
