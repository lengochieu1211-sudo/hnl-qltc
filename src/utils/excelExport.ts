import {createChildReportProjector,normalizeReportProgressInputs,resolveReportProgressWeights,type ChildReportContext,type ChildReportFields} from './childCatalogReport';
import type {TeamPaymentRateSnapshot} from './teamPaymentForm';
import { getCrewTaskDescription } from './crewTaskDescription';
import * as XLSX from 'xlsx';
import { appendRoomQuantityExcelSheet } from './roomQuantityExcel';
import { buildRoomReportDetails, formatRoomReportSubSummary, getRoomReportCategorySubQuantities, formatRoomReportQuantity } from './roomReportDetails';
import { resolveRoomQuantityGroup,readRoomQuantityRaw } from './roomQuickQuantity';
import { InventoryItem, WorkVolume, DefectItem, ChecklistItem, FloorPlan, RoomProgressItem, MaterialNorm, CrewRecord, TeamInfo } from '../types';
import { getDefectOverdueInfo } from './defectUtils';
import { isTeamMatch, calculateTeamStatistics, type TeamSubItemDetail } from './teamUtils';
import { computeTeamMaterialReconciliation } from './teamMaterialReconciliation';
import { computeTeamEquipmentIssues, computeUnassignedTeamEquipmentIssues } from './teamEquipmentIssues';
import { calculateStockSummary, resolveNormMaterialId } from './inventoryUtils';
import { createWarehouseDisplayNames } from './warehouseDisplayName';
import { formatDateDDMMYYYY, formatDateTime, toLocalDateInputValue } from './dateFormatter';
import { saveWorkbookFile, saveBlobToDownloads } from './fileExport';
import { appendTeamPaymentSheet, serializeTeamPaymentWorkbook } from './teamPaymentExcel';
import { getCrewShiftCounts } from './crewUtils';
import { matchesWorkVolumeTeamFilter, type WorkVolumeTeamFilter } from './workVolumeTeamScope';
import { getWorkVolumeDisplayProgress, computeWorkVolumeDetailBreakdown,type ProjectProgressWeightContext } from './workVolumeComputation';
import { progressPercentExcelFormula, confirmedProgressPercent } from './progressPercent';
import { roomProgressDisplayPair, summarizeRoomProgressDisplay, progressDisplayPair } from './workVolumeProgressDisplay';
import { normalizeMathExpression } from './numberUtils';
import type { EquipmentCatalogRecord } from '../lib/equipmentCatalog';
import { consistentCatalogMass } from './warehouseOrderCatalogMass';
import { normalizeUnit, resolveEffectiveChildUnit } from './unitUtils';
import { normalizeLinkText } from './linkageIntegrity';
import {
  getStructureGroupName,
  normalizeStructureGroupConfig,
  resolveFloorStructureGroupId,
  type ProjectStructureConfig,
} from './structureGroupUtils';

function autoFitColumns(ws: XLSX.WorkSheet) {
  if (!ws || !ws['!ref']) return;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const cols: Array<{ wch: number; hidden?: boolean }> = [];
  for (let C = range.s.c; C <= range.e.c; ++C) {
    let maxLen = 10;
    let isHidden = false;
    const headerCell = ws[XLSX.utils.encode_cell({ r: range.s.r, c: C })];
    if (headerCell && headerCell.v != null) {
      const headerStr = String(headerCell.v);
      if (headerStr.startsWith('__')) {
        isHidden = true;
      }
    }

    for (let R = range.s.r; R <= range.e.r; ++R) {
      const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
      if (cell && cell.v != null) {
        const len = String(cell.v).length;
        if (len > maxLen) maxLen = len;
      }
    }
    cols[C] = { wch: Math.min(50, Math.max(maxLen + 4, 12)), hidden: isHidden };
  }
  ws['!cols'] = cols;
  ws['!autofilter'] = { ref: ws['!ref'] };
  ws['!views'] = [{ state: 'frozen', ySplit: 1 }];
}

function findWorksheetHeaderColumn(ws: XLSX.WorkSheet, header: string): number | null {
  if (!ws?.['!ref']) return null;
  const range = XLSX.utils.decode_range(ws['!ref']);
  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const cell = ws[XLSX.utils.encode_cell({ r: range.s.r, c })];
    if (String(cell?.v ?? '') === header) return c;
  }
  return null;
}

function setCachedNumericFormula(
  ws: XLSX.WorkSheet,
  rowZeroBased: number,
  column: number | null,
  formula: string,
  cachedValue: unknown,
) {
  if (column === null) return;
  const address = XLSX.utils.encode_cell({ r: rowZeroBased, c: column });
  ws[address] = {
    ...(ws[address] || {}),
    t: 'n',
    v: Number(cachedValue || 0),
    f: formula,
  } as XLSX.CellObject;
}

function setUserInputNumericFormula(
  ws: XLSX.WorkSheet,
  rowZeroBased: number,
  column: number | null,
  expression: unknown,
  cachedValue: unknown,
) {
  const formula = normalizeMathExpression(String(expression ?? ''));
  if (!formula || column === null) return;
  setCachedNumericFormula(ws, rowZeroBased, column, formula, cachedValue);
}

function applyWorkVolumeInputFormulas(
  ws: XLSX.WorkSheet,
  items: WorkVolume[],
  canFinancials: boolean,
) {
  const plannedCol = findWorksheetHeaderColumn(ws, 'Khối lượng kế hoạch');
  const priceCol = canFinancials ? findWorksheetHeaderColumn(ws, 'Đơn Giá (VNĐ)') : null;
  items.forEach((item, index) => {
    setUserInputNumericFormula(ws, index + 1, plannedCol, item.inputExpressions?.planned, item.planned);
    if (canFinancials) {
      setUserInputNumericFormula(ws, index + 1, priceCol, item.inputExpressions?.unitPrice, item.unitPrice);
    }
  });
}

function applyInventoryInputFormulas(ws: XLSX.WorkSheet, items: InventoryItem[]) {
  const quantityCol = findWorksheetHeaderColumn(ws, 'Số Lượng');
  items.forEach((item, index) => {
    setUserInputNumericFormula(ws, index + 1, quantityCol, item.inputExpressions?.quantity, item.quantity);
  });
}

function applyMaterialNormInputFormulas(ws: XLSX.WorkSheet, items: MaterialNorm[]) {
  const normCol = findWorksheetHeaderColumn(ws, 'Định Mức Hao Phí / m2')
    ?? findWorksheetHeaderColumn(ws, 'Định Mức Tiêu Hao (1m2)');
  items.forEach((item, index) => {
    setUserInputNumericFormula(ws, index + 1, normCol, item.inputExpressions?.unitNormPerM2, item.unitNormPerM2 || 0);
  });
}

function enableWorkbookRecalculation(wb: XLSX.WorkBook) {
  const meta = ((wb as any).Workbook ||= {});
  meta.CalcPr = {
    ...(meta.CalcPr || {}),
    calcMode: 'auto',
    fullCalcOnLoad: true,
    forceFullCalc: true,
  };
}

function applyWorkVolumeSummaryFormulas(
  ws: XLSX.WorkSheet,
  rows: Array<Record<string, any>>,
  canFinancials: boolean,
) {
  const plannedCol = findWorksheetHeaderColumn(ws, 'Khối lượng kế hoạch');
  const actualCol = findWorksheetHeaderColumn(ws, 'Khối lượng thực hiện (chỉ xem - không nhập lại)');
  const progressCol = findWorksheetHeaderColumn(ws, 'Tiến Độ (%)');
  const weightActualCol=findWorksheetHeaderColumn(ws,'KL quy đổi tiến độ');
  const progressRemainingCol=findWorksheetHeaderColumn(ws,'KL còn lại theo tiến độ');
  const unitPriceCol = canFinancials ? findWorksheetHeaderColumn(ws, 'Đơn Giá (VNĐ)') : null;
  const amountCol = canFinancials ? findWorksheetHeaderColumn(ws, 'Thành Tiền (VNĐ)') : null;
  if (plannedCol === null || actualCol === null) return;

  rows.forEach((row, index) => {
    const sheetRow = index + 2;
    const rowZeroBased = index + 1;
    const plannedCell = `${XLSX.utils.encode_col(plannedCol)}${sheetRow}`;
    const actualCell = `${XLSX.utils.encode_col(actualCol)}${sheetRow}`;
    const weighted=weightActualCol!==null&&typeof row['KL quy đổi tiến độ']==='number';
    const progressNumerator=weighted?`${XLSX.utils.encode_col(weightActualCol!)}${sheetRow}`:actualCell;
    setCachedNumericFormula(
      ws,
      rowZeroBased,
      progressCol,
      progressPercentExcelFormula(plannedCell,progressNumerator),
      row['Tiến Độ (%)'],
    );
    if (typeof row['KL còn lại theo tiến độ']==='number') setCachedNumericFormula(ws,rowZeroBased,progressRemainingCol,`MAX(0,${plannedCell}-${progressNumerator})`,row['KL còn lại theo tiến độ']);
    if (unitPriceCol !== null && amountCol !== null) {
      const priceCell = `${XLSX.utils.encode_col(unitPriceCol)}${sheetRow}`;
      setCachedNumericFormula(
        ws,
        rowZeroBased,
        amountCol,
        `${actualCell}*${priceCell}`,
        row['Thành Tiền (VNĐ)'],
      );
    }
  });
}

function applyWorkVolumeDetailFormulas(
  ws: XLSX.WorkSheet,
  rows: Array<Record<string, any>>,
  canFinancials: boolean,
) {
  const assignedCol = findWorksheetHeaderColumn(ws, 'KL Phân Bổ');
  const actualCol = findWorksheetHeaderColumn(ws, 'KL Thực Hiện');
  const remainingCol = findWorksheetHeaderColumn(ws, 'KL Còn Lại');
  const weightAssignedCol=findWorksheetHeaderColumn(ws,'KL phân bổ quy đổi tiến độ');
  const progressCol = findWorksheetHeaderColumn(ws, 'Tiến Độ (%)');
  const weightActualCol=findWorksheetHeaderColumn(ws,'KL quy đổi tiến độ');
  const progressRemainingCol=findWorksheetHeaderColumn(ws,'KL còn lại theo tiến độ');
  const unitPriceCol = canFinancials ? findWorksheetHeaderColumn(ws, 'Đơn Giá (VNĐ)') : null;
  const amountCol = canFinancials ? findWorksheetHeaderColumn(ws, 'Thành Tiền Thực Hiện (VNĐ)') : null;
  if (assignedCol === null || actualCol === null) return;

  rows.forEach((row, index) => {
    const sheetRow = index + 2;
    const rowZeroBased = index + 1;
    const assignedCell = `${XLSX.utils.encode_col(assignedCol)}${sheetRow}`;
    const actualCell = `${XLSX.utils.encode_col(actualCol)}${sheetRow}`;
    setCachedNumericFormula(
      ws,
      rowZeroBased,
      remainingCol,
      `MAX(0,${assignedCell}-${actualCell})`,
      row['KL Còn Lại'],
    );
    const weightPresent=weightActualCol!==null&&weightAssignedCol!==null&&typeof row['KL quy đổi tiến độ']==='number';
    const pn=weightPresent?`${XLSX.utils.encode_col(weightActualCol!)}${sheetRow}`:actualCell;
    const pd=weightPresent?`${XLSX.utils.encode_col(weightAssignedCol!)}${sheetRow}`:assignedCell;
    setCachedNumericFormula(
      ws,
      rowZeroBased,
      progressCol,
      progressPercentExcelFormula(pd,pn),
      row['Tiến Độ (%)'],
    );
    if (typeof row['KL còn lại theo tiến độ']==='number') setCachedNumericFormula(ws,rowZeroBased,progressRemainingCol,`MAX(0,${pd}-${pn})`,row['KL còn lại theo tiến độ']);
    if (unitPriceCol !== null && amountCol !== null) {
      const priceCell = `${XLSX.utils.encode_col(unitPriceCol)}${sheetRow}`;
      setCachedNumericFormula(
        ws,
        rowZeroBased,
        amountCol,
        `${actualCell}*${priceCell}`,
        row['Thành Tiền Thực Hiện (VNĐ)'],
      );
    }
  });
}

function applyWarehouseStockFormulas(
  ws: XLSX.WorkSheet,
  rows: Array<Record<string, any>>,
) {
  const totalInCol = findWorksheetHeaderColumn(ws, 'Tổng Nhập Kho');
  const totalOutCol = findWorksheetHeaderColumn(ws, 'Tổng Xuất Kho');
  const stockCol = findWorksheetHeaderColumn(ws, 'Tồn Kho Thực Tế');
  const planCol = findWorksheetHeaderColumn(ws, 'Định Mức Tổng Kế Hoạch');
  const remainingPlanCol = findWorksheetHeaderColumn(ws, 'Còn Cần Theo Kế Hoạch');
  const kgCol = findWorksheetHeaderColumn(ws, 'KL/đơn vị (kg)');
  const kgStockCol = findWorksheetHeaderColumn(ws, 'KL tồn (kg)');
  if (totalInCol === null || totalOutCol === null || planCol === null) return;

  rows.forEach((row, index) => {
    const sheetRow = index + 2;
    const rowZeroBased = index + 1;
    const totalInCell = `${XLSX.utils.encode_col(totalInCol)}${sheetRow}`;
    const totalOutCell = `${XLSX.utils.encode_col(totalOutCol)}${sheetRow}`;
    const planCell = `${XLSX.utils.encode_col(planCol)}${sheetRow}`;
    setCachedNumericFormula(
      ws,
      rowZeroBased,
      stockCol,
      `${totalInCell}-${totalOutCell}`,
      row['Tồn Kho Thực Tế'],
    );
    if (kgCol !== null && kgStockCol !== null) {
      const kgCell = `${XLSX.utils.encode_col(kgCol)}${sheetRow}`;
      const stockCell = stockCol !== null ? `${XLSX.utils.encode_col(stockCol)}${sheetRow}` : '';
      const mass = Number(row['KL/đơn vị (kg)']);
      if (mass > 0 && stockCell) {
        setCachedNumericFormula(ws,rowZeroBased,kgStockCol,
          `IF(AND(ISNUMBER(${kgCell}),${kgCell}>0,ISNUMBER(${stockCell})),${kgCell}*${stockCell},"")`,
          row['KL tồn (kg)']);
      }
    }
    setCachedNumericFormula(
      ws,
      rowZeroBased,
      remainingPlanCol,
      `MAX(0,${planCell}-${totalOutCell})`,
      row['Còn Cần Theo Kế Hoạch'],
    );
  });
}

const inventoryIssuePurposeLabel = (item: InventoryItem): string => {
  if (item.type !== 'out') return '';
  if (item.issuePurpose === 'external-project') return 'Xuất ngoài dự án';
  if (item.issuePurpose === 'other') return 'Mục đích khác';
  if (item.issuePurpose === 'project-work' || item.sourceRoomId || item.sourceFloorId || item.sourceTeamId || item.sourceWorkCategoryId || item.sourceStructureGroupId) return 'Thi công trong dự án';
  return 'Chưa phân loại';
};

function prependProjectInfoSheet(wb: XLSX.WorkBook, projectName: string, projectLocation?: string) {
  const rows: Array<[string, string]> = [
    ['Tên công trình', String(projectName || 'Công trình')],
  ];
  if (String(projectLocation || '').trim()) rows.push(['Địa điểm', String(projectLocation).trim()]);
  const ws = XLSX.utils.aoa_to_sheet([['THÔNG TIN DỰ ÁN', 'GIÁ TRỊ'], ...rows]);
  autoFitColumns(ws);
  XLSX.utils.book_append_sheet(wb, ws, 'Thông tin dự án');
  wb.SheetNames = ['Thông tin dự án', ...wb.SheetNames.filter((name) => name !== 'Thông tin dự án')];
}


/** All appended catalog columns are read-only; never use them as a payment or
 * room quantity input. Raw units and formulas stay in their original columns. */
const childReportHead=['__childCatalogId','Tên danh mục hiện hành (chỉ xem)','ĐVT danh mục (chỉ xem)','Tỷ trọng danh mục (%) (chỉ xem)','Đối chiếu tỷ trọng'];
const childRateReportHead=['Đơn giá danh mục (VNĐ) (chỉ xem)','ĐVT đơn giá (gốc)','Công thức đơn giá (chỉ xem)','Đối chiếu đơn giá'];
const toChildReportColumns=(fields:ChildReportFields,financial:boolean)=>({
  '__childCatalogId':fields.childCatalogId||'',
  'Tên danh mục hiện hành (chỉ xem)':fields.name,
  'ĐVT danh mục (chỉ xem)':fields.displayUnit,
  'Tỷ trọng danh mục (%) (chỉ xem)':fields.weightPercent??'',
  'Đối chiếu tỷ trọng':fields.weightNote,
  ...(financial?{
    'Đơn giá danh mục (VNĐ) (chỉ xem)':fields.rate??'',
    'ĐVT đơn giá (gốc)':fields.rateUnit||'',
    'Công thức đơn giá (chỉ xem)':fields.rateExpression||'',
    'Đối chiếu đơn giá':fields.rateNote||'',
  }:{}),
});
function appendChildCatalogRowsSheet(wb:XLSX.WorkBook,rows:Record<string,unknown>[],headers:string[],name:string){
  const ws=rows.length?XLSX.utils.json_to_sheet(rows,{header:headers}):XLSX.utils.aoa_to_sheet([headers]);
  // Formula expressions in these report columns must be literal text, never
  // executed by Excel. json_to_sheet writes strings (including leading '=') as text.
  autoFitColumns(ws);
  XLSX.utils.book_append_sheet(wb,ws,name);
}
export function appendRoomChildReportExcelSheet(
  wb:XLSX.WorkBook,rooms:RoomProgressItem[],catalog:WorkVolume[],floors:FloorPlan[],
  context:ChildReportContext,teamFilter?:WorkVolumeTeamFilter,
){
  const project=createChildReportProjector(context);
  const financial=context.canViewChildRates===true;
  const byFloor=new Map(floors.map(floor=>[floor.id,floor.floorName]));
  const rows:Record<string,unknown>[]=[];
  for(const room of rooms){
    if(room.deletedAt!=null)continue;
    const floorName=byFloor.get(room.floorId)||room.floorName;
    const details=buildRoomReportDetails(room,catalog,floorName);
    for(const child of details.subs){
      if(!matchesWorkVolumeTeamFilter(teamFilter,child.sub.teamId,child.sub.assignedTeam))continue;
      const fields=project(child.sub,child.categoryId,child.unit);
      rows.push({'STT':rows.length+1,'__roomId':room.id,'__floorId':room.floorId,'__workCategoryId':child.categoryId||'','__subItemId':child.sub.id,
        'Tầng':floorName,'Căn / Phòng':room.roomName,'Hạng mục chính':child.category,'Hạng mục con (gốc)':child.sub.name,
        'KL con (gốc)':child.value??'','ĐVT gốc':child.unit,'Đội thi công':child.sub.assignedTeam||(!teamFilter?room.assignedTeam:'')||'',
        'Tiến độ':child.sub.status,'Nghiệm thu':child.sub.inspectionStatus||'Chưa nghiệm thu',
        ...toChildReportColumns(fields,financial)});
    }
  }
  if(rows.length)appendChildCatalogRowsSheet(wb,rows,['STT','__roomId','__floorId','__workCategoryId','__subItemId','Tầng','Căn / Phòng','Hạng mục chính','Hạng mục con (gốc)','KL con (gốc)','ĐVT gốc','Đội thi công','Tiến độ','Nghiệm thu',...childReportHead,...(financial?childRateReportHead:[])],'Chi tiết mục con (chỉ xem)');
}
export function appendCatalogDefinitionsExcelSheet(wb:XLSX.WorkBook,workVolumes:WorkVolume[],context:ChildReportContext){
  const resolved=resolveReportProgressWeights(context);
  const catalog=context.verifiedCatalog?.projectId===context.projectId&&context.canViewChildRates
    ?context.verifiedCatalog?.items:resolved.progressWeights?.catalog;
  if(!catalog?.length){
    if(resolved.weightUnavailable||context.canViewChildRates&&!context.verifiedCatalog){
      appendChildCatalogRowsSheet(wb,[{'Đối chiếu tỷ trọng':resolved.weightUnavailable?'Chưa xác nhận tỷ trọng':'','Đối chiếu đơn giá':context.canViewChildRates&&!context.verifiedCatalog?'Chưa xác nhận đơn giá':''}],
        ['Đối chiếu tỷ trọng',...(context.canViewChildRates?['Đối chiếu đơn giá']:[])],'Danh mục con (chỉ xem)');
    }
    return;
  }
  const parents=new Map(workVolumes.filter(item=>item.deletedAt==null).map(item=>[item.workCategoryId||item.id,item.title]));
  const project=createChildReportProjector(context);
  const financial=context.canViewChildRates===true;
  const rows=catalog.filter(item=>!item.archived&&parents.has(item.parentId)).map((item,i)=>({
    'STT':i+1,'__workCategoryId':item.parentId,'Hạng mục chính':parents.get(item.parentId),
    'Tên gốc':item.originName,'ĐVT gốc':item.unit,
    ...toChildReportColumns(project({name:item.originName,volumeUnit:item.unit,childCatalogId:item.id},item.parentId,item.unit),financial),
  }));
  if(rows.length)appendChildCatalogRowsSheet(wb,rows,['STT','__workCategoryId','Hạng mục chính','Tên gốc','ĐVT gốc',...childReportHead,...(financial?childRateReportHead:[])],'Danh mục con (chỉ xem)');
}
function appendWorkVolumeDetailSheet(
  wb: XLSX.WorkBook,
  params: {
    workVolumes: WorkVolume[];
    roomProgressList: RoomProgressItem[];
    floorPlans: FloorPlan[];
    structureConfig?: ProjectStructureConfig;
    teamFilter?: WorkVolumeTeamFilter;
    progressWeights?:ProjectProgressWeightContext;weightUnavailable?:boolean;
  },
  canFinancials: boolean,
) {
  if (!params.workVolumes?.length || !params.roomProgressList?.length) return;
  const structure = normalizeStructureGroupConfig(params.structureConfig);
  const rows: Array<Record<string, any>> = [];
  const roomsById = new Map(params.roomProgressList.map(room => [room.id,room]));
  const roomDetails = new Map<string,ReturnType<typeof buildRoomReportDetails>>();

  params.workVolumes.forEach((item) => {
    const detail = computeWorkVolumeDetailBreakdown(
      item,
      params.workVolumes,
      params.roomProgressList,
      params.floorPlans || [],
      params.teamFilter,
      params.progressWeights,
    );
    detail.rows.forEach((row) => {
      const floor = params.floorPlans.find((candidate) => candidate.id === row.floorId);
      const groupId = floor ? resolveFloorStructureGroupId(floor, structure) : structure.defaultGroupId;
      const remaining = Math.max(0, Number(row.assignedVolume || 0) - Number(row.actualVolume || 0));
      const record: Record<string, any> = {
        '__workVolumeId': item.id,
        '__workCategoryId': item.workCategoryId || item.id,
        '__structureGroupId': groupId,
        '__floorId': row.floorId,
        '__roomId': row.roomId,
        'Hạng Mục Công Việc': item.title,
        [structure.label || 'Khu / Khối']: structure.enabled ? getStructureGroupName(groupId, structure) : '',
        'Tầng': row.floorName,
        'Căn / Phòng': row.roomName,
        'Đội Thi Công': row.teamNames.length > 0 ? row.teamNames.join(', ') : 'Chưa gán đội',
        'Đơn Vị': item.unit,
        'KL Phân Bổ': row.assignedVolume,
        'KL Thực Hiện': row.actualVolume,
        'KL Còn Lại': remaining,
        'Tiến Độ (%)': row.progressPercent,
      };
      if(row.progressEquivalentActual!==undefined||row.weightReason){
        const pair=roomProgressDisplayPair(row);
        record['KL quy đổi tiến độ']=pair.actual;
        record['KL phân bổ quy đổi tiến độ']=pair.assigned;
        record['KL còn lại theo tiến độ']=pair.remaining;
      }
      if(row.weightReason||params.weightUnavailable)record['Ghi chú tỷ trọng']=row.weightReason?'Cần đối chiếu; chưa tính KL xác nhận':'Chưa xác nhận tỷ trọng; dùng cách tính hiện tại';
      if (canFinancials) {
        record['Đơn Giá (VNĐ)'] = item.unitPrice || 0;
        record['Thành Tiền Thực Hiện (VNĐ)'] = (row.actualVolume || 0) * (item.unitPrice || 0);
      }
      const room = roomsById.get(row.roomId);
      if (room && !roomDetails.has(room.id)) roomDetails.set(room.id,buildRoomReportDetails(room,params.workVolumes,floor?.floorName || row.floorName));
      record['Hạng Mục Con (KL / ĐVT)'] = room ? getRoomReportCategorySubQuantities(
        room, params.workVolumes, item, floor?.floorName || row.floorName, params.teamFilter, roomDetails.get(room.id),
      ).map(child => `${child.sub.name}: ${formatRoomReportQuantity(child)}`).join('; ') : '';
      rows.push(record);
    });
  });

  if (rows.length === 0) return;
  const ws = XLSX.utils.json_to_sheet(rows);
  applyWorkVolumeDetailFormulas(ws, rows, canFinancials);
  enableWorkbookRecalculation(wb);
  autoFitColumns(ws);
  XLSX.utils.book_append_sheet(wb, ws, 'Chi Tiết Khối Lượng');
}


export function exportWarehouseToExcel(inventory: InventoryItem[], materialNorms: MaterialNorm[], projectName: string, workVolumes?: WorkVolume[]) {
  exportWarehouseUpdateTemplate(materialNorms, workVolumes || [], inventory, projectName);
}

export function exportWorkVolumesToExcel(workVolumes: WorkVolume[], projectName: string, canViewFinancials: boolean = true) {
  exportWorkVolumesTemplate(workVolumes, projectName, canViewFinancials);
}

export function exportFloorPlanToExcel(
  roomProgressList: RoomProgressItem[],
  defects: DefectItem[],
  floorPlans: FloorPlan[],
  projectName: string,
  workVolumes:WorkVolume[]=[]
) {
  const wb = XLSX.utils.book_new();

  const roomData = roomProgressList.map((r, idx) => {
    const fp = floorPlans.find((f) => f.id === r.floorId);
    const subItemsSummary = formatRoomReportSubSummary(r, workVolumes, fp?.floorName);

    return {
      'STT': idx + 1,
      'Mã Định Danh': r.id,
      'Tên Căn / Phòng': r.roomName,
      'Tầng': fp?.floorName || r.floorName || 'Mặt bằng',
      'Chi Tiết Hạng Mục Con': subItemsSummary || '-',
      'Khung Trần': r.frameStatus || '-',
      'Bắn Tấm': r.boardStatus || '-',
      'Nghiệm Thu': r.inspectionStatus || 'Chưa nghiệm thu',
      'Kỹ sư phụ trách': r.inspectorName || '',
      'Ghi Chú': r.notes || '',
    };
  });
  const wsRooms = XLSX.utils.json_to_sheet(roomData);
  autoFitColumns(wsRooms);
  XLSX.utils.book_append_sheet(wb, wsRooms, 'Tien Do Can Ho');
  appendRoomQuantityExcelSheet(XLSX,wb,roomProgressList,workVolumes,floorPlans);

  const defectData = defects.map((d, idx) => {
    const overdue = getDefectOverdueInfo(d);
    const matchedRoom = roomProgressList.find(r => r.id === d.roomId || (r.floorId === d.floorId && r.roomName === d.roomId));
    const locationName = matchedRoom ? matchedRoom.roomName : (d.floorName || 'Mặt bằng');

    return {
      'STT': idx + 1,
      'Mã Defect': d.id,
      'Tầng': d.floorName,
      'Khu Vực / Phòng': locationName,
      'Trục Tọa Độ': d.axisGrid || '',
      'Vị Trí Cụ Thể': d.positionDetail || '',
      'Hạng Mục Lỗi': d.category,
      'Mô Tả Defect Chi Tiết': d.description,
      'Người Tạo': d.createdBy || 'QC',
      'Deadline Sửa': d.dueDate ? formatDateDDMMYYYY(d.dueDate) : '-',
      'Kiểm Soát Hạn (Overdue)': overdue.statusText,
      'Đội Trách Nhiệm': d.assignedTo || '-',
      'Trạng Thái': d.status,
      'Ngày Hoàn Thành': d.completedAt ? formatDateDDMMYYYY(d.completedAt) : 'Chưa hoàn thành',
      'Ảnh Trước Sửa': d.imageUrl ? 'Có ảnh' : 'Không',
      'Ảnh Sau Sửa': d.afterImageUrl ? 'Có ảnh' : 'Không',
      'Ngày Ghi Nhận': d.createdAt ? formatDateDDMMYYYY(d.createdAt) : '',
    };
  });
  const wsDefects = XLSX.utils.json_to_sheet(defectData);
  autoFitColumns(wsDefects);
  XLSX.utils.book_append_sheet(wb, wsDefects, 'Danh Sach Defect');

  const safeName = (projectName || 'Cong_Trinh').replace(/[^a-zA-Z0-9_ -]/g, '');
  return saveWorkbookFile(wb, `Mat_Bang_Thi_Cong_${safeName}_${Date.now()}.xlsx`);
}

export function exportChecklistToExcel(checklist: ChecklistItem[], projectName: string) {
  const wb = XLSX.utils.book_new();

  const data = checklist.map((item, idx) => ({
    'STT': idx + 1,
    '__recordId': item.id,
    '__floorId': item.floorId || '',
    '__roomId': item.roomId || '',
    '__teamId': item.teamId || '',
    'Tầng / Khu Vực': item.floorName,
    'Phân Loại Hạng Mục': item.category,
    'Nội Dung Tiêu Chí Kiểm Tra': item.title,
    'Trạng Thái': item.status === 'passed' ? 'ĐẠT' : item.status === 'defect' ? 'DEFECT' : 'CHỜ NGHIỆM THU',
    'Người Giám Sát': item.inspectedBy || '',
    'Ghi Chú': item.notes || '',
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  autoFitColumns(ws);
  XLSX.utils.book_append_sheet(wb, ws, 'Checklist Nghiem Thu');

  const safeName = (projectName || 'Cong_Trinh').replace(/[^a-zA-Z0-9_ -]/g, '');
  return saveWorkbookFile(wb, `Checklist_${safeName}_${Date.now()}.xlsx`);
}

export function exportAllToExcel(params: {
  projectName: string;
  projectLocation?: string;
  inventory: InventoryItem[];
  equipmentMaster?: readonly EquipmentCatalogRecord[];
  materialNorms: MaterialNorm[];
  workVolumes: WorkVolume[];
  roomProgressList: RoomProgressItem[];
  defects: DefectItem[];
  checklist: ChecklistItem[];
  floorPlans: FloorPlan[];
  structureConfig?: ProjectStructureConfig;
  workVolumeTeamFilter?: WorkVolumeTeamFilter;
  /** Explicit filtered report; only the selected Rooms contribute old/weighted actual. */
  workVolumeLocationScoped?: boolean;
  progressWeights?:ProjectProgressWeightContext;weightUnavailable?:boolean;
  includeWorkVolumeDetails?: boolean;
  childReportContext?:ChildReportContext;
  crewRecords?: CrewRecord[];
  canViewFinancials?: boolean;
  selectedModules?: {
    inventory?: boolean;
    workVolumes?: boolean;
    floorPlan?: boolean;
    checklist?: boolean;
    crew?: boolean;
  };
}, destination: 'picker' | 'downloads' = 'picker') {
  params=normalizeReportProgressInputs(params);
  if(params.workVolumeTeamFilter)params={...params,roomProgressList:params.roomProgressList.filter(room=>[room,...(room.subItems||[])].some(item=>matchesWorkVolumeTeamFilter(params.workVolumeTeamFilter,item.teamId,item.assignedTeam)))};
  const wb = XLSX.utils.book_new();
  const mods = params.selectedModules || { inventory: true, workVolumes: true, floorPlan: true, checklist: true, crew: true };
  const canFinancials = params.canViewFinancials !== false;

  // 1. Kho vat tu
  if (mods.inventory && params.inventory && params.inventory.length > 0) {
    const names = createWarehouseDisplayNames(params.materialNorms, params.equipmentMaster);
    const inventoryData = params.inventory.map((item, idx) => ({
      'STT': idx + 1,
      'Mã Phiếu': item.id,
      '__itemKind': item.itemKind === 'equipment' ? 'equipment' : 'material',
      '__materialId': item.materialId || '',
      '__sourceType': item.sourceType || '',
      '__issuePurpose': item.issuePurpose || '',
      '__sourceStructureGroupId': item.sourceStructureGroupId || '',
      '__sourceRoomId': item.sourceRoomId || '',
      '__sourceFloorId': item.sourceFloorId || '',
      '__sourceTeamId': item.sourceTeamId || '',
      '__sourceWorkCategoryId': item.sourceWorkCategoryId || '',
      '__sourceNormId': item.sourceNormId || '',
      '__sourceIssueKey': item.sourceIssueKey || '',
      'Loại Phiếu': item.type === 'in' ? 'NHẬP KHO' : 'XUẤT KHO',
      'Mục đích xuất': inventoryIssuePurposeLabel(item),
      'Loại Hàng': item.itemKind === 'equipment' ? 'Thiết bị' : 'Vật tư',
      'Tên Vật Tư / Thiết Bị': item.materialName,
      'Đơn Vị Tính': item.unit,
      'Số Lượng': item.quantity,
      'Vị Trí Lưu Kho / Hạng Mục': item.location || 'Kho chính',
      'Người Thực Hiện': item.handler || '-',
      'Ngày Lập Phiếu': item.date ? formatDateDDMMYYYY(item.date) : '',
      // Keep the original import/link column and formula addresses intact.
      'Tên hiện tại (chỉ xem)': names.forItem(item),
    }));
    const wsInventory = XLSX.utils.json_to_sheet(inventoryData);
    applyInventoryInputFormulas(wsInventory, params.inventory);
    autoFitColumns(wsInventory);
    XLSX.utils.book_append_sheet(wb, wsInventory, 'Kho Vat Tu');
  }

  // 2. Khoi luong thi cong
  if (mods.workVolumes && params.workVolumes && params.workVolumes.length > 0) {
    const scopedWorkVolumes = (params.workVolumeTeamFilter || params.workVolumeLocationScoped)
      ? params.workVolumes.flatMap(item => {
        const detail = computeWorkVolumeDetailBreakdown(item, params.workVolumes, params.roomProgressList || [], params.floorPlans || [], params.workVolumeTeamFilter);
        return detail.rows.length ? [{ ...item, actual: detail.totalActual }] : [];
      })
      : params.workVolumes;
    const volumeData = scopedWorkVolumes.map((item, idx) => {
      const row: Record<string, any> = {
        'STT': idx + 1,
        '__recordId': item.id,
        '__workCategoryId': item.workCategoryId || item.id,
        '__floorId': item.floorId || item.floorIds?.[0] || '',
      '__floorIds': item.floorIds ? item.floorIds.join(',') : '',
        'Hạng Mục Công Việc': item.title,
        'Tầng': item.floor,
        'Nhóm Hạng Mục': item.category,
        'Đơn Vị': item.unit,
        'Khối lượng kế hoạch': item.planned,
        'Khối lượng thực hiện (chỉ xem - không nhập lại)': item.actual,
      };

      if (canFinancials) {
        row['Đơn Giá (VNĐ)'] = item.unitPrice || 0;
        row['Thành Tiền (VNĐ)'] = (item.actual || 0) * (item.unitPrice || 0);
      }

      const weighted=params.progressWeights?.configs.has(item.workCategoryId||item.id)?computeWorkVolumeDetailBreakdown(item,params.workVolumes,params.roomProgressList||[],params.floorPlans||[],params.workVolumeTeamFilter,params.progressWeights):undefined;
      if(weighted?.totalProgressEquivalentActual!==undefined){
        const pair=progressDisplayPair(item.planned,weighted.totalProgressEquivalentActual);
        row['KL quy đổi tiến độ']=pair.actual;
        row['KL còn lại theo tiến độ']=pair.remaining;
        if(params.workVolumeTeamFilter){
          const scoped=summarizeRoomProgressDisplay(weighted.rows);
          row['KL phần giao theo tỷ trọng']=scoped.assigned;
          row['Tiến độ phần giao (%)']=scoped.percent;
        }
      }
      if(weighted?.fallbackRows||params.weightUnavailable)row['Ghi chú tỷ trọng']=weighted?.fallbackRows?weighted.fallbackRows+' căn cần đối chiếu; chưa tính KL xác nhận':'Chưa xác nhận tỷ trọng; dùng cách tính hiện tại';
      const display=getWorkVolumeDisplayProgress(item.planned,weighted?.totalProgressEquivalentActual??item.actual);
      row['Tiến Độ (%)'] = display.percent;
      row['Trạng Thái'] = weighted?.fallbackRows?'Cần đối chiếu':display.status;
      row['Hạn Hoàn Thành'] = item.dueDate ? formatDateDDMMYYYY(item.dueDate) : '';

      return row;
    });
    const wsVolumes = XLSX.utils.json_to_sheet(volumeData);
    applyWorkVolumeInputFormulas(wsVolumes, scopedWorkVolumes, canFinancials);
    applyWorkVolumeSummaryFormulas(wsVolumes, volumeData, canFinancials);
    enableWorkbookRecalculation(wb);
    autoFitColumns(wsVolumes);
    XLSX.utils.book_append_sheet(wb, wsVolumes, 'Khối Lượng Thi Công');
    if (params.includeWorkVolumeDetails !== false) appendWorkVolumeDetailSheet(wb, {
      workVolumes: params.workVolumes,
      roomProgressList: params.roomProgressList,
      floorPlans: params.floorPlans,
      structureConfig: params.structureConfig,
      teamFilter: params.workVolumeTeamFilter,
      progressWeights:params.progressWeights,weightUnavailable:params.weightUnavailable,
    }, canFinancials);
  }

  // 3. Tien do can ho & defect
  if (mods.floorPlan) {
    if (params.roomProgressList && params.roomProgressList.length > 0) {
      const roomData = params.roomProgressList.map((r, idx) => {
        const fp = params.floorPlans?.find((f) => f.id === r.floorId);
        const subItemsSummary = formatRoomReportSubSummary(r, params.workVolumes, fp?.floorName, params.workVolumeTeamFilter);

        return {
          'STT': idx + 1,
          'Mã Định Danh': r.id,
          'Tên Căn / Phòng': r.roomName,
          'Tầng': fp?.floorName || r.floorName || 'Mặt bằng',
          'Chi Tiết Hạng Mục Con': subItemsSummary || '-',
          [params.workVolumeTeamFilter?'Khung Trần (toàn căn)':'Khung Trần']: r.frameStatus || '-',
          [params.workVolumeTeamFilter?'Bắn Tấm (toàn căn)':'Bắn Tấm']: r.boardStatus || '-',
          [params.workVolumeTeamFilter?'Nghiệm Thu (toàn căn)':'Nghiệm Thu']: r.inspectionStatus || 'Chưa nghiệm thu',
          [params.workVolumeTeamFilter?'Giám Sát (toàn căn)':'Giám Sát']: r.inspectorName || '',
          [params.workVolumeTeamFilter?'Ghi Chú (toàn căn)':'Ghi Chú']: r.notes || '',
        };
      });
      const wsRooms = XLSX.utils.json_to_sheet(roomData);
      autoFitColumns(wsRooms);
      XLSX.utils.book_append_sheet(wb, wsRooms, 'Tien Do Can Ho');
      // This sheet is an editable import template. Do not expose a partial team
      // projection as importable or leak other stages from the same room.
      if(!params.workVolumeTeamFilter)appendRoomQuantityExcelSheet(XLSX,wb,params.roomProgressList,params.workVolumes,params.floorPlans);
    }

    if (params.defects && params.defects.length > 0) {
      const defectData = params.defects.map((d, idx) => {
        const overdue = getDefectOverdueInfo(d);
        const matchedRoom = params.roomProgressList?.find(r => r.id === d.roomId || (r.floorId === d.floorId && r.roomName === d.roomId));
        const locationName = matchedRoom ? matchedRoom.roomName : (d.floorName || 'Mặt bằng');

        return {
          'STT': idx + 1,
          'Mã Defect': d.id,
          'Tầng': d.floorName,
          'Khu Vực / Phòng': locationName,
          'Trục Tọa Độ': d.axisGrid || '',
          'Vị Trí Cụ Thể': d.positionDetail || '',
          'Hạng Mục Lỗi': d.category,
          'Mô Tả Chi Tiết': d.description,
          'Người Tạo': d.createdBy || 'QC',
          'Deadline Sửa': d.dueDate ? formatDateDDMMYYYY(d.dueDate) : '-',
          'Kiểm Soát Hạn (Overdue)': overdue.statusText,
          'Mức Độ': d.severity || 'Trung bình',
          'Đội Trách Nhiệm': d.assignedTo || '-',
          'Trạng Thái': d.status,
          'Ngày Hoàn Thành': d.completedAt ? formatDateDDMMYYYY(d.completedAt) : 'Chưa hoàn thành',
          'Ảnh Trước Sửa': d.imageUrl ? 'Có ảnh' : 'Không',
          'Ảnh Sau Sửa': d.afterImageUrl ? 'Có ảnh' : 'Không',
          'Ngày Ghi Nhận': d.createdAt ? formatDateDDMMYYYY(d.createdAt) : '',
        };
      });
      const wsDefects = XLSX.utils.json_to_sheet(defectData);
      autoFitColumns(wsDefects);
      XLSX.utils.book_append_sheet(wb, wsDefects, 'Danh Sach Defect');
    }
  }

  // 4. Checklist
  if (mods.checklist && params.checklist && params.checklist.length > 0) {
    const checklistData = params.checklist.map((item, idx) => ({
      'STT': idx + 1,
      '__recordId': item.id,
      'Tầng': item.floorName,
      'Nhóm Hạng Mục': item.category,
      'Tiêu Chí Kiểm Tra': item.title,
      'Kết Quả': item.status === 'passed' ? 'ĐẠT' : item.status === 'defect' ? 'DEFECT' : 'CHỜ',
      'Giám Sát': item.inspectedBy || '',
      'Ghi Chú': item.notes || '',
    }));
    const wsChecklist = XLSX.utils.json_to_sheet(checklistData);
    autoFitColumns(wsChecklist);
    XLSX.utils.book_append_sheet(wb, wsChecklist, 'Checklist');
  }

  // 5. Quân Số / Đội Thi Công
  if (mods.crew && params.crewRecords && params.crewRecords.length > 0) {
    const sortedCrewRecords = [...params.crewRecords].sort((a, b) => {
      const dateCompare = (a.date || '').localeCompare(b.date || '');
      if (dateCompare !== 0) return dateCompare;
      return (a.teamName || '').localeCompare(b.teamName || '');
    });
    const crewData = sortedCrewRecords.map((item, idx) => ({
      'STT': idx + 1,
      '__recordId': item.id,
      '__teamId': item.teamId || '',
      'Ngày Ghi Nhận': item.date ? formatDateDDMMYYYY(item.date) : '',
      'Tên Đội Thi Công': item.teamName,
      'Trưởng Nhóm / Đội Trưởng': item.leaderName,
      'Quân Số (Người)': item.workerCount || ((item.workersInside || 0) + (item.workersOutside || 0)) || 0,
      'Ca Sáng (Người)': getCrewShiftCounts(item).morning,
      'Ca Chiều (Người)': getCrewShiftCounts(item).afternoon,
      'Ca Tối (Người)': getCrewShiftCounts(item).evening,
      'Ca Làm Việc': item.shift === 'Hành chính' ? 'Sáng, Chiều' : item.shift === 'Tăng ca' ? 'Tối (Tăng ca)' : (item.shift || 'Sáng, Chiều'),
      'Vị Trí Làm Việc (Tầng)': item.floorName || '',
      'Nhiệm Vụ / Hạng Mục': getCrewTaskDescription(item),
      'Ghi Chú': item.notes || '',
    }));
    const wsCrew = XLSX.utils.json_to_sheet(crewData);
    autoFitColumns(wsCrew);
    XLSX.utils.book_append_sheet(wb, wsCrew, 'Quan So Hang Ngay');
  }

  if(params.childReportContext&&(mods.floorPlan||mods.workVolumes&&params.includeWorkVolumeDetails!==false))
    appendRoomChildReportExcelSheet(wb,params.roomProgressList,params.workVolumes,params.floorPlans,
      {...params.childReportContext,canViewChildRates:canFinancials&&params.childReportContext.canViewChildRates===true},params.workVolumeTeamFilter);
  const safeName = (params.projectName || 'Cong_Trinh').replace(/[^a-zA-Z0-9_ -]/g, '');
  if (wb.SheetNames.length === 0) {
    alert('Không có dữ liệu nào được chọn để xuất báo cáo.');
    return;
  }
  prependProjectInfoSheet(wb, params.projectName, params.projectLocation);
  return saveWorkbookFile(wb, `Bao_Cao_Tong_Hop_${safeName}_${Date.now()}.xlsx`, destination);
}

export function exportAllToExcelBase64(params: {
  projectName: string;
  projectLocation?: string;
  inventory: InventoryItem[];
  equipmentMaster?: readonly EquipmentCatalogRecord[];
  materialNorms: MaterialNorm[];
  workVolumes: WorkVolume[];
  roomProgressList: RoomProgressItem[];
  defects: DefectItem[];
  checklist: ChecklistItem[];
  floorPlans: FloorPlan[];
  structureConfig?: ProjectStructureConfig;
  workVolumeTeamFilter?: WorkVolumeTeamFilter;
  /** Explicit filtered report; only the selected Rooms contribute old/weighted actual. */
  workVolumeLocationScoped?: boolean;
  progressWeights?:ProjectProgressWeightContext;weightUnavailable?:boolean;
  includeWorkVolumeDetails?: boolean;
  childReportContext?:ChildReportContext;
  crewRecords?: CrewRecord[];
  canViewFinancials?: boolean;
  selectedModules?: {
    inventory?: boolean;
    workVolumes?: boolean;
    floorPlan?: boolean;
    checklist?: boolean;
    crew?: boolean;
  };
}): string {
  params=normalizeReportProgressInputs(params);
  if(params.workVolumeTeamFilter)params={...params,roomProgressList:params.roomProgressList.filter(room=>[room,...(room.subItems||[])].some(item=>matchesWorkVolumeTeamFilter(params.workVolumeTeamFilter,item.teamId,item.assignedTeam)))};
  const wb = XLSX.utils.book_new();
  const mods = params.selectedModules || { inventory: true, workVolumes: true, floorPlan: true, checklist: true, crew: true };
  const canFinancials = params.canViewFinancials !== false;

  if (mods.inventory && params.inventory && params.inventory.length > 0) {
    const names = createWarehouseDisplayNames(params.materialNorms, params.equipmentMaster);
    const inventoryData = params.inventory.map((item, idx) => ({
      'STT': idx + 1,
      'Mã Phiếu': item.id,
      '__materialId': item.materialId || '',
      '__sourceType': item.sourceType || '',
      '__issuePurpose': item.issuePurpose || '',
      '__sourceStructureGroupId': item.sourceStructureGroupId || '',
      '__sourceRoomId': item.sourceRoomId || '',
      '__sourceFloorId': item.sourceFloorId || '',
      '__sourceTeamId': item.sourceTeamId || '',
      '__sourceWorkCategoryId': item.sourceWorkCategoryId || '',
      '__sourceNormId': item.sourceNormId || '',
      '__sourceIssueKey': item.sourceIssueKey || '',
      'Loại Phiếu': item.type === 'in' ? 'NHẬP KHO' : 'XUẤT KHO',
      'Mục đích xuất': inventoryIssuePurposeLabel(item),
      'Tên Vật Tư': item.materialName,
      'Đơn Vị Tính': item.unit,
      'Số Lượng': item.quantity,
      'Vị Trí Lưu Kho / Hạng Mục': item.location || 'Kho chính',
      'Người Thực Hiện': item.handler || '-',
      'Ngày Lập Phiếu': item.date ? formatDateDDMMYYYY(item.date) : '',
      // Keep the original import/link column and formula addresses intact.
      'Tên hiện tại (chỉ xem)': names.forItem(item),
    }));
    const wsInventory = XLSX.utils.json_to_sheet(inventoryData);
    applyInventoryInputFormulas(wsInventory, params.inventory);
    autoFitColumns(wsInventory);
    XLSX.utils.book_append_sheet(wb, wsInventory, 'Kho Vat Tu');
  }

  if (mods.workVolumes && params.workVolumes && params.workVolumes.length > 0) {
    const scopedWorkVolumes = (params.workVolumeTeamFilter || params.workVolumeLocationScoped)
      ? params.workVolumes.flatMap(item => {
        const detail = computeWorkVolumeDetailBreakdown(item, params.workVolumes, params.roomProgressList || [], params.floorPlans || [], params.workVolumeTeamFilter);
        return detail.rows.length ? [{ ...item, actual: detail.totalActual }] : [];
      })
      : params.workVolumes;
    const volumeData = scopedWorkVolumes.map((item, idx) => {
      const row: Record<string, any> = {
        'STT': idx + 1,
        '__recordId': item.id,
        '__workCategoryId': item.workCategoryId || item.id,
        '__floorId': item.floorId || item.floorIds?.[0] || '',
      '__floorIds': item.floorIds ? item.floorIds.join(',') : '',
        'Hạng Mục Công Việc': item.title,
        'Tầng': item.floor,
        'Nhóm Hạng Mục': item.category,
        'Đơn Vị': item.unit,
        'Khối lượng kế hoạch': item.planned,
        'Khối lượng thực hiện (chỉ xem - không nhập lại)': item.actual,
      };
      if (canFinancials) {
        row['Đơn Giá (VNĐ)'] = item.unitPrice || 0;
        row['Thành Tiền (VNĐ)'] = (item.actual || 0) * (item.unitPrice || 0);
      }
      const weighted=params.progressWeights?.configs.has(item.workCategoryId||item.id)?computeWorkVolumeDetailBreakdown(item,params.workVolumes,params.roomProgressList||[],params.floorPlans||[],params.workVolumeTeamFilter,params.progressWeights):undefined;
      if(weighted?.totalProgressEquivalentActual!==undefined){
        const pair=progressDisplayPair(item.planned,weighted.totalProgressEquivalentActual);
        row['KL quy đổi tiến độ']=pair.actual;
        row['KL còn lại theo tiến độ']=pair.remaining;
        if(params.workVolumeTeamFilter){
          const scoped=summarizeRoomProgressDisplay(weighted.rows);
          row['KL phần giao theo tỷ trọng']=scoped.assigned;
          row['Tiến độ phần giao (%)']=scoped.percent;
        }
      }
      if(weighted?.fallbackRows||params.weightUnavailable)row['Ghi chú tỷ trọng']=weighted?.fallbackRows?weighted.fallbackRows+' căn cần đối chiếu; chưa tính KL xác nhận':'Chưa xác nhận tỷ trọng; dùng cách tính hiện tại';
      const display=getWorkVolumeDisplayProgress(item.planned,weighted?.totalProgressEquivalentActual??item.actual);
      row['Tiến Độ (%)'] = display.percent;
      row['Trạng Thái'] = weighted?.fallbackRows?'Cần đối chiếu':display.status;
      row['Hạn Hoàn Thành'] = item.dueDate ? formatDateDDMMYYYY(item.dueDate) : '';
      return row;
    });
    const wsVolumes = XLSX.utils.json_to_sheet(volumeData);
    applyWorkVolumeInputFormulas(wsVolumes, scopedWorkVolumes, canFinancials);
    applyWorkVolumeSummaryFormulas(wsVolumes, volumeData, canFinancials);
    enableWorkbookRecalculation(wb);
    autoFitColumns(wsVolumes);
    XLSX.utils.book_append_sheet(wb, wsVolumes, 'Khối Lượng Thi Công');
    if (params.includeWorkVolumeDetails !== false) appendWorkVolumeDetailSheet(wb, {
      workVolumes: params.workVolumes,
      roomProgressList: params.roomProgressList,
      floorPlans: params.floorPlans,
      structureConfig: params.structureConfig,
      teamFilter: params.workVolumeTeamFilter,
      progressWeights:params.progressWeights,weightUnavailable:params.weightUnavailable,
    }, canFinancials);
  }

  if (mods.floorPlan) {
    if (params.roomProgressList && params.roomProgressList.length > 0) {
      const roomData = params.roomProgressList.map((r, idx) => {
        const fp = params.floorPlans?.find((f) => f.id === r.floorId);
        const subItemsSummary = formatRoomReportSubSummary(r, params.workVolumes, fp?.floorName, params.workVolumeTeamFilter);

        return {
          'STT': idx + 1,
          'Mã Định Danh': r.id,
          'Tên Căn / Phòng': r.roomName,
          'Tầng': fp?.floorName || r.floorName || 'Mặt bằng',
          'Chi Tiết Hạng Mục Con': subItemsSummary || '-',
          [params.workVolumeTeamFilter?'Khung Trần (toàn căn)':'Khung Trần']: r.frameStatus || '-',
          [params.workVolumeTeamFilter?'Bắn Tấm (toàn căn)':'Bắn Tấm']: r.boardStatus || '-',
          [params.workVolumeTeamFilter?'Nghiệm Thu (toàn căn)':'Nghiệm Thu']: r.inspectionStatus || 'Chưa nghiệm thu',
          [params.workVolumeTeamFilter?'Giám Sát (toàn căn)':'Giám Sát']: r.inspectorName || '',
          [params.workVolumeTeamFilter?'Ghi Chú (toàn căn)':'Ghi Chú']: r.notes || '',
        };
      });
      const wsRooms = XLSX.utils.json_to_sheet(roomData);
      autoFitColumns(wsRooms);
      XLSX.utils.book_append_sheet(wb, wsRooms, 'Tien Do Can Ho');
      // This sheet is an editable import template. Do not expose a partial team
      // projection as importable or leak other stages from the same room.
      if(!params.workVolumeTeamFilter)appendRoomQuantityExcelSheet(XLSX,wb,params.roomProgressList,params.workVolumes,params.floorPlans);
    }

    if (params.defects && params.defects.length > 0) {
      const defectData = params.defects.map((d, idx) => {
        const overdue = getDefectOverdueInfo(d);
        const matchedRoom = params.roomProgressList?.find(r => r.id === d.roomId || (r.floorId === d.floorId && r.roomName === d.roomId));
        const locationName = matchedRoom ? matchedRoom.roomName : (d.floorName || 'Mặt bằng');

        return {
          'STT': idx + 1,
          'Mã Defect': d.id,
          'Tầng': d.floorName,
          'Khu Vực / Phòng': locationName,
          'Trục Tọa Độ': d.axisGrid || '',
          'Vị Trí Cụ Thể': d.positionDetail || '',
          'Hạng Mục Lỗi': d.category,
          'Mô Tả Chi Tiết': d.description,
          'Người Tạo': d.createdBy || 'QC',
          'Deadline Sửa': d.dueDate ? formatDateDDMMYYYY(d.dueDate) : '-',
          'Kiểm Soát Hạn (Overdue)': overdue.statusText,
          'Mức Độ': d.severity || 'Trung bình',
          'Đội Trách Nhiệm': d.assignedTo || '-',
          'Trạng Thái': d.status,
          'Ngày Hoàn Thành': d.completedAt ? formatDateDDMMYYYY(d.completedAt) : 'Chưa hoàn thành',
          'Ảnh Trước Sửa': d.imageUrl ? 'Có ảnh' : 'Không',
          'Ảnh Sau Sửa': d.afterImageUrl ? 'Có ảnh' : 'Không',
          'Ngày Ghi Nhận': d.createdAt ? formatDateDDMMYYYY(d.createdAt) : '',
        };
      });
      const wsDefects = XLSX.utils.json_to_sheet(defectData);
      autoFitColumns(wsDefects);
      XLSX.utils.book_append_sheet(wb, wsDefects, 'Danh Sach Defect');
    }
  }

  if (mods.checklist && params.checklist && params.checklist.length > 0) {
    const checklistData = params.checklist.map((item, idx) => ({
      'STT': idx + 1,
      '__recordId': item.id,
      'Tầng': item.floorName,
      'Nhóm Hạng Mục': item.category,
      'Tiêu Chí Kiểm Tra': item.title,
      'Kết Quả': item.status === 'passed' ? 'ĐẠT' : item.status === 'defect' ? 'DEFECT' : 'CHỜ',
      'Giám Sát': item.inspectedBy || '',
      'Ghi Chú': item.notes || '',
    }));
    const wsChecklist = XLSX.utils.json_to_sheet(checklistData);
    autoFitColumns(wsChecklist);
    XLSX.utils.book_append_sheet(wb, wsChecklist, 'Checklist');
  }

  if (mods.crew && params.crewRecords && params.crewRecords.length > 0) {
    const sortedCrewRecords = [...params.crewRecords].sort((a, b) => {
      const dateCompare = (a.date || '').localeCompare(b.date || '');
      if (dateCompare !== 0) return dateCompare;
      return (a.teamName || '').localeCompare(b.teamName || '');
    });
    const crewData = sortedCrewRecords.map((item, idx) => ({
      'STT': idx + 1,
      '__recordId': item.id,
      '__teamId': item.teamId || '',
      'Ngày Ghi Nhận': item.date ? formatDateDDMMYYYY(item.date) : '',
      'Tên Đội Thi Công': item.teamName,
      'Trưởng Nhóm / Đội Trưởng': item.leaderName,
      'Quân Số (Người)': item.workerCount || ((item.workersInside || 0) + (item.workersOutside || 0)) || 0,
      'Ca Sáng (Người)': getCrewShiftCounts(item).morning,
      'Ca Chiều (Người)': getCrewShiftCounts(item).afternoon,
      'Ca Tối (Người)': getCrewShiftCounts(item).evening,
      'Ca Làm Việc': item.shift === 'Hành chính' ? 'Sáng, Chiều' : item.shift === 'Tăng ca' ? 'Tối (Tăng ca)' : (item.shift || 'Sáng, Chiều'),
      'Vị Trí Làm Việc (Tầng)': item.floorName || '',
      'Nhiệm Vụ / Hạng Mục': getCrewTaskDescription(item),
      'Ghi Chú': item.notes || '',
    }));
    const wsCrew = XLSX.utils.json_to_sheet(crewData);
    autoFitColumns(wsCrew);
    XLSX.utils.book_append_sheet(wb, wsCrew, 'Quan So Hang Ngay');
  }

  if(params.childReportContext&&(mods.floorPlan||mods.workVolumes&&params.includeWorkVolumeDetails!==false))
    appendRoomChildReportExcelSheet(wb,params.roomProgressList,params.workVolumes,params.floorPlans,
      {...params.childReportContext,canViewChildRates:canFinancials&&params.childReportContext.canViewChildRates===true},params.workVolumeTeamFilter);
  prependProjectInfoSheet(wb, params.projectName, params.projectLocation);
  return XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
}

export function exportCrewToExcel(crewRecords: CrewRecord[], projectName: string) {
  exportCrewRecordsToExcel(crewRecords, [], projectName);
}

export function exportCrewRecordsToExcel(crewRecords: CrewRecord[], teams: TeamInfo[], projectName: string) {
  const wb = XLSX.utils.book_new();

  const sortedCrewRecords = [...crewRecords].sort((a, b) => {
    const dateCompare = (a.date || '').localeCompare(b.date || '');
    if (dateCompare !== 0) return dateCompare;
    return (a.teamName || '').localeCompare(b.teamName || '');
  });

  const mainData = sortedCrewRecords.map((item, idx) => {
    const team = teams.find(t => isTeamMatch(item.teamName, t, item.teamId));
    return {
      'STT': idx + 1,
      '__recordId': item.id,
      '__teamId': item.teamId || team?.id || '',
      '__floorId': item.floorId || '',
      '__structureGroupId': item.structureGroupId || '',
      'Ngày Ghi Nhận': item.date ? formatDateDDMMYYYY(item.date) : '',
      'Tên Đội Thi Công': item.teamName,
      'Trưởng Nhóm / Đội Trưởng': item.leaderName,
      'Quân Số (Người)': item.workerCount || ((item.workersInside || 0) + (item.workersOutside || 0)) || 0,
      'Ca Sáng (Người)': getCrewShiftCounts(item).morning,
      'Ca Chiều (Người)': getCrewShiftCounts(item).afternoon,
      'Ca Tối (Người)': getCrewShiftCounts(item).evening,
      'Ca Làm Việc': item.shift === 'Hành chính' ? 'Sáng, Chiều' : item.shift === 'Tăng ca' ? 'Tối (Tăng ca)' : (item.shift || 'Sáng, Chiều'),
      'Vị Trí Làm Việc (Tầng)': item.floorName || '',
      'Nhiệm Vụ / Hạng Mục': getCrewTaskDescription(item),
      'Ghi Chú': item.notes || '',
    };
  });

  const mainHeaders = [
    'STT', '__recordId', '__teamId', '__floorId', '__structureGroupId',
    'Ngày Ghi Nhận', 'Tên Đội Thi Công', 'Trưởng Nhóm / Đội Trưởng',
    'Quân Số (Người)', 'Ca Sáng (Người)', 'Ca Chiều (Người)', 'Ca Tối (Người)',
    'Ca Làm Việc', 'Vị Trí Làm Việc (Tầng)', 'Nhiệm Vụ / Hạng Mục', 'Ghi Chú',
  ];
  const wsMain = mainData.length > 0
    ? XLSX.utils.json_to_sheet(mainData, { header: mainHeaders })
    : XLSX.utils.aoa_to_sheet([mainHeaders]);
  autoFitColumns(wsMain);
  wsMain['!cols'] = (wsMain['!cols'] || []).map((col, index) =>
    [1, 2, 3, 4].includes(index) ? { ...col, hidden: true } : col
  );
  wsMain['!autofilter'] = { ref: `A1:P${Math.max(2, mainData.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, wsMain, 'Nhật Ký Quân Số');

  const detailData = sortedCrewRecords.flatMap((record) => {
    const floorWorks = record.floorWorks || [];
    if (floorWorks.length === 0) {
      return [{
        '__recordId': record.id,
        '__floorId': record.floorId || '',
        'Ngày Ghi Nhận': record.date ? formatDateDDMMYYYY(record.date) : '',
        'Tên Đội Thi Công': record.teamName,
        'Tầng / Khu Vực': record.floorName || '',
        'Hạng Mục Chính': '',
        'Hạng Mục Phụ / Công Đoạn': record.taskDescription || '',
      }];
    }
    return floorWorks.flatMap((floorWork) => {
      const categories = floorWork.categories || [];
      if (categories.length === 0) {
        return [{
          '__recordId': record.id,
          '__floorId': floorWork.floorId || '',
          'Ngày Ghi Nhận': record.date ? formatDateDDMMYYYY(record.date) : '',
          'Tên Đội Thi Công': record.teamName,
          'Tầng / Khu Vực': floorWork.floorName || '',
          'Hạng Mục Chính': '',
          'Hạng Mục Phụ / Công Đoạn': '',
        }];
      }
      return categories.map((category) => ({
        '__recordId': record.id,
        '__floorId': floorWork.floorId || '',
        'Ngày Ghi Nhận': record.date ? formatDateDDMMYYYY(record.date) : '',
        'Tên Đội Thi Công': record.teamName,
        'Tầng / Khu Vực': floorWork.floorName || '',
        'Hạng Mục Chính': category.categoryName || '',
        'Hạng Mục Phụ / Công Đoạn': (category.subItems || []).join('; '),
      }));
    });
  });
  const detailHeaders = [
    '__recordId', '__floorId', 'Ngày Ghi Nhận', 'Tên Đội Thi Công',
    'Tầng / Khu Vực', 'Hạng Mục Chính', 'Hạng Mục Phụ / Công Đoạn',
  ];
  const wsDetail = detailData.length > 0
    ? XLSX.utils.json_to_sheet(detailData, { header: detailHeaders })
    : XLSX.utils.aoa_to_sheet([detailHeaders]);
  autoFitColumns(wsDetail);
  wsDetail['!cols'] = (wsDetail['!cols'] || []).map((col, index) =>
    [0, 1].includes(index) ? { ...col, hidden: true } : col
  );
  wsDetail['!autofilter'] = { ref: `A1:G${Math.max(2, detailData.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi Tiet Cong Viec');

  const teamData = teams.map((team) => ({
    '__teamId': team.id,
    'Tên Đội Thi Công': team.name,
    'Trưởng Nhóm / Đội Trưởng': team.leader,
    'Quân số định biên': team.defaultCount,
    'Số Điện Thoại': team.phone || '',
    'Ghi Chú': team.notes || '',
  }));
  const teamHeaders = ['__teamId', 'Tên Đội Thi Công', 'Trưởng Nhóm / Đội Trưởng', 'Quân số định biên', 'Số Điện Thoại', 'Ghi Chú'];
  const wsTeams = teamData.length > 0
    ? XLSX.utils.json_to_sheet(teamData, { header: teamHeaders })
    : XLSX.utils.aoa_to_sheet([teamHeaders]);
  autoFitColumns(wsTeams);
  if (wsTeams['!cols']?.[0]) wsTeams['!cols'][0] = { ...wsTeams['!cols'][0], hidden: true };
  wsTeams['!autofilter'] = { ref: `A1:F${Math.max(2, teamData.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, wsTeams, 'Danh Muc Doi');

  const wsGuide = XLSX.utils.aoa_to_sheet([
    ['HNL QLTC - Nhật ký quân số'],
    ['1', 'Nhật ký quân số: chỉnh ngày, đội, quân số theo ca và ghi chú.'],
    ['2', 'Chi Tiet Cong Viec: chỉnh Tầng, Hạng Mục Chính và Hạng Mục Phụ/Công Đoạn của đúng __recordId.'],
    ['3', 'Các cột __recordId/__teamId/__floorId là khóa kỹ thuật; không xóa nếu muốn cập nhật đúng bản ghi hiện có.'],
    ['4', 'Ảnh hiện trường không nằm trong Excel và không bị thay đổi khi nhập lại nhật ký.'],
    ['5', 'Nhập lại luôn có bước kiểm tra trước khi ghi.'],
  ]);
  wsGuide['!cols'] = [{ wch: 8 }, { wch: 105 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Huong Dan');

  const safeName = (projectName || 'Cong_Trinh').replace(/[^a-zA-Z0-9_ -]/g, '');
  return saveWorkbookFile(wb, `Nhat_Ky_Quan_So_${safeName}_${Date.now()}.xlsx`);
}

export function exportMaterialNormTemplate(materialNorms?: MaterialNorm[]) {
  const wb = XLSX.utils.book_new();

  const templateData = (materialNorms || []).map((n, idx) => ({
    'STT': idx + 1,
    '__normId': n.id,
    '__materialId': resolveNormMaterialId(n) || '',
    '__workCategoryId': n.workCategoryId || '',
    '__workCategoryIds': JSON.stringify(n.workCategoryIds || []),
    '__workCategoryNormsById': JSON.stringify(n.workCategoryNormsById || {}),
    '__workCategoryChildCatalogIdsById': JSON.stringify(n.workCategoryChildCatalogIdsById || {}),
    '__inputExpressions': JSON.stringify(n.inputExpressions || {}),
    'Phân Loại': n.category,
    'Tên Hạng Mục Thi Công': n.workCategory || (n.workCategories ? n.workCategories.join(', ') : ''),
    'Tên Vật Tư': n.materialName,
    'Đơn Vị Tính': n.unit,
    'KL/đơn vị (kg)': n.kgPerUnit ?? '',
    'Số Lượng Định Mức': n.quotaQuantity,
    'Định Mức Tiêu Hao (1m2)': n.unitNormPerM2 ?? '',
    'ĐVT Khối Lượng Nguồn': n.normBasisUnit || 'm²',
    'Ghi Chú': n.notes || ''
  }));

  const templateHeaders = [
    'STT', '__normId', '__materialId', '__workCategoryId', '__workCategoryIds',
    '__workCategoryNormsById', '__workCategoryChildCatalogIdsById', '__inputExpressions', 'Phân Loại', 'Tên Hạng Mục Thi Công',
    'Tên Vật Tư', 'Đơn Vị Tính', 'KL/đơn vị (kg)', 'Số Lượng Định Mức',
    'Định Mức Tiêu Hao (1m2)', 'ĐVT Khối Lượng Nguồn', 'Ghi Chú',
  ];
  const ws = templateData.length ? XLSX.utils.json_to_sheet(templateData, { header: templateHeaders })
    : XLSX.utils.aoa_to_sheet([templateHeaders]);
  applyMaterialNormInputFormulas(ws, materialNorms || []);
  autoFitColumns(ws);
  XLSX.utils.book_append_sheet(wb, ws, 'Dinh Muc Vat Tu');
  return saveWorkbookFile(wb, 'Danh_Sach_Dinh_Muc_Vat_Tu.xlsx');
}

export function exportWorkVolumesTemplate(workVolumes?: WorkVolume[], projectName?: string, canViewFinancials: boolean = true,childReportContext?:ChildReportContext) {
  const wb = XLSX.utils.book_new();
  const data = (workVolumes || []).map((item, idx) => {
    const row: Record<string, any> = {
      'STT': idx + 1,
      '__recordId': item.id,
      '__workCategoryId': item.workCategoryId || item.id,
      '__floorId': item.floorId || item.floorIds?.[0] || '',
      '__floorIds': item.floorIds ? item.floorIds.join(',') : '',
      'Tên Hạng Mục Công Việc': item.title,
      'Tầng / Khu Vực': item.floor,
      'Nhóm Hạng Mục': item.category,
      'Đơn Vị Tính': item.unit,
      'Khối lượng kế hoạch': item.planned,
      'Khối lượng thực hiện (chỉ xem - không nhập lại)': item.actual,
    };
    if (canViewFinancials) {
      row['Đơn Giá (VNĐ)'] = item.unitPrice || 0;
    }
    row['Ngày Hạn Định'] = item.dueDate ? formatDateDDMMYYYY(item.dueDate) : '';
    return row;
  });

  const workVolumeHeaders = [
    'STT', '__recordId', '__workCategoryId', '__floorId', '__floorIds',
    'Tên Hạng Mục Công Việc', 'Tầng / Khu Vực', 'Nhóm Hạng Mục', 'Đơn Vị Tính',
    'Khối lượng kế hoạch', 'Khối lượng thực hiện (chỉ xem - không nhập lại)',
    ...(canViewFinancials ? ['Đơn Giá (VNĐ)'] : []),
    'Ngày Hạn Định',
  ];
  const ws = data.length > 0
    ? XLSX.utils.json_to_sheet(data, { header: workVolumeHeaders })
    : XLSX.utils.aoa_to_sheet([workVolumeHeaders]);
  applyWorkVolumeInputFormulas(ws, workVolumes || [], canViewFinancials);
  enableWorkbookRecalculation(wb);
  autoFitColumns(ws);
  ws['!cols'] = (ws['!cols'] || []).map((col, index) =>
    [1, 2, 3, 4].includes(index) ? { ...col, hidden: true } : col
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Khối Lượng Thi Công');
  if(childReportContext)appendCatalogDefinitionsExcelSheet(wb,workVolumes||[],{...childReportContext,canViewChildRates:canViewFinancials&&childReportContext.canViewChildRates===true});
  const safeName = (projectName || 'Cong_Trinh').replace(/[^a-zA-Z0-9_ -]/g, '');
  return saveWorkbookFile(wb, `Khoi_Luong_Thi_Cong_${safeName}.xlsx`);
}

/** Reuse exactly the same project-wide equipment calculation as Team Statistics UI.
 * Never label total OUT as "currently held": no complete return/transfer ledger exists. */
function appendTeamEquipmentExcelSheets(
  wb: XLSX.WorkBook,
  teams: TeamInfo[],
  inventory: InventoryItem[],
  includeUnassigned: boolean,
  equipmentMaster: EquipmentCatalogRecord[] = [],
): void {
  const names = createWarehouseDisplayNames([], equipmentMaster);
  const buckets = teams.map((team) => ({
    id: team.id, teamName: team.name, assigned: true,
    lines: computeTeamEquipmentIssues(team.id, inventory),
  }));
  if (includeUnassigned) {
    buckets.push({
      id: '', teamName: 'Chưa gán đội / Mã đội không hợp lệ', assigned: false,
      lines: computeUnassignedTeamEquipmentIssues(inventory, teams.map((team) => team.id)),
    });
  }

  const summaries: Record<string, string | number>[] = [];
  const vouchers: Record<string, string | number>[] = [];
  buckets.forEach((bucket) => bucket.lines.forEach((line) => {
    summaries.push({
      'STT': summaries.length + 1, '__teamId': bucket.id,
      'Đội Thi Công': bucket.teamName,
      'Tên Thiết Bị': names.forItem({ itemKind: 'equipment', materialName: line.equipmentName, unit: line.unit }),
      'ĐVT': line.unit,
      'Tổng Đã Cấp (Không Phải Đang Giữ)': line.issuedQty,
      'Số Phiếu Xuất': line.voucherCount,
      'Liên Kết Đội': bucket.assigned ? 'Đã gán theo mã đội' : 'Chưa xác định đội nhận',
    });
    line.vouchers.forEach((voucher) => {
      vouchers.push({
        'STT': vouchers.length + 1, '__teamId': bucket.id,
        'Đội Thi Công': bucket.teamName,
        'Tên Thiết Bị': names.forItem({ itemKind: 'equipment', materialName: line.equipmentName, unit: line.unit }),
        'ĐVT': line.unit,
        'Số Lượng Đã Xuất': voucher.quantity,
        'Ngày Xuất': voucher.date ? formatDateDDMMYYYY(voucher.date) : '',
        'Mã Phiếu': voucher.id,
        'Người Giao / Nhận': voucher.handler,
        'Vị Trí Kho': voucher.location,
        'Ghi Chú': voucher.notes,
        'Liên Kết Đội': bucket.assigned ? 'Đã gán theo mã đội' : 'Chưa xác định đội nhận',
      });
    });
  }));
  if (!summaries.length) summaries.push({
    'STT': 1, '__teamId': '', 'Đội Thi Công': '-',
    'Tên Thiết Bị': 'Chưa có phiếu xuất thiết bị được gán cho đội',
    'ĐVT': '', 'Tổng Đã Cấp (Không Phải Đang Giữ)': 0,
    'Số Phiếu Xuất': 0, 'Liên Kết Đội': '-',
  });
  if (!vouchers.length) vouchers.push({
    'STT': 1, '__teamId': '', 'Đội Thi Công': '-', 'Tên Thiết Bị': 'Chưa có phiếu',
    'ĐVT': '', 'Số Lượng Đã Xuất': 0, 'Ngày Xuất': '', 'Mã Phiếu': '',
    'Người Giao / Nhận': '', 'Vị Trí Kho': '', 'Ghi Chú': '', 'Liên Kết Đội': '-',
  });
  const wsSummary = XLSX.utils.json_to_sheet(summaries);
  autoFitColumns(wsSummary);
  XLSX.utils.book_append_sheet(wb, wsSummary, '07-Thiết bị đã cấp');
  const wsVouchers = XLSX.utils.json_to_sheet(vouchers);
  autoFitColumns(wsVouchers);
  XLSX.utils.book_append_sheet(wb, wsVouchers, '08-Lịch sử cấp thiết bị');
}

/** Read-only detail sheet. Keep the existing 01–08 sheets and their aggregates unchanged. */
export function appendTeamSubItemExcelSheet(wb: XLSX.WorkBook, details: TeamSubItemDetail[],rooms:RoomProgressItem[]=[],catalog:WorkVolume[]=[],context?:ChildReportContext) {
  const project=createChildReportProjector(context);
  const financial=context?.canViewChildRates===true;
  const headers = ['STT','__teamId','__floorId','__roomId','__workCategoryId','__subItemId','Đội Thi Công','Tầng','Phòng/Khu Vực','Hạng Mục Chính','Hạng Mục Con','Khối Lượng Con','ĐVT','Tiến Độ','Nghiệm Thu','Hạn Hoàn Thành','Công thức HNL',...(context?childReportHead:[]),...(financial?childRateReportHead:[])];
  const roomById=new Map(rooms.map(r=>[r.id,r]));
  const rows = details.map((d,idx) => {
    const room=roomById.get(d.roomId),stage=room?.subItems?.find(s=>s.id===d.subItemId);
    const group=room&&stage?resolveRoomQuantityGroup(room,stage.category||room.workCategory||'',catalog,stage):undefined;
    const raw=room&&stage&&group&&stage.workVolume===d.quantity&&resolveEffectiveChildUnit(stage.volumeUnit,group.unit)===normalizeUnit(d.unit)?readRoomQuantityRaw(room,group,stage):'';
    return ({
    'STT':idx+1, '__teamId':d.teamId, '__floorId':d.floorId, '__roomId':d.roomId,
    '__workCategoryId':d.workCategoryId || '', '__subItemId':d.subItemId,
    'Đội Thi Công':d.teamName, 'Tầng':d.floorName, 'Phòng/Khu Vực':d.roomName,
    'Hạng Mục Chính':d.workCategoryName, 'Hạng Mục Con':d.name,
    'Khối Lượng Con':d.quantity ?? '', 'ĐVT':d.unit, 'Tiến Độ':d.status,
    'Nghiệm Thu':d.inspectionStatus, 'Hạn Hoàn Thành':d.targetDate || '', 'Công thức HNL':typeof raw==='string'?raw:'',
    ...(context?toChildReportColumns(project(stage??{name:d.name},stage?d.workCategoryId:undefined,d.unit),financial):{}),
  });});
  const ws = XLSX.utils.json_to_sheet(rows,{header:headers});
  autoFitColumns(ws);
  XLSX.utils.book_append_sheet(wb, ws, '09-Chi tiết hạng mục con');
}

export function exportTeamStatisticsToExcel(params: {
  teams: TeamInfo[];
  roomProgressList: RoomProgressItem[];
  defects: DefectItem[];
  crewRecords: CrewRecord[];
  floorPlans: FloorPlan[];
  projectName?: string;
  selectedTeamName?: string;
  workVolumes?: WorkVolume[];
  inventory?: InventoryItem[];
  /** Full-project inventory (equipment is never filtered by floor/room/Khu). */
  equipmentInventory?: InventoryItem[];
  equipmentMaster?: EquipmentCatalogRecord[];
  materialNorms?: MaterialNorm[];
  materialChildCatalog?: readonly import('./projectChildCatalog').ProjectChildCatalogItem[];
  paymentUnitRates?: TeamPaymentRateSnapshot;
  paymentExportDate?: string;
  paymentAdvance?: import('./teamPaymentAdvance').TeamAdvanceInput;
  paymentCellValues?: import('./teamPaymentAdvance').TeamPaymentCellValues;
  progressWeights?: ProjectProgressWeightContext;
  weightUnavailable?: boolean;
  childReportContext?:ChildReportContext;
}) {
  params=normalizeReportProgressInputs(params);
  const wb = XLSX.utils.book_new();
  const projectNameStr = params.projectName || 'Cong_Trinh';

  const targetTeams = params.selectedTeamName
    ? params.teams.filter(t => isTeamMatch(params.selectedTeamName, t))
    : params.teams;

  if(params.selectedTeamName&&targetTeams.length!==1)throw Error('Tên đội chưa xác định được duy nhất.');
  const activeTeams = targetTeams;
  const teamStatsMap = calculateTeamStatistics({
    teams: params.teams,
    roomProgressList: params.roomProgressList,
    defects: params.defects,
    crewRecords: params.crewRecords,
    floorPlans: params.floorPlans,
    workVolumes: params.workVolumes || []
  });

  const displayStatsMap=params.progressWeights?.configs.size?calculateTeamStatistics({
    teams:params.teams,roomProgressList:params.roomProgressList,defects:params.defects,crewRecords:params.crewRecords,
    floorPlans:params.floorPlans,workVolumes:params.workVolumes||[],constructionProgressWeights:params.progressWeights,
  }):teamStatsMap;

  const integrityWarnings=activeTeams.flatMap(team=>teamStatsMap[team.id]?.integrityWarnings||[]);
  if(integrityWarnings.length) throw new Error("Chưa thể xuất thống kê: "+integrityWarnings.join("\n"));

  // If a single team is selected ("Xuất Excel Đội Này"), export detailed operational sheets
  if (params.selectedTeamName && activeTeams.length === 1) {
    const team = activeTeams[0];
    const stat = displayStatsMap[team.id] || calculateTeamStatistics({
      teams: [team],
      roomProgressList: params.roomProgressList,
      defects: params.defects,
      crewRecords: params.crewRecords,
      floorPlans: params.floorPlans,
      workVolumes: params.workVolumes || []
    })[team.id];

    // Sheet 1: 01-Tong quan
    const overviewRows = [
      { 'THÔNG TIN BÁO CÁO': 'CÔNG TRÌNH', 'GIÁ TRỊ': projectNameStr },
      { 'THÔNG TIN BÁO CÁO': 'ĐỘI THI CÔNG', 'GIÁ TRỊ': team.name },
      { 'THÔNG TIN BÁO CÁO': 'ĐỘI TRƯỞNG', 'GIÁ TRỊ': team.leader || '-' },
      { 'THÔNG TIN BÁO CÁO': 'SỐ ĐIỆN THOẠI', 'GIÁ TRỊ': team.phone || '-' },
      { 'THÔNG TIN BÁO CÁO': 'NGÀY XUẤT', 'GIÁ TRỊ': formatDateDDMMYYYY(toLocalDateInputValue(new Date())) },
      { 'THÔNG TIN BÁO CÁO': '', 'GIÁ TRỊ': '' },
      { 'THÔNG TIN BÁO CÁO': 'CHỈ TIÊU THỐNG KÊ', 'GIÁ TRỊ': 'KẾT QUẢ' },
      { 'THÔNG TIN BÁO CÁO': 'Cơ sở tiến độ', 'GIÁ TRỊ': params.weightUnavailable?'Tỷ trọng chưa xác nhận; KL gốc':stat.progressWarnings?.length?stat.progressWarnings.join(' · '):params.progressWeights?.configs.size?'Theo tỷ trọng đã xác nhận (không đổi thanh toán/kho)':'KL gốc' },
      { 'THÔNG TIN BÁO CÁO': 'Số tầng phụ trách', 'GIÁ TRỊ': Object.keys(stat.floorGroupMap || {}).length },
      { 'THÔNG TIN BÁO CÁO': 'Số phòng / khu vực phụ trách', 'GIÁ TRỊ': stat.totalAssignedRoomsCount },
      { 'THÔNG TIN BÁO CÁO': 'Số phòng hoàn thành (nghiệm thu)', 'GIÁ TRỊ': stat.completedRoomsCount },
      { 'THÔNG TIN BÁO CÁO': 'Tổng công tích lũy (Công)', 'GIÁ TRỊ': stat.totalMandays },
      { 'THÔNG TIN BÁO CÁO': 'Số ngày làm việc', 'GIÁ TRỊ': stat.daysWorked },
      { 'THÔNG TIN BÁO CÁO': 'Quân số trung bình (Người/ngày)', 'GIÁ TRỊ': stat.avgWorkers },
      { 'THÔNG TIN BÁO CÁO': 'Quân số cao nhất (Người)', 'GIÁ TRỊ': stat.maxWorkers },
      { 'THÔNG TIN BÁO CÁO': 'Quân số thấp nhất (Người)', 'GIÁ TRỊ': stat.minWorkers },
      { 'THÔNG TIN BÁO CÁO': 'Tổng defect phát sinh', 'GIÁ TRỊ': stat.totalDefectsCount },
      { 'THÔNG TIN BÁO CÁO': 'Defect đang mở (cần sửa)', 'GIÁ TRỊ': stat.openDefectsCount },
      { 'THÔNG TIN BÁO CÁO': 'Defect đã khắc phục', 'GIÁ TRỊ': stat.resolvedDefectsCount },
      { 'THÔNG TIN BÁO CÁO': 'Defect đã nghiệm thu', 'GIÁ TRỊ': stat.closedDefectsCount },
    ];
    const ws1 = XLSX.utils.json_to_sheet(overviewRows);
    autoFitColumns(ws1);
    XLSX.utils.book_append_sheet(wb, ws1, '01-Tổng quan');

    // Sheet 2: 02-Khoi luong theo tang
    const floorRows: any[] = [];
    let fIdx = 1;
    Object.values(stat.floorGroupMap || {}).forEach((fg) => {
      Object.entries(fg.categoryDetails || {}).forEach(([catName, det]) => {
        floorRows.push({
          'STT': fIdx++,
          '__floorId': fg.floorId || '',
          '__workCategoryId': det.workCategoryId || '',
          'Tầng': fg.floorName,
          'Hạng Mục': det.categoryName || catName,
          'ĐVT': det.unit || 'm²',
          'Số Phòng/Khu Vực': fg.rooms.length,
          'KL Phụ Trách': det.totalVol,
          'KL Đã Thi Công': det.doneConstructedVol,
          'Tiến độ thi công (%)': confirmedProgressPercent(det.totalVol,det.doneConstructedVol),
          'KL Xong Khung': det.doneFrameVol,
          'KL Xong Tấm': det.doneBoardVol,
          'KL Nghiệm Thu': det.doneInspectedVol,
          'KL Còn Lại': Math.max(0, Math.round((det.totalVol - det.doneInspectedVol) * 100) / 100)
        });
      });
    });
    if (floorRows.length === 0) {
      floorRows.push({
        'STT': 1, 'Tầng': 'Chưa có dữ liệu', 'Hạng Mục': '-', 'ĐVT': '-', 'Số Phòng/Khu Vực': 0, 'KL Phụ Trách': 0, 'KL Xong Khung': 0, 'KL Xong Tấm': 0, 'KL Nghiệm Thu': 0, 'KL Còn Lại': 0
      });
    }
    const ws2 = XLSX.utils.json_to_sheet(floorRows);
    autoFitColumns(ws2);
    XLSX.utils.book_append_sheet(wb, ws2, '02-Khối lượng theo tầng');

    // Sheet 3: 03-Chi tiet phong
    const roomRows: any[] = (stat.teamRoomDetails || []).map((det, idx) => ({
      'STT': idx + 1,
      '__roomId': det.roomId,
      '__floorId': det.floorId,
      '__teamId': det.teamId,
      'Tầng': det.floorName,
      'Phòng/Khu Vực': det.roomName,
      'Hạng Mục Đội Phụ Trách': det.workCategoryName,
      'ĐVT': det.unit,
      'KL Phụ Trách': det.assignedVolume,
      'KL Đã Thi Công': det.constructedVolume,
      'Tiến độ thi công (%)': confirmedProgressPercent(det.assignedVolume,det.constructedVolume),
      'KL Xong Khung': det.frameVolume,
      'KL Xong Tấm': det.boardVolume,
      'KL Nghiệm Thu': det.inspectedVolume,
      'Tiến Độ (%)': `${det.progress}%`,
      'Trạng Thái Khung': det.frameStatus,
      'Trạng Thái Tấm': det.boardStatus,
      'Trạng Thái Nghiệm Thu': det.inspectionStatus,
      'Hạn Hoàn Thành': det.targetDate || '-',
      'Ghi Chú': det.notes || ''
    }));
    if (roomRows.length === 0) {
      roomRows.push({
        'STT': 1, '__roomId': '', '__floorId': '', '__teamId': '', 'Tầng': '-', 'Phòng/Khu Vực': '-', 'Hạng Mục Đội Phụ Trách': '-', 'ĐVT': '-', 'KL Phụ Trách': 0, 'KL Xong Khung': 0, 'KL Xong Tấm': 0, 'KL Nghiệm Thu': 0, 'Tiến Độ (%)': '0%', 'Trạng Thái Khung': '-', 'Trạng Thái Tấm': '-', 'Trạng Thái Nghiệm Thu': '-', 'Hạn Hoàn Thành': '-', 'Ghi Chú': ''
      });
    }
    const ws3 = XLSX.utils.json_to_sheet(roomRows);
    autoFitColumns(ws3);
    XLSX.utils.book_append_sheet(wb, ws3, '03-Chi tiết phòng');

    // Sheet 4: 04-Defect
    const teamDefects = stat.teamDefects;
    const defectRows: any[] = teamDefects.map((d, idx) => ({
      'STT': idx + 1,
      '__defectId': d.id,
      'Ngày Tạo': d.createdAt ? formatDateDDMMYYYY(d.createdAt) : '',
      'Tầng': d.floorName,
      'Mô Tả Defect': d.description,
      'Mức Độ': d.severity,
      'Trạng Thái': d.status,
      'Ngày Khắc Phục': d.completedAt || '-',
      'Ghi Chú': d.assignedTo
    }));
    if (defectRows.length === 0) {
      defectRows.push({
        'STT': 1, '__defectId': '', 'Ngày Tạo': '-', 'Tầng': '-', 'Mô Tả Defect': 'Không có Defect phát sinh', 'Mức Độ': '-', 'Trạng Thái': '-', 'Ngày Khắc Phục': '-', 'Ghi Chú': ''
      });
    }
    defectRows.push(
      { 'STT': '', '__defectId': '', 'Ngày Tạo': 'TỔNG DEFECT', 'Tầng': teamDefects.length, 'Mô Tả Defect': `Đang mở: ${stat.openDefectsCount} | Đã khắc phục: ${stat.resolvedDefectsCount} | Đã nghiệm thu: ${stat.closedDefectsCount}`, 'Mức Độ': '', 'Trạng Thái': '', 'Ngày Khắc Phục': '', 'Ghi Chú': '' }
    );
    const ws4 = XLSX.utils.json_to_sheet(defectRows);
    autoFitColumns(ws4);
    XLSX.utils.book_append_sheet(wb, ws4, '04-Defect');

    // Sheet 5: 05-Nhat ky quan so
    const teamLogs = stat.teamLogs;
    const sortedLogs = [...teamLogs].sort((a, b) => a.date.localeCompare(b.date));
    const logRows: any[] = sortedLogs.map((l, idx) => ({
      'STT': idx + 1,
      '__recordId': l.id,
      'Ngày': l.date,
      'Tầng/Khu Vực': l.floorName || 'Công trình',
      'Quân Số (Người)': l.workerCount || ((l.workersInside || 0) + (l.workersOutside || 0)) || 0,
      'Ca Sáng (Người)': getCrewShiftCounts(l).morning,
      'Ca Chiều (Người)': getCrewShiftCounts(l).afternoon,
      'Ca Tối (Người)': getCrewShiftCounts(l).evening,
      'Nhiệm Vụ / Công Việc': getCrewTaskDescription(l),
      'Ghi Chú': l.notes || ''
    }));
    if (logRows.length === 0) {
      logRows.push({
        'STT': 1, '__recordId': '', 'Ngày': '-', 'Tầng/Khu Vực': '-', 'Quân Số (Người)': 0, 'Nhiệm Vụ / Công Việc': 'Chưa có nhật ký', 'Ghi Chú': ''
      });
    }
    logRows.push(
      { 'STT': '', '__recordId': '', 'Ngày': 'TỔNG CỘNG', 'Tầng/Khu Vực': `Số ngày: ${stat.daysWorked}`, 'Quân Số (Người)': `Tổng công: ${stat.totalMandays}`, 'Nhiệm Vụ / Công Việc': `Trung bình: ${stat.avgWorkers} | Cao nhất: ${stat.maxWorkers} | Thấp nhất: ${stat.minWorkers}`, 'Ghi Chú': '' }
    );
    const ws5 = XLSX.utils.json_to_sheet(logRows);
    autoFitColumns(ws5);
    XLSX.utils.book_append_sheet(wb, ws5, '05-Nhật ký quân số');

    // Sheet 6: material issued vs constructed-volume norm.
    const materialLines = computeTeamMaterialReconciliation({
      team,
      stats: teamStatsMap[team.id],
      rooms: params.roomProgressList,
      teams: params.teams,
      inventory: params.inventory || [],
      materialNorms: params.materialNorms || [],
      workVolumes: params.workVolumes || [],
      materialChildCatalog:params.materialChildCatalog,
    });
    const materialRows: any[] = materialLines.length > 0
      ? materialLines.map((line, idx) => ({
          'STT': idx + 1,
          '__materialId': line.materialId || '',
          'Tên Vật Tư': line.materialName,
          'Nhóm Vật Tư': line.category,
          'ĐVT': line.unit,
          'ĐM Theo KL Giao': line.integrityWarning ? '' : line.expectedAssignedQty,
          'ĐM Theo KL Đã Thi Công': line.integrityWarning ? '' : line.expectedConstructedQty,
          'Đã Xuất Cho Đội': line.issuedQty,
          'Chênh Lệch Xuất - ĐM Thi Công': line.integrityWarning ? '' : line.varianceQty,
          'Tỷ Lệ Xuất / ĐM Thi Công (%)': line.integrityWarning ? '' : (line.issuedVsConstructedPercent ?? ''),
          'Cảnh Báo Định Mức': line.integrityWarning || '',
        }))
      : [{
          'STT': 1,
          '__materialId': '',
          'Tên Vật Tư': 'Chưa có dữ liệu vật tư/định mức để đối chiếu',
          'Nhóm Vật Tư': '',
          'ĐVT': '',
          'ĐM Theo KL Giao': 0,
          'ĐM Theo KL Đã Thi Công': 0,
          'Đã Xuất Cho Đội': 0,
          'Chênh Lệch Xuất - ĐM Thi Công': 0,
          'Tỷ Lệ Xuất / ĐM Thi Công (%)': '',
          'Cảnh Báo Định Mức': '',
        }];
    const ws6 = XLSX.utils.json_to_sheet(materialRows);
    autoFitColumns(ws6);
    XLSX.utils.book_append_sheet(wb, ws6, '06-Vật tư đối chiếu');
    appendTeamEquipmentExcelSheets(wb, [team], params.equipmentInventory || params.inventory || [], false, params.equipmentMaster);
    appendTeamSubItemExcelSheet(wb, stat.teamSubItemDetails || [],params.roomProgressList,params.workVolumes||[],params.childReportContext);

    const safeProj = projectNameStr.replace(/[^a-zA-Z0-9_ -]/g, '');
    const safeTeam = team.name.replace(/[^a-zA-Z0-9_ -]/g, '');
    const fileName = `ThongKeDoiThiCong_${safeProj}_${safeTeam}_${Date.now()}.xlsx`;
    if (targetTeams.length !== 1) return saveWorkbookFile(wb, fileName);
    // Payment uses the same selected team and existing structure-scoped room data.
    // Never export project contract prices as team rates.
    const payment = appendTeamPaymentSheet(wb, {
      team, teams: params.teams, rooms: params.roomProgressList,
      main: teamStatsMap[team.id]?.teamRoomDetails || [], children: teamStatsMap[team.id]?.teamSubItemDetails || [],
      projectName: projectNameStr, exportDate: params.paymentExportDate ?? toLocalDateInputValue(new Date()), unitRates: params.paymentUnitRates, advance:params.paymentAdvance, cellValues:params.paymentCellValues,
    });
    const bytes = serializeTeamPaymentWorkbook(wb, payment);
    return saveBlobToDownloads(new Blob([Uint8Array.from(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }), fileName);
  }

  // Multi-team report: preserve six existing views and add two equipment read-only sheets,
  // but aggregate every team into shared sheets and add a Team column for filtering.
  const summaryData = activeTeams.map((team, idx) => {
    const stat = displayStatsMap[team.id];
    return {
      'STT': idx + 1,
      '__teamId': team.id,
      'Tên Đội Thi Công': team.name,
      'Đội Trưởng': team.leader,
      'Số Điện Thoại': team.phone || '',
      'Số Tầng Phụ Trách': Object.keys(stat?.floorGroupMap || {}).length,
      'Số Phòng Phụ Trách': stat?.totalAssignedRoomsCount || 0,
      'Số Phòng Hoàn Thành': stat?.completedRoomsCount || 0,
      'Tổng Công Tích Lũy (Công)': stat?.totalMandays || 0,
      'Số Ngày Làm Việc': stat?.daysWorked || 0,
      'Quân Số Trung Bình (Người/Ngày)': stat?.avgWorkers || 0,
      'Quân Số Cao Nhất': stat?.maxWorkers || 0,
      'Quân Số Thấp Nhất': stat?.minWorkers || 0,
      'Tổng Defect': stat?.totalDefectsCount || 0,
      'Defect Đang Mở': stat?.openDefectsCount || 0,
      'Defect Đã Khắc Phục': stat?.resolvedDefectsCount || 0,
      'Defect Đã Nghiệm Thu': stat?.closedDefectsCount || 0,
      'Ghi Chú': [team.notes,params.weightUnavailable?'Tỷ trọng chưa xác nhận':stat?.progressWarnings?.join(' · ')].filter(Boolean).join(' · '),
    };
  });
  const wsSummary = XLSX.utils.json_to_sheet(summaryData);
  autoFitColumns(wsSummary);
  XLSX.utils.book_append_sheet(wb, wsSummary, '01-Tổng quan các đội');

  const floorRows: any[] = [];
  activeTeams.forEach((team) => {
    const stat = displayStatsMap[team.id];
    Object.values(stat?.floorGroupMap || {}).forEach((floorGroup) => {
      Object.entries(floorGroup.categoryDetails || {}).forEach(([categoryName, detail]) => {
        floorRows.push({
          'STT': floorRows.length + 1,
          '__teamId': team.id,
          'Đội Thi Công': team.name,
          '__floorId': floorGroup.floorId || '',
          '__workCategoryId': detail.workCategoryId || '',
          'Tầng': floorGroup.floorName,
          'Hạng Mục': detail.categoryName || categoryName,
          'ĐVT': detail.unit || 'm²',
          'Số Phòng/Khu Vực': floorGroup.rooms.length,
          'KL Phụ Trách': detail.totalVol,
          'KL Đã Thi Công': detail.doneConstructedVol,
          'Tiến độ thi công (%)': confirmedProgressPercent(detail.totalVol,detail.doneConstructedVol),
          'KL Xong Khung': detail.doneFrameVol,
          'KL Xong Tấm': detail.doneBoardVol,
          'KL Nghiệm Thu': detail.doneInspectedVol,
          'KL Còn Lại': Math.max(0, Math.round((detail.totalVol - detail.doneInspectedVol) * 100) / 100),
        });
      });
    });
  });
  const wsFloors = XLSX.utils.json_to_sheet(floorRows.length > 0 ? floorRows : [{
    'STT': 1, '__teamId': '', 'Đội Thi Công': '-', 'Tầng': 'Chưa có dữ liệu', 'Hạng Mục': '-', 'ĐVT': '-',
    'Số Phòng/Khu Vực': 0, 'KL Phụ Trách': 0, 'KL Xong Khung': 0, 'KL Xong Tấm': 0, 'KL Nghiệm Thu': 0, 'KL Còn Lại': 0,
  }]);
  autoFitColumns(wsFloors);
  XLSX.utils.book_append_sheet(wb, wsFloors, '02-KL theo tầng');

  const roomRows: any[] = [];
  activeTeams.forEach((team) => {
    const stat = displayStatsMap[team.id];
    (stat?.teamRoomDetails || []).forEach((detail) => {
      roomRows.push({
        'STT': roomRows.length + 1,
        '__teamId': team.id,
        '__roomId': detail.roomId,
        '__floorId': detail.floorId,
        'Đội Thi Công': team.name,
        'Tầng': detail.floorName,
        'Phòng/Khu Vực': detail.roomName,
        'Hạng Mục Đội Phụ Trách': detail.workCategoryName,
        'ĐVT': detail.unit,
        'KL Phụ Trách': detail.assignedVolume,
        'KL Đã Thi Công': detail.constructedVolume,
        'Tiến độ thi công (%)': confirmedProgressPercent(detail.assignedVolume,detail.constructedVolume),
        'KL Xong Khung': detail.frameVolume,
        'KL Xong Tấm': detail.boardVolume,
        'KL Nghiệm Thu': detail.inspectedVolume,
        'Tiến Độ (%)': `${detail.progress}%`,
        'Trạng Thái Khung': detail.frameStatus,
        'Trạng Thái Tấm': detail.boardStatus,
        'Trạng Thái Nghiệm Thu': detail.inspectionStatus,
        'Hạn Hoàn Thành': detail.targetDate || '-',
        'Ghi Chú': detail.notes || '',
      });
    });
  });
  const wsRooms = XLSX.utils.json_to_sheet(roomRows.length > 0 ? roomRows : [{
    'STT': 1, '__teamId': '', '__roomId': '', '__floorId': '', 'Đội Thi Công': '-', 'Tầng': '-', 'Phòng/Khu Vực': '-',
    'Hạng Mục Đội Phụ Trách': '-', 'ĐVT': '-', 'KL Phụ Trách': 0, 'KL Xong Khung': 0, 'KL Xong Tấm': 0,
    'KL Nghiệm Thu': 0, 'Tiến Độ (%)': '0%', 'Trạng Thái Khung': '-', 'Trạng Thái Tấm': '-',
    'Trạng Thái Nghiệm Thu': '-', 'Hạn Hoàn Thành': '-', 'Ghi Chú': '',
  }]);
  autoFitColumns(wsRooms);
  XLSX.utils.book_append_sheet(wb, wsRooms, '03-Chi tiết phòng');

  const defectRows: any[] = [];
  activeTeams.forEach((team) => {
    const stat = displayStatsMap[team.id];
    const teamDefects = stat?.teamDefects || [];
    teamDefects.forEach((defect) => {
      defectRows.push({
        'STT': defectRows.length + 1,
        '__teamId': team.id,
        '__defectId': defect.id,
        'Đội Thi Công': team.name,
        'Ngày Tạo': defect.createdAt ? formatDateDDMMYYYY(defect.createdAt) : '',
        'Tầng': defect.floorName,
        'Mô Tả Defect': defect.description,
        'Mức Độ': defect.severity,
        'Trạng Thái': defect.status,
        'Ngày Khắc Phục': defect.completedAt || '-',
        'Ghi Chú': defect.assignedTo,
      });
    });
    defectRows.push({
      'STT': '',
      '__teamId': team.id,
      '__defectId': '',
      'Đội Thi Công': team.name,
      'Ngày Tạo': 'TỔNG ĐỘI',
      'Tầng': teamDefects.length,
      'Mô Tả Defect': `Đang mở: ${stat?.openDefectsCount || 0} | Đã khắc phục: ${stat?.resolvedDefectsCount || 0} | Đã nghiệm thu: ${stat?.closedDefectsCount || 0}`,
      'Mức Độ': '',
      'Trạng Thái': '',
      'Ngày Khắc Phục': '',
      'Ghi Chú': '',
    });
  });
  const wsDefects = XLSX.utils.json_to_sheet(defectRows.length > 0 ? defectRows : [{
    'STT': 1, '__teamId': '', '__defectId': '', 'Đội Thi Công': '-', 'Ngày Tạo': '-', 'Tầng': '-',
    'Mô Tả Defect': 'Không có Defect phát sinh', 'Mức Độ': '-', 'Trạng Thái': '-', 'Ngày Khắc Phục': '-', 'Ghi Chú': '',
  }]);
  autoFitColumns(wsDefects);
  XLSX.utils.book_append_sheet(wb, wsDefects, '04-Defect');

  const logRows: any[] = [];
  activeTeams.forEach((team) => {
    const stat = displayStatsMap[team.id];
    const teamLogs = [...(stat?.teamLogs || [])]
      .sort((a, b) => a.date.localeCompare(b.date));
    teamLogs.forEach((record) => {
      const shifts = getCrewShiftCounts(record);
      logRows.push({
        'STT': logRows.length + 1,
        '__teamId': team.id,
        '__recordId': record.id,
        'Đội Thi Công': team.name,
        'Ngày': record.date,
        'Tầng/Khu Vực': record.floorName || 'Công trình',
        'Quân Số (Người)': record.workerCount || ((record.workersInside || 0) + (record.workersOutside || 0)) || 0,
        'Ca Sáng (Người)': shifts.morning,
        'Ca Chiều (Người)': shifts.afternoon,
        'Ca Tối (Người)': shifts.evening,
        'Nhiệm Vụ / Công Việc': getCrewTaskDescription(record),
        'Ghi Chú': record.notes || '',
      });
    });
    logRows.push({
      'STT': '',
      '__teamId': team.id,
      '__recordId': '',
      'Đội Thi Công': team.name,
      'Ngày': 'TỔNG ĐỘI',
      'Tầng/Khu Vực': `Số ngày: ${stat?.daysWorked || 0}`,
      'Quân Số (Người)': `Tổng công: ${stat?.totalMandays || 0}`,
      'Ca Sáng (Người)': '',
      'Ca Chiều (Người)': '',
      'Ca Tối (Người)': '',
      'Nhiệm Vụ / Công Việc': `Trung bình: ${stat?.avgWorkers || 0} | Cao nhất: ${stat?.maxWorkers || 0} | Thấp nhất: ${stat?.minWorkers || 0}`,
      'Ghi Chú': '',
    });
  });
  const wsLogs = XLSX.utils.json_to_sheet(logRows.length > 0 ? logRows : [{
    'STT': 1, '__teamId': '', '__recordId': '', 'Đội Thi Công': '-', 'Ngày': '-', 'Tầng/Khu Vực': '-',
    'Quân Số (Người)': 0, 'Ca Sáng (Người)': 0, 'Ca Chiều (Người)': 0, 'Ca Tối (Người)': 0,
    'Nhiệm Vụ / Công Việc': 'Chưa có nhật ký', 'Ghi Chú': '',
  }]);
  autoFitColumns(wsLogs);
  XLSX.utils.book_append_sheet(wb, wsLogs, '05-Nhật ký quân số');

  const materialRows: any[] = [];
  activeTeams.forEach((team) => {
    const stat = displayStatsMap[team.id];
    const lines = computeTeamMaterialReconciliation({
      team,
      stats: teamStatsMap[team.id],
      rooms: params.roomProgressList,
      teams: params.teams,
      inventory: params.inventory || [],
      materialNorms: params.materialNorms || [],
      workVolumes: params.workVolumes || [],
      materialChildCatalog:params.materialChildCatalog,
    });
    if (lines.length === 0) {
      materialRows.push({
        'STT': materialRows.length + 1,
        '__teamId': team.id,
        '__materialId': '',
        'Đội Thi Công': team.name,
        'Tên Vật Tư': 'Chưa có dữ liệu vật tư/định mức để đối chiếu',
        'Nhóm Vật Tư': '',
        'ĐVT': '',
        'ĐM Theo KL Giao': 0,
        'ĐM Theo KL Đã Thi Công': 0,
        'Đã Xuất Cho Đội': 0,
        'Chênh Lệch Xuất - ĐM Thi Công': 0,
        'Tỷ Lệ Xuất / ĐM Thi Công (%)': '',
          'Cảnh Báo Định Mức': '',
      });
      return;
    }
    lines.forEach((line) => {
      materialRows.push({
        'STT': materialRows.length + 1,
        '__teamId': team.id,
        '__materialId': line.materialId || '',
        'Đội Thi Công': team.name,
        'Tên Vật Tư': line.materialName,
        'Nhóm Vật Tư': line.category,
        'ĐVT': line.unit,
        'ĐM Theo KL Giao': line.integrityWarning ? '' : line.expectedAssignedQty,
        'ĐM Theo KL Đã Thi Công': line.integrityWarning ? '' : line.expectedConstructedQty,
        'Đã Xuất Cho Đội': line.issuedQty,
        'Chênh Lệch Xuất - ĐM Thi Công': line.integrityWarning ? '' : line.varianceQty,
        'Tỷ Lệ Xuất / ĐM Thi Công (%)': line.integrityWarning ? '' : (line.issuedVsConstructedPercent ?? ''),
          'Cảnh Báo Định Mức': line.integrityWarning || '',
      });
    });
  });
  const wsMaterials = XLSX.utils.json_to_sheet(materialRows);
  autoFitColumns(wsMaterials);
  XLSX.utils.book_append_sheet(wb, wsMaterials, '06-Vật tư đối chiếu');
  appendTeamEquipmentExcelSheets(wb, activeTeams, params.equipmentInventory || params.inventory || [], true, params.equipmentMaster);
  appendTeamSubItemExcelSheet(wb, activeTeams.flatMap(team => teamStatsMap[team.id]?.teamSubItemDetails || []),params.roomProgressList,params.workVolumes||[],params.childReportContext);

  const safeName = projectNameStr.replace(/[^a-zA-Z0-9_ -]/g, '');
  return saveWorkbookFile(wb, `Thong_Ke_Doi_Thi_Cong_${safeName}_${Date.now()}.xlsx`);
}

export function exportWarehouseUpdateTemplate(
  materialNorms: MaterialNorm[],
  workVolumes: WorkVolume[],
  inventory?: InventoryItem[],
  projectName?: string,
  context?: {
    floorPlans?: FloorPlan[];
    roomProgressList?: RoomProgressItem[];
    teams?: TeamInfo[];
    structureConfig?: ProjectStructureConfig;
    equipmentMaster?: EquipmentCatalogRecord[];
  },
) {
  const wb = XLSX.utils.book_new();
  const exportStructure = normalizeStructureGroupConfig(context?.structureConfig);
  const names = createWarehouseDisplayNames(materialNorms, context?.equipmentMaster || []);

  // 1. Sheet "Nhập Kho"
  const inItems = (inventory || []).filter((item) => item.type === 'in');
  const inSource = inItems.map((item, idx) => ({
    'STT': idx + 1,
    'Mã Phiếu': item.id,
    '__itemKind': item.itemKind === 'equipment' ? 'equipment' : 'material',
    '__materialId': item.materialId || '',
    '__sourceType': item.sourceType || '',
    '__issuePurpose': item.issuePurpose || '',
    '__sourceStructureGroupId': item.sourceStructureGroupId || '',
    '__sourceRoomId': item.sourceRoomId || '',
    '__sourceFloorId': item.sourceFloorId || '',
    '__sourceTeamId': item.sourceTeamId || '',
    '__sourceWorkCategoryId': item.sourceWorkCategoryId || '',
    '__sourceNormId': item.sourceNormId || '',
    '__sourceIssueKey': item.sourceIssueKey || '',
    'Loại Hàng': item.itemKind === 'equipment' ? 'Thiết bị' : 'Vật tư',
    'Tên Vật Tư / Thiết Bị': item.materialName,
    'Đơn Vị Tính': item.unit,
    'Số Lượng': item.quantity,
    'Vị Trí Kho': item.location || 'Kho chính',
    'Người Thực Hiện': item.handler || '-',
    'Ngày Thực Hiện': item.date ? formatDateDDMMYYYY(item.date) : '',
    'Ghi Chú': item.notes || '',
    'Tên hiện tại (chỉ xem)': names.forItem(item),
  }));
  const inHeaders = [
    'STT', 'Mã Phiếu', '__itemKind', '__materialId', '__sourceType', '__issuePurpose',
    '__sourceStructureGroupId', '__sourceRoomId', '__sourceFloorId', '__sourceTeamId',
    '__sourceWorkCategoryId', '__sourceNormId', '__sourceIssueKey',
    'Loại Hàng', 'Tên Vật Tư / Thiết Bị', 'Đơn Vị Tính', 'Số Lượng',
    'Vị Trí Kho', 'Người Thực Hiện', 'Ngày Thực Hiện', 'Ghi Chú', 'Tên hiện tại (chỉ xem)',
  ];
  const wsIn = inSource.length > 0
    ? XLSX.utils.json_to_sheet(inSource, { header: inHeaders })
    : XLSX.utils.aoa_to_sheet([inHeaders]);
  applyInventoryInputFormulas(wsIn, inItems);
  autoFitColumns(wsIn);
  wsIn['!cols'] = (wsIn['!cols'] || []).map((col, index) =>
    index >= 2 && index <= 12 ? { ...col, hidden: true } : col
  );
  wsIn['!autofilter'] = { ref: `A1:V${Math.max(2, inSource.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, wsIn, 'Nhập Kho');

  // 2. Sheet "Xuất Kho"
  const outItems = (inventory || []).filter((item) => item.type === 'out');
  const outSource = outItems.map((item, idx) => {
    const floor = item.sourceFloorId ? context?.floorPlans?.find((fp) => fp.id === item.sourceFloorId) : undefined;
    const room = item.sourceRoomId ? context?.roomProgressList?.find((entry) => entry.id === item.sourceRoomId) : undefined;
    const team = item.sourceTeamId ? context?.teams?.find((entry) => entry.id === item.sourceTeamId) : undefined;
    const work = item.sourceWorkCategoryId
      ? workVolumes.find((entry) => (entry.workCategoryId || entry.id) === item.sourceWorkCategoryId || entry.id === item.sourceWorkCategoryId)
      : undefined;
    const groupId = item.sourceStructureGroupId || (floor ? resolveFloorStructureGroupId(floor, exportStructure) : '');
    return {
      'STT': idx + 1,
      'Mã Phiếu': item.id,
      '__itemKind': item.itemKind === 'equipment' ? 'equipment' : 'material',
      '__materialId': item.materialId || '',
      '__sourceType': item.sourceType || '',
      '__issuePurpose': item.issuePurpose || '',
      '__sourceStructureGroupId': item.sourceStructureGroupId || '',
      '__sourceRoomId': item.sourceRoomId || '',
      '__sourceFloorId': item.sourceFloorId || '',
      '__sourceTeamId': item.sourceTeamId || '',
      '__sourceWorkCategoryId': item.sourceWorkCategoryId || '',
      '__sourceNormId': item.sourceNormId || '',
      '__sourceIssueKey': item.sourceIssueKey || '',
      'Mục đích xuất': inventoryIssuePurposeLabel(item),
      [exportStructure.label || 'Khu / Khối']: item.issuePurpose === 'project-work' && groupId
        ? getStructureGroupName(groupId, exportStructure)
        : '',
      'Tầng': floor?.floorName || '',
      'Căn / Phòng': room?.roomName || '',
      'Đội thi công': team?.name || '',
      'Hạng mục thi công': work?.title || '',
      'Loại Hàng': item.itemKind === 'equipment' ? 'Thiết bị' : 'Vật tư',
      'Tên Vật Tư / Thiết Bị': item.materialName,
      'Đơn Vị Tính': item.unit,
      'Số Lượng': item.quantity,
      'Vị Trí Kho / Hạng Mục': item.location || 'Công trình',
      'Người Thực Hiện': item.handler || '-',
      'Ngày Thực Hiện': item.date ? formatDateDDMMYYYY(item.date) : '',
      'Ghi Chú': item.notes || '',
      'Tên hiện tại (chỉ xem)': names.forItem(item),
    };
  });
  const outHeaders = [
    'STT', 'Mã Phiếu', '__itemKind', '__materialId', '__sourceType', '__issuePurpose',
    '__sourceStructureGroupId', '__sourceRoomId', '__sourceFloorId', '__sourceTeamId',
    '__sourceWorkCategoryId', '__sourceNormId', '__sourceIssueKey',
    'Mục đích xuất', exportStructure.label || 'Khu / Khối', 'Tầng', 'Căn / Phòng',
    'Đội thi công', 'Hạng mục thi công', 'Loại Hàng', 'Tên Vật Tư / Thiết Bị',
    'Đơn Vị Tính', 'Số Lượng', 'Vị Trí Kho / Hạng Mục', 'Người Thực Hiện',
    'Ngày Thực Hiện', 'Ghi Chú', 'Tên hiện tại (chỉ xem)',
  ];
  const wsOut = outSource.length > 0
    ? XLSX.utils.json_to_sheet(outSource, { header: outHeaders })
    : XLSX.utils.aoa_to_sheet([outHeaders]);
  applyInventoryInputFormulas(wsOut, outItems);
  autoFitColumns(wsOut);
  wsOut['!cols'] = (wsOut['!cols'] || []).map((col, index) =>
    index >= 2 && index <= 12 ? { ...col, hidden: true } : col
  );
  wsOut['!autofilter'] = { ref: `A1:AB${Math.max(2, outSource.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, wsOut, 'Xuất Kho');

  // 3. Sheet "Định Mức Vật Tư"
  const templateNormData = (materialNorms || []).map((n, idx) => {
    const workCatStr = n.workCategory || (n.workCategories && n.workCategories.length > 0 ? n.workCategories.join(', ') : '');
    return {
      'STT': idx + 1,
      '__normId': n.id,
      '__materialId': resolveNormMaterialId(n) || '',
      '__workCategoryId': n.workCategoryId || '',
      '__workCategoryIds': JSON.stringify(n.workCategoryIds || []),
      '__workCategoryNormsById': JSON.stringify(n.workCategoryNormsById || {}),
    '__workCategoryChildCatalogIdsById': JSON.stringify(n.workCategoryChildCatalogIdsById || {}),
      '__inputExpressions': JSON.stringify(n.inputExpressions || {}),
      'Chủng Loại': n.category || 'Vật tư thạch cao',
      'Tên Hạng Mục Thi Công': workCatStr || '',
      'Tên Vật Tư': n.materialName,
      'Đơn Vị Tính': n.unit || 'Tấm',
      'KL/đơn vị (kg)': n.kgPerUnit ?? '',
      'Số Lượng Định Mức': n.quotaQuantity || 0,
      'Định Mức Hao Phí / m2': n.unitNormPerM2 ?? '',
      'ĐVT Khối Lượng Nguồn': n.normBasisUnit || 'm²',
      'Ghi Chú': n.notes || ''
    };
  });

  const normHeaders = [
    'STT', '__normId', '__materialId', '__workCategoryId', '__workCategoryIds',
    '__workCategoryNormsById', '__workCategoryChildCatalogIdsById', '__inputExpressions', 'Chủng Loại', 'Tên Hạng Mục Thi Công', 'Tên Vật Tư',
    'Đơn Vị Tính', 'KL/đơn vị (kg)', 'Số Lượng Định Mức', 'Định Mức Hao Phí / m2',
    'ĐVT Khối Lượng Nguồn', 'Ghi Chú',
  ];
  const wsNorms = templateNormData.length > 0
    ? XLSX.utils.json_to_sheet(templateNormData, { header: normHeaders })
    : XLSX.utils.aoa_to_sheet([normHeaders]);
  applyMaterialNormInputFormulas(wsNorms, materialNorms || []);
  autoFitColumns(wsNorms);
  wsNorms['!cols'] = (wsNorms['!cols'] || []).map((col, index) =>
    index >= 1 && index <= 5 ? { ...col, hidden: true } : col
  );
  wsNorms['!autofilter'] = { ref: `A1:P${Math.max(2, templateNormData.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, wsNorms, 'Định Mức Vật Tư');

  // 3b. Equipment master metadata; do not conflate with warehouse voucher quantity.
  const equipmentHeaders = [
    '__catalogId','__catalogRevision','Tên định danh thiết bị','Tên thiết bị','Đơn Vị Tính',
    'Nhóm thiết bị','KL/đơn vị (kg)','Hãng','Model','Thông số kỹ thuật','Ghi Chú',
  ];
  const equipmentRows = (context?.equipmentMaster || []).filter(item => item.deletedAt == null).map(item => ({
    '__catalogId':item.id,'__catalogRevision':item.revision,
    'Tên định danh thiết bị':item.name,'Tên thiết bị':item.displayName || item.name,
    'Đơn Vị Tính':item.unit,'Nhóm thiết bị':item.category,
    'KL/đơn vị (kg)':item.kgPerUnit ?? '',
    'Hãng':item.brand || '', 'Model':item.model || '',
    'Thông số kỹ thuật':item.specifications || '', 'Ghi Chú':item.notes || '',
  }));
  const wsEquipment = equipmentRows.length
    ? XLSX.utils.json_to_sheet(equipmentRows,{header:equipmentHeaders})
    : XLSX.utils.aoa_to_sheet([equipmentHeaders]);
  autoFitColumns(wsEquipment);
  wsEquipment['!cols']=(wsEquipment['!cols']||[]).map((col,i)=>i<2?{...col,hidden:true}:col);
  XLSX.utils.book_append_sheet(wb,wsEquipment,'Danh Mục Thiết Bị');

  // 4. Sheet "Hạng Mục Thi Công (Chỉ xem)" — reference-only here; edit it in WorkVolume.
  const workVolumeData = (workVolumes || []).map((item, idx) => ({
    'STT': idx + 1,
    '__recordId': item.id,
    '__workCategoryId': item.workCategoryId || item.id,
    '__floorId': item.floorId || item.floorIds?.[0] || '',
    '__floorIds': item.floorIds ? item.floorIds.join(',') : '',
    'Tên Hạng Mục Công Việc': item.title,
    'Tầng / Khu Vực': item.floor,
    'Nhóm Hạng Mục': item.category,
    'Đơn Vị Tính': item.unit,
    'Khối lượng kế hoạch': item.planned,
    'Khối lượng thực hiện (chỉ xem - không nhập lại)': item.actual,
    'Đơn Giá (VNĐ)': item.unitPrice || 0,
    'Ngày Hạn Định': item.dueDate ? formatDateDDMMYYYY(item.dueDate) : '',
  }));
  const referenceWorkHeaders = [
    'STT', '__recordId', '__workCategoryId', '__floorId', '__floorIds',
    'Tên Hạng Mục Công Việc', 'Tầng / Khu Vực', 'Nhóm Hạng Mục', 'Đơn Vị Tính',
    'Khối lượng kế hoạch', 'Khối lượng thực hiện (chỉ xem - không nhập lại)', 'Đơn Giá (VNĐ)', 'Ngày Hạn Định',
  ];
  const wsWorkVolumes = workVolumeData.length > 0
    ? XLSX.utils.json_to_sheet(workVolumeData, { header: referenceWorkHeaders })
    : XLSX.utils.aoa_to_sheet([referenceWorkHeaders]);
  applyWorkVolumeInputFormulas(wsWorkVolumes, workVolumes || [], true);
  enableWorkbookRecalculation(wb);
  autoFitColumns(wsWorkVolumes);
  wsWorkVolumes['!cols'] = (wsWorkVolumes['!cols'] || []).map((col, index) =>
    [1, 2, 3, 4].includes(index) ? { ...col, hidden: true } : col
  );
  XLSX.utils.book_append_sheet(wb, wsWorkVolumes, 'Hạng Mục Thi Công (Chỉ xem)');

  // 5. Sheet "Tồn Kho Hiện Tại" (Calculated using unified calculateStockSummary)
  const stockSummaries = calculateStockSummary(inventory || [], materialNorms || []);
  const stockMasses = new Map<string, number | null>();
  (materialNorms || []).filter(norm => norm.deletedAt == null).forEach(norm => {
    const key = `${normalizeLinkText(norm.materialName)}|${normalizeLinkText(normalizeUnit(norm.unit) || norm.unit)}`;
    const matching = (materialNorms || []).filter(candidate => candidate.deletedAt == null
      && `${normalizeLinkText(candidate.materialName)}|${normalizeLinkText(normalizeUnit(candidate.unit) || candidate.unit)}` === key);
    stockMasses.set(key, consistentCatalogMass(matching.map(item => item.kgPerUnit)));
  });
  const massFor = (s: (typeof stockSummaries)[number]): number | null => {
    if(s.itemKind === 'equipment') {
      const record=context?.equipmentMaster?.find(item=>item.deletedAt == null
        && normalizeLinkText(item.name) === normalizeLinkText(s.materialName)
        && (normalizeUnit(item.unit)||item.unit) === (normalizeUnit(s.unit)||s.unit));
      return record?.kgPerUnit ?? null;
    }
    return stockMasses.get(`${normalizeLinkText(s.materialName)}|${normalizeLinkText(normalizeUnit(s.unit)||s.unit)}`) ?? null;
  };
  const stockData = stockSummaries.map((s, idx) => ({
    'STT': idx + 1,
    '__itemKind': s.itemKind,
    '__materialId': s.materialId || '',
    'Loại Hàng': s.itemKind === 'equipment' ? 'Thiết bị' : 'Vật tư',
    'Chủng Loại': s.category,
    'Tên Vật Tư / Thiết Bị': names.forItem(s),
    'Đơn Vị Tính': s.unit,
    'KL/đơn vị (kg)': massFor(s) ?? '',
    'KL tồn (kg)': massFor(s) != null ? s.currentStock * massFor(s)! : '',
    'Tổng Nhập Kho': s.totalIn,
    'Tổng Xuất Kho': s.totalOut,
    'Tồn Kho Thực Tế': s.currentStock,
    'Định Mức Tổng Kế Hoạch': s.normQuantity,
    'Còn Cần Theo Kế Hoạch': s.remainingNeed,
    'Trạng Thái Tồn Kho': s.status
  }));

  const stockHeaders = [
    'STT', '__itemKind', '__materialId', 'Loại Hàng', 'Chủng Loại',
    'Tên Vật Tư / Thiết Bị', 'Đơn Vị Tính', 'KL/đơn vị (kg)', 'KL tồn (kg)', 'Tổng Nhập Kho', 'Tổng Xuất Kho',
    'Tồn Kho Thực Tế', 'Định Mức Tổng Kế Hoạch', 'Còn Cần Theo Kế Hoạch', 'Trạng Thái Tồn Kho',
  ];
  const wsStock = stockData.length > 0
    ? XLSX.utils.json_to_sheet(stockData, { header: stockHeaders })
    : XLSX.utils.aoa_to_sheet([stockHeaders]);
  applyWarehouseStockFormulas(wsStock, stockData);
  enableWorkbookRecalculation(wb);
  autoFitColumns(wsStock);
  wsStock['!cols'] = (wsStock['!cols'] || []).map((col, index) =>
    [1, 2].includes(index) ? { ...col, hidden: true } : col
  );
  XLSX.utils.book_append_sheet(wb, wsStock, 'Tồn Kho Hiện Tại');

  const safeName = (projectName || 'Cong_Trinh').replace(/[^a-zA-Z0-9_ -]/g, '');
  return saveWorkbookFile(wb, `Quan_Ly_Kho_Vat_Tu_${safeName}.xlsx`);
}
