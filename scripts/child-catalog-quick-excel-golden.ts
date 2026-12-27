import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {buildChildCatalogQuickWorkbook,readChildCatalogQuickWorkbook,CHILD_CATALOG_EDIT_SHEET,catalogWorkbookRevision} from '../src/utils/childCatalogQuickExcel';
const rev=await catalogWorkbookRevision(['parent','catalog',1]);
const current=[
 {parentId:'P',revisionToken:rev,row:{__rowKey:'A',__catalogWritable:true,__priceWritable:true,__weightWritable:true,parent:'Trần',name:'Khung',unit:'m²',price:'6500*2',weight:'40',source:'Danh mục'}},
 {parentId:'P',revisionToken:rev,row:{__rowKey:'B',__catalogWritable:true,__priceWritable:true,__weightWritable:true,parent:'Trần',name:'Tấm',unit:'m²',price:'0',weight:'60',source:'Danh mục'}},
];
function fixture(){return XLSX.read(XLSX.write(buildChildCatalogQuickWorkbook('X','dot_comma',current),{type:'array',bookType:'xlsx'}),{type:'array',cellFormula:true});}
function read(wb:XLSX.WorkBook,rows=current,project='X'){return readChildCatalogQuickWorkbook(wb,project,'dot_comma',rows);}
function edit(wb:XLSX.WorkBook,address:string,cell:XLSX.CellObject){wb.Sheets[CHILD_CATALOG_EDIT_SHEET][address]=cell;}
assert.equal(read(fixture()).dirty.size,0);
let wb=fixture();edit(wb,'J2',{t:'n',v:20000,f:'10000*2'});edit(wb,'K2',{t:'n',v:33.33});edit(wb,'K3',{t:'n',v:66.67});
let result=read(wb);
assert.deepEqual([...result.dirty],['A::price','A::weight','B::weight']);
assert.equal(result.rows[0].price,'=10000*2');assert.equal(result.rows[0].weight,'33,33');assert.equal(result.rows[1].weight,'66,67');
wb=fixture();edit(wb,'K2',{t:'n',v:0.3333,z:'0.00%'});edit(wb,'K3',{t:'n',v:0.6667,z:'0.00%'});assert.equal(read(wb).rows[0].weight,'33,33');assert.equal(read(wb).rows[1].weight,'66,67');
wb=fixture();edit(wb,'K2',{t:'n',v:0.333333,z:'0.00%'});assert.throws(()=>read(wb),/hai chữ số/);
assert.equal(result.rows[1].price,'0');assert.equal(current[0].row.weight,'40');
assert.throws(()=>read(fixture(),current,'other'),/Dự án/);
assert.throws(()=>read(fixture(),[{...current[0],revisionToken:'f'.repeat(64)},current[1]]),/phiên bản/);
wb=fixture();edit(wb,'E3',{t:'s',v:'A'});assert.throws(()=>read(wb),/định danh/);
wb=fixture();edit(wb,'J2',{t:'n',f:'SUM(J3:J9)',v:100});assert.throws(()=>read(wb),/công thức/);
wb=fixture();edit(wb,'K2',{t:'n',f:'20+20',v:40});assert.throws(()=>read(wb),/công thức/);
wb=fixture();edit(wb,'K2',{t:'s',v:'50'});assert.throws(()=>read(wb,[{...current[0],row:{...current[0].row,__weightWritable:false}},current[1]]),/chỉ đọc/);
wb=fixture();wb.Sheets[CHILD_CATALOG_EDIT_SHEET]['!ref']='A1:L2';assert.throws(()=>read(wb),/số cột\/dòng/);
wb=fixture();edit(wb,'H1',{t:'s',v:'wrong'});assert.throws(()=>read(wb),/Tên cột/);
wb=fixture();edit(wb,'F2',{t:'s',f:'1+1',v:'2'});assert.throws(()=>read(wb),/định danh/);
console.log('Child catalog actual XLSX round-trip: round-trip and guards PASS (no writes)');
