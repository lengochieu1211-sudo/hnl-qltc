import assert from 'node:assert/strict';
import { buildTeamPaymentGroups } from '../src/utils/teamPaymentModel.ts';

const t={id:'qa-team-a',name:'Đội A',leader:'A',defaultCount:1};
const other={id:'qa-team-b',name:'Đội B',leader:'B',defaultCount:1};
const room=(id,extra={})=>({id,floorId:'F',roomName:id,workCategory:'Trần',workCategoryId:'CAT-A',volumeUnit:'m²',teamId:t.id,subItems:[],...extra});
const child=(roomId,subItemId,quantity,patch={})=>({roomId,roomName:roomId,floorId:'F',floorName:'Tầng 1',teamId:t.id,teamName:t.name,workCategoryId:'CAT-A',workCategoryName:'Trần',parentUnit:'m²',subItemId,name:'Lắp khung',quantity,unit:'m²',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',targetDate:'',...patch});
const main=(roomId,patch={})=>({roomId,roomName:roomId,floorId:'F',floorName:'Tầng 1',workCategoryId:'CAT-A',workCategoryName:'Trần',unit:'m²',teamId:t.id,teamName:t.name,assignedVolume:100,constructedVolume:70,inspectedVolume:60,...patch});
const input={team:t,teams:[t,other],rooms:[room('R1',{subItems:[{id:'S1',category:'Trần'}]}),room('R2',{subItems:[{id:'S2',category:'Trần'}]}),room('R3'),room('R4',{teamId:other.id}),room('R5',{deletedAt:1}),room('R6',{teamId:undefined,assignedTeam:'A',subItems:[{id:'S6',workCategoryId:'CAT-A',teamId:other.id}]})],main:[main('R1'),main('R2'),main('R3'),main('R4'),main('R5'),main('R6')],children:[child('R1','S1',40),child('R2','S2',20,{inspectionStatus:'Chưa nghiệm thu'}),child('R2','S3',5,{unit:'m'}),child('R2','S4',99,{teamId:other.id}),child('R5','S5',90)],basis:'inspected'};
let groups=buildTeamPaymentGroups(input);
assert.equal(groups.length,1);
assert.equal(groups[0].items.length,3);
assert.deepEqual(groups[0].items.map(i=>[i.name,i.unit,i.details.map(d=>d.quantity)]),[['Lắp khung','m²',[40,0]],['Lắp khung','m',[5]],['Khối lượng hạng mục chính','m²',[60]]]);
assert.deepEqual(buildTeamPaymentGroups({...input,basis:'constructed'})[0].items.map(i=>i.details.map(d=>d.quantity)),[[40,20],[5],[70]]);
assert.deepEqual(buildTeamPaymentGroups({...input,basis:'assigned'})[0].items.map(i=>i.details.map(d=>d.quantity)),[[40,20],[5],[100]]);
groups=buildTeamPaymentGroups({...input,children:[child('R1','S1',null)],main:[]});
assert.equal(groups[0].items[0].details[0].quantity,null);
assert.throws(()=>buildTeamPaymentGroups({...input,children:[...input.children,input.children[0]]}),/trùng/);
groups=buildTeamPaymentGroups({...input,children:[child('R1','S1',40),child('R2','S2',4,{workCategoryId:'CAT-B'})],main:[]});
assert.equal(groups.length,2);
assert.deepEqual(buildTeamPaymentGroups({...input,rooms:[],main:[],children:[]}),[]);
const legacy={...input,rooms:[room('R3',{teamId:undefined,assignedTeam:'A'})],main:[main('R3')],children:[],teams:[t,{...other,leader:'A'}]};
assert.deepEqual(buildTeamPaymentGroups(legacy),[]);
const startedInput={...input,basis:'started',children:[child('R1','S1',40,{status:'Đang làm'}),child('R2','S2',20,{status:'Đã hoàn thành'}),child('R2','S7',500,{status:'Chưa làm'})]};
assert.deepEqual(buildTeamPaymentGroups(startedInput)[0].items.map(i=>i.details.map(d=>[d.quantity,d.notStarted])),[[[40,false],[20,false],[500,true]],[[100,false]]]);
assert.deepEqual(buildTeamPaymentGroups({...startedInput,main:[],children:[child('R1','S1',40,{status:'Chưa làm'})]})[0].items.map(i=>[i.name,i.details[0].label,i.details[0].quantity,i.details[0].notStarted]),[['Lắp khung','Tầng 1 / R1 (Chưa thi công)',40,true]]);
const direct={...input,basis:'started',children:[],main:[main('R3',{constructedVolume:0,inspectedVolume:0,frameStatus:'Đang làm',boardStatus:'Chưa làm'})]};
assert.equal(buildTeamPaymentGroups(direct)[0].items[0].details[0].quantity,100);
assert.deepEqual(buildTeamPaymentGroups({...direct,main:[main('R3',{workCategoryId:'CAT-OTHER',workCategoryName:'Vách',constructedVolume:0,inspectedVolume:0,frameStatus:'Đang làm'})]})[0].items.map(i=>[i.details[0].notStarted,i.details[0].quantity]),[[true,100]]);
assert.deepEqual(buildTeamPaymentGroups({...startedInput,main:[],children:[child('R1','S1',null,{status:'Chưa làm'})]})[0].items.map(i=>[i.details[0].notStarted,i.details[0].quantity]),[[true,null]]);
assert.deepEqual(buildTeamPaymentGroups({...startedInput,main:[],children:[child('R1','S1',40,{status:undefined})]})[0].items.map(i=>i.details[0].notStarted),[true]);
const floorRows=[
  ['A','Tầng 10','P1','Đang làm'],
  ['B','Tầng 2','P10','Đã hoàn thành'],
  ['C','Tầng trệt','P1','Chưa làm'],
  ['D','Tầng 2','P2','Đang làm'],
  ['E','Hầm 1','P1','Đã hoàn thành'],
  ['F','Tầng 1','P3','Chưa làm'],
];
const orderedInput={...input,rooms:floorRows.map(([id])=>room(id)),main:[],
  children:floorRows.map(([id,floorName,roomName,status],i)=>child(id,'ORDER-'+id,i+1,{floorName,roomName,status}))};
const expectedOrder=['Hầm 1 / P1','Tầng 2 / P2','Tầng 2 / P10','Tầng 10 / P1','Tầng trệt / P1','Tầng 1 / P3'];
for(const basis of ['started','assigned','constructed','inspected']){
  const details=buildTeamPaymentGroups({...orderedInput,basis})[0].items[0].details;
  assert.deepEqual(details.map(x=>x.label.replace(' (Chưa thi công)','')),expectedOrder,basis+' room order');
  assert.deepEqual(details.map(x=>x.notStarted),[false,false,false,false,basis==='started',basis==='started']);
  assert.deepEqual(details.map(x=>x.quantity),basis==='started'||basis==='assigned'?[5,4,2,1,3,6]:[5,0,2,0,0,0]);
}
const mainOrder=buildTeamPaymentGroups({...orderedInput,basis:'started',children:[],
  main:floorRows.map(([id,floorName,roomName,status],i)=>main(id,{floorName,roomName,frameStatus:status,boardStatus:'Chưa làm',
    assignedVolume:i+1,constructedVolume:0,inspectedVolume:0}))})[0].items[0].details;
assert.deepEqual(mainOrder.map(x=>x.label.replace(' (Chưa thi công)','')),expectedOrder);
assert.deepEqual(mainOrder.map(x=>x.quantity),[5,4,2,1,3,6]);
console.log('Team payment model: 30 assertions PASS (status, floor and room order; quantities/eligibility preserved).');
