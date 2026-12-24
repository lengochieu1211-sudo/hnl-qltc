import assert from 'node:assert/strict';
import { getSubItemGroupWeightMode, getSubItemGroupWeight, calculateTeamStatistics } from '../src/utils/teamUtils.ts';
import { computeWorkVolumeDetailBreakdown, computeDerivedWorkVolumes } from '../src/utils/workVolumeComputation.ts';

const work={id:'CAT',title:'Trần',floor:'Toàn công trình',unit:'m²',category:'Trần',planned:100,actual:0,unitPrice:0,status:'Chưa thi công'};
const a={id:'A',name:'Đội A',leader:'A',defaultCount:1};
const b={id:'B',name:'Đội B',leader:'B',defaultCount:1};
const room=(secondUnit='Cái',secondWeight=50,secondTeam='A',firstUnit='Theo chính')=>({
  id:'R',roomName:'Căn thử',floorId:'F',floorName:'Tầng 1',workCategoryId:'CAT',workCategory:'Trần',
  workVolume:100,volumeUnit:'m²',categoryVolumes:{CAT:100},categoryVolumeUnits:{CAT:'m²'},
  teamId:'A',assignedTeam:a.name,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',
  x:0,y:0,width:1,height:1,updatedAt:1,subItems:[
    {id:'X',name:'Thi công khung',workCategoryId:'CAT',teamId:'A',assignedTeam:a.name,status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',workVolume:100,volumeUnit:firstUnit,progressWeight:50},
    {id:'Y',name:'Thi công tấm',workCategoryId:'CAT',teamId:secondTeam,assignedTeam:secondTeam==='A'?a.name:b.name,status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',workVolume:1000,volumeUnit:secondUnit,progressWeight:secondWeight}
  ]});
const calculate=r=>calculateTeamStatistics({teams:[a,b],roomProgressList:[r],defects:[],crewRecords:[],workVolumes:[work]});
const detail=(r,filter)=>computeWorkVolumeDetailBreakdown(work,[work],[r],[],filter);
const mode=r=>getSubItemGroupWeightMode(r.subItems,'m²');
const mixed=room();
assert.equal(mode(mixed),'progressWeight');
assert.deepEqual(mixed.subItems.map(s=>getSubItemGroupWeight(mixed.subItems,s,'m²')),[50,50]);
const before=JSON.stringify(mixed);
assert.equal(detail(mixed).totalActual,50);
assert.equal(computeDerivedWorkVolumes([work],[mixed])[0].actual,50);
assert.equal(calculate(mixed).A.teamRoomDetails[0].constructedVolume,50);
assert.equal(calculate(mixed).A.teamRoomDetails[0].inspectedVolume,50);
assert.equal(calculate(mixed).A.teamRoomDetails[0].frameVolume,50);
assert.deepEqual(calculate(mixed).A.teamSubItemDetails.map(s=>s.quantity),[100,1000]);
assert.equal(JSON.stringify(mixed),before,'no physical quantities rewritten');

const unequal=room('Cái',150);
assert.equal(detail(unequal).totalActual,25);
assert.equal(calculate(unequal).A.teamRoomDetails[0].constructedVolume,25);
const missing=room('Cái',0);
assert.equal(mode(missing),'equal');
assert.equal(detail(missing).totalActual,50);
assert.equal(calculate(missing).A.teamRoomDetails[0].constructedVolume,50);

for(const second of ['m2','MÉT VUÔNG','Theo hạng mục chính','']){
  const same=room(second);
  assert.equal(mode(same),'workVolume');
  assert.equal(detail(same).totalActual,9.09);
  assert.ok(Math.abs(calculate(same).A.teamRoomDetails[0].constructedVolume-100/11)<1e-9);
}

const split=room('Cái',50,'B');
const splitStats=calculate(split);
assert.equal(splitStats.A.teamRoomDetails[0].assignedVolume,50);
assert.equal(splitStats.A.teamRoomDetails[0].constructedVolume,50);
assert.equal(splitStats.B.teamRoomDetails[0].assignedVolume,50);
assert.equal(splitStats.B.teamRoomDetails[0].constructedVolume,0);
assert.equal(detail(split,{id:'A'}).totalAssigned,50);
assert.equal(detail(split,{id:'B'}).totalAssigned,50);
assert.equal(detail(split,{id:'A'}).totalActual,50);
assert.equal(detail(split,{id:'B'}).totalActual,0);
assert.equal(getSubItemGroupWeightMode([{workVolume:2,volumeUnit:'Cái'},{workVolume:9,volumeUnit:'Theo chính'}]),'equal');
console.log('PASS mixed-unit progress weighting, same-unit compatibility, per-team allocation, unmodified child quantities');
