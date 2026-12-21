/** Append, never replace, the shared XLSX style table: existing team sheets retain
 * their original style IDs, formulas, values and XML byte content. */
export type PaymentRowKind='title'|'date'|'meta'|'note'|'header'|'group'|'item'|'detail'|'extra'|'total'|'summary'|'summaryInput'|'summaryFinal'|'signature'|'spacer';
export type PaymentSheetLayout={sheetIndex:number;headerRow:number;kinds:PaymentRowKind[];signatureDateRow:number};
const font=(size:number,bold:boolean,color:string)=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><name val="Arial"/><color rgb="'+color+'"/></font>';
const fill=(color:string)=>'<fill><patternFill patternType="solid"><fgColor rgb="'+color+'"/><bgColor indexed="64"/></patternFill></fill>';
const border='<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>';
function appendBlock(xml:string,tag:string,items:string[]):{xml:string;base:number}{
  const re=new RegExp('<'+tag+'\\b([^>]*)>([\\s\\S]*?)</'+tag+'>');
  const match=re.exec(xml);
  if(!match)throw new Error('Thiếu bảng '+tag+' trong định dạng Excel.');
  const count=/\bcount="(\d+)"/.exec(match[1]);
  if(!count)throw new Error('Thiếu số lượng định dạng '+tag+'.');
  const base=Number(count[1]);
  const attrs=match[1].replace(/\bcount="\d+"/,'count="'+(base+items.length)+'"');
  return {xml:xml.slice(0,match.index)+'<'+tag+attrs+'>'+match[2]+items.join('')+'</'+tag+'>'+xml.slice(match.index+match[0].length),base};
}
export function styleTeamPaymentXml(stylesXml:string,sheetXml:string,layout:PaymentSheetLayout):{stylesXml:string;sheetXml:string}{
  let styles=stylesXml;
  const fonts=appendBlock(styles,'fonts',[font(11,false,'FF0F172A'),font(16,true,'FF0F172A'),font(11,true,'FF1E293B'),font(10,false,'FF64748B'),font(11,false,'FF1D4ED8')]);styles=fonts.xml;
  const fills=appendBlock(styles,'fills',[fill('FFE2E8F0'),fill('FFF1F5F9'),fill('FFFFF2CC'),fill('FFDBEAFE')]);styles=fills.xml;
  const borders=appendBlock(styles,'borders',[border]);styles=borders.xml;
  // Keep SheetJS's pre-existing date format and append a new one only when needed.
  const fmtIds=[...styles.matchAll(/numFmtId="(\d+)"/g)].map(m=>Number(m[1]));
  const dateFmtId=Math.max(163,...fmtIds)+1;
  if(/<numFmts\b[^>]*>/.test(styles)&&!/<numFmts\b[^>]*\/>/.test(styles)){
    styles=appendBlock(styles,'numFmts',['<numFmt numFmtId="'+dateFmtId+'" formatCode="dd/mm/yyyy"/>']).xml;
  }else{
    const block='<numFmts count="1"><numFmt numFmtId="'+dateFmtId+'" formatCode="dd/mm/yyyy"/></numFmts>';
    if(/<numFmts\b[^>]*\/>/.test(styles))styles=styles.replace(/<numFmts\b[^>]*\/>/,block);
    else styles=styles.replace(/(<styleSheet\b[^>]*>)/,'$1'+block);
  }
  const xfs:string[]=[],indices=new Map<string,number>();
  const style=(fontOffset:number,fillOffset:number|undefined,hasBorder:boolean,align:string,fmt=0)=>{
    const key=[fontOffset,fillOffset??-1,hasBorder,align,fmt].join(':');let i=indices.get(key);
    if(i!==undefined)return i;
    i=xfs.length;indices.set(key,i);
    xfs.push('<xf numFmtId="'+fmt+'" fontId="'+(fonts.base+fontOffset)+'" fillId="'+(fillOffset===undefined?0:fills.base+fillOffset)+'" borderId="'+(hasBorder?borders.base:0)+'" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="'+align+'" vertical="center" wrapText="1"/></xf>');
    return i;
  };
  const cellStyle=(kind:PaymentRowKind,col:string,row:number)=>{
    const align=col==='B'?'left':col==='A'||col==='C'||col==='H'?'center':'right';
    const numberFormat=col==='D'||col==='E'?4:col==='F'||col==='G'||col==='I'?3:col==='H'?10:0;
    if(kind==='title')return style(1,undefined,false,'center');
    if(kind==='date')return col==='E'?style(4,2,false,'center',dateFmtId):col==='C'?style(4,2,false,'left'):style(2,undefined,false,'left');
    if(row===layout.signatureDateRow&&col==='H')return style(0,undefined,false,'center',dateFmtId);
    if(kind==='meta')return style(2,undefined,false,'left');
    if(kind==='note')return style(3,undefined,false,'left');
    if(kind==='header')return style(2,0,true,'center');
    if(kind==='group')return style(2,0,true,col==='B'?'left':col==='G'||col==='I'?'right':'center',col==='G'||col==='I'?3:0);
    if(kind==='item')return style(col==='F'||col==='H'?4:2,col==='F'||col==='H'?2:1,true,align,numberFormat);
    if(kind==='detail')return style(['D','E','H'].includes(col)?4:0,['D','E','H'].includes(col)?2:undefined,true,align,numberFormat);
    if(kind==='extra')return style(['B','C','D','E','F','H'].includes(col)?4:0,['B','C','D','E','F','H'].includes(col)?2:undefined,true,align,numberFormat);
    if(kind==='total')return style(2,0,true,align,numberFormat);
    // The five summary lines move when the number of work details changes.
    // Preserve amount formats and highlights without a box around column G.
    if(kind==='summaryInput')return style(col==='G'?4:2,col==='G'?2:undefined,false,col==='G'?'right':'left',col==='G'?3:0);
    if(kind==='summary'||kind==='summaryFinal')return style(2,kind==='summaryFinal'?3:undefined,false,col==='G'?'right':'left',col==='G'?3:0);
    if(kind==='signature')return style(2,undefined,false,'center');
    return style(0,undefined,false,'left');
  };
  const xml=sheetXml;
  // Enumerate choices before inserting to obtain a constant style ID offset.
  layout.kinds.forEach((kind,index)=>{for(const col of 'ABCDEFGHI')cellStyle(kind,col,index+1);});
  const appended=appendBlock(styles,'cellXfs',xfs);

  let rewritten=xml.replace(/<c\s+r="([A-Z]+)(\d+)"([^>]*)>/g,(match,col:string,number:string,attrs:string)=>{
    if(!/^[A-I]$/.test(col))return match;
    const kind=layout.kinds[Number(number)-1];if(!kind)return match;
    const id=appended.base+cellStyle(kind,col,Number(number));
    const selfClosed=/\/\s*$/.test(attrs);
    return '<c r="'+col+number+'" s="'+id+'"'+attrs.replace(/\s+s="\d+"/g,'').replace(/\/\s*$/,'')+(selfClosed?'/':'')+'>';
  });
  const freeze='<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="'+layout.headerRow+'" topLeftCell="A'+(layout.headerRow+1)+'" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A'+(layout.headerRow+1)+'" sqref="A'+(layout.headerRow+1)+'"/></sheetView></sheetViews>';
  if(/<sheetViews\b/.test(rewritten))rewritten=rewritten.replace(/<sheetViews[\s\S]*?<\/sheetViews>/,freeze);
  else if(/<dimension\b[^>]*\/>/.test(rewritten))rewritten=rewritten.replace(/(<dimension\b[^>]*\/>)/,'$1'+freeze);
  else rewritten=rewritten.replace(/(<worksheet\b[^>]*>)/,'$1'+freeze);
  const pagePr='<pageSetUpPr fitToPage="1"/>';
  if(/<sheetPr\b[^>]*\/>/.test(rewritten)) rewritten=rewritten.replace(/<sheetPr\b([^>]*)\/>/,'<sheetPr$1>'+pagePr+'</sheetPr>');
  else if(/<sheetPr\b[^>]*>/.test(rewritten)){if(!/<pageSetUpPr\b/.test(rewritten))rewritten=rewritten.replace('</sheetPr>',pagePr+'</sheetPr>');}
  else rewritten=rewritten.replace(/(<worksheet\b[^>]*>)/,'$1<sheetPr>'+pagePr+'</sheetPr>');
  const print='<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.15" footer="0.15"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>';
  // SheetJS may include default margins. Replace them without changing other sheets.
  rewritten=rewritten.replace(/<pageMargins\b[^>]*\/>/,'').replace(/<pageSetup\b[^>]*\/>/,'');
  const tail=/<(?:headerFooter|rowBreaks|colBreaks|customProperties|cellWatches|ignoredErrors|smartTags|drawing|legacyDrawing|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b/;
  if(tail.test(rewritten))rewritten=rewritten.replace(tail,match=>print+match);
  else rewritten=rewritten.replace('</worksheet>',print+'</worksheet>');
  return {stylesXml:appended.xml,sheetXml:rewritten};
}
