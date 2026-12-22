import { evaluateInputArithmetic, isInputArithmetic } from './inputArithmetic.ts';

export type TeamAdvanceDraft = { period: string; amounts: Readonly<Record<string, number>>; cells?: Readonly<Record<string, TeamPaymentCellValues>>; history?: Readonly<Record<string, TeamPaymentHistory>> };
export type TeamAdvanceInput = { period: string; amount?: number };
export const isAdvanceAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 9_999_999_999_999;

type InputNumberPreset = 'dot_comma'|'comma_dot';

function parsePaymentNumberToken(input: string, preset: InputNumberPreset, fractional = true): number | null {
  const en=preset==='comma_dot';
  const whole=en?/^(?:\d+|\d{1,3}(?:,\d{3})+)$/ : /^(?:\d+|\d{1,3}(?:\.\d{3})+)$/;
  const decimal=en?/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/ : /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/;
  if (!(fractional ? decimal : whole).test(input)) return null;
  const value=Number(en?input.replace(/,/g,''):input.replace(/\./g,'').replace(',','.'));
  return Number.isFinite(value) && value <= 9_999_999_999_999 ? value : null;
}

export function parseAdvanceAmount(raw: string, preset: InputNumberPreset = 'dot_comma'): number | null {
  const input=raw.trim();
  const value=isInputArithmetic(input)
    ? evaluateInputArithmetic(input, token=>parsePaymentNumberToken(token,preset))
    : parsePaymentNumberToken(input,preset,false);
  return isAdvanceAmount(value) ? value : null;
}

export function isAdvancePeriod(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value+'T00:00:00Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10)===value;
}

export type TeamPaymentCellType = 'text' | 'money' | 'qty' | 'percent' | 'advance';
export type TeamPaymentCellValues = Readonly<Record<string, string | number>>;
export type TeamPaymentCell = { key: string; type: TeamPaymentCellType };
export function isPaymentCellValue(value:unknown, type:TeamPaymentCellType):value is string|number {
  if (type==='text') return typeof value==='string' && value.length>0 && value.length<=240;
  if (type==='money'||type==='advance') return isAdvanceAmount(value);
  return typeof value==='number' && Number.isFinite(value) && value>=0 && value<=(type==='percent'?1:9_999_999_999);
}
export function parsePaymentCell(raw:string, type:TeamPaymentCellType, preset:'dot_comma'|'comma_dot') {
  let clean=raw.trim();
  if(!clean)return {ok:true as const};
  if(type==='text')return isPaymentCellValue(clean,type)?{ok:true as const,value:clean}:{ok:false as const};
  if(type==='money'||type==='advance'){
    const value=parseAdvanceAmount(clean,preset);
    return value!==null?{ok:true as const,value}:{ok:false as const};
  }
  if(type==='percent')clean=clean.replace(/%$/,'').trim();
  const parsed=isInputArithmetic(clean)
    ? evaluateInputArithmetic(clean, token=>parsePaymentNumberToken(token,preset))
    : parsePaymentNumberToken(clean,preset);
  if(parsed===null || parsed<0 || parsed>(type==='percent'?100:9_999_999_999))return {ok:false as const};
  const number=Number(parsed.toFixed(2));
  const value=type==='percent'?number/100:number;
  return isPaymentCellValue(value,type)?{ok:true as const,value}:{ok:false as const};
}

type CellValue = string | number | undefined;
type TeamPaymentChange = { cell:TeamPaymentCell; before:CellValue; after:CellValue };
type TeamPaymentHistory = { undo:readonly (readonly TeamPaymentChange[])[]; redo:readonly (readonly TeamPaymentChange[])[] };
export function paymentDraftHistory(draft:TeamAdvanceDraft):TeamPaymentHistory {
  return draft.history?.[draft.period] ?? {undo:[],redo:[]};
}
function draftCell(draft:TeamAdvanceDraft,cell:TeamPaymentCell):CellValue {
  return cell.type==='advance'?draft.amounts[draft.period]:draft.cells?.[draft.period]?.[cell.key];
}
function writeDraftCell(draft:TeamAdvanceDraft,cell:TeamPaymentCell,value:CellValue):TeamAdvanceDraft {
  if(cell.type==='advance'){
    const amounts={...draft.amounts};
    if(value===undefined)delete amounts[draft.period]; else amounts[draft.period]=Number(value);
    return {...draft,amounts};
  }
  const changes={...draft.cells?.[draft.period]};
  if(value===undefined)delete changes[cell.key]; else changes[cell.key]=value;
  return {...draft,cells:{...draft.cells,[draft.period]:changes}};
}
export function commitPaymentCells(draft:TeamAdvanceDraft,edits:readonly {cell:TeamPaymentCell;value:CellValue}[]):TeamAdvanceDraft {
  const keys=new Set<string>();
  const step:TeamPaymentChange[]=[];
  for(const {cell,value} of edits){
    if(keys.has(cell.key)||(value!==undefined&&!isPaymentCellValue(value,cell.type)))throw new Error('Dữ liệu ô Thanh toán không hợp lệ.');
    keys.add(cell.key);
    const before=draftCell(draft,cell);
    if(before!==value)step.push({cell,before,after:value});
  }
  if(!step.length)return draft;
  const h=paymentDraftHistory(draft);
  const changed=step.reduce((next,x)=>writeDraftCell(next,x.cell,x.after),draft);
  return {...changed,history:{...draft.history,[draft.period]:{undo:[...h.undo,step].slice(-60),redo:[]}}};
}
export function commitPaymentCell(draft:TeamAdvanceDraft,cell:TeamPaymentCell,value:CellValue):TeamAdvanceDraft {
  return value!==undefined&&!isPaymentCellValue(value,cell.type)?draft:commitPaymentCells(draft,[{cell,value}]);
}
export function replayPaymentCell(draft:TeamAdvanceDraft,direction:'undo'|'redo'):TeamAdvanceDraft {
  const h=paymentDraftHistory(draft), step=h[direction].at(-1);
  if(!step||step.some(change=>draftCell(draft,change.cell)!==(direction==='undo'?change.after:change.before)))return draft;
  const next=direction==='undo'?{undo:h.undo.slice(0,-1),redo:[...h.redo,step]}:{undo:[...h.undo,step],redo:h.redo.slice(0,-1)};
  const updated=step.reduce((d,change)=>writeDraftCell(d,change.cell,direction==='undo'?change.before:change.after),draft);
  return {...updated,history:{...draft.history,[draft.period]:next}};
}
