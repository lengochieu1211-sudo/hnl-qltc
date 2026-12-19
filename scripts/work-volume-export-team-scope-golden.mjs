import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const helper = read('src/utils/workVolumeTeamScope.ts');
const predicateSource=helper.match(/export function buildWorkVolumeTeamScope\([\s\S]*?\n\): WorkVolumeTeamPredicate \{\n([\s\S]*)\n}/)?.[1];
assert.ok(predicateSource);
const js=predicateSource.replace('new Map<string, Set<string>>()','new Map()').replaceAll('new Set<string>()','new Set()');
const build = new Function('teams','selectedIds','normalizeLinkText','rooms',js);
const teams=[{id:'a',name:'Đội A'},{id:'b',name:'Đội B'},{id:'c',name:'Đội C'},{id:'d',name:'Đội A'}];
const normalize=val=>String(val??'').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
const match=build(teams,['a','b'],normalize,[]);
const withEvidence=build(teams,['a','b'],normalize,[{subItems:[{teamId:'b',assignedTeam:'Đội B'}]}]);
assert.equal(withEvidence(undefined,'Đội B'),false);
assert.equal(withEvidence('b','Đội B'),true);
const deletedEvidence=build(teams,['b'],normalize,[{deletedAt:1,teamId:'b',assignedTeam:'Đội B'}]);
assert.equal(deletedEvidence(undefined,'Đội B'),true);
const fixture=[['a','Đội A',40],['b','Đội B',40],['c','Đội A',40],['','Đội A',40]];
assert.equal(fixture.filter(([id,name])=>match(id,name)).reduce((sum,[,,q])=>sum+q,0),80);
assert.equal(match(undefined,'Đội B'),true);
assert.equal(match('unknown','Đội B'),false);
const pdf=read('src/components/ExportPdfModal.tsx');
assert.match(pdf,/workVolumeTeamScope = allTeamsSelected \? undefined : buildWorkVolumeTeamScope\(teams, selectedTeamIds, roomProgressList\)/);
assert.match(pdf,/computeWorkVolumeDetailBreakdown\([\s\S]*?scopedFloorPlans,\s*workVolumeTeamScope,/);
assert.equal((pdf.match(/workVolumeTeamFilter: workVolumeTeamScope/g)||[]).length,2);
assert.doesNotMatch(pdf,/selectedTeamForScope/);
const xlsx=read('src/utils/excelExport.ts');
assert.equal((xlsx.match(/return detail.rows.length \? \[\{ \.\.\.item, actual: detail.totalActual \}\]/g)||[]).length,2);
assert.equal((xlsx.match(/const volumeData = scopedWorkVolumes.map/g)||[]).length,2);
assert.match(xlsx,/room, params.workVolumes, item,[^\n]+params.teamFilter/);
assert.equal((xlsx.match(/applyWorkVolumeInputFormulas\(wsVolumes, scopedWorkVolumes, canFinancials\)/g)||[]).length,2);
const scopeBlocks=[...xlsx.matchAll(/const scopedWorkVolumes = ([\s\S]*?)\n    const volumeData/g)];
assert.equal(scopeBlocks.length,2);
const formulaBody=xlsx.match(/function applyWorkVolumeInputFormulas\([\s\S]*?\n\) \{\n([\s\S]*?)\n}/)?.[1];
assert.ok(formulaBody);
for (const [,scope] of scopeBlocks) {
  const data=[{id:'a',planned:4,inputExpressions:{planned:'=2*2'}},{id:'b',planned:9,inputExpressions:{planned:'=3*3'}}];
  const scoped=new Function('params','computeWorkVolumeDetailBreakdown','return '+scope)(
    {workVolumeTeamFilter:()=>true,workVolumes:data}, item=>({rows:item.id==='b'?[{}]:[], totalActual:8})
  );
  const ws={};
  new Function('ws','items','canFinancials','findWorksheetHeaderColumn','setUserInputNumericFormula',formulaBody)(
    ws,scoped,false,()=>1,(sheet,row,col,formula,value)=>{sheet[row+':'+col]=[formula,value];}
  );
  assert.deepEqual(scoped.map(({id,actual})=>[id,actual]),[['b',8]]);
  assert.deepEqual(ws,{'1:1':['=3*3',9]});
}
console.log('PASS: A+B sums 80; authoritative and ambiguous legacy team scope reaches PDF and both Excel entry points');
