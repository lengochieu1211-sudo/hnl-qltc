import assert from 'node:assert/strict';
import {parseChildRateInput,validRateExpression,rateInput,sameRateValue} from '../src/utils/childRateExpression.ts';
import {readChildCatalogBackupProject, planMissingChildCatalogRestore} from '../src/utils/projectChildCatalog.ts';
import {makeTeamRateBackupProject,readTeamRateBackup,planTeamRateRestore} from '../src/utils/projectTeamRateBackup.ts';
import {collectTeamRateItems,makeTeamRateStageRef,selectTeamRates} from '../src/utils/projectTeamRates.ts';
const f=parseChildRateInput('=6.000 × 2','dot_comma');
assert.deepEqual(f,{amount:12000,expression:'=6.000 × 2',expressionPreset:'dot_comma'});
assert.deepEqual(parseChildRateInput(rateInput(f),'comma_dot',f),f);
assert.deepEqual(parseChildRateInput('12000','comma_dot',f),{amount:12000});
assert.equal(sameRateValue(f,parseChildRateInput('12000','comma_dot')),false);
assert.equal(sameRateValue(f,parseChildRateInput('3000*4','comma_dot')),false);
assert.equal(sameRateValue(f,{...f}),true);
assert.deepEqual(parseChildRateInput('','comma_dot',f),{amount:null});
assert.deepEqual(parseChildRateInput('0','comma_dot'),{amount:0});
assert.deepEqual(parseChildRateInput('1-1','comma_dot'),{amount:0,expression:'1-1',expressionPreset:'comma_dot'});
for(const raw of ['alert(1)','1/0','1.5','-5','1**5','1e5','1+'.repeat(100)+'1','1000000000001','1+\n2','1+\t2']) assert.equal(parseChildRateInput(raw,'comma_dot'),undefined,raw);
assert.equal(validRateExpression(12000,'6000*2','comma_dot'),true);
assert.equal(validRateExpression(12001,'6000*2','comma_dot'),false);
assert.equal(validRateExpression(12000,'6000*2',undefined),false);
assert.equal(validRateExpression(null,'6000*2','comma_dot'),false);
const item={id:'child',parentId:'parent',name:'Khung',originName:'Khung',unit:'m²',archived:false,revision:1};
const rate={childId:item.id,parentId:item.parentId,unit:item.unit,revision:2,...f};
const saved={projectId:'p',items:[item],rates:[rate]};
const raw=(s=saved)=>({projectChildCatalogBackup:{schemaVersion:1,projects:[s]}});
assert.deepEqual(readChildCatalogBackupProject(raw(),'p'),saved);
assert.throws(()=>readChildCatalogBackupProject(raw({...saved,rates:[{...rate,amount:7}]}),'p'));
assert.deepEqual(planMissingChildCatalogRestore(saved,{projectId:'p',items:[item],rates:[]},new Set(['parent'])).rates,[rate]);
const stageRef=makeTeamRateStageRef('room','sub');
const record={id:'current-'+'a'.repeat(64),kind:'current',categoryId:'parent',childName:'Khung',originChildName:'Khung',unit:'m²',createdAtMs:1,stageRefs:[stageRef],revision:1,...f};
const items=collectTeamRateItems([{workCategoryId:'parent',workCategoryName:'Trần',name:'Khung',unit:'m²',stageRef}]);
const teamRaw={teamPaymentRateBackup:{schemaVersion:1,projects:[makeTeamRateBackupProject('p',[record])]}};
assert.deepEqual(readTeamRateBackup(teamRaw,'p'),[record]);
assert.equal(planTeamRateRestore([record],[{...record,expression:'3000*4',expressionPreset:'comma_dot'}],items)[0].status,'keep');
assert.throws(()=>makeTeamRateBackupProject('p',[{...record,amount:1}]));
assert.equal([...selectTeamRates([record],items).values()][0],12000);
console.log('PASS original rate formula: safe arithmetic, locale retention, same-value edits, zero/null, backups, numeric payment');
// Exact decimal arithmetic: binary rounding must neither reject whole VND
// amounts nor accidentally accept genuinely fractional ones.
for(const [raw,preset,amount] of [['0,29*100','dot_comma',29],['(0,1+0,2)*100','dot_comma',30],['0.29*100','comma_dot',29],['(0.1+0.2)*100','comma_dot',30],['1/3*3','dot_comma',1],['1000000000000/2*2','dot_comma',1000000000000]]){
  const saved=parseChildRateInput(raw,preset);
  assert.deepEqual(saved,{amount,expression:raw,expressionPreset:preset});
  assert.equal(validRateExpression(amount,raw,preset),true);
  assert.deepEqual(parseChildRateInput(rateInput(saved),preset==='dot_comma'?'comma_dot':'dot_comma',saved),saved);
}
for(const raw of ['1/3','0,29*10','1000000000000+0,00001','0,999999999999999999999','1,000000000000000000001','1/0','1000000000000+1']){
  assert.equal(parseChildRateInput(raw,'dot_comma'),undefined,raw);
}
// Old persisted price/formula remains readable, but new fractional input rejects.
const historical={amount:1,expression:'1,000000000000000000001+0',expressionPreset:'dot_comma'};
assert.equal(validRateExpression(historical.amount,historical.expression,historical.expressionPreset),true);
assert.deepEqual(parseChildRateInput(historical.expression,'dot_comma',historical),historical);
assert.equal(parseChildRateInput(historical.expression,'dot_comma'),undefined);
console.log('PASS exact VND rational arithmetic, saved legacy expression preserved, fractional and overflow rejected');
