/** Apply print-like styles to only the appended payment sheet. */
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate';
import {styleTeamPaymentXml,type PaymentSheetLayout} from './teamPaymentXmlLayout';
export type {PaymentRowKind,PaymentSheetLayout} from './teamPaymentXmlLayout';
export function styleTeamPaymentXlsx(bytes:Uint8Array,layout:PaymentSheetLayout):Uint8Array {
  const zip=unzipSync(bytes),path='xl/worksheets/sheet'+layout.sheetIndex+'.xml';
  if(!zip[path]||!zip['xl/styles.xml'])throw new Error('Không tìm thấy sheet Thanh Toán khi định dạng.');
  const result=styleTeamPaymentXml(strFromU8(zip['xl/styles.xml']),strFromU8(zip[path]),layout);
  zip['xl/styles.xml']=strToU8(result.stylesXml);zip[path]=strToU8(result.sheetXml);
  return zipSync(zip,{level:6});
}
