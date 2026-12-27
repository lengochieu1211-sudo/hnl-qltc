import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type {WorkVolume,RoomProgressItem,FloorPlan} from '../src/types';
import type {ProjectChildCatalogItem,ChildCatalogBackupProject} from '../src/utils/projectChildCatalog';
import {buildWeightConfig} from '../src/utils/projectChildProgressWeights';
import {createChildReportProjector,type ChildReportContext} from '../src/utils/childCatalogReport';
import {exportAllToExcelBase64,exportAllToExcel,exportTeamStatisticsToExcel,exportWorkVolumesTemplate} from '../src/utils/excelExport';

const parent:WorkVolume={id:'P',workCategoryId:'P',title:'Trần',floor:'F1',floorId:'F1',category:'Trần',unit:'m²',planned:100,actual:50,unitPrice:1000,status:'Đang thi công'};
const floor:FloorPlan={id:'F1',floorName:'F1',imageUrl:'',uploadedAt:'2026-12-26'};
const room:RoomProgressItem={id:'R',floorId:'F1',floorName:'F1',roomName:'R',workCategoryId:'P',workCategory:'Trần',workVolume:100,categoryVolumes:{P:100},volumeUnit:'m²',
 x:0,y:0,width:1,height:1,frameStatus:'Chưa làm',boardStatus:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',updatedAt:1,
 subItems:[{id:'S1',category:'Trần',workCategoryId:'P',childCatalogId:'a',name:'Khung cũ',status:'Đã hoàn thành',workVolume:100,teamId:'A',assignedTeam:'Đội A',progressWeight:97},
   {id:'S2',category:'Trần',workCategoryId:'P',childCatalogId:'b',name:'Tấm',status:'Đang làm',workVolume:50,volumeUnit:'m',teamId:'B',assignedTeam:'Đội B'}]};
const catalog:ProjectChildCatalogItem[]=[
 {parentId:'P',id:'a',name:'Khung hiện hành',originName:'Khung cũ',unit:'m²',displayUnit:'Bộ',archived:false,revision:2},
 {parentId:'P',id:'b',name:'Tấm',originName:'Tấm',unit:'m',archived:false,revision:1},
];
const cfg=buildWeightConfig('P',{a:'40',b:'60'},catalog,0)!;
const verified:ChildCatalogBackupProject={projectId:'P1',items:catalog,rates:[
 {parentId:'P',childId:'a',unit:'m²',amount:13000,revision:1,expression:'=6500*2',expressionPreset:'comma_dot'},
 {parentId:'P',childId:'b',unit:'m',amount:0,revision:1},
],progressWeights:[cfg]};
const weights={catalog,configs:new Map([['P',cfg]])};
const ctx:ChildReportContext={projectId:'P1',progressWeights:weights,verifiedCatalog:verified,canViewChildRates:true};
const original=JSON.stringify({room,parent,catalog,verified});
const get=createChildReportProjector(ctx);
assert.deepEqual(get(room.subItems![0],'P','m²'),{name:'Khung hiện hành',displayUnit:'Bộ',weightNote:'',rateNote:'',childCatalogId:'a',weightPercent:40,rate:13000,rateUnit:'m²',rateExpression:'=6500*2'});
assert.equal(get(room.subItems![1],'P','m').rate,0,'zero is a confirmed rate, not missing');
assert.equal(get({...room.subItems![0],childCatalogId:'b'},'P','m²').rate,undefined,'wrong child ID/unit not joined');
assert.equal(get({...room.subItems![0],childCatalogId:undefined},'P','m²').weightPercent,undefined,'unapproved alias not authority');
assert.equal(get(room.subItems![0],'other','m²').rate,undefined,'other parent cannot disclose price');
const noRates=createChildReportProjector({...ctx,canViewChildRates:false})(room.subItems![0],'P','m²');
assert.equal(noRates.weightPercent,40);assert.equal(noRates.rate,undefined);assert.equal(noRates.rateNote,undefined);
assert.equal(createChildReportProjector({...ctx,projectId:'P2'})(room.subItems![0],'P','m²').rate,undefined);
assert.equal(createChildReportProjector({...ctx,weightUnavailable:true})(room.subItems![0],'P','m²').weightPercent,undefined);
assert.equal(createChildReportProjector({...ctx,progressWeights:undefined})(room.subItems![0],'P','m²').weightNote,'Chưa xác nhận tỷ trọng');
assert.equal(createChildReportProjector({...ctx,verifiedCatalog:{...verified,items:catalog.map(x=>({...x,revision:x.revision+1}))}})(room.subItems![0],'P','m²').rate,undefined);
assert.equal(createChildReportProjector({...ctx,progressWeights:{catalog,configs:new Map([['P',{...cfg,basisPoints:{a:4000,b:5000}}]])}})(room.subItems![0],'P','m²').weightPercent,undefined);
const args={projectName:'Test',inventory:[],materialNorms:[],workVolumes:[parent],roomProgressList:[room],defects:[],checklist:[],floorPlans:[floor],canViewFinancials:true,
 progressWeights:weights,childReportContext:ctx,selectedModules:{inventory:false,workVolumes:true,floorPlan:true,crew:false,checklist:false}};
const read=(base64:string)=>XLSX.read(base64,{type:'base64',cellFormula:true});
const rows=(book:XLSX.WorkBook,name:string)=>XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[name],{defval:''});
const childName='Chi tiết mục con (chỉ xem)';
const teamName='09-Chi tiết hạng mục con';
const checkChild=(book:XLSX.WorkBook,name=childName)=>{
 const childRows=rows(book,name);assert.equal(childRows.length,2);
 const a=childRows.find(row=>row.__subItemId==='S1')!;
 assert.equal(a['Tên danh mục hiện hành (chỉ xem)'],'Khung hiện hành');
 assert.equal(a['Tỷ trọng danh mục (%) (chỉ xem)'],40);
 assert.equal(a['Đơn giá danh mục (VNĐ) (chỉ xem)'],13000);
 assert.equal(a['ĐVT đơn giá (gốc)'],'m²');
 assert.equal(a['ĐVT danh mục (chỉ xem)'],'Bộ');
 const formula=Object.values(book.Sheets[name]).find(cell=>cell?.v==='=6500*2');
 assert.equal(formula?.t,'s');assert.equal(formula?.f,undefined,'price formula must be text in read-only report');
 const b=childRows.find(row=>row.__subItemId==='S2')!;
 assert.equal(b['Đơn giá danh mục (VNĐ) (chỉ xem)'],0);
};
const book=read(exportAllToExcelBase64(args));checkChild(book);
const main=rows(book,'Khối Lượng Thi Công')[0];assert.equal(main['Thành Tiền (VNĐ)'],50_000);assert.equal(main['KL quy đổi tiến độ'],40);
const scoped=read(exportAllToExcelBase64({...args,workVolumeTeamFilter:(id?:string)=>id==='A'}));
assert.equal(rows(scoped,childName).length,1);assert.equal(rows(scoped,childName)[0].__subItemId,'S1');
const viewer=read(exportAllToExcelBase64({...args,canViewFinancials:false}));
assert(!Object.keys(rows(viewer,childName)[0]).some(key=>key.includes('Đơn giá')||key.includes('đơn giá')));
const offline=read(exportAllToExcelBase64({...args,childReportContext:{...ctx,verifiedCatalog:undefined,weightUnavailable:true}}));
assert.equal(rows(offline,childName)[0]['Đơn giá danh mục (VNĐ) (chỉ xem)'],'');
assert.equal(rows(offline,childName)[0]['Đối chiếu đơn giá'],'Chưa xác nhận đơn giá');

let blob:Blob|undefined;
const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL,oldDoc=Object.getOwnPropertyDescriptor(globalThis,'document');
try{
 URL.createObjectURL=((b:Blob)=>{blob=b;return 'blob:report-test';}) as typeof URL.createObjectURL;
 URL.revokeObjectURL=()=>{};
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}}});
 const capture=async(fn:()=>unknown)=>{
   blob=undefined;await fn();assert.ok(blob);return XLSX.read(await (blob as Blob).arrayBuffer(),{type:'array',cellFormula:true});
 };
 const direct=await capture(()=>exportAllToExcel(args,'downloads'));checkChild(direct);
 const teamArgs={teams:[{id:'A',name:'Đội A',leader:'',defaultCount:0},{id:'B',name:'Đội B',leader:'',defaultCount:0}],roomProgressList:[room],workVolumes:[parent],defects:[],crewRecords:[],floorPlans:[floor],projectName:'Test',progressWeights:weights,inventory:[],materialNorms:[],paymentExportDate:'2026-12-26'};
 const team=await capture(()=>exportTeamStatisticsToExcel({...teamArgs,childReportContext:ctx}));checkChild(team,teamName);
 const current=await capture(()=>exportTeamStatisticsToExcel({...teamArgs,selectedTeamName:'Đội A',childReportContext:ctx}));
 assert.equal(rows(current,teamName).length,1);
 const legacy=await capture(()=>exportTeamStatisticsToExcel({...teamArgs,selectedTeamName:'Đội A'}));
 for(const name of current.SheetNames.filter(name=>/thanh.toán/i.test(name)||name==='06-Vật tư đối chiếu')){
   assert.deepEqual(current.Sheets[name],legacy.Sheets[name],name+' unchanged');
 }
 const template=await capture(()=>exportWorkVolumesTemplate([parent],'Test',true,ctx));
 assert.equal(template.SheetNames[0],'Khối Lượng Thi Công');
 assert.equal(rows(template,'Danh mục con (chỉ xem)').length,2);
 assert.equal(rows(template,'Danh mục con (chỉ xem)')[0]['Tỷ trọng danh mục (%) (chỉ xem)'],40);
}finally{
 URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;
 if(oldDoc)Object.defineProperty(globalThis,'document',oldDoc);else Reflect.deleteProperty(globalThis,'document');
}
assert.equal(JSON.stringify({room,parent,catalog,verified}),original);
console.log('CHILD CATALOG REPORT GOLDEN PASS: actual project XLSX (direct+base64), team XLSX (single/all), direct volume template, exact IDs & scope, Admin-only prices, zero/unknown, literal formulas, payment/kho unchanged');
