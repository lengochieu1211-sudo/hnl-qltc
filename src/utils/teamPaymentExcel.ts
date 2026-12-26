import * as XLSX from 'xlsx';
import {buildTeamPaymentForm,type TeamPaymentOptions} from './teamPaymentForm';
import {styleTeamPaymentXlsx,type PaymentSheetLayout} from './teamPaymentXlsxStyle';
export const TEAM_PAYMENT_SHEET='Thanh Toán';

/** Preserve the 01–09 sheets and append the single-team payment form. */
export function appendTeamPaymentSheet(wb:XLSX.WorkBook,opts:TeamPaymentOptions):PaymentSheetLayout {
  const {rows,kinds,heights,merges,formulas,headerRow,signatureDateRow,currentCatalogUnits}=buildTeamPaymentForm(opts);
  for(const [row,unit] of currentCatalogUnits){
    rows[row-1][1]=String(rows[row-1][1])+'\nĐVT hiện hành: '+unit+' · ĐVT thanh toán giữ nguyên';
    heights[row-1]+=12;
  }
  const ws=XLSX.utils.aoa_to_sheet(rows);
  for(const x of formulas)ws[x.cell]={t:typeof x.value==='number'?'n':'s',v:x.value,f:x.formula};
  ws['!merges']=merges;ws['!rows']=heights.map(hpt=>({hpt}));
  ws['!cols']=[{wch:6},{wch:49},{wch:8},{wch:13},{wch:13},{wch:14},{wch:16},{wch:8},{wch:17},{wch:6,hidden:true}];
  ws['E2'].z='dd/mm/yyyy';ws['H'+signatureDateRow].z='dd/mm/yyyy';
  XLSX.utils.book_append_sheet(wb,ws,TEAM_PAYMENT_SHEET);
  return {sheetIndex:wb.SheetNames.length,headerRow,kinds,signatureDateRow};
}
export function serializeTeamPaymentWorkbook(wb:XLSX.WorkBook,layout:PaymentSheetLayout){
  return styleTeamPaymentXlsx(new Uint8Array(XLSX.write(wb,{bookType:'xlsx',type:'array'})),layout);
}
