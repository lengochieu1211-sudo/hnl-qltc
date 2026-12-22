import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { confirmAsync } from '../utils/confirmAsync';
import { evaluateMathExpression } from '../utils/numberUtils';
import { ExpressionDisplayInput } from './ExpressionDisplayInput';
import { gridRectKeys, gridSelectionTSV, parseGridTSV } from '../utils/quickGridClipboard';
import { quickGridHistoryShortcut } from '../utils/quickGridKeyboard.mjs';

export type QuickGridCellValue = string | number | null | undefined;

export interface QuickGridRow {
  __rowKey: string;
  __new?: boolean;
  __groupKey?: string;
  __groupPrimary?: boolean;
  [key: string]: unknown;
}

export interface QuickGridColumn {
  key: string;
  label: string;
  editable?: boolean | ((row: QuickGridRow) => boolean);
  sortable?: boolean;
  type?: 'text' | 'number' | 'date' | 'select';
  options?: Array<string | { value: string; label: string }>;
  optionsForRow?: (row: QuickGridRow)=>Array<string | {value:string;label:string}>;
  width?: number;
  required?: boolean;
  placeholder?: string;
  /** Multiline display for a locked description; source cell value remains available for copy. */
  wrapReadOnly?: boolean;
  /** Allow a numeric cell to keep a safe arithmetic expression while validating/calculating its numeric result. */
  allowExpression?: boolean;
  /** Optional quantity-domain evaluator, with live row context. */
  resolveExpression?: (value: QuickGridCellValue, row: QuickGridRow) => number | null;
  /** Domain-specific optional inputs may clear to blank; other resolved cells retain their existing paste guard. */
  allowBlankExpression?: boolean;
  syncGroupKey?: (row: QuickGridRow) => string;
  syncGroupDisplayOnly?: boolean;
  suggestions?: string[];
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  validate?: (value: QuickGridCellValue, row: QuickGridRow) => string | null;
}

export type QuickGridCellAction={label:string;editTarget?:{rowKey:string;columnKey:string};rename?:{value:string;save:(name:string)=>Promise<void>};disabledReason?:string};
interface QuickEditGridModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  columns: QuickGridColumn[];
  rows: QuickGridRow[];
  canEdit?: boolean;
  canAddRows?: boolean;
  canDeleteRows?: boolean;
  requiresAnchorForInsert?: boolean;
  createEmptyRow?: (index: number, anchorRow?: QuickGridRow) => QuickGridRow | null;
  getRowDeleteBlockReason?: (row: QuickGridRow, currentRows: QuickGridRow[]) => string | null;
  syncGroupColumns?: string[];
  /** Spreadsheet-like Ctrl/Shift selection shared by all Quick Edit modules; can opt out for special embeds. */
  spreadsheetSelection?: boolean;
  requireCanonicalRows?: boolean;
  mobileKeyboardFriendly?: boolean;
  getCellActions?: (row:QuickGridRow,column:QuickGridColumn,rows:QuickGridRow[])=>QuickGridCellAction[];
  /** Compute read-only presentation fields without changing the draft or save payload. */
  presentRow?: (row: QuickGridRow, dirty: ReadonlySet<string>) => QuickGridRow;
  scopeFilters?: {groups:Array<{value:string;label:string}>;floors:Array<{value:string;label:string;groupId:string}>};
  onClose: () => void;
  onSave: (
    rows: QuickGridRow[],
    dirtyCellKeys: Set<string>,
    deletedRows?: QuickGridRow[],
  ) => boolean | void | Promise<boolean | void>;
  saveLabel?: string;
  emptyText?: string;
  tabs?: Array<{ key: string; label: string }>;
  activeTab?: string;
  onTabChange?: (key: string) => void;
  renderScopeControls?: (locked: boolean) => React.ReactNode;
}

interface DraftSnapshot {
  rows: QuickGridRow[];
  dirty: Set<string>;
  deleted: QuickGridRow[];
}

type SortDirection = 'asc' | 'desc';

const normalizeCell = (value: unknown) => value === null || value === undefined ? '' : String(value);
const cellKey = (rowKey: string, columnKey: string) => `${rowKey}::${columnKey}`;
const cloneRows = (rows: QuickGridRow[]) => rows.map((row) => ({ ...row }));

function isColumnEditable(column: QuickGridColumn, row: QuickGridRow, canEdit: boolean): boolean {
  if (!canEdit) return false;
  if (typeof column.editable === 'function') return column.editable(row);
  return column.editable !== false;
}

function parseSortValue(value: unknown, column: QuickGridColumn, row: QuickGridRow): string | number {
  if (value === null || value === undefined || value === '') return '';
  if (column.type === 'number') {
    if (column.allowExpression) {
      const parsed = column.resolveExpression ? column.resolveExpression(value as QuickGridCellValue,row) : evaluateMathExpression(String(value));
      return parsed !== null ? parsed : Number.POSITIVE_INFINITY;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : Number.POSITIVE_INFINITY;
  }
  if (column.type === 'date') {
    const time = new Date(String(value)).getTime();
    return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
  }
  if(column.type==='select'){
    const raw=String(value);const option=(column.optionsForRow?.(row)??column.options)?.find(o=>(typeof o==='string'?o:o.value)===raw);
    return typeof option==='string'?option:option?.label||raw;
  }
  return String(value).trim();
}

function compareSortValues(a: unknown, b: unknown, column: QuickGridColumn, aRow: QuickGridRow,bRow: QuickGridRow): number {
  const av = parseSortValue(a, column,aRow);
  const bv = parseSortValue(b, column,bRow);
  if (av === '' && bv === '') return 0;
  if (av === '') return 1;
  if (bv === '') return -1;
  if (typeof av === 'number' && typeof bv === 'number') return av - bv;
  return String(av).localeCompare(String(bv), 'vi-VN', { numeric: true, sensitivity: 'base' });
}

export const QuickEditGridModal: React.FC<QuickEditGridModalProps> = ({
  open,
  title,
  subtitle,
  columns,
  rows,
  canEdit = true,
  canAddRows = false,
  canDeleteRows = false,
  requiresAnchorForInsert = false,
  createEmptyRow,
  getRowDeleteBlockReason,
  syncGroupColumns = [],
  spreadsheetSelection = true,
  requireCanonicalRows = false,
  mobileKeyboardFriendly = false,
  getCellActions,
  scopeFilters,
  presentRow,
  onClose,
  onSave,
  saveLabel = 'Lưu thay đổi',
  emptyText = 'Chưa có dữ liệu.',
  tabs,
  activeTab,
  onTabChange,
  renderScopeControls,
}) => {
  const [draftRows, setDraftRows] = useState<QuickGridRow[]>([]);
  const [deletedRows, setDeletedRows] = useState<QuickGridRow[]>([]);
  const [dirtyCellKeys, setDirtyCellKeys] = useState<Set<string>>(new Set());
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(new Set());
  const [selectedCellKeys, setSelectedCellKeys] = useState<Set<string>>(new Set());
  const selectionAnchorRef = useRef<{ rowKey: string; columnKey: string } | null>(null);
  const gridViewportRef = useRef<HTMLDivElement>(null);
  const mouseDragRef = useRef<{ pointerId: number; anchor: { rowKey: string; columnKey: string }; moved: boolean; captureElement: HTMLElement } | null>(null);
  const touchDragRef = useRef<{ anchor: { rowKey: string; columnKey: string }; x: number; y: number; active: boolean } | null>(null);
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);
  const [editingCellKey, setEditingCellKey] = useState<string | null>(null);
  const visibleGridRef = useRef<{ rows: QuickGridRow[]; columns: QuickGridColumn[] }>({ rows: [], columns: [] });
  const [clipboardNotice, setClipboardNotice] = useState('');
  const [insertCount, setInsertCount] = useState(1);
  const [sortState, setSortState] = useState<{ key: string; direction: SortDirection } | null>(null);
  const [search, setSearch] = useState('');
  const [scopeGroup,setScopeGroup]=useState('');
  const [scopeFloor,setScopeFloor]=useState('');
  const [saving, setSaving] = useState(false);
  const [cellMenu,setCellMenu]=useState<{x:number;y:number;rowKey:string;columnKey:string}|null>(null);
  const [menuRename,setMenuRename]=useState<{action:QuickGridCellAction;value:string}|null>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  const closeMenu=()=>{setCellMenu(null);setMenuRename(null);};
  useEffect(()=>{
    if(!cellMenu)return;
    const outside=(event:PointerEvent)=>{if(!menuRef.current?.contains(event.target as Node)){closeMenu();}};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMenu();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true);};
  },[cellMenu]);
  useLayoutEffect(()=>{
    const menu=menuRef.current;
    if(!cellMenu||!menu)return;
    const place=()=>{
      const {width,height}=menu.getBoundingClientRect();
      menu.style.left=Math.max(4,Math.min(cellMenu.x,window.innerWidth-width-4))+'px';
      menu.style.top=Math.max(4,Math.min(cellMenu.y,window.innerHeight-height-4))+'px';
    };
    place();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(place);
    observer?.observe(menu);
    window.addEventListener('resize',place);
    return()=>{observer?.disconnect();window.removeEventListener('resize',place);};
  },[cellMenu,menuRename]);
  const [undoStack, setUndoStack] = useState<DraftSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<DraftSnapshot[]>([]);
  const activeCellRef = useRef<{ rowKey: string; columnKey: string } | null>(null);
  const wasOpenRef = useRef(false);
  const lastHydratedRowsRef = useRef<QuickGridRow[] | null>(null);

  const hasChanges = dirtyCellKeys.size > 0 || deletedRows.length > 0;
  const asyncPasteRef=useRef({open,canEdit,saving,rows,draftRows,columns,selectedCellKeys});
  asyncPasteRef.current={open,canEdit,saving,rows,draftRows,columns,selectedCellKeys};
  const canonicalKeys=useMemo(()=>new Set(rows.map(row=>row.__rowKey)),[rows]);
  const staleDirty= requireCanonicalRows && [...dirtyCellKeys].some(key=>!canonicalKeys.has(key.split('::')[0]));
  const optionsFor=(column:QuickGridColumn,row:QuickGridRow)=>column.optionsForRow?.(row)??column.options??[];
  const rowOperationsEnabled = canEdit && ((canAddRows && Boolean(createEmptyRow)) || canDeleteRows);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastHydratedRowsRef.current = null;
      return;
    }
    const opening = !wasOpenRef.current;
    wasOpenRef.current = true;
    // Undo of the last edit must not reinitialize the grid and erase Redo.
    // Rebase only when the actual canonical rows reference changes.
    if (!opening && rows === lastHydratedRowsRef.current) return;
    // Realtime/parent refreshes must never wipe an unsaved local draft.
    // Once the draft is clean again, rebase it on the latest canonical rows.
    if (!opening && hasChanges) return;
    lastHydratedRowsRef.current = rows;
    setDraftRows(cloneRows(rows));
    setDeletedRows([]);
    setDirtyCellKeys(new Set());
    setSelectedRowKeys(new Set());
    setSelectedCellKeys(new Set());
    setEditingCellKey(null);
    selectionAnchorRef.current = null;
    setClipboardNotice('');
    closeMenu();
    setUndoStack([]);
    setRedoStack([]);
    setSearch('');
    if(opening){setScopeGroup('');setScopeFloor('');}
    setSortState(null);
    setInsertCount(1);
  }, [open, rows, hasChanges]);

  const snapshot = (): DraftSnapshot => ({
    rows: draftRows,
    dirty: dirtyCellKeys,
    deleted: deletedRows,
  });

  const pushUndo = () => {
    const current = snapshot();
    setUndoStack((prev) => [...prev.slice(-29), current]);
    setRedoStack([]);
  };

  const coerceValue = (column: QuickGridColumn, rawValue: string): QuickGridCellValue => {
    if (column.type !== 'number') return rawValue;
    if (column.allowExpression) return rawValue;
    const normalized = rawValue.trim().replace(',', '.');
    return normalized === '' ? '' : Number(normalized);
  };

  // Copy-on-write: immutable row snapshots permit Undo/Redo to share unchanged
  // rows. Group indexes are rebuilt only once per affected column per operation.
  const applyCellChanges = (
    sourceRows: QuickGridRow[],
    sourceDirty: Set<string>,
    changes: Array<{rowKey:string;column:QuickGridColumn;value:QuickGridCellValue}>,
  ): {rows:QuickGridRow[];dirty:Set<string>} => {
    const nextRows=sourceRows.slice(), nextDirty=new Set(sourceDirty);
    const index=new Map<string,number>(sourceRows.map((row,i)=>[row.__rowKey,i] as const));
    const groups=new Map<string,Map<string,number[]>>();
    for(const {rowKey,column,value} of changes){
      const i=index.get(rowKey);
      if(i===undefined||!isColumnEditable(column,nextRows[i],canEdit))continue;
      const groupFor=(row:QuickGridRow)=>column.syncGroupKey?column.syncGroupKey(row):String(row.__groupKey||'').trim();
      const groupKey=groupFor(nextRows[i]);
      let targets=[i];
      if(groupKey&&syncGroupColumns.includes(column.key)){
        let grouped=groups.get(column.key);
        if(!grouped){
          grouped=new Map<string,number[]>();
          nextRows.forEach((row,j)=>{const key=groupFor(row);const members=grouped!.get(key);if(members)members.push(j);else grouped!.set(key,[j]);});
          groups.set(column.key,grouped);
        }
        targets=grouped.get(groupKey)||targets;
      }
      for(const j of targets){
        const row=nextRows[j];
        nextRows[j]={...row,[column.key]:value};
        if(!column.syncGroupDisplayOnly||i===j)nextDirty.add(cellKey(row.__rowKey,column.key));
      }
    }
    return {rows:nextRows,dirty:nextDirty};
  };

  const setCell = (rowKey: string, column: QuickGridColumn, rawValue: string, recordUndo = true) => {
    const target = draftRows.find((row) => row.__rowKey === rowKey);
    if (!target || !isColumnEditable(column, target, canEdit)) return;
    if (recordUndo) pushUndo();
    const nextValue = coerceValue(column, rawValue);
    const result = applyCellChanges(draftRows, dirtyCellKeys, [{rowKey,column,value:nextValue}]);
    setDraftRows(result.rows);
    setDirtyCellKeys(result.dirty);
  };

  const presentationRows = useMemo(() => presentRow ? draftRows.map(row => presentRow(row, dirtyCellKeys)) : draftRows, [draftRows, dirtyCellKeys, presentRow]);

  const validation = useMemo(() => {
    const errors = new Map<string, string>();
    presentationRows.forEach((row) => {
      columns.forEach((column) => {
        const value = row[column.key] as QuickGridCellValue;
        const normalized = normalizeCell(value).trim();
        if (column.required && !normalized) {
          errors.set(cellKey(row.__rowKey, column.key), 'Bắt buộc');
          return;
        }
        if (column.type === 'number' && normalized) {
          const numericValid = column.allowExpression
            ? (column.resolveExpression ? column.resolveExpression(value,row) : evaluateMathExpression(normalized)) !== null
            : Number.isFinite(Number(value));
          if (!numericValid) {
            errors.set(cellKey(row.__rowKey, column.key), column.allowExpression ? 'Số/công thức không hợp lệ' : 'Phải là số hợp lệ');
            return;
          }
        }
        const custom = column.validate?.(value, row);
        if (custom) errors.set(cellKey(row.__rowKey, column.key), custom);
      });
    });
    return errors;
  }, [presentationRows, columns]);

  const filteredRows = useMemo(() => {
    const q = displaySearchTokens(search);
    const indexed = presentationRows.map((row, index) => ({ row, index })).filter(({row})=>
      (!requireCanonicalRows||canonicalKeys.has(row.__rowKey)) && (!scopeGroup||row.__structureGroupId===scopeGroup) && (!scopeFloor||row.__floorId===scopeFloor));
    const filtered = q.length
      ? indexed.filter(({ row }) => matchesDisplaySearch(q, ...columns.map(column => {
        const raw=normalizeCell(row[column.key]);const option=(column.optionsForRow?.(row)??column.options)?.find(o=>(typeof o==='string'?o:o.value)===raw);
        return typeof option==='string'?option:option?.label||raw;
      })))
      : indexed;

    if (!sortState) return filtered.map(({ row }) => row);
    const column = columns.find((candidate) => candidate.key === sortState.key);
    if (!column) return filtered.map(({ row }) => row);
    const factor = sortState.direction === 'asc' ? 1 : -1;
    return [...filtered]
      .sort((a, b) => {
        const compared = compareSortValues(a.row[column.key], b.row[column.key], column,a.row,b.row) * factor;
        return compared || a.index - b.index;
      })
      .map(({ row }) => row);
  }, [presentationRows, columns, search, sortState,requireCanonicalRows,canonicalKeys,scopeGroup,scopeFloor]);

  visibleGridRef.current = { rows: filteredRows, columns };
  const clearTouchTimer = () => {
    if (touchTimerRef.current !== null) clearTimeout(touchTimerRef.current);
    touchTimerRef.current = null;
  };
  const locateCell = (x: number, y: number) => {
    const found = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-quick-grid-cell="true"]');
    if (!found || !gridViewportRef.current?.contains(found)) return null;
    const rowKey = found.dataset.rowKey;
    const columnKey = found.dataset.columnKey;
    return rowKey !== undefined && columnKey !== undefined ? { rowKey, columnKey } : null;
  };
  const selectRectangle = (anchor: { rowKey: string; columnKey: string }, end: { rowKey: string; columnKey: string }) => {
    const { rows: visible, columns: headers } = visibleGridRef.current;
    const range = gridRectKeys(visible, headers, anchor, end);
    if (!range.size) return;
    setSelectedCellKeys(range);
    activeCellRef.current = end;
  };
  const beginEdit = (rowKey: string, columnKey: string) => {
    const col = columns.find((entry) => entry.key === columnKey);
    const row = draftRows.find((entry) => entry.__rowKey === rowKey);
    if (!col || !row || !isColumnEditable(col, row, canEdit)) return;
    const key = cellKey(rowKey, columnKey);
    setEditingCellKey(key);
    // Keep an existing multi-cell selection for the established bulk-select editor.
    if (!selectedCellKeys.has(key)) setSelectedCellKeys(new Set([key]));
    selectionAnchorRef.current = { rowKey, columnKey };
    activeCellRef.current = { rowKey, columnKey };
    requestAnimationFrame(() => {
      const cell = (Array.from(gridViewportRef.current?.querySelectorAll<HTMLElement>('[data-quick-grid-cell="true"]') ?? []) as HTMLElement[])
        .find((node) => node.dataset.rowKey === rowKey && node.dataset.columnKey === columnKey);
      cell?.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')?.focus();
    });
  };
  // Native non-passive touchmove is required: after a long press the finger must select,
  // while ordinary swipes (before long press) must continue to scroll the table.
  const touchMoveHandlerRef = useRef<(event: TouchEvent) => void>(() => undefined);
  touchMoveHandlerRef.current = (event) => {
    const state = touchDragRef.current;
    if (!state || event.touches.length !== 1) return;
    const finger = event.touches[0];
    if (!state.active) {
      if (Math.hypot(finger.clientX - state.x, finger.clientY - state.y) > 10) {
        clearTouchTimer();
        touchDragRef.current = null;
      }
      return;
    }
    if (event.cancelable) event.preventDefault();
    const cell = locateCell(finger.clientX, finger.clientY);
    if (cell) selectRectangle(state.anchor, cell);
  };
  useEffect(() => {
    const viewport = gridViewportRef.current;
    if (!open || !viewport) return;
    const listener = (event: TouchEvent) => touchMoveHandlerRef.current(event);
    viewport.addEventListener('touchmove', listener, { passive: false });
    return () => {
      viewport.removeEventListener('touchmove', listener);
      if (touchTimerRef.current !== null) clearTimeout(touchTimerRef.current);
      touchDragRef.current = null;
      mouseDragRef.current = null;
    };
  }, [open]);

  const restoreSnapshot = (state: DraftSnapshot) => {
    setDraftRows(state.rows);
    setDirtyCellKeys(state.dirty);
    setDeletedRows(state.deleted);
    setSelectedRowKeys(new Set());
    setSelectedCellKeys(new Set());
    setEditingCellKey(null);
    selectionAnchorRef.current = null;
  };

  const undo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setRedoStack((prev) => [...prev, snapshot()]);
    restoreSnapshot(previous);
    setUndoStack((prev) => prev.slice(0, -1));
  };

  const redo = () => {
    const nextState = redoStack[redoStack.length - 1];
    if (!nextState) return;
    setUndoStack((prev) => [...prev, snapshot()]);
    restoreSnapshot(nextState);
    setRedoStack((prev) => prev.slice(0, -1));
  };

  const handleGridHistoryKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('[data-quick-grid-cell="true"]');
    if (spreadsheetSelection && cell && !event.altKey && !event.nativeEvent.isComposing) {
      const rowKey = cell.dataset.rowKey;
      const columnKey = cell.dataset.columnKey;
      if (rowKey !== undefined && columnKey !== undefined) {
        const editing = editingCellKey === cellKey(rowKey, columnKey) &&
          (target?.tagName === 'INPUT' || target?.tagName === 'SELECT');
        if (event.key === 'Escape' && editing) {
          event.preventDefault();
          setEditingCellKey(null);
          cell.focus();
          return;
        }
        if (!editing && (event.key === 'F2')) {
          if (canEdit && !saving) {
            event.preventDefault();
            beginEdit(rowKey, columnKey);
          }
          return;
        }
        if (!editing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
          event.preventDefault();
          setSelectedCellKeys(new Set(visibleGridRef.current.rows.flatMap((row) =>
            visibleGridRef.current.columns.map((column) => cellKey(row.__rowKey, column.key)))));
          selectionAnchorRef.current = { rowKey, columnKey };
          return;
        }
        const offsets: Record<string, [number, number]> = {
          ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
        };
        const delta = offsets[event.key];
        if (!editing && delta && !event.ctrlKey && !event.metaKey) {
          const { rows: visible, columns: headers } = visibleGridRef.current;
          const rowIndex = visible.findIndex((row) => row.__rowKey === rowKey);
          const colIndex = headers.findIndex((column) => column.key === columnKey);
          if (rowIndex < 0 || colIndex < 0) return;
          const nextRow = visible[Math.max(0, Math.min(visible.length - 1, rowIndex + delta[0]))];
          const nextCol = headers[Math.max(0, Math.min(headers.length - 1, colIndex + delta[1]))];
          if (!nextRow || !nextCol) return;
          event.preventDefault();
          const next = { rowKey: nextRow.__rowKey, columnKey: nextCol.key };
          if (event.shiftKey) {
            const anchor = selectionAnchorRef.current || { rowKey, columnKey };
            selectRectangle(anchor, next);
          } else {
            selectionAnchorRef.current = next;
            setSelectedCellKeys(new Set([cellKey(next.rowKey, next.columnKey)]));
            activeCellRef.current = next;
          }
          const nextCell = (Array.from(gridViewportRef.current?.querySelectorAll<HTMLElement>('[data-quick-grid-cell="true"]') ?? []) as HTMLElement[])
            .find((node) => node.dataset.rowKey === next.rowKey && node.dataset.columnKey === next.columnKey);
          nextCell?.focus();
          nextCell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          return;
        }
      }
    }
    if (!canEdit || saving) return;
    const action = quickGridHistoryShortcut({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      isComposing: event.nativeEvent.isComposing,
      targetTagName: target?.tagName,
      isContentEditable: target?.isContentEditable,
      inGridCell: Boolean(target?.closest?.('[data-hnl-pc-v32-region="grid-scroll"]')),
    });
    if (action === 'undo' && undoStack.length) {
      event.preventDefault();
      undo();
    } else if (action === 'redo' && redoStack.length) {
      event.preventDefault();
      redo();
    }
  };

  const discard = () => {
    setDraftRows(cloneRows(rows));
    setDeletedRows([]);
    setDirtyCellKeys(new Set());
    setSelectedRowKeys(new Set());
    setSelectedCellKeys(new Set());
    setEditingCellKey(null);
    selectionAnchorRef.current = null;
    setUndoStack([]);
    setRedoStack([]);
    setSortState(null);
    activeCellRef.current = null;
  };

  const handleClose = async () => {
    if(saving)return;
    if (hasChanges) {
      const confirmed = await confirmAsync('Có thay đổi chưa lưu trong Bảng chỉnh nhanh. Bỏ thay đổi và đóng?');
      if (!confirmed) return;
    }
    onClose();
  };

  const handleTabChange = async (key: string) => {
    if (saving || key === activeTab) return;
    if (hasChanges) {
      const confirmed = await confirmAsync('Có thay đổi chưa lưu trong bảng hiện tại. Bỏ thay đổi và chuyển bảng?');
      if (!confirmed) return;
      discard();
    }
    onTabChange?.(key);
  };

  const resolveAnchorRow = (): QuickGridRow | undefined => {
    const selectedKey = Array.from(selectedRowKeys)[0];
    const activeKey = activeCellRef.current?.rowKey;
    const anchorKey = selectedKey || activeKey;
    return anchorKey ? draftRows.find((row) => row.__rowKey === anchorKey) : undefined;
  };

  const addRows = (placement: 'above' | 'below') => {
    if (!canEdit || !canAddRows || !createEmptyRow) return;
    const anchor = resolveAnchorRow();
    if (requiresAnchorForInsert && !anchor) {
      alert('Hãy chọn một dòng làm vị trí chèn.');
      return;
    }
    const count = Math.min(50, Math.max(1, Math.trunc(Number(insertCount) || 1)));
    const anchorIndex = anchor ? draftRows.findIndex((row) => row.__rowKey === anchor.__rowKey) : -1;
    const insertAt = anchorIndex >= 0
      ? (placement === 'above' ? anchorIndex : anchorIndex + 1)
      : (placement === 'above' ? 0 : draftRows.length);

    const additions = Array.from({ length: count }, (_, offset) => createEmptyRow(insertAt + offset, anchor)).filter((row): row is QuickGridRow => Boolean(row));
    if (!additions.length) return;
    pushUndo();
    const nextRows = [...draftRows.slice(0, insertAt), ...additions, ...draftRows.slice(insertAt)];
    const nextDirty = new Set(dirtyCellKeys);
    additions.forEach((row) => columns.forEach((column) => {
      if (isColumnEditable(column, row, canEdit)) nextDirty.add(cellKey(row.__rowKey, column.key));
    }));
    setDraftRows(nextRows);
    setDirtyCellKeys(nextDirty);
    setSelectedRowKeys(new Set(additions.map((row) => row.__rowKey)));
    setSortState(null);
  };

  const deleteSelectedRows = async () => {
    if (!canEdit || !canDeleteRows) return;
    const keys = selectedRowKeys.size > 0
      ? Array.from(selectedRowKeys)
      : (activeCellRef.current?.rowKey ? [activeCellRef.current.rowKey] : []);
    if (!keys.length) {
      alert('Hãy chọn ít nhất một dòng cần xóa.');
      return;
    }
    const targets = keys.map((key) => draftRows.find((row) => row.__rowKey === key)).filter((row): row is QuickGridRow => Boolean(row));
    const blocks = targets.map((row) => getRowDeleteBlockReason?.(row, draftRows)).filter((reason): reason is string => Boolean(reason));
    if (blocks.length > 0) {
      alert(Array.from(new Set(blocks)).join('\n'));
      return;
    }
    const confirmed = await confirmAsync(`Đánh dấu xóa ${targets.length} dòng? Thay đổi chỉ được ghi khi bấm Lưu.`);
    if (!confirmed) return;

    pushUndo();
    const deleteKeys = new Set(targets.map((row) => row.__rowKey));
    const existingDeletes = targets.filter((row) => !row.__new);
    setDraftRows((prev) => prev.filter((row) => !deleteKeys.has(row.__rowKey)));
    setDeletedRows((prev) => {
      const byKey = new Map(prev.map((row) => [row.__rowKey, row] as const));
      existingDeletes.forEach((row) => byKey.set(row.__rowKey, { ...row }));
      return Array.from(byKey.values());
    });
    setDirtyCellKeys((prev) => new Set<string>(Array.from(prev as Set<string>).filter((key: string) => !deleteKeys.has(key.split('::')[0]))));
    setSelectedRowKeys(new Set());
    setSelectedCellKeys(new Set());
    selectionAnchorRef.current = null;
    activeCellRef.current = null;
  };

  const handleCellClick = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, rowKey: string, columnKey: string) => {
    if (!spreadsheetSelection) return;
    const nextCell = { rowKey, columnKey };
    const key = cellKey(rowKey, columnKey);
    if (event.shiftKey && selectionAnchorRef.current) {
      const range = gridRectKeys(filteredRows, columns, selectionAnchorRef.current, nextCell);
      if (range.size) setSelectedCellKeys(range);
    } else if (event.ctrlKey || event.metaKey) {
      setSelectedCellKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
      });
      selectionAnchorRef.current = nextCell;
    } else if (!(selectedCellKeys.size > 1 && selectedCellKeys.has(key))) {
      setSelectedCellKeys(new Set([key]));
      selectionAnchorRef.current = nextCell;
    }
    activeCellRef.current = nextCell;
  };

  const resolveSelectValue = (column: QuickGridColumn, raw: string,row:QuickGridRow): string | null => {
    if (column.type !== 'select') return raw;
    const choices=optionsFor(column,row);
    const exact=choices.filter(option=>(typeof option==='string'?option:option.value)===raw);
    const labels=choices.filter(option=>(typeof option==='string'?option:option.label)===raw);
    const choice=exact.length===1?exact[0]:exact.length===0&&labels.length===1?labels[0]:undefined;
    if (!choice) return raw === '' && !column.required ? '' : null;
    return typeof choice === 'string' ? choice : choice.value;
  };

  const commitCells = (changes: Array<{ rowKey: string; column: QuickGridColumn; raw: string }>) => {
    if (!canEdit || !changes.length) return;
    // Fail closed: never partially paste a range, or write a locked/unknown select value.
    const originalByKey=new Map<string,QuickGridRow>(draftRows.map(row=>[row.__rowKey,row] as const));
    for (const { rowKey, column, raw } of changes) {
      const row = originalByKey.get(rowKey);
      const selectValue = row?resolveSelectValue(column, raw,row):null;
      if (!row || !isColumnEditable(column, row, canEdit) || selectValue === null) {
        setClipboardNotice('Vùng có ô chỉ đọc hoặc giá trị lựa chọn không hợp lệ. Chưa thay đổi dữ liệu.');
        return;
      }
      if (column.required && selectValue.trim() === '') {
        setClipboardNotice('Vùng có ô bắt buộc không được để trống. Chưa thay đổi dữ liệu.');
        return;
      }
      if (column.type === 'number' && selectValue.trim() !== '' && !column.resolveExpression) {
        const value = column.allowExpression ? evaluateMathExpression(selectValue) : Number(selectValue.trim().replace(',', '.'));
        if (value === null || !Number.isFinite(value)) {
          setClipboardNotice('Có số hoặc phép tính không hợp lệ. Chưa thay đổi dữ liệu.');
          return;
        }
      }
    }
    const {rows:nextRows,dirty:nextDirty}=applyCellChanges(draftRows,dirtyCellKeys,changes.map(({rowKey,column,raw})=>({
      rowKey,column,value:coerceValue(column,resolveSelectValue(column,raw,originalByKey.get(rowKey)!)!),
    })));
    const nextByKey=new Map<string,QuickGridRow>(nextRows.map(row=>[row.__rowKey,row] as const));
    for(const {rowKey,column} of changes){
      const row=nextByKey.get(rowKey)!;
      const value=row[column.key] as QuickGridCellValue;
      if(column.resolveExpression && (String(value??'').trim()==='' ? !column.allowBlankExpression : column.resolveExpression(value,row)===null) || (column.suggestions?.length && column.validate?.(value,row))){
        setClipboardNotice('Vùng dán có công thức hoặc dữ liệu không hợp lệ. Chưa thay đổi dữ liệu.');return;
      }
    }
    pushUndo();
    setDraftRows(nextRows);
    setDirtyCellKeys(nextDirty);
    setClipboardNotice(`Đã thay đổi tạm ${changes.length} ô. Bấm Lưu để ghi dữ liệu.`);
  };

  const changeSelectedDropdown = (rowKey: string, column: QuickGridColumn, raw: string) => {
    const originKey = cellKey(rowKey, column.key);
    if (!spreadsheetSelection || !selectedCellKeys.has(originKey) || selectedCellKeys.size < 2) {
      if(column.optionsForRow){commitCells([{rowKey,column,raw}]);}else setCell(rowKey, column, raw);
      return;
    }
    const sameColumn = filteredRows.filter((row) => selectedCellKeys.has(cellKey(row.__rowKey, column.key)));
    commitCells(sameColumn.map((row) => ({ rowKey: row.__rowKey, column, raw })));
  };

  const copySelected = (): string => {
    const selection = selectedCellKeys.size > 0 ? selectedCellKeys : new Set(activeCellRef.current
      ? [cellKey(activeCellRef.current.rowKey, activeCellRef.current.columnKey)] : []);
    return gridSelectionTSV(filteredRows, columns, selection, (value, key) => {
      const column = columns.find((col) => col.key === key);
      const option = column?.options?.find((item) => (typeof item === 'string' ? item : item.value) === normalizeCell(value));
      return typeof option === 'string' ? option : option?.label || normalizeCell(value);
    });
  };

  const handleCopy = (event: React.ClipboardEvent) => {
    if (!spreadsheetSelection || !selectedCellKeys.size) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', copySelected());
    setClipboardNotice(`Đã sao chép ${selectedCellKeys.size} ô để dán vào Excel.`);
  };

  const pasteGridText = (text:string,rowKey:string,columnKey:string,preventDefault:()=>void=()=>{}) => {
    if (!canEdit || !text) return;
    // Validate the full clipboard before staging any cell change. This applies to
    // both spreadsheet mode and the legacy specialized-grid fallback.
    let matrix: string[][];
    try {
      matrix = parseGridTSV(text);
    } catch (error) {
      preventDefault();
      setClipboardNotice(`Không thể đọc dữ liệu Excel: ${error instanceof Error ? error.message : String(error)} Chưa thay đổi dữ liệu.`);
      return;
    }
    if (!spreadsheetSelection && !text.includes('\t') && !text.includes('\n') && matrix.length === 1 && matrix[0].length === 1) return;
    if (!matrix.length) return;
    preventDefault();
    const pasteRows = spreadsheetSelection ? filteredRows : draftRows;
    const startRow = pasteRows.findIndex((row) => row.__rowKey === rowKey);
    const startColumn = columns.findIndex((column) => column.key === columnKey);
    if (startRow < 0 || startColumn < 0) return;
    if (spreadsheetSelection && matrix.length === 1 && matrix[0].length === 1 && selectedCellKeys.size > 1 && selectedCellKeys.has(cellKey(rowKey, columnKey))) {
      const changes = filteredRows.flatMap((row) => columns.filter((column) => selectedCellKeys.has(cellKey(row.__rowKey, column.key)))
        .map((column) => ({ rowKey: row.__rowKey, column, raw: matrix[0][0] })));
      commitCells(changes);
      return;
    }
    if (matrix.length + startRow > pasteRows.length || matrix.some((cells) => cells.length + startColumn > columns.length)) {
      setClipboardNotice('Vùng dán vượt khỏi bảng đang hiển thị. Chưa thay đổi dữ liệu.');
      return;
    }
    const changes = matrix.flatMap((cells, rowOffset) => cells.flatMap((raw, colOffset) => {
      const row = pasteRows[startRow + rowOffset];
      const column = columns[startColumn + colOffset];
      return row && column ? [{ rowKey: row.__rowKey, column, raw }] : [];
    }));
    commitCells(changes);
  };

  const handlePaste = (event:React.ClipboardEvent,rowKey:string,columnKey:string) => pasteGridText(event.clipboardData.getData('text/plain'),rowKey,columnKey,()=>event.preventDefault());

  const activeMenuRow=cellMenu?draftRows.find(row=>row.__rowKey===cellMenu.rowKey):undefined;
  const activeMenuColumn=cellMenu?columns.find(column=>column.key===cellMenu.columnKey):undefined;
  const menuActions=activeMenuRow&&activeMenuColumn&&getCellActions?getCellActions(activeMenuRow,activeMenuColumn,draftRows):[];
  const applyMenuRename=async()=>{
    if(!menuRename?.action.rename||!canEdit||saving||hasChanges||staleDirty)return;
    setSaving(true);
    try{await menuRename.action.rename.save(menuRename.value);closeMenu();setClipboardNotice('Đã lưu tên Khu/Khối.');}
    catch(error){setClipboardNotice(error instanceof Error?error.message:String(error));closeMenu();}
    finally{setSaving(false);}
  };
  const runMenuAction=(action:QuickGridCellAction)=>{
    if(!canEdit||saving||staleDirty||action.disabledReason)return;
    if(action.rename){if(hasChanges)return;setMenuRename({action,value:action.rename.value});return;}
    if(action.editTarget){
      const target=action.editTarget;
      const row=draftRows.find(r=>r.__rowKey===target.rowKey);
      const column=columns.find(c=>c.key===target.columnKey);
      if(!row||!column||!isColumnEditable(column,row,canEdit)||
        (requireCanonicalRows&&!canonicalKeys.has(row.__rowKey))||
        (scopeGroup&&row.__structureGroupId!==scopeGroup)||
        (scopeFloor&&row.__floorId!==scopeFloor)){
        setClipboardNotice('Dòng đại diện không còn khả dụng. Mở lại bảng để chỉnh.');closeMenu();return;
      }
      if(!filteredRows.some(r=>r.__rowKey===target.rowKey)){
        setSearch('');
        setClipboardNotice('Đã bỏ tìm kiếm để mở đúng ô đại diện.');
      }
      setSelectedCellKeys(new Set([cellKey(target.rowKey,target.columnKey)]));
      closeMenu();beginEdit(target.rowKey,target.columnKey);
    }
  };
  const handleSort = (column: QuickGridColumn) => {
    if (column.sortable === false) return;
    setSortState((prev) => {
      if (!prev || prev.key !== column.key) return { key: column.key, direction: 'asc' };
      if (prev.direction === 'asc') return { key: column.key, direction: 'desc' };
      return null;
    });
  };

  const handleSave = async () => {
    if (!canEdit || !hasChanges || validation.size > 0 || staleDirty) return;
    setSaving(true);
    try {
      const result = await onSave(draftRows, dirtyCellKeys, deletedRows);
      if (result === false) return;
      setDeletedRows([]);
      setDirtyCellKeys(new Set());
      setSelectedRowKeys(new Set());
      setSelectedCellKeys(new Set());
      selectionAnchorRef.current = null;
      setUndoStack([]);
      setRedoStack([]);
    } catch (error) {
      // Partial Cloud write/failure must NOT clear the draft or Undo history.
      const message = error instanceof Error ? error.message : String(error);
      window.alert(`Không thể lưu Bảng chỉnh nhanh: ${message}\nDữ liệu đang chỉnh vẫn được giữ để kiểm tra và thử lại.`);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const changedRows = new Set<string>([
    ...Array.from(dirtyCellKeys as Set<string>).map((key: string) => key.split('::')[0]),
    ...deletedRows.map((row) => row.__rowKey),
  ]).size;
  const selectableVisibleRows = filteredRows.filter((row) => !getRowDeleteBlockReason?.(row, draftRows));
  const allVisibleSelected = selectableVisibleRows.length > 0 && selectableVisibleRows.every((row) => selectedRowKeys.has(row.__rowKey));
  const handleMouseDragMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId || !(event.buttons & 1)) return;
    const to = locateCell(event.clientX, event.clientY);
    if (!to) return;
    if (to.rowKey !== drag.anchor.rowKey || to.columnKey !== drag.anchor.columnKey) drag.moved = true;
    selectRectangle(drag.anchor, to);
  };
  const endMouseDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    mouseDragRef.current = null;
    if (drag.captureElement.hasPointerCapture(event.pointerId)) drag.captureElement.releasePointerCapture(event.pointerId);
    if (drag.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    }
  };
  const beginTouchSelection = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!spreadsheetSelection || event.touches.length !== 1) { clearTouchTimer(); touchDragRef.current = null; return; }
    const found = (event.target as HTMLElement).closest<HTMLElement>('[data-quick-grid-cell="true"]');
    if (!found) return;
    const rowKey = found.dataset.rowKey;
    const columnKey = found.dataset.columnKey;
    if (rowKey === undefined || columnKey === undefined) return;
    clearTouchTimer();
    const finger = event.touches[0];
    const state = { anchor: { rowKey, columnKey }, x: finger.clientX, y: finger.clientY, active: false };
    touchDragRef.current = state;
    touchTimerRef.current = setTimeout(() => {
      if (touchDragRef.current !== state) return;
      state.active = true;
      setEditingCellKey(null);
      selectionAnchorRef.current = state.anchor;
      selectRectangle(state.anchor, state.anchor);
    }, 380);
  };
  const finishTouchSelection = () => {
    const wasActive = touchDragRef.current?.active;
    clearTouchTimer();
    touchDragRef.current = null;
    if (wasActive) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 550);
    }
  };

  return (
    <div data-hnl-native-refresh-unsaved={hasChanges ? "true" : undefined} data-hnl-pc-v32-window="quick-grid" data-hnl-ios-quick-grid-safe="true" onKeyDown={handleGridHistoryKeyDown} className="fixed inset-0 z-[180] bg-slate-950/55 backdrop-blur-[1px] flex items-stretch sm:p-3" style={{
      paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
      paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
      paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
      paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
    }}>
      {cellMenu&&activeMenuRow&&activeMenuColumn&&<div ref={menuRef} role="menu" aria-label="Thao tác ô" data-hnl-quick-context-menu="true" onKeyDown={event=>event.stopPropagation()} style={{position:'fixed',left:cellMenu.x,top:cellMenu.y,width:220,maxWidth:'calc(100vw - 8px)',maxHeight:'min(300px, calc(100dvh - 8px))',height:'auto',margin:0,zIndex:250}} className="overflow-auto rounded-lg border border-slate-300 bg-white p-1 shadow-xl text-xs leading-tight text-slate-800">
        {menuRename?<div className="space-y-2 p-2">
          <div className="font-bold">Đổi tên Khu/Khối (lưu riêng)</div>
          <input autoFocus aria-label="Tên Khu/Khối mới" maxLength={80} value={menuRename.value} onChange={event=>setMenuRename({...menuRename,value:event.target.value})} className="w-full rounded border px-2 py-1.5"/>
          <div className="flex gap-2"><button type="button" disabled={saving||!menuRename.value.trim()} onClick={()=>void applyMenuRename()} className="rounded bg-indigo-600 px-3 py-1.5 text-white disabled:opacity-40">Lưu tên</button><button type="button" disabled={saving} onClick={closeMenu}>Hủy</button></div>
          <p className="text-slate-500">Giữ ID Khu/Khối và toàn bộ tầng. Không hoàn tác sau lưu Cloud.</p>
        </div>:<>
          {menuActions.map(action=><button key={action.label} type="button" role="menuitem" disabled={!canEdit||saving||staleDirty||!!action.disabledReason||!!action.rename&&hasChanges} title={action.disabledReason||(action.rename&&hasChanges?'Lưu hoặc bỏ bản nháp trước khi thực hiện.':undefined)} onClick={()=>runMenuAction(action)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-indigo-50 disabled:opacity-40">{action.label}{action.rename&&hasChanges?' (lưu bản nháp trước)':''}</button>)}
          {menuActions.length>0&&<div className="my-1 border-t"/>}
          <button role="menuitem" type="button" disabled={!navigator.clipboard?.writeText} onClick={async()=>{try{await navigator.clipboard.writeText(copySelected());setClipboardNotice('Đã sao chép vùng chọn.');}catch{setClipboardNotice('Không có quyền Clipboard. Dùng Ctrl+C.');}closeMenu();}} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40">Sao chép</button>
          <button role="menuitem" type="button" disabled={!canEdit||saving||staleDirty||!navigator.clipboard?.readText} onClick={async()=>{const target=cellMenu,expected=asyncPasteRef.current;closeMenu();try{const value=await navigator.clipboard.readText();const live=asyncPasteRef.current;if(!live.open||!live.canEdit||live.saving||live.rows!==expected.rows||live.draftRows!==expected.draftRows||live.columns!==expected.columns||live.selectedCellKeys!==expected.selectedCellKeys){setClipboardNotice('Bảng đã thay đổi. Dán lại để kiểm tra.');return;}pasteGridText(value,target.rowKey,target.columnKey);}catch{setClipboardNotice('Không có quyền Clipboard. Dùng Ctrl+V.');}}} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40">Dán</button>
          <button role="menuitem" type="button" disabled={!canEdit||saving||!undoStack.length} onClick={()=>{closeMenu();undo();}} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40">Hoàn tác</button>
          <button role="menuitem" type="button" disabled={!canEdit||saving||!redoStack.length} onClick={()=>{closeMenu();redo();}} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40">Làm lại</button>
        </>}
      </div>}
      <div className="bg-white w-full h-full sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col border border-slate-200">
        <div className="px-3 sm:px-4 py-3 border-b border-slate-200 bg-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-black text-slate-900 text-sm sm:text-base">▦ {title}</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">{subtitle || 'Chỉnh trực tiếp theo dạng bảng. Thay đổi chỉ được ghi khi bấm Lưu.'}</p>
          </div>
          <button type="button" disabled={saving} onClick={() => { void handleClose(); }} className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">Đóng</button>
        </div>

        {tabs && tabs.length > 0 && (
          <div data-hnl-pc-v32-region="grid-tabs" className="px-3 sm:px-4 py-2 border-b border-slate-200 bg-white flex gap-1.5 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                disabled={saving} onClick={() => { void handleTabChange(tab.key); }}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-extrabold border transition ${activeTab === tab.key ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        <div data-hnl-pc-v32-region="grid-toolbar" className="px-3 sm:px-4 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-2">
          {renderScopeControls?.(hasChanges || saving || Boolean(editingCellKey))}
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm trong bảng..."
            className="h-9 min-w-[180px] flex-1 sm:flex-none sm:w-64 rounded-lg border border-slate-300 bg-white px-3 text-xs"
          />
          {scopeFilters?.groups.length ? <select aria-label="Lọc Khu/Khối" value={scopeGroup} onChange={event=>{setScopeGroup(event.target.value);setScopeFloor('');setSelectedCellKeys(new Set());selectionAnchorRef.current=null;activeCellRef.current=null;}} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs"><option value="">Tất cả Khu/Khối</option>{scopeFilters.groups.map(group=><option key={group.value} value={group.value}>{group.label}</option>)}</select>:null}
          {scopeFilters&&<select aria-label="Lọc tầng" value={scopeFloor} onChange={event=>{setScopeFloor(event.target.value);setSelectedCellKeys(new Set());selectionAnchorRef.current=null;activeCellRef.current=null;}} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs"><option value="">Tất cả tầng</option>{scopeFilters.floors.filter(f=>!scopeGroup||f.groupId===scopeGroup).map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select>}
          {staleDirty&&<span role="alert" className="text-xs font-bold text-rose-700">Có dòng đã xóa hoặc không còn hoạt động. Không thể lưu bản nháp này; mở lại bảng để cập nhật.</span>}
          {canEdit && canAddRows && createEmptyRow && (
            <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-1">
              <span className="px-1 text-[10px] font-bold text-slate-500">Số dòng</span>
              <input
                type="number"
                min={1}
                max={50}
                value={insertCount}
                onChange={(event) => setInsertCount(Math.min(50, Math.max(1, Math.trunc(Number(event.target.value) || 1))))}
                className="h-7 w-14 rounded border border-slate-200 px-1.5 text-center text-xs font-bold"
              />
              <button type="button" onClick={() => addRows('above')} className="h-7 px-2 rounded border border-slate-200 bg-white text-[10px] font-bold hover:bg-slate-100">+ Trên</button>
              <button type="button" onClick={() => addRows('below')} className="h-7 px-2 rounded border border-slate-200 bg-white text-[10px] font-bold hover:bg-slate-100">+ Dưới</button>
            </div>
          )}
          {canEdit && canDeleteRows && (
            <button type="button" onClick={() => { void deleteSelectedRows(); }} disabled={selectedRowKeys.size === 0 && !activeCellRef.current?.rowKey} className="h-9 px-3 rounded-lg border border-rose-200 bg-white text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-40">
              Xóa dòng{selectedRowKeys.size > 0 ? ` (${selectedRowKeys.size})` : ''}
            </button>
          )}
          <button type="button" disabled={!undoStack.length} onClick={undo} title="Hoàn tác bản nháp (Ctrl+Z)" className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold disabled:opacity-40">Hoàn tác</button>
          <button type="button" disabled={!redoStack.length} onClick={redo} title="Làm lại bản nháp (Ctrl+Y hoặc Ctrl+Shift+Z)" className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold disabled:opacity-40">Làm lại</button>
          {spreadsheetSelection && (
            <span className="text-[10px] text-slate-600" title="Bấm chọn ô; Shift + bấm chọn vùng; Ctrl + bấm chọn ô rời; Ctrl+C / Ctrl+V sao chép và dán như Excel">
              {selectedCellKeys.size} ô chọn · Kéo chuột/nhấn giữ chọn vùng · Mũi tên · F2 · Ctrl+A · Ctrl+C/V · Ctrl+Z/Y
            </span>
          )}
          <span className="text-[10px] font-bold text-slate-500 ml-auto">{filteredRows.length}/{draftRows.length} dòng</span>
        </div>

        <div data-hnl-pc-v32-region="grid-scroll" ref={gridViewportRef}
          onPointerMove={handleMouseDragMove} onPointerUp={endMouseDrag} onPointerCancel={endMouseDrag}
          onTouchStart={beginTouchSelection} onTouchEnd={finishTouchSelection} onTouchCancel={finishTouchSelection}
          onContextMenu={(event) => { if (touchDragRef.current?.active) event.preventDefault(); }}
          className="flex-1 overflow-auto bg-slate-100">
          <table onCopy={handleCopy} className="min-w-max w-full border-separate border-spacing-0 text-[11px]">
            <thead>
              <tr>
                {rowOperationsEnabled && (
                  <th className="sticky top-0 left-0 z-50 bg-slate-200 border-r border-b border-slate-300 px-2 py-2 text-center w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={(event) => {
                        const next = new Set(selectedRowKeys);
                        selectableVisibleRows.forEach((row) => event.target.checked ? next.add(row.__rowKey) : next.delete(row.__rowKey));
                        setSelectedRowKeys(next);
                      }}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                      title="Chọn tất cả dòng đang hiển thị"
                    />
                  </th>
                )}
                <th className={`${rowOperationsEnabled ? 'sticky top-0 left-10' : 'sticky top-0 left-0'} z-40 bg-slate-200 border-r border-b border-slate-300 px-2 py-2 text-center w-12`}>#</th>
                {columns.map((column) => {
                  const sortable = column.sortable !== false;
                  const activeSort = sortState?.key === column.key ? sortState.direction : null;
                  return (
                    <th key={column.key} style={{ minWidth: column.width || 140 }} className="sticky top-0 z-30 bg-slate-200 border-r border-b border-slate-300 p-0 text-left font-black text-slate-700 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!sortable}
                        onClick={() => handleSort(column)}
                        className={`w-full px-2 py-2 text-left ${sortable ? 'hover:bg-slate-300/70 cursor-pointer' : 'cursor-default'}`}
                        title={sortable ? 'Bấm: tăng dần → giảm dần → thứ tự ban đầu' : undefined}
                      >
                        <span className="inline-flex items-center gap-1">
                          {column.label}
                          {column.editable === false ? ' 🔒' : ''}
                          {activeSort === 'asc' && <span className="text-indigo-700">↑</span>}
                          {activeSort === 'desc' && <span className="text-indigo-700">↓</span>}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row, rowIndex) => {
                const deleteBlockReason = getRowDeleteBlockReason?.(row, draftRows) || '';
                const selected = selectedRowKeys.has(row.__rowKey);
                return (
                  <tr key={row.__rowKey} className={`${row.__new ? 'bg-emerald-50/40' : 'bg-white'} ${row.__groupPrimary ? 'border-t-2 border-indigo-200' : ''} ${selected ? 'outline outline-1 outline-inset outline-indigo-300' : ''}`}>
                    {rowOperationsEnabled && (
                      <td className="sticky left-0 z-20 bg-slate-50 border-r border-b border-slate-200 px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={Boolean(deleteBlockReason) && canDeleteRows && !canAddRows}
                          title={deleteBlockReason || 'Chọn dòng'}
                          onChange={(event) => {
                            const next = new Set(selectedRowKeys);
                            if (event.target.checked) next.add(row.__rowKey);
                            else next.delete(row.__rowKey);
                            setSelectedRowKeys(next);
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 disabled:opacity-35"
                        />
                      </td>
                    )}
                    <td className={`${rowOperationsEnabled ? 'sticky left-10' : 'sticky left-0'} z-10 bg-slate-50 border-r border-b border-slate-200 px-2 py-1.5 text-center font-bold text-slate-400`}>
                      {row.__groupKey && !row.__groupPrimary ? '↳ ' : ''}{rowIndex + 1}
                    </td>
                    {columns.map((column) => {
                      const key = cellKey(row.__rowKey, column.key);
                      const editable = isColumnEditable(column, row, canEdit);
                      const changed = dirtyCellKeys.has(key);
                      const error = validation.get(key);
                      const value = row[column.key] as QuickGridCellValue;
                      const cellSelected = spreadsheetSelection && selectedCellKeys.has(key);
                      const baseClass = `w-full h-8 px-2 border-0 outline-none bg-transparent ${mobileKeyboardFriendly?'text-[13px]':'text-[11px]'} select-text ${editable ? 'text-slate-900' : 'text-slate-500 cursor-default'}`;
                      return (
                        <td
                          key={column.key}
                          className={`border-r border-b border-slate-200 p-0 align-middle select-none ${error ? 'bg-rose-100' : cellSelected ? 'bg-indigo-100' : changed ? 'bg-sky-100' : editable ? 'bg-white' : 'bg-slate-100'} ${cellSelected ? 'ring-2 ring-inset ring-indigo-500' : ''}`}
                          data-quick-grid-cell="true" data-row-key={row.__rowKey} data-column-key={column.key}
                          title={error || (!editable ? 'Chỉ đọc ở dòng này' : '')}
                          tabIndex={spreadsheetSelection ? 0 : undefined}
                          onPointerDown={(event) => {
                            if (!spreadsheetSelection || event.pointerType !== 'mouse' || event.button !== 0) return;
                            if (editingCellKey === key) return;
                            event.preventDefault();
                            handleCellClick(event, row.__rowKey, column.key);
                            if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
                              mouseDragRef.current = { pointerId: event.pointerId, anchor: { rowKey: row.__rowKey, columnKey: column.key }, moved: false, captureElement: event.currentTarget };
                              event.currentTarget.setPointerCapture(event.pointerId);
                            }
                            event.currentTarget.focus();
                            suppressClickRef.current = true;
                            // A release outside the cell may not dispatch a click; clear the guard later.
                            window.setTimeout(() => { suppressClickRef.current = false; }, 650);
                          }}
                          onClick={(event) => {
                            if (suppressClickRef.current) {
                              suppressClickRef.current = false;
                              return;
                            }
                            handleCellClick(event, row.__rowKey, column.key);
                            if (spreadsheetSelection && !editable) event.currentTarget.focus();
                          }}
                          onDoubleClick={() => beginEdit(row.__rowKey, column.key)}
                          onContextMenu={getCellActions?(event)=>{
                            if(touchDragRef.current?.active)return;
                            event.preventDefault();event.stopPropagation();
                            const next={rowKey:row.__rowKey,columnKey:column.key};
                            if(!selectedCellKeys.has(key))setSelectedCellKeys(new Set([key]));
                            activeCellRef.current=next;selectionAnchorRef.current=next;setEditingCellKey(null);setMenuRename(null);
                            setCellMenu({...next,x:Math.max(4,event.clientX),y:Math.max(4,event.clientY)});
                          }:undefined}
                          onPaste={(event) => handlePaste(event, row.__rowKey, column.key)}
                          onFocus={() => { activeCellRef.current = { rowKey: row.__rowKey, columnKey: column.key }; }}
                        >
                          {column.wrapReadOnly && !editable ? (
                            <span data-hnl-quick-wrap-label className="block min-h-8 px-2 py-1.5 text-[13px] leading-[1.35] text-slate-600 whitespace-normal [overflow-wrap:anywhere]" title={normalizeCell(value)}>{normalizeCell(value)}</span>
                          ) : column.type === 'select' && editable ? (
                            <select
                              value={normalizeCell(value)}
                              disabled={spreadsheetSelection && editingCellKey !== key}
                              onBlur={() => setEditingCellKey((current) => current === key ? null : current)}
                              onChange={(event) => changeSelectedDropdown(row.__rowKey, column, event.target.value)}
                              className={`${baseClass} ${spreadsheetSelection && editingCellKey !== key ? 'pointer-events-none' : ''}`}
                            >
                              <option value="">-- Chọn --</option>
                              {column.optionsForRow && normalizeCell(value) && !optionsFor(column,row).some(option=>(typeof option==='string'?option:option.value)===normalizeCell(value))&&<option value={normalizeCell(value)} disabled>{normalizeCell(value)} (hiện tại)</option>}
                              {optionsFor(column,row).map((option) => {
                                const valueOption = typeof option === 'string' ? option : option.value;
                                const label = typeof option === 'string' ? option : option.label;
                                return <option key={valueOption} value={valueOption}>{label}</option>;
                              })}
                            </select>
                          ) : column.type === 'select' && !editable ? (
                            <span className="block min-h-8 px-2 py-2 text-[11px] text-slate-600">
                              {(() => {
                                const match=(item:string|{value:string;label:string})=>(typeof item==='string'?item:item.value)===normalizeCell(value);
                                const option = column.optionsForRow ? column.optionsForRow(row).find(match) : column.options?.find(match);
                                return typeof option === 'string' ? option : option?.label || normalizeCell(value);
                              })()}
                            </span>
                          ) : column.type === 'number' && column.allowExpression ? (
                            <ExpressionDisplayInput
                              value={normalizeCell(value)}
                              resolvedValue={column.resolveExpression ? column.resolveExpression(value as QuickGridCellValue,row) : undefined}
                              readOnly={!editable || (spreadsheetSelection && editingCellKey !== key)}
                              onBlur={() => setEditingCellKey((current) => current === key ? null : current)}
                              placeholder={column.placeholder}
                              onChange={(event) => setCell(row.__rowKey, column, event.target.value)}
                              className={baseClass}
                            />
                          ) : (
                            <><input
                              list={column.suggestions?.length ? 'hnl-quick-options-'+column.key+'-'+row.__rowKey : undefined}
                              type={column.type === 'date' ? 'date' : column.type === 'number' ? 'number' : 'text'}
                              inputMode={column.inputMode}
                              style={mobileKeyboardFriendly&&editable&&editingCellKey===key&&typeof window!=='undefined'&&window.matchMedia('(max-width: 639px)').matches?{fontSize:16}:undefined}
                              value={normalizeCell(value)}
                              readOnly={!editable || (spreadsheetSelection && editingCellKey !== key)}
                              onBlur={() => setEditingCellKey((current) => current === key ? null : current)}
                              placeholder={column.placeholder}
                              onChange={(event) => setCell(row.__rowKey, column, event.target.value)}
                              className={baseClass}
                            />{column.suggestions?.length ? <datalist id={'hnl-quick-options-'+column.key+'-'+row.__rowKey}>{column.suggestions.map(option=><option key={option} value={option}/>)}</datalist> : null}</>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr><td colSpan={columns.length + (rowOperationsEnabled ? 2 : 1)} className="p-8 text-center text-xs text-slate-400">{emptyText}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="px-3 sm:px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center gap-2">
          <div className="text-[11px] text-slate-600 mr-auto">
            <strong>{dirtyCellKeys.size}</strong> ô · <strong>{changedRows}</strong> dòng thay đổi chưa lưu
            {deletedRows.length > 0 && <span className="ml-2 text-rose-600 font-bold">· {deletedRows.length} dòng chờ xóa</span>}
            {validation.size > 0 && <span className="ml-2 text-rose-600 font-bold">· {validation.size} lỗi cần sửa</span>}
            {clipboardNotice && <span className="ml-2 font-semibold text-indigo-700">· {clipboardNotice}</span>}
            {sortState && <span className="ml-2 text-indigo-600 font-bold">· đang sắp xếp hiển thị</span>}
            <span className="hidden sm:inline ml-2 text-slate-400">· Có thể Ctrl+C / Ctrl+V vùng ô từ Excel · Ctrl+Z/Y hoàn tác/làm lại</span>
          </div>
          {canEdit && (
            <>
              <button type="button" onClick={discard} disabled={!hasChanges} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold disabled:opacity-40">Bỏ thay đổi</button>
              <button type="button" onClick={handleSave} disabled={saving || !hasChanges || validation.size > 0 || staleDirty} className="h-9 px-4 rounded-lg bg-indigo-600 text-white text-xs font-black disabled:opacity-40">
                {saving ? 'Đang lưu...' : `${saveLabel} (${changedRows})`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
