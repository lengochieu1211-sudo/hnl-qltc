import type { RoomProgressItem, TeamInfo, TeamRoomDetail } from '../types';
import type { TeamSubItemDetail } from './teamUtils';
import {buildTeamPaymentGroups,type PaymentBasis} from './teamPaymentModel.ts';
import {isTeamUnitRate,MAX_TEAM_UNIT_RATE} from './projectTeamRates.ts';
import {MAX_ADVANCE_AMOUNT,isAdvanceAmount,isAdvancePeriod,isPersistedPaymentCellValue,type TeamAdvanceInput,type TeamPaymentCell,type TeamPaymentCellValues,type TeamPaymentCellType} from './teamPaymentAdvance.ts';
import type {PaymentRowKind} from './teamPaymentXlsxStyle';
import type {ProjectChildCatalogItem} from './projectChildCatalog.ts';

/** Plain rate Maps remain valid; server snapshots can also supply verified label metadata. */
export type TeamPaymentRateSnapshot=ReadonlyMap<string,number|null>&{readonly catalogItems?:readonly ProjectChildCatalogItem[]};

export type TeamPaymentOptions={
  team:TeamInfo; teams:TeamInfo[]; rooms:RoomProgressItem[];
  main:TeamRoomDetail[]; children:TeamSubItemDetail[]; projectName:string;
  exportDate:string; basis?:PaymentBasis; unitRates?:TeamPaymentRateSnapshot; advance?:TeamAdvanceInput; cellValues?:TeamPaymentCellValues;
};
const roman=(n:number)=>{if(n>3999)return String(n);const pairs:[number,string][]=[[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];let s='';for(const [v,r] of pairs)while(n>=v){s+=r;n-=v;}return s;};
const basisLabel={inspected:'đã hoàn thành và đạt nghiệm thu',constructed:'đã hoàn thành',assigned:'được giao',started:'được giao (chưa thi công/chưa xác nhận: 0%)'};
type CellValue=string|number;
type Formula={cell:string;formula:string;value:number|string};
const serialDate=(date:string)=>{
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(!m)throw new Error('Ngày xuất Thanh Toán không hợp lệ.');
  const epoch=Date.UTC(+m[1],+m[2]-1,+m[3]);const check=new Date(epoch);
  if(check.toISOString().slice(0,10)!==date)throw new Error('Ngày xuất Thanh Toán không hợp lệ.');
  return epoch/86400000+25569;
};

/** Attach one independent nine-column payment form to an existing single-team workbook. */
export function buildTeamPaymentForm(opts:TeamPaymentOptions){
  const basis=opts.basis||'started';
  const selectedAdvance=opts.advance && isAdvancePeriod(opts.advance.period) ? opts.advance : undefined;
  const advanceAmount=isAdvanceAmount(selectedAdvance?.amount) ? selectedAdvance.amount : 0;
  const groups=buildTeamPaymentGroups({...opts,basis,catalogItems:opts.unitRates?.catalogItems});
  const rows:CellValue[][]=[],kinds:PaymentRowKind[]=[],heights:number[]=[],merges:Array<{s:{r:number;c:number};e:{r:number;c:number}}>=[],formulas:Formula[]=[];
  const push=(kind:PaymentRowKind,cells:CellValue[],height=22)=>{
    rows.push([...cells,...Array(Math.max(0,10-cells.length)).fill('')]);kinds.push(kind);heights.push(height);return rows.length;
  };
  const merge=(r:number,a:number,b:number)=>merges.push({s:{r:r-1,c:a},e:{r:r-1,c:b}});
  const f=(cell:string,formula:string,value:number|string='')=>formulas.push({cell,formula,value});
  const editable = new Map<string,TeamPaymentCell>();
  // Display catalog corrections beside, never in place of, immutable billing units.
  const currentCatalogUnits = new Map<number,string>();
  function edited(cell:string, parts:string[], type:TeamPaymentCellType, fallback:CellValue):CellValue {
    const key=JSON.stringify(parts);
    editable.set(cell,{key,type});
    const value=opts.cellValues && Object.hasOwn(opts.cellValues,key) ? opts.cellValues[key] : undefined;
    return isPersistedPaymentCellValue(value,type)?value:fallback;
  }
  type CachedAmount = number | '';
  const validSum=(values:CachedAmount[]):CachedAmount=>values.every(v=>typeof v==='number')
    ? values.reduce<number>((total,v)=>total+Number(v),0) : '';
  const groupGross:CachedAmount[]=[], groupPaid:CachedAmount[]=[];
  const title=push('title',['PHIẾU XÁC ĐỊNH GIÁ TRỊ TẠM ỨNG'],33);merge(title,0,8);
  const date=push('date',['','Kỳ thanh toán',selectedAdvance?.period.split('-').reverse().join('/') ?? '','Ngày:',serialDate(opts.exportDate)],24);merge(date,4,5);
  let r=push('meta',['Công trình: '+opts.projectName],25);merge(r,0,8);
  r=push('meta',['Hạng mục: Theo chi tiết công việc của đội'],23);merge(r,0,8);
  r=push('meta',['Đội thi công: '+opts.team.name+(opts.team.leader&&opts.team.leader!==opts.team.name?' – '+opts.team.leader:'')],25);merge(r,0,8);
  r=push('note',['KL theo nhóm '+basisLabel[basis]+' trong phạm vi lọc. '+(basis==='started'?'Căn chưa thi công giữ KL giao, mặc định 0% và không tính giá trị. Căn đang hoặc đã thi công tạm tính 90% nếu chưa nhập. Chỉnh % ở từng căn; dòng hạng mục tự tổng hợp theo thành tiền. ':'')+'Ô vàng: kiểm tra KL, nhập KL kỳ này, kiểm tra đơn giá, tỷ lệ và đã ứng kỳ trước (0 nếu không có).'],basis==='started'?45:31);merge(r,0,8);
  if(groups.some(group=>group.items.some(item=>item.catalogRateConflict))){
    r=push('note',['Có dòng còn lẫn hạng mục đã liên kết và giá cũ. Chỉ giữ giá cũ khi xác định được và chưa ngừng áp giá; nếu chưa rõ thì để trống. Đối chiếu các dòng này trước khi chốt.'],38);
    merge(r,0,8);
  }
  const priceKeys=new Set([
    ...groups.flatMap(group=>group.items.map(item=>JSON.stringify(['item',item.draftKey,'price']))),
    ...Array.from({length:4},(_,i)=>JSON.stringify(['extra',String(i+1),'F'])),
  ]);
  const invalidSavedMoney=Object.entries(opts.cellValues??{}).some(([key,value])=>
    priceKeys.has(key)&&isAdvanceAmount(value)&&!isTeamUnitRate(value));
  if(invalidSavedMoney){
    r=push('note',['Có đơn giá đã lưu vượt giới hạn. Giữ nguyên số đã lưu; ô thành tiền liên quan không tính đến khi sửa đơn giá hợp lệ.'],38);
    merge(r,0,8);
  }
  const headerRow=push('header',['STT','Mô tả','ĐVT','Khối lượng kỳ này','Khối lượng lũy kế','Đơn giá (VNĐ)','Thành tiền (VNĐ)','%','Thanh toán (VNĐ)'],38);
  const start=headerRow+1;
  for(const [gi,g] of groups.entries()){
    const groupRow=push('group',[roman(gi+1),g.name,g.parentUnit],Math.max(25,14+Math.ceil(g.name.length/50)*11));
    const groupStart=rows.length+1;
    const itemGross:CachedAmount[]=[], itemPaid:CachedAmount[]=[];
    for(const [ii,item] of g.items.entries()){
      const catalogPrice=!item.catalogRateConflict && item.catalogRateKey ? opts.unitRates?.get(item.catalogRateKey) : undefined;
      const legacyPrice=item.rateKey?opts.unitRates?.get(item.rateKey):undefined;
      // An explicit catalog null (Ngừng áp giá) is not a missing record.
      const stopped=(item.catalogRateKeys??[]).some(key=>opts.unitRates?.get(key)===null);
      const originalPrice=stopped?null:isTeamUnitRate(catalogPrice)?catalogPrice:legacyPrice;
      const index=rows.length+1;
      const price=edited('F'+index,['item',item.draftKey,'price'],'money',isTeamUnitRate(originalPrice)?originalPrice:'');
      const itemRow=push('item',[ii+1,item.name,item.unit,'','',price,'','','','PAY'],Math.max(24,14+Math.ceil(item.name.length/50)*11));
      if(item.currentCatalogUnit)currentCatalogUnits.set(itemRow,item.currentCatalogUnit);
      const first=rows.length+1;
      const detailGross:CachedAmount[]=[], detailPaid:CachedAmount[]=[], enteredQty:number[]=[];
      for(const d of item.details){
        const qty=edited('D'+(rows.length+1),['detail',item.draftKey,d.draftKey,'qty'],'qty','');
        if(typeof qty==='number')enteredQty.push(qty);
        const rate=Number(edited('H'+(rows.length+1),['detail',item.draftKey,d.draftKey,'rate'],'percent',d.notStarted?0:0.9));
        const detail=push('detail',['',d.label,item.unit,qty,d.quantity??'','','',rate],Math.max(21,11+Math.ceil(d.label.length/50)*11));
        const gross:CachedAmount=(d.notStarted&&rate===0)||(d.quantity===0&&(price===''||isTeamUnitRate(price))) ? 0 :
          d.quantity!==null&&isTeamUnitRate(price) ? d.quantity*price : '';
        const paid:CachedAmount=typeof gross==='number' ? gross*rate : '';
        detailGross.push(gross); detailPaid.push(paid);
        f('G'+detail,detailAmountFormula(detail,itemRow,d.notStarted),gross);
        f('I'+detail,paidFormula(detail),paid);
      }
      const last=rows.length;
      const count=item.details.length;
      const known=item.details.every(d=>d.quantity!==null);
      const total=known?item.details.reduce((s,d)=>s+(d.quantity??0),0):'';
      f('D'+itemRow,'IF(COUNT(D'+first+':D'+last+')=0,"",SUM(D'+first+':D'+last+'))',enteredQty.length?enteredQty.reduce((a,b)=>a+b,0):'');
      f('E'+itemRow,'IF(AND(COUNT(E'+first+':E'+last+')='+count+',COUNTIF(E'+first+':E'+last+',"<0")=0),SUM(E'+first+':E'+last+'),"")',total);
      const gross=validSum(detailGross), paid=validSum(detailPaid);
      itemGross.push(gross); itemPaid.push(paid);
      // A value-weighted ratio, not the average of room percentages. Blank when
      // prices are missing or the item has no gross value to use as a denominator.
      f('H'+itemRow,'IF(AND(ISNUMBER(G'+itemRow+'),G'+itemRow+'>0,ISNUMBER(I'+itemRow+')),I'+itemRow+'/G'+itemRow+',"")',
        typeof gross==='number'&&gross>0&&typeof paid==='number'?paid/gross:'');
      for(const [col,cached] of [['G',gross],['I',paid]] as const){
        const range=col+first+':'+col+last;
        f(col+itemRow,'IF(COUNT('+range+')='+count+',SUM('+range+'),"")',cached);
      }
    }
    const groupEnd=rows.length;
    const gross=validSum(itemGross), paid=validSum(itemPaid);
    groupGross.push(gross); groupPaid.push(paid);
    f('G'+groupRow,subtotalFormula('G',groupStart,groupEnd),gross);
    f('I'+groupRow,subtotalFormula('I',groupStart,groupEnd),paid);
  }
  if(!groups.length){r=push('note',['Chưa có khối lượng đủ định danh cho đội trong phạm vi xuất.']);merge(r,0,8);}
  const extrasGroup=push('group',[roman(groups.length+1),'PHÁT SINH KHÁC']);
  const extraGross:CachedAmount[]=[],extraPaid:CachedAmount[]=[];
  for(let i=1;i<=4;i++){
    const row=rows.length+1;
    const val=(col:string,type:TeamPaymentCellType,original:CellValue='')=>edited(col+row,['extra',String(i),col],type,original);
    const desc=val('B','text'),unit=val('C','text'),qty=val('D','qty'),price=val('F','money'),rate=Number(val('H','percent',1));
    push('extra',[i,desc,unit,qty,'',price,'',rate,'','PAY'],25);
    const gross:CachedAmount=desc===''&&unit===''&&qty===''&&price===''?0:desc!==''&&unit!==''&&typeof qty==='number'&&isTeamUnitRate(price)?qty*price:'';
    const paid:CachedAmount=typeof gross==='number'?gross*rate:'';
    extraGross.push(gross);extraPaid.push(paid);
    f('E'+row,'IF(ISNUMBER(D'+row+'),D'+row+',"")',qty);
    f('G'+row,'IF(AND(B'+row+'="",C'+row+'="",D'+row+'="",E'+row+'="",F'+row+'=""),0,IF(AND(B'+row+'<>"",C'+row+'<>"",ISNUMBER(E'+row+'),E'+row+'>=0,ISNUMBER(F'+row+'),F'+row+'>=0,F'+row+'<='+MAX_TEAM_UNIT_RATE+',IF(ISNUMBER(F'+row+'),MOD(F'+row+',1)=0,FALSE)),E'+row+'*F'+row+',""))',gross);
    f('I'+row,paidFormula(row),paid);
  }
  const end=rows.length;
  const extrasGross=validSum(extraGross),extrasPaid=validSum(extraPaid);
  groupGross.push(extrasGross);groupPaid.push(extrasPaid);
  f('G'+extrasGroup,subtotalFormula('G',extrasGroup+1,end),extrasGross);
  f('I'+extrasGroup,subtotalFormula('I',extrasGroup+1,end),extrasPaid);
  const totalFormula=(c:string)=>subtotalFormula(c,start,end);
  const totalGross=validSum(groupGross),totalPaid=validSum(groupPaid);
  const total=push('total',['','TỔNG GIÁ TRỊ','','','','','','',''],26);
  f('G'+total,totalFormula('G'),totalGross);f('I'+total,totalFormula('I'),totalPaid);
  push('spacer',[],11);
  const advance=push('summaryInput',['','TỔNG ĐÃ ỨNG KỲ TRƯỚC','','','','',advanceAmount],25);merge(advance,1,5);
  editable.set('G'+advance,{key:'advance',type:'advance'});
  const cumulative=push('summary',['','GIÁ TRỊ LŨY KẾ'],25);merge(cumulative,1,5);
  f('G'+cumulative,'IF(ISNUMBER(G'+total+'),G'+total+',"")',totalGross);
  const retained=push('summary',['','GIÁ TRỊ GIỮ LẠI'],25);merge(retained,1,5);
  f('G'+retained,'IF(AND(ISNUMBER(G'+total+'),ISNUMBER(I'+total+')),G'+total+'-I'+total+',"")',typeof totalGross==='number'&&typeof totalPaid==='number'?totalGross-totalPaid:'');
  const due=push('summary',['','TỔNG GIÁ TRỊ THỰC HIỆN ĐẾN KỲ NÀY'],25);merge(due,1,5);
  const dueAmount=typeof totalPaid==='number' ? totalPaid-advanceAmount : '';
  f('G'+due,'IF(AND(ISNUMBER(I'+total+'),ISNUMBER(G'+advance+'),G'+advance+'>=0,G'+advance+'<='+MAX_ADVANCE_AMOUNT+',IF(ISNUMBER(G'+advance+'),MOD(G'+advance+',1)=0,FALSE)),I'+total+'-G'+advance+',"")',dueAmount);
  const final=push('summaryFinal',['','GIÁ TRỊ ĐƯỢC THANH TOÁN KỲ NÀY'],28);merge(final,1,5);
  f('G'+final,'IF(ISNUMBER(G'+due+'),ROUND(G'+due+',-3),"")',typeof dueAmount==='number'
    ? Math.sign(dueAmount)*Math.round(Math.abs(dueAmount)/1000)*1000 : '');
  const check=push('note',[''],28);merge(check,0,8);
  f('A'+check,'IF(NOT(ISNUMBER(I'+total+')),"Cần điền đủ khối lượng, đơn giá và tỷ lệ hợp lệ.",IF(OR(NOT(ISNUMBER(G'+advance+')),G'+advance+'<0,G'+advance+'>'+MAX_ADVANCE_AMOUNT+',IF(ISNUMBER(G'+advance+'),MOD(G'+advance+',1)<>0,TRUE)),"Cần nhập giá trị đã ứng kỳ trước (0 nếu chưa ứng).",IF(G'+due+'<0,"Đã ứng vượt giá trị lũy kế; kiểm tra trước khi thanh toán.","")))',typeof totalPaid!=='number'?'Cần điền đủ khối lượng, đơn giá và tỷ lệ hợp lệ.':typeof dueAmount==='number'&&dueAmount<0?'Đã ứng vượt giá trị lũy kế; kiểm tra trước khi thanh toán.':'');
  const signed=push('meta',['','','','','','Ngày','',serialDate(opts.exportDate)],24);merge(signed,7,8);
  const signature=push('signature',['ĐỘI THI CÔNG','','KẾ TOÁN','','GIÁM SÁT','','','GIÁM ĐỐC'],26);
  merge(signature,0,1);merge(signature,2,3);merge(signature,4,6);merge(signature,7,8);
  push('spacer',[],70);
  const signatureNames=push('signature',[opts.team.leader||opts.team.name,'','','','','','',''],24);
  merge(signatureNames,0,1);merge(signatureNames,2,3);merge(signatureNames,4,6);merge(signatureNames,7,8);
  return {rows,kinds,heights,merges,formulas,editable,headerRow,signatureDateRow:signed,currentCatalogUnits,invalidSavedMoney};
}
function subtotalFormula(c:string,start:number,end:number){
  const marker='J'+start+':J'+end, amounts=c+start+':'+c+end;
  return 'IF(SUMPRODUCT(--('+marker+'="PAY"),--ISNUMBER('+amounts+'))=COUNTIF('+marker+',"PAY"),SUMIF('+marker+',"PAY",'+amounts+'),"")';
}
function detailAmountFormula(r:number,itemRow:number,notStarted:boolean){
  const price='F'+itemRow;
  const normal='IF(AND(ISNUMBER(E'+r+'),E'+r+'=0,'+price+'=""),0,IF(AND(ISNUMBER(E'+r+'),E'+r+'>=0,ISNUMBER('+price+'),'+price+'>=0,'+price+'<='+MAX_TEAM_UNIT_RATE+',IF(ISNUMBER('+price+'),MOD('+price+',1)=0,FALSE)),E'+r+'*'+price+',""))';
  // A room explicitly at 0% before work starts stays visible but contributes
  // no performed value or retained payment. Clearing the explicit override
  // cannot accidentally inherit the rate from the item.
  return notStarted?'IF(AND(ISNUMBER(H'+r+'),H'+r+'=0),0,IF(AND(ISNUMBER(H'+r+'),H'+r+'>0,H'+r+'<=1),'+normal+',""))':normal;
}
function paidFormula(r:number){return 'IF(AND(ISNUMBER(G'+r+'),ISNUMBER(H'+r+'),H'+r+'>=0,H'+r+'<=1),G'+r+'*H'+r+',"")';}
