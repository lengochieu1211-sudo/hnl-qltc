import assert from 'node:assert/strict';
import {buildCrewDailyIdentityResolver} from '../src/utils/crewUtils.ts';
const team={id:'a',name:'Đội A'};
const day='2026-12-19';
const stable={id:'1',date:day, teamId:'a',teamName:'Đội A',workers:5,group:'G1',floor:'F1'};
const legacy={...stable,id:'2',teamId:undefined,teamName:' ĐỘI A '};
const scope=(row:typeof stable | typeof legacy)=>row.group || undefined;
const totals=(rows:(typeof stable|typeof legacy)[], teams:typeof team[], byFloor=false)=>{
 const resolve=buildCrewDailyIdentityResolver(rows,teams,scope);
 const bins=new Map<string, number>();
 for(const row of rows){ const key=(byFloor?row.floor+':':'')+resolve(row);bins.set(key,Math.max(bins.get(key)||0,row.workers)); }
 return [Array.from(bins.values()).reduce((a,b)=>a+b,0),bins.size];
};
assert.deepEqual(totals([stable,legacy],[team]),[5,1]);
assert.deepEqual(totals([stable,legacy],[team],true),[5,1]);
assert.deepEqual(totals([stable,{...legacy,teamId:'b'}],[team,{...team,id:'b'}]),[10,2]);
assert.deepEqual(totals([stable,legacy],[team,{...team,id:'b'}]),[10,2]);
assert.deepEqual(totals([stable,{...legacy,group:'G2'}],[team]),[10,2]);
assert.deepEqual(totals([stable,{...legacy,date:'2026-12-20'}],[team]),[10,2]);
assert.deepEqual(totals([stable,{...legacy,group:''}],[team]),[10,2]);
assert.deepEqual(totals([stable,{...legacy,teamId:'b'},legacy],[team]),[15,3]);
assert.deepEqual(totals([stable,{...legacy,floor:'F2'}],[team],true),[10,2]);
console.log('PASS 9 assertions: daily/floor dedup, stable IDs, ambiguous names, day/Khu boundaries, and separate floors');
