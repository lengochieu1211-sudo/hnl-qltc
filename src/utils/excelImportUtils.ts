import {materialChildSelection,type MaterialChildSelectionMap} from './materialChildSelection';
import {canonicalWorkCategoryId,resolveAuthoritativeWorkVolumeRef} from './linkageIntegrity';
import type {WorkVolume} from '../types';
import type {ProjectChildCatalogItem} from './projectChildCatalog';

/** Missing column keeps legacy allocation. Explicit {} resets to dynamic all;
 * {parent:[]} preserves main-only. Never coerce bad JSON to an empty map. */
export function parseExcelChildAllocation(raw:unknown):MaterialChildSelectionMap|undefined{
 if(raw===undefined||raw===null||raw==='')return undefined;
 let value:unknown=raw;
 if(typeof raw==='string'){try{value=JSON.parse(raw);}catch{throw Error('Bản đồ định mức hạng mục con không phải JSON hợp lệ.');}}
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Bản đồ định mức hạng mục con không hợp lệ.');
 const entries=Object.entries(value);
 if(entries.some(([id])=>!id||id.length>160||/[\/\u0000-\u001f]/u.test(id)||['__proto__','constructor','prototype','.','..'].includes(id)||materialChildSelection(value,id).mode==='invalid'))throw Error('Bản đồ định mức hạng mục con chứa ID không hợp lệ.');
 return Object.fromEntries(entries) as MaterialChildSelectionMap;
}
export function validateExcelChildAllocation(map:MaterialChildSelectionMap|undefined,parentRefs:readonly string[],workVolumes:WorkVolume[],children:readonly ProjectChildCatalogItem[]):void{
 if(!map)return;
 const parents=new Set(parentRefs.map(ref=>canonicalWorkCategoryId(resolveAuthoritativeWorkVolumeRef({workVolumes,workCategoryId:ref}).work)));
 for(const [parent,ids] of Object.entries(map)){
   if(!parents.has(parent)||!parent||ids.some(id=>!children.some(child=>child.id===id&&child.parentId===parent&&!child.archived)))
     throw Error('Định mức có ID hạng mục con/chính không thuộc danh mục hiện hành. Kiểm tra đúng dự án trước khi nhập.');
 }
}
export function parseExcelStringArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item ?? '').trim()).filter(Boolean);
    return items.length > 0 ? Array.from(new Set(items)) : undefined;
  }
  if (value === null || value === undefined) return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const items = parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
        return items.length > 0 ? Array.from(new Set(items)) : undefined;
      }
    } catch (_) {
      // Fall through to delimiter parsing for hand-edited spreadsheets.
    }
  }
  const items = raw.split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : undefined;
}

export function parseExcelNumberRecord(value: unknown): Record<string, number> | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return undefined;
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      return undefined;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const result: Record<string, number> = {};
  Object.entries(parsed as Record<string, unknown>).forEach(([key, rawNumber]) => {
    const trimmed = String(key || '').trim();
    const numeric = Number(rawNumber);
    if (trimmed && Number.isFinite(numeric)) result[trimmed] = numeric;
  });
  return Object.keys(result).length > 0 ? result : undefined;
}

export function parseExcelStringRecord(value: unknown): Record<string, string> | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return undefined;
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      return undefined;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const result: Record<string, string> = {};
  Object.entries(parsed as Record<string, unknown>).forEach(([key, rawValue]) => {
    const normalizedKey = String(key || '').trim();
    const normalizedValue = String(rawValue ?? '').trim();
    if (normalizedKey && normalizedValue) result[normalizedKey] = normalizedValue;
  });
  return Object.keys(result).length > 0 ? result : undefined;
}

export function readExcelFormulaByHeaders(
  worksheet: any,
  xlsxUtils: { decode_range: (ref: string) => any; encode_cell: (cell: { r: number; c: number }) => string },
  rowZeroBased: number,
  headers: string[],
): string | undefined {
  if (!worksheet?.['!ref'] || !Number.isFinite(rowZeroBased)) return undefined;
  const range = xlsxUtils.decode_range(worksheet['!ref']);
  let column = -1;
  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const headerCell = worksheet[xlsxUtils.encode_cell({ r: range.s.r, c })];
    if (headers.includes(String(headerCell?.v ?? '').trim())) {
      column = c;
      break;
    }
  }
  if (column < 0) return undefined;
  const cell = worksheet[xlsxUtils.encode_cell({ r: rowZeroBased, c: column })];
  const formula = typeof cell?.f === 'string' ? cell.f.trim().replace(/^=/, '') : '';
  return formula || undefined;
}

export function sameStringSet(left?: string[], right?: string[]): boolean {
  const a = Array.from(new Set((left || []).map((item) => String(item || '').trim()).filter(Boolean))).sort();
  const b = Array.from(new Set((right || []).map((item) => String(item || '').trim()).filter(Boolean))).sort();
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export const MAX_EXCEL_IMPORT_BYTES = 12 * 1024 * 1024;

/**
 * Fail closed before handing user-controlled workbook bytes to SheetJS.
 * MIME is intentionally not trusted because Android/Windows file pickers often
 * omit it; the extension + byte-size contract is deterministic across wrappers.
 */
export function assertSafeExcelImportFile(file: Pick<File, 'name' | 'size'>): void {
  const name = String(file?.name || '').trim();
  const size = Number(file?.size || 0);
  if (!name || !/\.(xlsx|xls)$/i.test(name)) {
    throw new Error('Chỉ chấp nhận tệp Excel .xlsx hoặc .xls.');
  }
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('Tệp Excel rỗng hoặc không đọc được.');
  }
  if (size > MAX_EXCEL_IMPORT_BYTES) {
    const maxMb = Math.round(MAX_EXCEL_IMPORT_BYTES / (1024 * 1024));
    throw new Error(`Tệp Excel vượt giới hạn ${maxMb} MB. Hãy chia nhỏ dữ liệu trước khi nhập.`);
  }
}
