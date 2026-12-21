import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {collectTeamRateItems, teamRateKey, teamRateDayStart, teamRateVietnamDate,
  selectTeamRates, type TeamRateVersion} from '../src/utils/projectTeamRates';
import {appendTeamPaymentSheet, serializeTeamPaymentWorkbook} from '../src/utils/teamPaymentExcel';
import {buildTeamPaymentForm, type TeamPaymentOptions} from '../src/utils/teamPaymentForm';

const t1={id:'T1',name:'Đội QA A',leader:'QA A',defaultCount:2};
const t2={id:'T2',name:'Đội QA B',leader:'QA B',defaultCount:2};
const t3={id:'T3',name:'Đội QA C',leader:'QA C',defaultCount:2};
const day1='2026-12-21',day2='2026-12-22',day3='2026-12-23';
assert.equal(new Date(teamRateDayStart(day1)).toISOString(),'2026-12-20T17:00:00.000Z');
assert.equal(teamRateVietnamDate(teamRateDayStart(day1)),day1);
assert(Number.isNaN(teamRateDayStart('2026-02-30')));
const makeRow=(id:string, team:typeof t1, workCategoryId:string, unit:string, name='Lắp khung')=>({
  roomId:id, roomName:id, floorId:'F', floorName:'Tầng 1', teamId:team.id, teamName:team.name,
  workCategoryId, workCategoryName:workCategoryId==='TRAN'?'Trần':'Vách',parentUnit:'m²',subItemId:'SUB-'+id,
  name,quantity:10,unit,status:'Đã hoàn thành' as const,inspectionStatus:'Đạt nghiệm thu' as const,targetDate:'',
});
const r1=makeRow('R1',t1,'TRAN','m²'),r2=makeRow('R2',t2,'TRAN','m²','  LẮP   KHUNG  '),
  r3=makeRow('R3',t3,'VACH','m²'),r4=makeRow('R4',t3,'TRAN','m'),r5=makeRow('R5',t1,'TRAN','m²','Sơn');
const items=collectTeamRateItems([r1,r2,r3,r4,r5]);
assert.equal(items.length,4);
assert.equal(teamRateKey('TRAN','  LẮP  KHUNG','m2'),teamRateKey('TRAN','Lắp khung','m²'));
assert.notEqual(teamRateKey('TRAN','Lắp khung','m'),teamRateKey('TRAN','Lắp khung','m²'));
assert.notEqual(teamRateKey('TRAN','Lắp khung','m²'),teamRateKey('VACH','Lắp khung','m²'));
assert.equal(teamRateKey('', 'Lắp khung','m²'),undefined);
const rate=(id:string,day:string,amount:number|null,delta=0):TeamRateVersion=>({
  id, categoryId:'TRAN', childName:'Lắp khung', unit:'m²', amount,
  effectiveAtMs:teamRateDayStart(day), createdAtMs:teamRateDayStart(day1)+delta,
});
const history=[rate('R3',day3,null),rate('R2',day2,180000),rate('R1',day1,125000),rate('R0',day1,90000,-1)];
const baseline:TeamPaymentOptions={
  team:t1, teams:[t1,t2,t3],rooms:[r1,r2,r3,r4,r5].map(c=>({id:c.roomId,roomName:c.roomName,teamId:c.teamId})) as TeamPaymentOptions['rooms'],
  children:[r1,r2,r3,r4,r5],main:[],projectName:'QA',exportDate:day1,
};
function download(date:string,team:typeof t1) {
  const opts={...baseline, team, exportDate:date, unitRates:selectTeamRates(history,date)};
  const before=buildTeamPaymentForm({...opts,unitRates:undefined});
  const after=buildTeamPaymentForm(opts);
  assert.deepEqual(after.formulas.map(({cell,formula})=>[cell,formula]),before.formulas.map(({cell,formula})=>[cell,formula]));
  const wb=XLSX.utils.book_new();
  const layout=appendTeamPaymentSheet(wb,opts);
  const bytes=serializeTeamPaymentWorkbook(wb,layout);
  const sheet=XLSX.read(bytes,{type:'array',cellFormula:true}).Sheets['Thanh Toán'];
  const itemRows=after.kinds.flatMap((k,i)=>k==='item'?[i+1]:[]);
  for(const row of after.kinds.flatMap((k,i)=>k==='detail'?[i+1]:[])) assert.equal(sheet['F'+row]?.v ?? '', '');
  return {sheet,itemRows};
}
const a=download(day1,t1), b=download(day1,t2), c=download(day1,t3);
assert.equal(a.sheet['F'+a.itemRows[0]].v,125000);
assert.equal(a.sheet['G'+a.itemRows[0]].v,1250000);
assert.equal(a.sheet['I'+a.itemRows[0]].v,1125000);
assert.equal(a.sheet['F'+a.itemRows[1]]?.v ?? '','');
assert.equal(b.sheet['F'+b.itemRows[0]].v,125000);
for(const row of c.itemRows) assert.equal(c.sheet['F'+row]?.v ?? '', '');
const newer=download(day2,t2),clear=download(day3,t2);
assert.equal(newer.sheet['F'+newer.itemRows[0]].v,180000);
assert.equal(clear.sheet['F'+clear.itemRows[0]]?.v ?? '', '');
assert.equal(a.sheet['F'+a.itemRows[0]].v,125000);
assert.equal(selectTeamRates([rate('zero',day1,0)],day1).get(items.find(x=>x.name==='Lắp khung'&&x.unit==='m²'&&x.workCategoryId==='TRAN')!.key),0);
console.log('Project team rates PASS: common team price, category/unit isolation, history, XLSX cells/caches and unchanged formulas');
