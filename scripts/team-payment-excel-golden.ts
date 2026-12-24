import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {unzipSync,strFromU8} from 'fflate';
import {appendTeamPaymentSheet,serializeTeamPaymentWorkbook,TEAM_PAYMENT_SHEET} from '../src/utils/teamPaymentExcel';
import {buildTeamPaymentForm} from '../src/utils/teamPaymentForm';
import type {TeamPaymentOptions} from '../src/utils/teamPaymentForm';

const t={id:'qa-team',name:'Đội thử',leader:'Đội trưởng',defaultCount:2};
const fixture={
  team:t,teams:[t],projectName:'Công trình QA',exportDate:'2026-12-21',
  rooms:[{id:'R1',roomName:'P101',teamId:t.id,subItems:[{id:'S1',workCategoryId:'CAT-A'}]},{id:'R2',roomName:'P102',teamId:t.id,subItems:[{id:'S2',workCategoryId:'CAT-A'}]}],
  main:[],
  children:[
    {roomId:'R1',roomName:'P101',floorId:'F',floorName:'Tầng 1',teamId:t.id,teamName:t.name,workCategoryId:'CAT-A',workCategoryName:'Trần thạch cao',parentUnit:'m²',subItemId:'S1',name:'Khung',quantity:12,unit:'m²',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',targetDate:''},
    {roomId:'R2',roomName:'P102',floorId:'F',floorName:'Tầng 1',teamId:t.id,teamName:t.name,workCategoryId:'CAT-A',workCategoryName:'Trần thạch cao',parentUnit:'m²',subItemId:'S2',name:'Khung',quantity:8,unit:'m²',status:'Đã hoàn thành',inspectionStatus:'Đạt nghiệm thu',targetDate:''},
    {roomId:'R2',roomName:'P102',floorId:'F',floorName:'Tầng 1',teamId:t.id,teamName:t.name,workCategoryId:'CAT-A',workCategoryName:'Trần thạch cao',parentUnit:'m²',subItemId:'S4',name:'Khung',quantity:50,unit:'m²',status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',targetDate:''},
    {roomId:'R2',roomName:'=1+1',floorId:'F',floorName:'Tầng 1',teamId:t.id,teamName:t.name,workCategoryId:'CAT-A',workCategoryName:'Trần thạch cao',parentUnit:'m²',subItemId:'S3',name:'Khung',quantity:99,unit:'m',status:'Đã hoàn thành',inspectionStatus:'Chưa nghiệm thu',targetDate:''}
  ],
} as unknown as TeamPaymentOptions;
const form=buildTeamPaymentForm(fixture);
const zeroAdvance=buildTeamPaymentForm({...fixture,advance:{period:'2026-12-15',amount:0}});
const invalidAdvance=buildTeamPaymentForm({...fixture,advance:{period:'2026-02-30',amount:123}});
const negativeAdvance=buildTeamPaymentForm({...fixture,advance:{period:'2026-12-15',amount:-1}});
assert.equal(zeroAdvance.rows[zeroAdvance.kinds.indexOf('summaryInput')][6],0,'zero is an explicit advance');
assert.equal(zeroAdvance.rows[zeroAdvance.kinds.indexOf('date')][2],'15/12/2026');
assert.equal(invalidAdvance.rows[invalidAdvance.kinds.indexOf('summaryInput')][6],0,'invalid period rejects the submitted amount');
assert.equal(negativeAdvance.rows[negativeAdvance.kinds.indexOf('summaryInput')][6],0,'negative advance is invalid');
const find=(value:string)=>form.rows.findIndex(r=>r.includes(value))+1;
const leaf=form.kinds.indexOf('item')+1;
const unstarted=find('Tầng 1 / P102 (Chưa thi công)');
const other=form.kinds.lastIndexOf('item')+1;
const advance=find('TỔNG ĐÃ ỨNG KỲ TRƯỚC');
const final=find('GIÁ TRỊ ĐƯỢC THANH TOÁN KỲ NÀY');
const gross=find('TỔNG GIÁ TRỊ');
const wb=XLSX.utils.book_new();
for(let i=1;i<=9;i++){
  const ws=XLSX.utils.aoa_to_sheet([['Original',i],['Formula',i*2]]);
  ws.B2.f='B1*2';ws.B2.z='#,##0.00';
  XLSX.utils.book_append_sheet(wb,ws,'Original '+i);
}
const layout=appendTeamPaymentSheet(wb,fixture);
assert.equal(wb.SheetNames.length,10);
assert.equal(wb.SheetNames[9],TEAM_PAYMENT_SHEET);
const ws=wb.Sheets[TEAM_PAYMENT_SHEET];
assert.equal(ws['E'+leaf].v,70);
assert.match(ws['E'+leaf].f||'',/COUNTIF.*SUM/);
assert.equal(ws['E'+other].v,99);
assert.equal(ws['F'+leaf].v,'');
assert.equal(ws['H'+leaf].v,'','item ratio remains blank without gross value');
assert.match(ws['H'+leaf].f||'',new RegExp('I'+leaf+'/G'+leaf));
assert.equal(form.editable.has('H'+leaf),false,'item ratio is not an editable cell');
assert.equal(ws['E'+unstarted].v,50);
assert.equal(ws['H'+unstarted].v,0);
assert.equal(ws['G'+unstarted].v,0);
assert.equal(ws['I'+unstarted].v,0);
assert.equal(form.kinds[unstarted-1],'detail');
assert.equal(form.kinds.filter(k=>k==='item').length,2);
assert.equal(ws['H'+(leaf+1)].v,0.9);
assert.equal(ws['H'+(leaf+1)].f,undefined,'room percentage is a numeric input');
assert.equal(form.editable.get('H'+(leaf+1))?.type,'percent');
assert.equal(form.editable.get('H'+unstarted)?.type,'percent');
const values=Object.fromEntries([[form.editable.get('F'+leaf)!.key,100000],[form.editable.get('H'+(leaf+1))!.key,0.7]]);
const edited=buildTeamPaymentForm({...fixture,cellValues:values});
const cache=(cell:string)=>edited.formulas.find(i=>i.cell===cell)?.value;
assert.equal(edited.rows[leaf][7],0.7,'different rate is kept on the targeted room');
assert.equal(edited.rows[unstarted-1][7],0,'future room default remains zero');
assert.equal(cache('H'+leaf),0.78,'item ratio is value-weighted, not the average of 70% and 90%');
assert.equal(cache('I'+leaf),1560000,'rate affects amount only on targeted room');
const unequal=buildTeamPaymentForm({...fixture,children:fixture.children.slice(0,2).map((d,i)=>({...d,quantity:i===0?10:2})),
  cellValues:{...values,[form.editable.get('H'+(leaf+1))!.key]:0.5,[form.editable.get('H'+(leaf+2))!.key]:1}});
assert.equal(unequal.formulas.find(f=>f.cell==='H'+leaf)?.value,7/12,'50% of ten and 100% of two is 58.33%, not 75%');
assert.match(ws['G'+leaf].f||'',/COUNT\(G\d+:G\d+\).*SUM/);
assert.equal(ws['F'+advance]?.v,'');
assert.equal(ws['G'+advance]?.v,0,'default advance is zero in XLSX');
assert.equal(ws['G'+final].v,'');
assert.match(ws['G'+final].f||'',/ROUND\(G\d+,-3\)/);
assert.match(ws['G'+gross].f||'',/SUMIF\(J/);
assert.equal(ws['G'+gross].v,'');
assert.equal(ws['I'+other].v,'');
assert.equal(ws['!cols']?.[9].hidden,true);
assert.equal(ws['B'+(other+1)].f,undefined);
assert.match(String(ws['B'+(other+1)].v),/=1\+1/);
const unstyled=unzipSync(new Uint8Array(XLSX.write(wb,{bookType:'xlsx',type:'array'})));
const bytes=serializeTeamPaymentWorkbook(wb,layout);
const styled=unzipSync(bytes);
for(let i=1;i<=9;i++)assert.deepEqual(unstyled['xl/worksheets/sheet'+i+'.xml'],styled['xl/worksheets/sheet'+i+'.xml']);
const xml=strFromU8(styled['xl/worksheets/sheet10.xml']);
assert.match(xml,/showGridLines="0"/);
assert.match(xml,/fitToPage="1"/);
assert.match(xml,/orientation="portrait"/);
assert.match(xml,/hidden="true"|hidden="1"/);
assert.match(xml,/r="G\d+" s="\d+"/);
// Assert exported cell format records, not only the style ID printed in a cell.
// These rows move when teams have a different number of work details.
const styleFor=(sheetXml:string,stylesXml:string,cell:string)=>{
  const id=Number(new RegExp('<c\\s+r="'+cell+'"\\s+s="(\\d+)"').exec(sheetXml)?.[1]);
  const xfs=/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1];
  const xf=[...(xfs??'').matchAll(/<xf\b[^>]*>/g)][id]?.[0];
  assert.ok(xf,cell+' must resolve to an exported style');
  return (attr:string)=>Number(new RegExp('\\b'+attr+'="(\\d+)"').exec(xf)?.[1]);
};
const checkPaymentBorders=(sheetXml:string,stylesXml:string,advanceRow:number,detailRow:number)=>{
  for(let row=advanceRow;row<advanceRow+5;row++){
    const get=styleFor(sheetXml,stylesXml,'G'+row);
    assert.equal(get('borderId'),0,'G'+row+' payment summary must have no border');
    assert.equal(get('numFmtId'),3,'G'+row+' keeps VNĐ number format');
  }
  assert.ok(styleFor(sheetXml,stylesXml,'G'+advanceRow)('fillId')>0,'advance input stays highlighted');
  assert.ok(styleFor(sheetXml,stylesXml,'G'+(advanceRow+4))('fillId')>0,'final amount stays highlighted');
  assert.ok(styleFor(sheetXml,stylesXml,'G'+detailRow)('borderId')>0,'work detail retains borders');
};
checkPaymentBorders(xml,strFromU8(styled['xl/styles.xml']),advance,unstarted);
assert.equal(styleFor(xml,strFromU8(styled['xl/styles.xml']),'H'+leaf)('fillId'),styleFor(xml,strFromU8(styled['xl/styles.xml']),'G'+leaf)('fillId'),'formula percent has the normal item color');
assert.equal(styleFor(xml,strFromU8(styled['xl/styles.xml']),'H'+unstarted)('fillId'),styleFor(xml,strFromU8(styled['xl/styles.xml']),'D'+unstarted)('fillId'),'room percent retains editable highlight');
const extraDetails=Array.from({length:47-advance},(_,i):{room:TeamPaymentOptions['rooms'][number];row:TeamPaymentOptions['children'][number]}=>{
  const roomId='QA-EXTRA-'+i,subItemId='QA-SUB-'+i;
  return {
    room:{...fixture.rooms[0],id:roomId,roomName:roomId,subItems:[{id:subItemId,workCategoryId:'CAT-A',name:'Khung',status:'Đã hoàn thành'}]},
    row:{...fixture.children[0],roomId,roomName:roomId,subItemId,floorName:i===0?'Tầng 10':'Tầng 2'},
  };
});
const longFixture={...fixture,rooms:[...fixture.rooms,...extraDetails.map(x=>x.room)],children:[...fixture.children,...extraDetails.map(x=>x.row)]};
const longForm=buildTeamPaymentForm(longFixture);
assert.equal(longForm.kinds.indexOf('summaryInput')+1,47);
const longWb=XLSX.utils.book_new();
const longLayout=appendTeamPaymentSheet(longWb,longFixture);
const longBytes=serializeTeamPaymentWorkbook(longWb,longLayout);
const longZip=unzipSync(longBytes);
checkPaymentBorders(strFromU8(longZip['xl/worksheets/sheet1.xml']),strFromU8(longZip['xl/styles.xml']),47,longForm.kinds.indexOf('detail')+1);
const longWs=XLSX.read(longBytes,{type:'array',cellFormula:true}).Sheets[TEAM_PAYMENT_SHEET];
const longRow=(label:string)=>longForm.rows.findIndex(r=>r[1]===label)+1;
const firstFloor2=longRow('Tầng 2 / QA-EXTRA-1');
const laterRoom=longRow('Tầng 2 / QA-EXTRA-10');
const floor10=longRow('Tầng 10 / QA-EXTRA-0');
const pending=longRow('Tầng 1 / P102 (Chưa thi công)');
assert.ok(firstFloor2>0&&firstFloor2<laterRoom&&laterRoom<floor10&&floor10<pending,'floor and room order with pending last survives XLSX export');
assert.equal(longWs['H'+pending].v,0);
assert.equal(longWs['G'+pending].v,0);
assert.match(longWs['I'+pending].f||'',new RegExp('G'+pending+'\\*H'+pending));

const reloaded=XLSX.read(bytes,{type:'array',cellFormula:true,cellStyles:true});
assert.equal(reloaded.SheetNames[9],TEAM_PAYMENT_SHEET);
assert.equal(reloaded.Sheets[TEAM_PAYMENT_SHEET]['E'+leaf].v,70);
assert.equal(reloaded.Sheets[TEAM_PAYMENT_SHEET]['H'+unstarted].v,0);
assert.match(reloaded.Sheets[TEAM_PAYMENT_SHEET]['G'+final].f||'',/ROUND/);
assert.equal(reloaded.Sheets['Original 1'].B2.f,'B1*2');
console.log('Team payment XLSX round-trip, formulas, actual sheet style and 9 original sheet XML checks PASS');

// A catalog unit correction must be visible in Excel without changing financial quantities or D–I keys.
const catalog={id:'child-unit-qa',parentId:'CAT-A',name:'Khung hiện hành',originName:'Khung',unit:'m²',displayUnit:'m',archived:false,revision:2};
const unitFixture={...fixture,rooms:fixture.rooms.map(r=>({...r,subItems:r.subItems?.map(s=>({...s,name:'Khung',volumeUnit:'m²',childCatalogId:catalog.id}))})),
 children:fixture.children.slice(0,2),unitRates:Object.assign(new Map(),{catalogItems:[catalog]})};
const unitReport=buildTeamPaymentForm(unitFixture);
const unitRow=unitReport.kinds.indexOf('item')+1;
const unitWb=XLSX.utils.book_new();
appendTeamPaymentSheet(unitWb,unitFixture);
const unitWs=unitWb.Sheets[TEAM_PAYMENT_SHEET];
assert.equal(unitWs['C'+unitRow].v,'m²');
assert.match(String(unitWs['B'+unitRow].v),/ĐVT hiện hành: m · ĐVT thanh toán giữ nguyên/);
assert.equal(unitWs['E'+unitRow].v,20);
assert.equal(unitReport.currentCatalogUnits.get(unitRow),'m');
console.log('PASS Excel displays current catalog unit separately; source unit and totals retained');

// Oversize historical values stay visible, not silently replaced by catalog
// defaults. Values are blocked for new edits and both Web/XLSX amounts stay blank.
const oversizeKey=form.editable.get('F'+leaf)!.key;
const oversize=1000000000001;
const oldInvalid=buildTeamPaymentForm({...fixture,cellValues:{[oversizeKey]:oversize}});
const badRow=oldInvalid.kinds.findIndex(k=>k==='item')+1;
assert.equal(oldInvalid.rows[badRow-1][5],oversize);
assert.ok(oldInvalid.rows.some(row=>String(row[0]).includes('vượt giới hạn')));
const bodyRow=badRow+1;
assert.equal(oldInvalid.formulas.find(x=>x.cell==='G'+bodyRow)?.value,'');
assert.match(oldInvalid.formulas.find(x=>x.cell==='G'+bodyRow)!.formula,/<=1000000000000/);
assert.match(oldInvalid.formulas.find(x=>x.cell==='G'+bodyRow)!.formula,/MOD\(/);
const extraRow=oldInvalid.kinds.findIndex(k=>k==='extra')+1;
const extras=Object.fromEntries(['B','C','D','F'].map((col,i)=>[oldInvalid.editable.get(col+extraRow)!.key,['Công việc','m²',10,oversize][i]]));
const extraInvalid=buildTeamPaymentForm({...fixture,cellValues:extras});
const badExtra=extraInvalid.kinds.findIndex(k=>k==='extra')+1;
assert.equal(extraInvalid.formulas.find(x=>x.cell==='G'+badExtra)?.value,'');
assert.match(extraInvalid.formulas.find(x=>x.cell==='G'+badExtra)!.formula,/<=1000000000000/);
const fixed=buildTeamPaymentForm({...fixture,cellValues:{[oversizeKey]:12000}});
const fixedRow=fixed.kinds.findIndex(k=>k==='item')+1;
assert.equal(fixed.rows[fixedRow-1][5],12000);
assert.equal(typeof fixed.formulas.find(x=>x.cell==='G'+(fixedRow+1))?.value,'number');
console.log('PASS legacy oversized money stays visible, Web/XLSX formula limits agree, correction restores payment');
