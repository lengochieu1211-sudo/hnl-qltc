import assert from 'node:assert/strict';
import type {MaterialNorm,WorkVolume} from '../src/types';
import type {ProjectChildCatalogItem} from '../src/utils/projectChildCatalog';
import {planMaterialNormCopies,planWorkVolumeCopies} from '../src/utils/crossProjectCatalogCopy';
import {validateMaterialNormCatalog} from '../src/utils/linkageIntegrity';
import {materialChildSelection} from '../src/utils/materialChildSelection';
const p=(id:string,title='Trần',unit='m²'):WorkVolume=>({id,workCategoryId:id,title,unit,category:'Trần',floor:'Nguồn',floorId:'sourceFloor',floorIds:['sourceFloor'],planned:200,actual:50,unitPrice:100, status:'Đang thi công',inputExpressions:{planned:'100*2',unitPrice:'20*5'},subItems:['Khung'],order:20,revision:9,createdByUid:'old-user',updatedByUid:'old-user'});
const c=(id:string,parentId:string,name='Khung',unit='m²',archived=false):ProjectChildCatalogItem=>({id,parentId,name,originName:name,unit,archived,revision:1});
const srcWorks=[p('A'),p('B','Vách')],targetWorks=[p('X'),p('Y','Vách')];
const sourceChildren=[c('a','A'),c('a2','A','Tấm')],targetChildren=[c('x','X','Khung','m2'),c('x2','X','Tấm'),c('y','Y')];
const norm:MaterialNorm={id:'source-norm',materialId:'source-material',materialName:'Sắt hộp',category:'Khung',unit:'Thanh',workCategory:'Trần',workCategoryId:'A',workCategories:['Trần'],workCategoryIds:['A'],workCategoryChildCatalogIdsById:{A:['a']},workCategoryNormsById:{A:2},normBasisUnit:'m²',unitNormPerM2:1,quotaQuantity:300,inputExpressions:{'workCategoryNorm:A':'1+1'},revision:20,createdByUid:'source-owner',createdAt:5};
let seq=0;
const run=(n=norm,opts:{children?:ProjectChildCatalogItem[],target?:ProjectChildCatalogItem[],works?:WorkVolume[],targetNorms?:MaterialNorm[],targetWorks?:WorkVolume[],template?:boolean}={})=>planMaterialNormCopies([{norm:n,works:opts.template?undefined:opts.works??srcWorks,children:opts.children??sourceChildren}],opts.targetWorks??targetWorks,opts.target??targetChildren,opts.targetNorms??[],()=>String(++seq),100);
const result=run(); assert.equal(result.skipped.length,0);assert.equal(result.rows.length,1);
const n=result.rows[0];assert.deepEqual(n.workCategoryChildCatalogIdsById,{X:['x']});assert.deepEqual(n.workCategoryNormsById,{X:2});assert.equal(n.materialId?.startsWith('MAT-LEGACY-'),true);assert.equal(n.quotaQuantity,0);assert.equal(n.createdByUid,undefined);assert.equal(n.inputExpressions,undefined);assert.equal(n.revision,1);
const main=run({...norm,workCategoryChildCatalogIdsById:{A:[]}}).rows[0];assert.equal(materialChildSelection(main.workCategoryChildCatalogIdsById,'X').mode,'main');
const all=run({...norm,workCategoryChildCatalogIdsById:{}}).rows[0];assert.equal(materialChildSelection(all.workCategoryChildCatalogIdsById,'X').mode,'all');
const templateMain=run({...norm,workCategoryChildCatalogIdsById:{A:[]}},{template:true}).rows[0];assert.deepEqual(templateMain.workCategoryChildCatalogIdsById,{X:[]});assert.deepEqual(templateMain.workCategoryNormsById,{X:2});
const templateAll=run({...norm,workCategoryChildCatalogIdsById:{}},{template:true}).rows[0];assert.deepEqual(templateAll.workCategoryNormsById,{X:2});assert.equal(materialChildSelection(templateAll.workCategoryChildCatalogIdsById,'X').mode,'all');
assert.equal(run({...norm,workCategoryChildCatalogIdsById:{}},{template:true,targetWorks:[p('X','Trần','m')]}).rows.length,0);
assert.equal(run(norm,{targetWorks:[p('X'),p('X3','Trần','m')]}).rows[0].workCategoryId,'X');
assert.equal(run({...norm,workCategoryChildCatalogIdsById:{}},{template:true,targetWorks:[p('X'),p('X3','Trần','m')]}).rows.length,0);

for(const [label,opt] of [
 ['missing-source',{children:[]}],['archived-source',{children:[c('a','A','Khung','m²',true)]}],['wrong-parent-source',{children:[c('a','B')]}],
 ['missing-target',{target:[]}],['archived-target',{target:[c('x','X','Khung','m²',true)]}],['wrong-unit-target',{target:[c('x','X','Khung','m')]}],
 ['wrong-parent-target',{target:[c('x','Y')]}],['duplicate-target',{target:[c('x','X'),c('x3','X')]}],['duplicate-id-target',{target:[c('x','X'),c('x','Y')]}],
 ['wrong-parent-unit',{targetWorks:[p('X','Trần','m')]}],['ambiguous-parent',{targetWorks:[p('X'),p('X2')]}],
 ['missing-parent',{targetWorks:[p('Y','Vách')]}],['old-template',{template:true}]
] as const){const r=run(norm,opt as any);assert.equal(r.rows.length,0,label);assert.equal(r.skipped.length,1,label);}
const existing={...n,id:'existing',materialId:'target-material',quotaQuantity:100,workCategoryChildCatalogIdsById:{X:[]},workCategoryNormsById:{X:9}};
const protectedCopy=run(norm,{targetNorms:[existing]});assert.equal(protectedCopy.rows.length,0);assert.equal(existing.workCategoryNormsById.X,9);assert.deepEqual(existing.workCategoryChildCatalogIdsById,{X:[]});
const disjoint={...existing,workCategoryId:'Y',workCategoryIds:['Y'],workCategory:'Vách',workCategories:['Vách'],workCategoryChildCatalogIdsById:{Y:[]},workCategoryNormsById:{Y:9}};
const added=run(norm,{targetNorms:[disjoint]}).rows[0];assert.equal(added.materialId,'target-material');assert.deepEqual(added.workCategoryChildCatalogIdsById,{X:['x']});assert.equal(disjoint.quotaQuantity,100);assert.deepEqual(validateMaterialNormCatalog([disjoint,added],targetWorks),[]);
const dup=planMaterialNormCopies([{norm,works:srcWorks,children:sourceChildren},{norm,works:srcWorks,children:sourceChildren}],targetWorks,targetChildren,[],()=>String(++seq),100);assert.equal(dup.rows.length,1);assert.equal(dup.skipped.length,1);
const w=planWorkVolumeCopies([p('A')],[],()=> 'fresh',100).rows[0];assert.deepEqual(w,{id:'fresh',workCategoryId:'fresh',title:'Trần',unit:'m²',category:'Trần',floor:'Toàn công trình',floorIds:[],planned:0,actual:0,unitPrice:0,status:'Chưa thi công',createdAt:100,updatedAt:100,revision:1,deletedAt:null});
assert.equal(planWorkVolumeCopies([p('A')],targetWorks,()=> 'fresh',100).rows.length,0);
assert.equal(planWorkVolumeCopies([p('A'),p('A2')],[],()=>String(++seq),100).rows.length,1);
console.log('CROSS PROJECT CATALOG COPY GOLDEN PASS — whitelist, source→target ID map, ALL/main/subset, 13 blocked shapes, existing matched/disjoint, dedup');
