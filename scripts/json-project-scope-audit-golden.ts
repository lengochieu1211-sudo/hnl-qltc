import assert from 'node:assert/strict';
import { extractProjectsFromImportData, normalizeImportedData } from '../src/utils/dataNormalizer';
const MAIN='proj_source';
const OTHER='proj_other';
const COPY='proj_copy';
const stock=(id:string,quantity:number)=>({id,quantity});
const projectList=[{id:'default',name:'Default'},{id:MAIN,name:'Source'},{id:OTHER,name:'Other'}];
const dump={
  construction_projects_list:JSON.stringify(projectList),
  active_project_id: MAIN,
  construction_inventory:JSON.stringify([stock('DEFAULT',47)]),
  construction_inventory_proj_source:JSON.stringify([stock('SOURCE',2)]),
  construction_inventory_proj_other:JSON.stringify([stock('OTHER',9)]),
  construction_contractor:'Default contractor',
  construction_contractor_proj_source:'',
  construction_updated_at_proj_source:'1704100000000',
  construction_shared_settings_proj_source:JSON.stringify({trash:{enabled:true}}),
  construction_tombstones_proj_source:JSON.stringify({inventory_old:1704100000000}),
  projectPhotoData:{[MAIN]:{'photo-source':'data:image/png;base64,AA=='},[OTHER]:{'photo-other':'data:image/png;base64,AQ==' }},
};
const all=extractProjectsFromImportData(dump);
const projects=Object.fromEntries(all.map(c=>[c.id,c.normalizedData]));
assert.equal(all.length,3);
assert.equal(projects.default.inventory[0].quantity,47);
assert.equal(projects[OTHER].inventory[0].quantity,9);
const source=projects[MAIN];
assert.equal(source.inventory[0].quantity,2);
assert.equal(normalizeImportedData({...source,projectName:'Clone'},COPY).inventory[0].quantity,2);
assert.equal(source.updatedAt,1704100000000);
assert.equal(source.contractorName,'');
assert.deepEqual(source.sharedSettings,{trash:{enabled:true}});
assert.deepEqual(source.tombstones,{inventory_old:1704100000000});
assert.ok(!('projectPhotoData' in source));
assert.ok(!Object.keys(source).some(k=>k.startsWith('construction_') || k==='active_project_id'));
const partial={...dump};
Reflect.deleteProperty(partial,'construction_inventory_proj_source');
Reflect.deleteProperty(partial,'construction_contractor_proj_source');
const incomplete=normalizeImportedData(partial,MAIN);
assert.ok(!('inventory' in incomplete));
assert.ok(!('contractorName' in incomplete));
assert.deepEqual(normalizeImportedData({...dump,construction_inventory_proj_source:'[]'},MAIN).inventory,[]);
const compatible=normalizeImportedData({schemaVersion:4,project:{id:MAIN},data:{inventory:[stock('SNAPSHOT',8)],photoData:{a:'data:image/png;base64,AA=='}}},COPY);
assert.equal(compatible.inventory[0].quantity,8);
assert.deepEqual(compatible.photoData,{a:'data:image/png;base64,AA=='});
assert.equal(normalizeImportedData({projectId:MAIN,inventoryList:[stock('LEGACY',5)]},MAIN).inventory[0].quantity,5);
console.log('PASS: project-scoped JSON projection, independent copy, missing vs empty, legacy/v4 and metadata isolation');
