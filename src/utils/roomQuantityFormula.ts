/** Basic room quantity expressions. No dynamic code execution or implicit missing values. */
export type QuantityVariable = 'S' | 'P' | 'L' | 'KL';
export type QuantityVariables = Partial<Record<QuantityVariable, number>>;
export type QuantityFormulaResult = { valid: true; value: number } | { valid: false; reason: string };

/** Only recognized quantity variables create a live link; numeric multiplication x/X is not a variable. */
export function hasLinkedQuantityVariables(input: string): boolean {
  return (input.toUpperCase().match(/[A-Z]+/g) || []).some(token =>
    token === 'S' || token === 'P' || token === 'L' || token === 'KL');
}

export function evaluateRoomQuantityFormula(input: string, variables: QuantityVariables = {}): QuantityFormulaResult {
  const invalid = (reason: string): QuantityFormulaResult => ({ valid: false, reason });
  if (typeof input !== 'string' || !input.trim() || input.length > 256) return invalid('Công thức trống hoặc quá dài.');
  const source = input.toUpperCase().replace(/×/g, '*').replace(/÷/g, '/');
  // One decimal separator per number; thousands separators deliberately unsupported.
  const tokens = source.match(/\s+|(?:\d+(?:[.,]\d+)?|[.,]\d+)|KL|[SPL]|[()+\-*/]/g) || [];
  if (tokens.join('') !== source) return invalid('Công thức chứa ký tự không hợp lệ.');
  const parts = tokens.filter(t => !/^\s+$/.test(t));
  let pos = 0;
  const fail = (message: string): never => { throw new Error(message); };
  const finite = (value: number): number => Number.isFinite(value) ? value : fail('Kết quả không hữu hạn.');
  const factor = (depth: number): number => {
    if (depth > 32) return fail('Công thức lồng nhau quá sâu.');
    const token = parts[pos++];
    if (token === '+' || token === '-') return finite((token === '-' ? -1 : 1) * factor(depth + 1));
    if (token === '(') {
      const value = expression(depth + 1);
      if (parts[pos++] !== ')') return fail('Thiếu dấu đóng ngoặc.');
      return value;
    }
    if (token === 'S' || token === 'P' || token === 'L' || token === 'KL') {
      const value = variables[token];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fail('Thiếu nguồn tính hợp lệ: ' + token);
      return value;
    }
    if (token && /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(token)) return finite(Number(token.replace(',', '.')));
    return fail('Thiếu số, biến hoặc biểu thức hợp lệ.');
  };
  const term = (depth: number): number => {
    let value = factor(depth);
    while (parts[pos] === '*' || parts[pos] === '/') {
      const operator = parts[pos++];
      const rhs = factor(depth);
      if (operator === '/' && rhs === 0) return fail('Không được chia cho 0.');
      value = finite(operator === '*' ? value * rhs : value / rhs);
    }
    return value;
  };
  const expression = (depth: number): number => {
    let value = term(depth);
    while (parts[pos] === '+' || parts[pos] === '-') {
      const operator = parts[pos++];
      const rhs = term(depth);
      value = finite(operator === '+' ? value + rhs : value - rhs);
    }
    return value;
  };
  try {
    const value = expression(0);
    if (pos !== parts.length) return invalid('Thiếu phép toán hoặc công thức không hợp lệ.');
    if (value < 0) return invalid('Khối lượng không được âm.');
    return { valid: true, value: value === 0 ? 0 : value };
  } catch (error) {
    return invalid(error instanceof Error ? error.message : 'Công thức không hợp lệ.');
  }
}

/** Local form preflight for the Basic numeric snapshot only.
 * Not a Firestore CAS or a replacement for old-client writer protection. */
type QuantitySaveRoom = {
  id?: string;
  floorId?: string;
  updatedAt?: number;
  revision?: number;
  deletedAt?: number | null;
  positionLocked?: boolean;
  inspectionStatus?: string;
  subItems?: readonly {id: string; workVolume?: number; volumeUnit?: string; status?: string; inspectionStatus?: string}[];
  workVolume?: number;
  categoryVolumes?: Record<string, number>;
  quantityFormulaSettings?: Record<string,{expression:string;auto:boolean;categoryKey:string;unit:string;value:number}>;
};

/** Completion of construction is not acceptance. Previously accepted stages
 * remain frozen even if inspection is reopened inside the same unsaved form. */
export function isBasicChildQuantityLocked(room:QuantitySaveRoom|null|undefined,item:{id:string;inspectionStatus?:string},readOnly:boolean):boolean {
  return readOnly||room?.positionLocked===true||room?.inspectionStatus==='Đạt nghiệm thu'||item.inspectionStatus==='Đạt nghiệm thu'||
    !!room?.subItems?.some(old=>old.id===item.id&&old.inspectionStatus==='Đạt nghiệm thu');
}

export function assertBasicQuantityDraftCurrent(
  opened: QuantitySaveRoom | null,
  latest: QuantitySaveRoom | undefined,
  edited: QuantitySaveRoom,
): void {
  if (!opened?.id) return; // Existing new-room creation path is unchanged.
  const original = new Map((opened.subItems || []).map(item => [item.id, item]));
  const quantityMapEqual = (a?:Record<string,number>,b?:Record<string,number>) => {
    const keys=Object.keys(a||{}), other=Object.keys(b||{});
    return keys.length===other.length && keys.every(k=>Object.prototype.hasOwnProperty.call(b||{},k)&&Object.is(a?.[k],b?.[k]));
  };
  const mainChanged=!Object.is(opened.workVolume,edited.workVolume)||!quantityMapEqual(opened.categoryVolumes,edited.categoryVolumes);
  const sameSettings=(a:QuantitySaveRoom['quantityFormulaSettings'],b:QuantitySaveRoom['quantityFormulaSettings'])=>{const keys=Object.keys(a||{});return keys.length===Object.keys(b||{}).length&&keys.every(k=>{const x=a![k],y=b?.[k];return !!y&&x.expression===y.expression&&x.auto===y.auto&&x.categoryKey===y.categoryKey&&x.unit===y.unit&&Object.is(x.value,y.value);});};
  const formulaChanged=!sameSettings(opened.quantityFormulaSettings,edited.quantityFormulaSettings);
  const hasQuantityEdit = formulaChanged || mainChanged || (opened.subItems||[]).length!==(edited.subItems||[]).length || (edited.subItems || []).some(item => !original.has(item.id)||!Object.is(original.get(item.id)?.workVolume,item.workVolume)||!Object.is(original.get(item.id)?.volumeUnit,item.volumeUnit));
  for(const item of edited.subItems||[]){const old=original.get(item.id);if(old&&isBasicChildQuantityLocked(opened,old,false)&&(!Object.is(old.workVolume,item.workVolume)||!Object.is(old.volumeUnit,item.volumeUnit)))throw new Error('Không đổi KL/ĐVT hạng mục đã chốt.');}
  for(const item of opened.subItems||[]){if(isBasicChildQuantityLocked(opened,item,false)){const id='sub:'+item.id;const a=opened.quantityFormulaSettings?.[id],b=edited.quantityFormulaSettings?.[id];if(!sameSettings(a?{[id]:a}:{},b?{[id]:b}:{}))throw Error('Không đổi công thức đã nghiệm thu.');}}
  if (!hasQuantityEdit) return; // No new quantity mutation: preserve legacy form behavior.
  if(opened.positionLocked||opened.inspectionStatus==='Đạt nghiệm thu'||latest?.positionLocked||latest?.inspectionStatus==='Đạt nghiệm thu')throw new Error('Phòng đã khóa hoặc đã nghiệm thu đạt.');
  if (!latest || latest.deletedAt != null || opened.id !== edited.id ||
      latest.id !== opened.id || latest.floorId !== opened.floorId ||
      edited.floorId !== opened.floorId ||
      latest.updatedAt !== opened.updatedAt || latest.revision !== opened.revision) {
    throw new Error('Phòng đã được cập nhật hoặc xóa trên thiết bị khác. Đóng và mở lại để đối chiếu trước khi lưu KL con.');
  }
  // Some legacy records lack revisions. Also compare the original child identity
  // and values, to avoid accepting a changed list with identical old metadata.
  const actual = latest.subItems || [];
  const before = opened.subItems || [];
  if (new Set(before.map(item => item.id)).size !== before.length ||
      new Set((edited.subItems || []).map(item => item.id)).size !== (edited.subItems || []).length ||
      (mainChanged && (!Object.is(latest.workVolume,opened.workVolume)||!quantityMapEqual(latest.categoryVolumes,opened.categoryVolumes))) ||
      !sameSettings(latest.quantityFormulaSettings,opened.quantityFormulaSettings) ||
      actual.length !== before.length ||
      actual.some((item,i) => item.id !== before[i].id || !Object.is(item.workVolume,before[i].workVolume)||!Object.is(item.volumeUnit,before[i].volumeUnit)||!Object.is(item.inspectionStatus,before[i].inspectionStatus))) {
    throw new Error('Danh sách hoặc KL con đã thay đổi. Cần đối chiếu lại phòng trước khi lưu.');
  }
}

/** Merge only operational stage edits onto latest known room. This protects new
 * clients from overwriting structural fields, and does not grant new permissions.
 * Legacy server writers still need a separate compatibility gate. */
export function mergeBasicRoomOperationalStages<T extends {
  id:string; status:string; inspectionStatus?:string; targetDate?:string; assignedTeam?:string; teamId?:string
}>(existing:readonly T[], incoming:readonly T[]):T[] {
  const validUnique = (rows:readonly T[]) => rows.every(s=>typeof s?.id==='string'&&s.id.trim()===s.id&&!!s.id)
    && new Set(rows.map(s=>s.id)).size===rows.length;
  if (!validUnique(existing)||!validUnique(incoming)) return [...existing];
  const edits=new Map(incoming.map(row=>[row.id,row]));
  return existing.map(row=>{
    const edit=edits.get(row.id);
    if(!edit)return row;
    const next={...row};
    for(const key of ['status','inspectionStatus','targetDate','assignedTeam','teamId'] as const){
      if(!Object.prototype.hasOwnProperty.call(edit,key))continue;
      const value=edit[key];
      if(value===undefined){if(key!=='status')delete next[key];}
      else if(typeof value==='string')Object.assign(next,{[key]:value});
    }
    if(!['Chưa làm','Đang làm','Đã hoàn thành'].includes(next.status)||
      (next.inspectionStatus!==undefined&&!['Chưa nghiệm thu','Đạt nghiệm thu','Chưa đạt (Cần sửa)'].includes(next.inspectionStatus))||
      (next.inspectionStatus==='Đạt nghiệm thu'&&next.status!=='Đã hoàn thành'))return row;
    return next;
  });
}
