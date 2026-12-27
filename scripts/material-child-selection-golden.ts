import assert from 'node:assert/strict';
import {materialChildSelection,toggleMaterialChildSelection,pruneMaterialChildSelection} from '../src/utils/materialChildSelection';
import {computeMaterialNeeds} from '../src/utils/materialNeedEngine';
import {computeTeamMaterialReconciliation} from '../src/utils/teamMaterialReconciliation';
import {calculateTeamStatistics} from '../src/utils/teamUtils';
import type {MaterialNorm,RoomProgressItem,RoomSubItem,TeamInfo,WorkVolume,InventoryItem} from '../src/types';
const A={id:'A',name:'A'} as TeamInfo,B={id:'B',name:'B'} as TeamInfo;const teams=[A,B];
const work={id:'P',title:'Trần',unit:'m²',planned:100} as WorkVolume;
const norm=(id:string,childIds?:string[],rate=1):MaterialNorm=>({id,materialId:id,materialName:id,category:'Tấm',unit:'Tấm',quotaQuantity:100*rate,workCategoryId:'P',workCategoryIds:['P'],unitNormPerM2:rate,normBasisUnit:'m²',...(childIds!==undefined?{workCategoryChildCatalogIdsById:{P:childIds}}:{})});
const stage=(id:string,childCatalogId:string|undefined,teamId:string,more:Partial<RoomSubItem>={}):RoomSubItem=>({id,childCatalogId,teamId,name:id,category:'Trần',workCategoryId:'P',workVolume:100,volumeUnit:'m²',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',...more});
const room=(subItems:RoomSubItem[],more:Partial<RoomProgressItem>={}):RoomProgressItem=>({id:'R',floorId:'F',floorName:'Tầng',roomName:'Căn thử',workCategoryId:'P',workCategory:'Trần',workVolume:100,volumeUnit:'m²',categoryVolumes:{P:100},categoryVolumeUnits:{P:'m²'},subItems,x:0,y:0,width:100,height:100,frameStatus:'Đang làm',boardStatus:'Đang làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,...more});
const r=room([stage('Khung','CH-K','A'),stage('Tấm','CH-T','B',{status:'Đang làm'})]);
const norms=[norm('FRAME',['CH-K'],2),norm('BOARD',['CH-T'],.35),norm('COMMON'),norm('MAIN',[])];
const materialChildCatalog=[
 {id:'CH-K',parentId:'P',originName:'Khung',name:'Khung',unit:'m²',archived:false,revision:1},
 {id:'CH-T',parentId:'P',originName:'Tấm',name:'Tấm',unit:'m²',archived:false,revision:1},
];
const inventory=[{id:'IN',type:'in',materialId:'FRAME',materialName:'FRAME',unit:'Tấm',quantity:300},{id:'OUT',type:'out',materialId:'FRAME',materialName:'FRAME',unit:'Tấm',quantity:20,sourceRoomId:'R',sourceFloorId:'F',sourceWorkCategoryId:'P',sourceNormId:'FRAME',sourceTeamId:'A',issuePurpose:'project-work'}] as InventoryItem[];
const before=JSON.stringify({r,norms,inventory});
const need=(rooms:RoomProgressItem[],scope:string[]=[],only=false,input=norms)=>computeMaterialNeeds({materialChildCatalog,rooms,materialNorms:input,inventory,workVolumes:[work],teams,scope:{teamIds:scope},completedOnly:only});
const rec=(rooms:RoomProgressItem[],team:TeamInfo,input=norms)=>computeTeamMaterialReconciliation({materialChildCatalog,team,stats:calculateTeamStatistics({teams,roomProgressList:rooms,workVolumes:[work],crewRecords:[],defects:[]})[team.id],rooms,teams,materialNorms:input,inventory,workVolumes:[work]});
const by=(result:ReturnType<typeof need>,id:string)=>result.lines.find(line=>line.materialId===id);
const all=need([r]);
assert.equal(by(all,'FRAME')?.estimatedQty,200);assert.equal(by(all,'BOARD')?.estimatedQty,35);assert.equal(by(all,'COMMON')?.estimatedQty,100);assert.equal(by(all,'MAIN')?.estimatedQty,100);
const a=need([r],['A']);const b=need([r],['B']);
assert.equal(by(a,'FRAME')?.estimatedQty,200);assert.equal(by(a,'FRAME')?.alreadyIssued,20);assert.equal(by(a,'BOARD'),undefined);
assert.equal(by(b,'BOARD')?.estimatedQty,35);assert.equal(by(b,'FRAME'),undefined);
assert.equal(by(a,'COMMON'),undefined);assert.ok(a.warnings.some(w=>w.normId==='COMMON'&&w.code==='AMBIGUOUS_TEAM'));assert.ok(a.warnings.some(w=>w.normId==='MAIN'));assert.ok(!a.warnings.some(w=>w.normId==='FRAME'));
assert.equal(by(need([r],['A','B']),'COMMON')?.estimatedQty,100);
assert.equal(by(need([r],['A'],true),'FRAME')?.estimatedQty,200);assert.equal(by(need([r],['B'],true),'BOARD'),undefined);
const ar=rec([r],A);assert.equal(ar.find(l=>l.materialId==='FRAME')?.expectedAssignedQty,200);assert.equal(ar.find(l=>l.materialId==='FRAME')?.expectedConstructedQty,200);assert.equal(ar.find(l=>l.materialId==='FRAME')?.issuedQty,20);assert.ok(!ar.find(l=>l.materialId==='FRAME')?.integrityWarning);assert.ok(ar.find(l=>l.materialId==='COMMON')?.integrityWarning);
const br=rec([r],B);assert.equal(br.find(l=>l.materialId==='BOARD')?.expectedAssignedQty,35);assert.equal(br.find(l=>l.materialId==='BOARD')?.expectedConstructedQty,0);
const renamed=room([stage('Khung đã đổi tên','CH-K','A'),stage('Tấm mới','CH-T','B')]);assert.equal(by(need([renamed],['A']),'FRAME')?.estimatedQty,200);
const duplicate=room([stage('K1','CH-K','A'),stage('K2','CH-K','A'),stage('T','CH-T','B')]);assert.equal(by(need([duplicate],['A']),'FRAME')?.estimatedQty,200,'Two rooms/stages never multiply parent norm');
const split=room([stage('K1','CH-K','A'),stage('K2','CH-K','B'),stage('T','CH-T','B')]);assert.equal(by(need([split],['A']),'FRAME'),undefined);assert.ok(need([split],['A']).warnings.some(w=>w.normId==='FRAME'));assert.equal(by(need([split],['B']),'BOARD')?.estimatedQty,35);
const legacy=room([stage('Khung',undefined,'A'),stage('T','CH-T','B')]);assert.equal(by(need([legacy],['A']),'FRAME'),undefined);assert.ok(need([legacy],['A']).warnings.some(w=>w.normId==='FRAME'),'Legacy without stable child ID cannot guess');
const stale=room([stage('Khung','CH-OTHER','A'),stage('T','CH-T','B')]);assert.ok(need([stale],['A']).warnings.some(w=>w.normId==='FRAME'));assert.equal(by(need([stale]),'FRAME')?.estimatedQty,200,'Stale allocation never changes physical parent total');
const malformed={...norm('BAD'),workCategoryChildCatalogIdsById:{P:['CH-K','CH-K']}};assert.ok(need([r],['A'],false,[malformed]).warnings.some(w=>w.normId==='BAD'));assert.equal(by(need([r],['A'],false,[malformed]),'BAD'),undefined);
assert.equal(materialChildSelection(undefined,'P').mode,'all');
const map=toggleMaterialChildSelection({},'P','CH-T',['CH-K','CH-T'],false);assert.deepEqual(map,{P:['CH-K']});
assert.deepEqual(toggleMaterialChildSelection(map,'P','CH-T',['CH-K','CH-T'],true),{});
assert.deepEqual(toggleMaterialChildSelection(map,'P','CH-K',['CH-K','CH-T'],false),{P:[]});
assert.deepEqual(pruneMaterialChildSelection({P:['CH-K'],Q:['legacy']},['P']),{P:['CH-K']});
assert.deepEqual(JSON.parse(JSON.stringify(norms))[0].workCategoryChildCatalogIdsById,{P:['CH-K']});
assert.throws(()=>pruneMaterialChildSelection(['x'] as any,['P']));
assert.equal(JSON.stringify({r,norms,inventory}),before);
console.log('MATERIAL CHILD SELECTION GOLDEN PASS: default all; explicit scope by stable ID, main factor invariant, A frame/B board, multiple teams and invalid legacy fail closed, completion, actual vouchers, rename, reset and no mutation');
import {resolveMaterialAutoIssueOwner} from '../src/utils/materialNeedEngine';
import {materialCategoryOption,materialCategoryMatches} from '../src/utils/materialCategoryOption';
import {smartMergeProjectData} from '../src/utils/dataNormalizer';
import {validateInventoryOutProvenance} from '../src/utils/linkageIntegrity';
const reversed=room([stage('K2','CH-K','B'),stage('T2','CH-T','A')],{id:'R2',roomName:'Căn 2'});
const wrong={...inventory[1],id:'WRONG',sourceRoomId:'R2',quantity:50};
const scoped=computeMaterialNeeds({materialChildCatalog,rooms:[r,reversed],materialNorms:norms,inventory:[...inventory,wrong],workVolumes:[work],teams,scope:{teamId:'A'}});
assert.equal(by(scoped,'FRAME')?.estimatedQty,200);
assert.equal(by(scoped,'FRAME')?.alreadyIssued,20);
assert.equal(by(scoped,'FRAME')?.remainingQty,180);
assert.equal(by(scoped,'FRAME')?.unallocatedIssued,50);
assert.equal(by(scoped,'FRAME')?.stockQty,230);
assert.ok(scoped.warnings.some(w=>w.message.includes('WRONG')));
const onlyWrong=computeMaterialNeeds({materialChildCatalog,rooms:[reversed],materialNorms:norms,inventory:[wrong],workVolumes:[work],teams,scope:{teamId:'A'}});
assert.ok(onlyWrong.warnings.some(w=>w.message.includes('WRONG')));
assert.equal(resolveMaterialAutoIssueOwner(r,norms[0],'P',[work],teams,materialChildCatalog),'A');
assert.equal(resolveMaterialAutoIssueOwner(r,norms[1],'P',[work],teams,materialChildCatalog),'B');
assert.equal(resolveMaterialAutoIssueOwner(r,norms[2],'P',[work],teams,materialChildCatalog),undefined);
assert.equal(by(need([r],[],true),'FRAME')?.estimatedQty,200);
assert.equal(by(need([r],[],true),'BOARD'),undefined);
const orphan={...norms[0],workCategoryChildCatalogIdsById:{OLD:['CH-K']}};
assert.equal(by(need([r],['A'],false,[orphan]),'FRAME'),undefined);
assert.ok(need([r],['A'],false,[orphan]).warnings.some(w=>w.normId==='FRAME'));
const other={...work,id:'P2',floor:'Tầng 2',floorId:'F2'};
const duplicateCatalog=[{...work,floor:'Tầng 1',floorId:'F'},other];
const option=materialCategoryOption(other,duplicateCatalog);
assert.equal(materialCategoryMatches(option,duplicateCatalog)[0]?.id,'P2');
assert.equal(materialCategoryMatches('Trần',duplicateCatalog).length,0);
const local={materialNorms:[{...norms[0],updatedAt:100}]};
const legacyIncoming={...norms[0],updatedAt:200,notes:'new'};
delete legacyIncoming.workCategoryChildCatalogIdsById;
assert.deepEqual(smartMergeProjectData(local,{materialNorms:[legacyIncoming]}).materialNorms[0].workCategoryChildCatalogIdsById,{P:['CH-K']});
assert.deepEqual(smartMergeProjectData(local,{materialNorms:[{...legacyIncoming,workCategoryChildCatalogIdsById:{}}]}).materialNorms[0].workCategoryChildCatalogIdsById,{});
assert.equal(validateInventoryOutProvenance({tx:{...inventory[1],sourceTeamId:''},rooms:[room([stage('K','CH-K','A')])],workVolumes:[work],materialNorms:norms,teams}).teamId,undefined);
console.log('AUDIT EDGE GOLDEN PASS: wrong-stage OUT ledger intact, per-norm auto recipients, completion, unknown parent, distinct category IDs, merge/reset and explicit unallocation');

// Explicit [] must not expand to all children. Both children may work for B,
// but the room's primary hạng mục owner is A and material remains 100 m² x norm.
// The completion test uses the independent room status, not first-child mirrors.
const main=norm('PARENT_ONLY',[],2);
const dynamic=norm('DYNAMIC',undefined,2);
const allocated=room([stage('K','CH-K','A'),stage('T','CH-T','B',{status:'Đang làm'})],{teamId:'A'});
const childrenB=room([stage('K','CH-K','B'),stage('T','CH-T','B')],{teamId:'A',frameStatus:'Đã hoàn thành',boardStatus:'Đã hoàn thành'});
for (const candidate of [allocated,childrenB]) {
 assert.equal(resolveMaterialAutoIssueOwner(candidate,main,'P',[work],teams,materialChildCatalog),'A');
 assert.equal(by(need([candidate],['A'],false,[main]),main.id)?.estimatedQty,200);
 assert.equal(by(need([candidate],['B'],false,[main]),main.id),undefined);
 assert.equal(by(need([candidate],['A','B'],false,[main]),main.id)?.estimatedQty,200);
 assert.equal(by(need([candidate],[],false,[main]),main.id)?.estimatedQty,200);
 assert.equal(by(need([candidate],[],true,[main]),main.id),undefined);
 assert.equal(by(need([candidate],['A'],true,[main]),main.id),undefined);
 assert.equal(by(need([{...candidate,inspectionStatus:'Đạt nghiệm thu'}],['A'],true,[main]),main.id)?.estimatedQty,200);
 assert.equal(by(need([{...candidate,inspectionStatus:'Đạt nghiệm thu'}],[],true,[main]),main.id)?.estimatedQty,200);
}
assert.equal(resolveMaterialAutoIssueOwner(allocated,dynamic,'P',[work],teams,materialChildCatalog),undefined);
assert.equal(resolveMaterialAutoIssueOwner(childrenB,dynamic,'P',[work],teams,materialChildCatalog),'B');
assert.equal(by(need([childrenB],[],true,[dynamic]),dynamic.id)?.estimatedQty,200);
const noMainOwner={...childrenB,teamId:undefined,assignedTeam:undefined};
assert.equal(resolveMaterialAutoIssueOwner(noMainOwner,main,'P',[work],teams,materialChildCatalog),undefined);
assert.equal(by(need([noMainOwner],['B'],false,[main]),main.id),undefined);
assert.ok(need([noMainOwner],['B'],false,[main]).warnings.some(w=>w.normId===main.id&&w.code==='AMBIGUOUS_TEAM'));
const staleOwner={...childrenB,teamId:'REMOVED',assignedTeam:'A'};
assert.equal(resolveMaterialAutoIssueOwner(staleOwner,main,'P',[work],teams,materialChildCatalog),undefined);
const staleParent={...childrenB,workCategoryId:'REMOVED'};
assert.equal(resolveMaterialAutoIssueOwner(staleParent,main,'P',[work],teams,materialChildCatalog),undefined);
assert.equal(by(need([staleParent],[],false,[main]),main.id)?.estimatedQty,200);
const secondParent={...work,id:'Q',title:'Vách'};
const multiParent={...childrenB,categoryVolumes:{P:100,Q:50},categoryVolumeUnits:{P:'m²',Q:'m²'}};
const secondNorm={...main,workCategoryId:'Q',workCategoryIds:['Q'],workCategoryChildCatalogIdsById:{Q:[]}};
assert.equal(resolveMaterialAutoIssueOwner(multiParent,secondNorm,'Q',[work,secondParent],teams,materialChildCatalog),undefined,'Room primary team does not prove an independent secondary parent owner');
assert.equal(computeMaterialNeeds({materialChildCatalog,rooms:[multiParent],materialNorms:[secondNorm],inventory:[],workVolumes:[work,secondParent],teams}).lines[0]?.estimatedQty,100);
assert.equal(resolveMaterialAutoIssueOwner({...multiParent,workCategoryId:undefined,workCategory:undefined},main,'P',[work,secondParent],teams,materialChildCatalog),undefined,'No primary with two categories must not guess');
assert.equal(resolveMaterialAutoIssueOwner({...childrenB,workCategoryId:undefined,workCategory:undefined},main,'P',[work],teams,materialChildCatalog),'A','One independently stored legacy parent with no primary reference is unambiguous');
const staleChild={...childrenB,subItems:[stage('K','CH-K','B',{workCategoryId:'REMOVED'}),stage('K','CH-K','B',{workCategoryId:'REMOVED'})]};
assert.equal(resolveMaterialAutoIssueOwner(staleChild,main,'P',[work],teams,materialChildCatalog),'A','Unselected unresolved or duplicate children cannot block verified primary team');
assert.equal(resolveMaterialAutoIssueOwner({...childrenB,categoryVolumeUnits:{P:'m'}},main,'P',[work],teams,materialChildCatalog),undefined,'Wrong parent unit cannot allocate');
assert.equal(resolveMaterialAutoIssueOwner(childrenB,{...main,workCategoryChildCatalogIdsById:{P:[],REMOVED:[]}},'P',[work],teams,materialChildCatalog),undefined);

const inMain={...inventory[0],id:'MAIN-IN',materialId:main.id,materialName:main.materialName};
const outMain={...inventory[1],id:'MAIN-OUT',materialId:main.id,materialName:main.materialName,sourceNormId:main.id,sourceTeamId:'A'};
const mainNeed=(candidate:RoomProgressItem,txs:InventoryItem[],teamIds?:string[])=>computeMaterialNeeds({materialChildCatalog,rooms:[candidate],materialNorms:[main],inventory:txs,workVolumes:[work],teams,scope:{teamIds}});
assert.equal(validateInventoryOutProvenance({tx:outMain,rooms:[childrenB],workVolumes:[work],materialNorms:[main],teams}).state,'resolved','Verified parent owner can issue even if no child is assigned to that team');
assert.equal(mainNeed(childrenB,[inMain,outMain],['A']).lines[0]?.alreadyIssued,20);
const historicalB={...outMain,id:'MAIN-OLD-B',sourceTeamId:'B',quantity:30};
const currentA=mainNeed(childrenB,[inMain,outMain,historicalB],['A']);
assert.equal(currentA.lines[0]?.remainingQty,180);
assert.equal(currentA.lines[0]?.stockQty,250);
assert.equal(mainNeed(childrenB,[inMain,outMain,historicalB]).lines[0]?.alreadyIssued,50,'Prior actual issue remains in project material ledger');
assert.ok(mainNeed(childrenB,[inMain,outMain,historicalB],['B']).warnings.some(w=>w.voucherId===historicalB.id),'Wrong current team scope must be flagged, not allocated or erased');
const noTeamOut={...outMain,id:'MAIN-NO-TEAM',sourceTeamId:undefined};
assert.equal(validateInventoryOutProvenance({tx:noTeamOut,rooms:[childrenB],workVolumes:[work],materialNorms:[main],teams}).teamId,'A');
assert.equal(validateInventoryOutProvenance({tx:noTeamOut,rooms:[noMainOwner],workVolumes:[work],materialNorms:[main],teams}).teamId,undefined);
assert.equal(validateInventoryOutProvenance({tx:noTeamOut,rooms:[childrenB],workVolumes:[work],materialNorms:[{...main,workCategoryChildCatalogIdsById:{P:[],REMOVED:[]}}],teams}).teamId,undefined,'Unknown parent keys cannot infer a new recipient');
const legacyRoom=room([],{teamId:'A',inspectionStatus:'Đạt nghiệm thu'});
assert.equal(by(need([legacyRoom],['A'],true,[main]),main.id)?.estimatedQty,200);
console.log('PASS main-only vs dynamic all: ownership, completion, no double allocation, stale ID/ambiguity, actual OUT provenance and history');


import {reconcileMaterialNormWorkCategoryLinks} from '../src/utils/projectReconciliation';
const separateFactors={...norms[0],workCategoryIds:['P','P2'],workCategories:['Trần'],workCategoryNormsById:{P2:3},workCategoryNorms:{'Trần':3}};
const reconciled=reconcileMaterialNormWorkCategoryLinks([separateFactors],duplicateCatalog).materialNorms[0];
assert.equal(reconciled.workCategoryNormsById?.P2,3);
assert.equal(reconciled.workCategoryNormsById?.P,undefined,'A specific factor cannot leak to another same-title parent');
console.log('PASS separate same-title factor and default identity');

import {materialCategoryValue,materialCategoryLabel} from '../src/utils/materialCategoryOption';
import {parseExcelChildAllocation,validateExcelChildAllocation} from '../src/utils/excelImportUtils';
import {planMissingEquipmentOrder} from '../src/utils/equipmentRestoreOrder';
const inherited=room([stage('K','CH-K','',{teamId:undefined,assignedTeam:undefined}),stage('T','CH-T','B')],{teamId:'A'});
assert.equal(resolveMaterialAutoIssueOwner(inherited,norms[0],'P',[work],teams,materialChildCatalog),'A');
assert.equal(validateInventoryOutProvenance({tx:inventory[1],rooms:[inherited],workVolumes:[work],materialNorms:norms,teams}).state,'resolved');
assert.equal(by(need([inherited],['A'],false,[norms[0]]),'FRAME')?.alreadyIssued,20);
const badRec=computeTeamMaterialReconciliation({materialChildCatalog,team:A,stats:calculateTeamStatistics({teams,roomProgressList:[r,reversed],workVolumes:[work],crewRecords:[],defects:[]})[A.id],rooms:[r,reversed],teams,materialNorms:norms,inventory:[...inventory,wrong],workVolumes:[work]});
const frameRec=badRec.find(l=>l.materialId==='FRAME')!;
assert.ok(frameRec.integrityWarning?.includes('WRONG'));
assert.equal(frameRec.issuedQty,70);
assert.equal(frameRec.issuedVsConstructedPercent,undefined);
assert.deepEqual(frameRec.voucherIds,['OUT','WRONG']);
const transfer={...inventory[1],id:'TRANSFER',issuePurpose:'project-transfer',sourceRoomId:undefined,sourceFloorId:undefined,sourceWorkCategoryId:undefined,sourceNormId:undefined,sourceTeamId:undefined,quantity:50} as InventoryItem;
for(const item of [transfer,{...transfer,issuePurpose:'external-project',sourceType:'project-transfer-out'} as InventoryItem,{...transfer,issuePurpose:'project-work',sourceType:'project-transfer-out'} as InventoryItem]){
 const result=computeMaterialNeeds({materialChildCatalog,rooms:[r],materialNorms:norms,inventory:[...inventory,item],workVolumes:[work],teams});
 assert.equal(by(result,'FRAME')?.alreadyIssued,20);assert.equal(by(result,'FRAME')?.stockQty,230);
}
const onlyStale=need([stale],[],false,[norms[0]]);
assert.ok(onlyStale.warnings.some(w=>w.normId==='FRAME'));assert.equal(by(onlyStale,'FRAME')?.estimatedQty,200);
assert.equal(by(need([room([stage('K','CH-K','A')])],[],true,[orphan]),'FRAME'),undefined);
assert.equal(need([r],['A'],false,[norm('ZERO',['CH-K'],0)]).failClosed,false);
const colliding={...work,id:'P3',title:materialCategoryOption(duplicateCatalog[0],duplicateCatalog),floor:'Tầng 3',floorId:'F3'};
const labels=[...duplicateCatalog,colliding];
assert.equal(new Set(materialCategoryMatches(materialCategoryOption(duplicateCatalog[0],labels),labels).map(x=>x.id)).size,1);
assert.equal(new Set(labels.map(w=>materialCategoryLabel(materialCategoryValue(w),labels))).size,3);
for(const w of labels)assert.equal(materialCategoryMatches(materialCategoryValue(w),labels)[0]?.id,w.id);
assert.equal(materialCategoryMatches('Trần',labels).length,0);
const legacyOut={...inventory[1],id:'LEGACY',materialId:undefined,quantity:20};
const legacyRec=computeTeamMaterialReconciliation({materialChildCatalog,team:A,stats:calculateTeamStatistics({teams,roomProgressList:[r],workVolumes:[work],crewRecords:[],defects:[]})[A.id],rooms:[r],teams,materialNorms:norms,inventory:[legacyOut],workVolumes:[work]});
assert.equal(legacyRec.find(l=>l.materialId==='FRAME')?.issuedQty,20);
assert.equal(legacyRec.filter(l=>l.materialName==='FRAME').length,1);
const child={id:'CH-K',parentId:'P',name:'Khung',originName:'Khung',unit:'m²',archived:false,revision:1};
assert.equal(parseExcelChildAllocation(undefined),undefined);assert.deepEqual(parseExcelChildAllocation('{}'),{});
assert.deepEqual(parseExcelChildAllocation('{"P":[]}'),{P:[]});assert.deepEqual(parseExcelChildAllocation('{"P":["CH-K"]}'),{P:['CH-K']});
validateExcelChildAllocation(parseExcelChildAllocation('{"P":["CH-K"]}'),['P'],[work],[child]);
for(const raw of ['null','[]','{"P":null}','{"P":["CH-K","CH-K"]}','{"__proto__":[]}','{"P":[4]}'])assert.throws(()=>parseExcelChildAllocation(raw));
assert.throws(()=>validateExcelChildAllocation({P:['CH-K']},['P'],[work],[{...child,archived:true}]));
assert.throws(()=>validateExcelChildAllocation({P:['CH-K']},['P'],[work],[{...child,parentId:'OTHER'}]));
assert.throws(()=>validateExcelChildAllocation({OTHER:[]},['P'],[work],[]));
const plan=planMissingEquipmentOrder([{id:'E3',order:3},{id:'E2',order:2},{id:'E4'}],[{id:'KEEP',order:2}]);
assert.deepEqual(plan.map(x=>[x.id,x.restoreOrder]),[['E2',3],['E3',4],['E4',undefined]]);
console.log('DEEP AUDIT REGRESSION PASS: shared owner, actual voucher warning, legacy material identity, transfer purpose, stale child warning/completion, canonical dropdown identity, Excel child map, missing equipment rank');

// Real workbook round-trip from both existing exporters; capture the download
// destination in Node only, not a rewritten exporter or a mock workbook.
import * as XLSX from 'xlsx';
import {exportMaterialNormTemplate,exportWarehouseUpdateTemplate} from '../src/utils/excelExport';
let downloaded:Blob|undefined;
const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
try{
 URL.createObjectURL=((blob:Blob)=>{downloaded=blob;return 'blob:test-material-norm';}) as typeof URL.createObjectURL;
 URL.revokeObjectURL=()=>{};
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}}});
 const rows=[norm('ONLY-FRAME',['CH-K'],0),norm('PARENT-ONLY',[],1),{...norm('NO-RATE'),unitNormPerM2:undefined}];
 for(const exportBook of [()=>exportMaterialNormTemplate(rows),()=>exportWarehouseUpdateTemplate(rows,[work],[],'QA')]){
  downloaded=undefined;await exportBook();
  assert.ok(downloaded,'real XLSX download did not produce bytes');
  const file=XLSX.read(await (downloaded as Blob).arrayBuffer(),{type:'array',cellFormula:true});
  const sheet=file.Sheets[file.SheetNames.find(name=>/dinh muc|định mức/i.test(name))!];
  const cells=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet);
  assert.equal(cells.length,3);
  assert.deepEqual(parseExcelChildAllocation(cells[0].__workCategoryChildCatalogIdsById),{P:['CH-K']});
  assert.deepEqual(parseExcelChildAllocation(cells[1].__workCategoryChildCatalogIdsById),{P:[]});
  assert.deepEqual(parseExcelChildAllocation(cells[2].__workCategoryChildCatalogIdsById),{});
  const readGeneral=(row:Record<string,unknown>)=>row['Định Mức Tiêu Hao (1m2)']??row['Định Mức Hao Phí / m2'];
  assert.equal(readGeneral(cells[0]),0);assert.equal(readGeneral(cells[2]),'');
 }
}finally{
 URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;
 if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);else Reflect.deleteProperty(globalThis,'document');
}
console.log('PASS real XLSX norm/warehouse exports: subset, main-only, all, explicit zero vs blank readback');


// A18.1: repeated IDs do not prove current authoritative catalog linkage.
// Scope warnings must not shrink physical parent demand or erase OUT stock/history.
const originalA18=JSON.stringify({r,norms,inventory});
for(const [label,catalog] of [
 ['unconfirmed',undefined],['empty',[]],['archive',materialChildCatalog.map(c=>c.id==='CH-K'?{...c,archived:true}:c)],
 ['wrong-parent',materialChildCatalog.map(c=>c.id==='CH-K'?{...c,parentId:'OTHER'}:c)],
 ['wrong-unit',materialChildCatalog.map(c=>c.id==='CH-K'?{...c,unit:'m'}:c)],
 ['duplicate',[...materialChildCatalog,materialChildCatalog[0]]],
] as const){
 const base={rooms:[r],materialNorms:[norms[0]],inventory,workVolumes:[work],teams,materialChildCatalog:catalog};
 const scoped=computeMaterialNeeds({...base,scope:{teamId:'A'}});
 assert.equal(by(scoped,'FRAME'),undefined,label+' must not allocate');
 assert.ok(scoped.failClosed&&scoped.warnings.some(w=>w.normId==='FRAME'&&w.roomId==='R'&&w.code==='AMBIGUOUS_TEAM'),label);
 assert.ok(scoped.warnings.some(w=>w.voucherId==='OUT'&&w.code==='UNALLOCATED_ISSUE'),label+' team issue remains visible as unallocated');
 const physical=computeMaterialNeeds(base);
 assert.equal(by(physical,'FRAME')?.estimatedQty,200,label+' physical need unchanged');
 assert.equal(by(physical,'FRAME')?.stockQty,280,label+' physical stock unchanged');
 assert.equal(by(physical,'FRAME')?.alreadyIssued,20,label+' historical issued qty unchanged in global scope');
 assert.equal(resolveMaterialAutoIssueOwner(r,norms[0],'P',[work],teams,catalog),undefined,label+' cannot auto issue');
 assert.equal(computeMaterialNeeds({...base,completedOnly:true}).lines.length,0,label+' cannot claim completion');
 const stats=calculateTeamStatistics({teams,roomProgressList:[r],workVolumes:[work],crewRecords:[],defects:[]});
 const recon=computeTeamMaterialReconciliation({...base,team:A,stats:stats[A.id]});
 assert.equal(recon[0]?.issuedQty,20,label+' reconciliation keeps actual OUT');
 assert.equal(recon[0]?.issuedVsConstructedPercent,undefined,label+' comparison not claimed');
 assert.ok(recon[0]?.integrityWarning,label+' reconciliation surfaces warning');
}
const currentCatalog=materialChildCatalog.map(c=>({...c,name:c.name+' đổi tên',displayUnit:'Bộ'}));
assert.equal(resolveMaterialAutoIssueOwner(r,norms[0],'P',[work],teams,currentCatalog),'A','current label/display unit must not alter original unit identity');
assert.equal(computeMaterialNeeds({rooms:[r],materialNorms:[norms[0]],inventory,workVolumes:[work],teams,materialChildCatalog:currentCatalog,scope:{teamId:'A'}}).lines[0]?.estimatedQty,200);
assert.equal(JSON.stringify({r,norms,inventory}),originalA18);
assert.equal(resolveMaterialAutoIssueOwner(childrenB,dynamic,'P',[work],teams,undefined),'B','legacy all remains independent of explicit catalog subset');
assert.equal(resolveMaterialAutoIssueOwner(childrenB,main,'P',[work],teams,undefined),'A','main-only remains independent');
console.log('A18.1 PASS verified current catalog; missing/archive/wrong parent/unit/duplicate/pending fail closed, parent totals and historic OUT preserved, team and auto issue safe');
