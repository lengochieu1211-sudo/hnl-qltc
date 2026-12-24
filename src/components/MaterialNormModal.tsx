import {materialCategoryMatches,materialCategoryValue,materialCategoryLabel,normalizeMaterialCategoryValue} from '../utils/materialCategoryOption';
import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import { collectMaterialNormUpserts } from '../utils/materialNormImportDelta';
import { ExpressionDisplayInput } from './ExpressionDisplayInput';
import React, { useState, useEffect } from 'react';
import { ViewportModalPortal } from './ViewportModalPortal';
import { ContextBackButton } from './ContextBackButton';
import { 
  X, 
  Plus, 
  Edit3, 
  Trash2, 
  Package, 
  Layers, 
  Sliders, 
  AlertCircle, 
  CheckCircle2, 
  Save, 
  Search,
  BookOpen,
  Download,
  Upload,
  FileSpreadsheet,
  Sparkles,
  ArrowUpDown,
  Calculator,
  ChevronDown
} from 'lucide-react';
import { MaterialNorm, InventoryItem, WorkVolume } from '../types';
import { confirmAsync } from '../utils/confirmAsync';
import { formatExcelDate } from '../utils/dateFormatter';
import { formatDecimal, formatAdaptiveDecimal, evaluateMathExpression, hasMathExpression, useFormatSettings, parseExcelNumber } from '../utils/numberUtils';
import { getResolvedNormWorkCategories } from '../utils/projectReconciliation';
import { normalizeUnit, unitKey, areSameUnit } from '../utils/unitUtils';
import { createEntityId } from '../utils/idUtils';
import { calculateStockSummary, getMaterialIdentityKey, resolveNormMaterialId } from '../utils/inventoryUtils';
import { assertSafeExcelImportFile, parseExcelChildAllocation, validateExcelChildAllocation, parseExcelNumberRecord, parseExcelStringArray, parseExcelStringRecord, readExcelFormulaByHeaders, sameStringSet } from '../utils/excelImportUtils';
import { UserRole, canManageMaterialNorms, canImportData } from '../utils/securityUtils';

import { QuickSortBar } from './QuickSortBar';
import { compareMaterialGroupPriority, catalogOrderRank, reorderVisibleCatalogItems } from '../utils/catalogDisplayOrder';
import { COMMON_CATEGORIES } from '../utils/warehouseMaterialCategory';
import { evaluateWarehouseOrderInput, formatWarehouseOrderEditableNumber } from '../utils/warehouseCatalogOrder';
import { assertConsistentMaterialCatalogMass, readCatalogMassFromExcel } from '../utils/catalogMassRoundTrip';
export { COMMON_CATEGORIES } from '../utils/warehouseMaterialCategory';
import { MoveOrderControls } from './MoveOrderControls';
import { EquipmentCatalogPanel } from './EquipmentCatalogPanel';
import { CatalogTemplatePickerModal } from './CatalogTemplatePickerModal';
import { AddSourceMenu } from './AddSourceMenu';
import { getProjectChildDisplayUid, observeProjectChildDisplay, readProjectChildCatalogList } from '../lib/projectChildCatalogStore';
import type { ProjectChildCatalogItem } from '../utils/projectChildCatalog';
import { materialChildSelection, toggleMaterialChildSelection, pruneMaterialChildSelection, type MaterialChildSelectionMap } from '../utils/materialChildSelection';

interface MaterialNormModalProps {
  isOpen: boolean;
  initialTab?: 'material' | 'equipment';
  initialTarget?: { name: string; unit: string };
  onBackToWarehouseCatalog?: () => void;
  userRole: UserRole;
  roleResolved: boolean;
  currentProjectId?: string;
  onClose: () => void;
  materialNorms: MaterialNorm[];
  onAddNorm: (norm: Omit<MaterialNorm, 'id'>) => void;
  onUpdateNorm: (id: string, updated: Omit<MaterialNorm, 'id'>) => void;
  onRenameWarehouseUnit?: (input: { kind: 'material' | 'equipment'; materialId?: string; materialName: string; fromUnit: string; toUnit: string }) => Promise<{ norms: number; vouchers: number }>;
  onDeleteNorm: (id: string) => Promise<boolean>;
  onDeleteMultipleNorms?: (ids: string[]) => Promise<boolean>;
  onReorderNorms?: (orderedActiveIds: string[]) => void;
  onImportNorms?: (norms: MaterialNorm[]) => void;
  inventory: InventoryItem[];
  workVolumes?: WorkVolume[];
  onImportWorkVolumes?: (volumes: WorkVolume[]) => void;
  onImportInventory?: (inventory: InventoryItem[]) => void | Promise<void>;
}

export const COMMON_UNITS = ['Tấm', 'Thanh', 'Hộp (1000 con)', 'Bộ', 'Bao (25kg)', 'Cuộn (50m)', 'm²', 'm', 'kg', 'Thùng'];

export const WORK_CATEGORIES_LIST = [
  'Trần Thạch Cao Khung Chìm Tấm Tiêu Chuẩn',
  'Trần Thạch Cao Khung Chìm Tấm Chống Ẩm',
  'Trần Thạch Cao Khung Nổi Tấm Tiêu Chuẩn',
  'Trần Thạch Cao Khung Nổi Tấm Chống Ẩm',
  'Vách Thạch Cao Hai Mặt Tấm Tiêu Chuẩn',
  'Vách Thạch Cao Hai Mặt Tấm Chống Ẩm',
  'Vách Thạch Cao Một Mặt',
  'Sơn Bả Hoàn Thiện Trần / Vách',
  'Áp dụng chung / Khác',
];

export const MaterialNormModal: React.FC<MaterialNormModalProps> = ({
  isOpen,
  initialTab = 'material',
  initialTarget,
  onBackToWarehouseCatalog,
  userRole,
  roleResolved,
  currentProjectId,
  onClose,
  materialNorms,
  onAddNorm,
  onUpdateNorm,
  onRenameWarehouseUnit,
  onDeleteNorm,
  onDeleteMultipleNorms,
  onReorderNorms,
  onImportNorms,
  inventory,
  workVolumes,
  onImportWorkVolumes,
  onImportInventory,
}) => {
  const hasManageAccess = roleResolved && canManageMaterialNorms(userRole);
  const [catalogTab, setCatalogTab] = useState<'material' | 'equipment'>(initialTab);
  const [materialDraftDirty, setMaterialDraftDirty] = useState(false);
  const [equipmentDraftDirty, setEquipmentDraftDirty] = useState(false);
  const [equipmentBusy, setEquipmentBusy] = useState(false);
  const returnToWarehouseCatalog = async () => {
    if (!onBackToWarehouseCatalog || equipmentBusy) return;
    const dirty = catalogTab === 'equipment' ? equipmentDraftDirty
      : mode !== 'list' && materialDraftDirty;
    if (dirty && !(await confirmAsync(
      'Bạn có thay đổi chưa lưu. Quay lại Danh mục kho sẽ hủy phần chỉnh sửa chưa lưu. Tiếp tục?',
      {title:'Xác nhận quay lại Danh mục kho',confirmLabel:'Quay lại',cancelLabel:'Tiếp tục chỉnh sửa'}
    ))) return;
    onBackToWarehouseCatalog();
  };
  const closeMaterialModal = async () => {
    if (equipmentBusy) return;
    const dirty = catalogTab === 'equipment' ? equipmentDraftDirty : mode !== 'list' && materialDraftDirty;
    if (dirty && !(await confirmAsync(
      'Có thay đổi vật tư/thiết bị chưa lưu. Đóng sẽ bỏ phần chỉnh sửa này. Tiếp tục?',
      { title: 'Xác nhận đóng', confirmLabel: 'Bỏ thay đổi', cancelLabel: 'Tiếp tục chỉnh sửa' }
    ))) return;
    onClose();
  };
  const hasImportAccess = roleResolved && canImportData(userRole);
  const activeMaterialNorms = React.useMemo(() => materialNorms.filter((norm) => norm.deletedAt == null && (norm as { deleted?: boolean }).deleted !== true), [materialNorms]);
  const activeWorkVolumes = React.useMemo(() => (workVolumes || []).filter((volume) => volume.deletedAt === undefined || volume.deletedAt === null), [workVolumes]);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [normSortBy, setNormSortBy] = useState<'none' | 'materialName' | 'category' | 'unit' | 'quotaQuantity' | 'stock'>('none');
  const [normSortOrder, setNormSortOrder] = useState<'asc' | 'desc'>('asc');
  useFormatSettings();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedNormIds, setSelectedNormIds] = useState<string[]>([]);
  const [draggedNormId, setDraggedNormId] = useState<string | null>(null);
  const [expandedNormTagIds, setExpandedNormTagIds] = useState<Set<string>>(() => new Set());
  const [showNormTemplatePicker, setShowNormTemplatePicker] = useState(false);
  
  const workCategoriesList = React.useMemo(() => {
    const list = new Set<string>();
    if (activeWorkVolumes.length > 0) {
      activeWorkVolumes.forEach((v) => {
        if (v.title && v.title.trim()) {
          list.add(materialCategoryValue(v));
        }
      });
    }
    // Keep the legacy starter list only when there is genuinely no catalog at all.
    // If records exist but are all deleted, do not resurrect deleted category names in the selector.
    if (list.size === 0 && (!workVolumes || workVolumes.length === 0)) {
      WORK_CATEGORIES_LIST.forEach(cat => list.add(cat));
    }
    return Array.from(list);
  }, [activeWorkVolumes, workVolumes]);
  
  // Drag and Drop State
  const [isDragging, setIsDragging] = useState(false);
  
  // Modal mode: 'list' | 'add' | 'edit'
  const [mode, setMode] = useState<'list' | 'add' | 'edit'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const directCatalogTargetHandled = React.useRef(false);
  const [directCatalogMatchCount, setDirectCatalogMatchCount] = useState(0);
  const [deletingNormTarget, setDeletingNormTarget] = useState<MaterialNorm | null>(null);
  const [normDeleteBusy, setNormDeleteBusy] = useState(false);

  useEffect(() => {
    if (!hasManageAccess) {
      setMode('list');
      setEditingId(null);
      setDeletingNormTarget(null);
      setSelectedNormIds([]);
    }
  }, [hasManageAccess]);

  // Form states
  const [category, setCategory] = useState<string>(COMMON_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState<string>('');
  const [materialName, setMaterialName] = useState<string>('');
  const [kgPerUnitText, setKgPerUnitText] = useState('');

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!hasImportAccess) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file) return;
    processExcelFile(file);
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = async () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!hasImportAccess) { setIsDragging(false); return; }
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processExcelFile(file);
    }
  };

  const processExcelFile = async (file: File) => {
    if (!hasImportAccess) { alert('Chỉ ADMIN được nhập dữ liệu hàng loạt từ Excel.'); return; }
    try { assertSafeExcelImportFile(file); } catch (error) {
      alert(`❌ ${error instanceof Error ? error.message : 'Tệp Excel không hợp lệ.'}`);
      return;
    }
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        
        let inCount = 0;
        let outCount = 0;
        let normsUpdatedCount = 0;
        let normsAddedCount = 0;

        let newInventory = [...inventory];
        const importedInventoryRows: InventoryItem[] = [];
        let newNorms = [...materialNorms];

        // 1. Sheet "Nhập Kho"
        const inSheetName = workbook.SheetNames.find(
          name => {
            const n = name.toLowerCase();
            return (n.includes('nhap') || n.includes('nhập')) && !n.includes('xuat') && !n.includes('xuất');
          }
        );

        if (inSheetName) {
          const sheet = workbook.Sheets[inSheetName];
          const jsonData = XLSX.utils.sheet_to_json<any>(sheet);
          
          jsonData.forEach((row, rIdx) => {
            const materialNameRaw = row['Tên Vật Tư'] || row['Tên Vật Tư Thạch Cao'] || row['materialName'] || row['Vật tư'] || row['Vat tu'];
            if (!materialNameRaw) return;

            const materialNameStr = String(materialNameRaw).trim();
            const quantityNum = parseExcelNumber(row['Số Lượng'] || row['quantity'] || 0);
            if (isNaN(quantityNum) || quantityNum <= 0) return;

            const unitStr = String(row['Đơn Vị Tính'] || row['unit'] || 'Tấm').trim();
            const locationStr = String(row['Vị Trí Kho'] || row['Vị Trí Lưu Kho / Hạng Mục'] || row['location'] || 'Kho chính').trim();
            const handlerStr = String(row['Người Thực Hiện'] || row['handler'] || 'Thủ kho').trim();
            const rawDate = row['Ngày Thực Hiện'] || row['Ngày Lập Phiếu'] || row['date'];
            const dateStr = formatExcelDate(rawDate);
            const notesStr = String(row['Ghi Chú'] || row['notes'] || '').trim();
            const rawId = row['Mã Phiếu'] || row['id'] || row['ID'];
            const rawMaterialId = row['__materialId'] || row['Mã Vật Tư'] || row['materialId'] || row['Mã định mức'];
            const rawSourceType = row['__sourceType'] || row['sourceType'];
            const rawSourceRoomId = row['__sourceRoomId'] || row['sourceRoomId'];
            const rawSourceFloorId = row['__sourceFloorId'] || row['sourceFloorId'];
            const rawSourceTeamId = row['__sourceTeamId'] || row['sourceTeamId'];
            const rawSourceWorkCategoryId = row['__sourceWorkCategoryId'] || row['sourceWorkCategoryId'];
            const rawSourceNormId = row['__sourceNormId'] || row['sourceNormId'];
            const rawSourceIssueKey = row['__sourceIssueKey'] || row['sourceIssueKey'];

            const existingIdx = rawId ? newInventory.findIndex(i => i.id === String(rawId).trim()) : -1;
            
            const invItem: InventoryItem = {
              id: existingIdx >= 0 ? newInventory[existingIdx].id : (rawId ? String(rawId).trim() : createEntityId('INV-IN')),
              type: 'in',
              materialId: rawMaterialId ? String(rawMaterialId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].materialId : undefined),
              materialName: materialNameStr,
              unit: unitStr,
              quantity: quantityNum,
              location: locationStr,
              handler: handlerStr,
              date: dateStr,
              notes: notesStr,
              sourceType: rawSourceType ? String(rawSourceType).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceType : undefined),
              sourceRoomId: rawSourceRoomId ? String(rawSourceRoomId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceRoomId : undefined),
              sourceFloorId: rawSourceFloorId ? String(rawSourceFloorId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceFloorId : undefined),
              sourceTeamId: rawSourceTeamId ? String(rawSourceTeamId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceTeamId : undefined),
              sourceWorkCategoryId: rawSourceWorkCategoryId ? String(rawSourceWorkCategoryId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceWorkCategoryId : undefined),
              sourceNormId: rawSourceNormId ? String(rawSourceNormId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceNormId : undefined),
              sourceIssueKey: rawSourceIssueKey ? String(rawSourceIssueKey).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceIssueKey : undefined)
            };

            if (existingIdx >= 0) {
              newInventory[existingIdx] = invItem;
            } else {
              newInventory.unshift(invItem);
            }
            importedInventoryRows.push(invItem);
            inCount++;
          });
        }

        // 2. Sheet "Xuất Kho"
        const outSheetName = workbook.SheetNames.find(
          name => {
            const n = name.toLowerCase();
            return n.includes('xuat') || n.includes('xuất');
          }
        );

        if (outSheetName) {
          const sheet = workbook.Sheets[outSheetName];
          const jsonData = XLSX.utils.sheet_to_json<any>(sheet);
          
          jsonData.forEach((row, rIdx) => {
            const materialNameRaw = row['Tên Vật Tư'] || row['Tên Vật Tư Thạch Cao'] || row['materialName'] || row['Vật tư'] || row['Vat tu'];
            if (!materialNameRaw) return;

            const materialNameStr = String(materialNameRaw).trim();
            const quantityNum = parseExcelNumber(row['Số Lượng'] || row['quantity'] || 0);
            if (isNaN(quantityNum) || quantityNum <= 0) return;

            const unitStr = String(row['Đơn Vị Tính'] || row['unit'] || 'Tấm').trim();
            const locationStr = String(row['Vị Trí Kho'] || row['Vị Trí Kho / Hạng Mục'] || row['Vị Trí Lưu Kho / Hạng Mục'] || row['location'] || 'Công trình').trim();
            const handlerStr = String(row['Người Thực Hiện'] || row['handler'] || 'Thủ kho').trim();
            const rawDate = row['Ngày Thực Hiện'] || row['Ngày Lập Phiếu'] || row['date'];
            const dateStr = formatExcelDate(rawDate);
            const notesStr = String(row['Ghi Chú'] || row['notes'] || '').trim();
            const rawId = row['Mã Phiếu'] || row['id'] || row['ID'];
            const rawMaterialId = row['__materialId'] || row['Mã Vật Tư'] || row['materialId'] || row['Mã định mức'];
            const rawSourceType = row['__sourceType'] || row['sourceType'];
            const rawIssuePurpose = row['__issuePurpose'] || row['Mục đích xuất'] || row['issuePurpose'];
            const rawSourceRoomId = row['__sourceRoomId'] || row['sourceRoomId'];
            const rawSourceFloorId = row['__sourceFloorId'] || row['sourceFloorId'];
            const rawSourceTeamId = row['__sourceTeamId'] || row['sourceTeamId'];
            const rawSourceWorkCategoryId = row['__sourceWorkCategoryId'] || row['sourceWorkCategoryId'];
            const rawSourceNormId = row['__sourceNormId'] || row['sourceNormId'];
            const rawSourceIssueKey = row['__sourceIssueKey'] || row['sourceIssueKey'];

            const existingIdx = rawId ? newInventory.findIndex(i => i.id === String(rawId).trim()) : -1;
            const savedTransfer=existingIdx>=0?newInventory[existingIdx]:undefined;
            if(String(rawSourceType||savedTransfer?.sourceType||'').startsWith('project-transfer-')||savedTransfer?.warehouseTransferId){
              if(savedTransfer&&savedTransfer.materialName===materialNameStr&&areSameUnit(savedTransfer.unit,unitStr)&&savedTransfer.quantity===quantityNum&&savedTransfer.date===dateStr&&savedTransfer.handler===handlerStr&&savedTransfer.location===locationStr&&(savedTransfer.notes||'')===notesStr)return;
              throw Error('Phiếu điều chuyển phải xử lý bằng luồng điều chuyển kho, không nhập sửa qua Excel.');
            }

            
            const invItem: InventoryItem = {
              id: existingIdx >= 0 ? newInventory[existingIdx].id : (rawId ? String(rawId).trim() : createEntityId('INV-OUT')),
              ...(existingIdx>=0?newInventory[existingIdx]:{}),
              type: 'out',
              issuePurpose: rawIssuePurpose?(['external-project','project-transfer'].includes(String(rawIssuePurpose).trim())||String(rawIssuePurpose).toLocaleLowerCase('vi-VN').includes('ngoài dự án')?'external-project':String(rawIssuePurpose).trim()==='other'||String(rawIssuePurpose).toLocaleLowerCase('vi-VN').includes('khác')?'other':'project-work'):(existingIdx>=0?newInventory[existingIdx].issuePurpose:undefined),
              materialId: rawMaterialId ? String(rawMaterialId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].materialId : undefined),
              materialName: materialNameStr,
              unit: unitStr,
              quantity: quantityNum,
              location: locationStr,
              handler: handlerStr,
              date: dateStr,
              notes: notesStr,
              sourceType: rawSourceType ? String(rawSourceType).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceType : undefined),
              sourceRoomId: rawSourceRoomId ? String(rawSourceRoomId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceRoomId : undefined),
              sourceFloorId: rawSourceFloorId ? String(rawSourceFloorId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceFloorId : undefined),
              sourceTeamId: rawSourceTeamId ? String(rawSourceTeamId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceTeamId : undefined),
              sourceWorkCategoryId: rawSourceWorkCategoryId ? String(rawSourceWorkCategoryId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceWorkCategoryId : undefined),
              sourceNormId: rawSourceNormId ? String(rawSourceNormId).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceNormId : undefined),
              sourceIssueKey: rawSourceIssueKey ? String(rawSourceIssueKey).trim() : (existingIdx >= 0 ? newInventory[existingIdx].sourceIssueKey : undefined)
            };

            if (existingIdx >= 0) {
              newInventory[existingIdx] = invItem;
            } else {
              newInventory.unshift(invItem);
            }
            importedInventoryRows.push(invItem);
            outCount++;
          });
        }

        // 3. Sheet "Định Mức Vật Tư"
        const normSheetName = workbook.SheetNames.find(
          name => {
            const n = name.toLowerCase();
            return n.includes('dinh muc') || n.includes('định mức') || (n.includes('vat tu') && !n.includes('nhap') && !n.includes('xuat'));
          }
        );

        if (normSheetName) {
          const sheet = workbook.Sheets[normSheetName];
          const jsonData = XLSX.utils.sheet_to_json<any>(sheet);
          
          const importedChildMaps=jsonData.map(row=>parseExcelChildAllocation(row['__workCategoryChildCatalogIdsById'] ?? row['workCategoryChildCatalogIdsById']));
          const requiresChildCatalog=importedChildMaps.some(map=>map&&Object.values(map).some(ids=>ids.length>0));
          const childUid=requiresChildCatalog?getProjectChildDisplayUid(currentProjectId):'';
          if(requiresChildCatalog&&(!childUid||!currentProjectId))throw Error('Cần đăng nhập và đồng bộ danh mục hạng mục con trước khi nhập.');
          const importedChildCatalog=requiresChildCatalog?await readProjectChildCatalogList(currentProjectId!,childUid):[];
          jsonData.forEach((row, rIdx) => {
            const materialNameRaw = row['Tên Vật Tư'] || row['materialName'] || row['Vật tư'] || row['Vat tu'];
            if (!materialNameRaw) return;

            const normIdRaw = row['__normId'] || row['Mã Định Mức'] || row['id'];
            const materialIdRaw = row['__materialId'] || row['Mã Vật Tư'] || row['materialId'];
            const normIdStr = normIdRaw ? String(normIdRaw).trim() : undefined;
            const materialIdStr = materialIdRaw ? String(materialIdRaw).trim() : undefined;

            const materialNameStr = String(materialNameRaw).trim();
            const categoryStr = String(row['Chủng Loại'] || row['Phân Loại'] || row['category'] || 'Vật tư thạch cao').trim();
            const workCategoryRaw = row['Tên Hạng Mục Thi Công'] || row['Hạng Mục Thi Công'] || row['Hạng mục thi công'] || row['Tên Hạng Mục'] || row['workCategory'];
            const workCategoryStr = workCategoryRaw ? String(workCategoryRaw).trim() : undefined;
            const unitStr = String(row['Đơn Vị Tính'] || row['unit'] || 'Tấm').trim();
            const quotaQuantityNum = parseExcelNumber(row['Hao phí định mức'] ?? row['Số Lượng Định Mức'] ?? row['quotaQuantity'] ?? 0);
            const unitNormRaw = row['Định Mức / m2'] ?? row['Định Mức Hao Phí / m2'] ?? row['Định Mức Tiêu Hao (1m2)'] ?? row['unitNormPerM2'];
            const unitNormPerM2Num = unitNormRaw===undefined||unitNormRaw===null||unitNormRaw===''?undefined:parseExcelNumber(unitNormRaw);
            const notesStr = String(row['Ghi Chú'] || row['notes'] || '').trim();

            const rawWorkCategoryId = row['__workCategoryId'] || row['workCategoryId'];
            const importedWorkCategoryIds = parseExcelStringArray(row['__workCategoryIds'] || row['workCategoryIds'])
              || (rawWorkCategoryId ? [String(rawWorkCategoryId).trim()] : undefined);
            const importedWorkCategoryNormsById = parseExcelNumberRecord(row['__workCategoryNormsById'] || row['workCategoryNormsById']);
            const importedInputExpressions = parseExcelStringRecord(row['__inputExpressions'] || row['inputExpressions']);
            const generalNormFormula = readExcelFormulaByHeaders(sheet, XLSX.utils, rIdx + 1, ['Định Mức / m2', 'Định Mức Hao Phí / m2', 'Định Mức Tiêu Hao (1m2)', 'unitNormPerM2']);
            const generalNormFormulaValue = generalNormFormula ? evaluateMathExpression(generalNormFormula) : null;
            if (generalNormFormula && generalNormFormulaValue === null) throw new Error(`Dòng ${rIdx + 2}: công thức Định Mức / đơn vị không an toàn hoặc không hợp lệ.`);
            const importedWorkCategories = workCategoryStr ? workCategoryStr.split(',').map(value => value.trim()).filter(Boolean) : undefined;
            const normalizedImportedUnit = normalizeUnit(unitStr) || unitStr;
            let existingIdx = -1;
            if (normIdStr) existingIdx = newNorms.findIndex(n => n.id === normIdStr);
            if (existingIdx === -1) {
              existingIdx = newNorms.findIndex(n => {
                if (n.materialName.trim().toLocaleLowerCase('vi-VN') !== materialNameStr.toLocaleLowerCase('vi-VN')) return false;
                if ((normalizeUnit(n.unit) || n.unit) !== normalizedImportedUnit) return false;
                const existingIds = n.workCategoryIds?.length ? n.workCategoryIds : (n.workCategoryId ? [n.workCategoryId] : undefined);
                if (importedWorkCategoryIds?.length) return sameStringSet(existingIds, importedWorkCategoryIds);
                const existingNames = n.workCategories?.length ? n.workCategories : (n.workCategory ? [n.workCategory] : undefined);
                return sameStringSet(existingNames, importedWorkCategories);
              });
            }

            const existingNorm = existingIdx >= 0 ? newNorms[existingIdx] : undefined;
            const importedNormId = existingNorm?.id || normIdStr || createEntityId('NORM');
            const importedMaterialId = materialIdStr || existingNorm?.materialId
              || resolveNormMaterialId({ id: importedNormId, materialName: materialNameStr, unit: normalizedImportedUnit });
            const finalWorkCategoryIds = importedWorkCategoryIds || existingNorm?.workCategoryIds;
            const finalWorkCategoryId = rawWorkCategoryId
              ? String(rawWorkCategoryId).trim()
              : (finalWorkCategoryIds?.[0] || existingNorm?.workCategoryId);
            const importedChildMap=importedChildMaps[rIdx];
            validateExcelChildAllocation(importedChildMap,[...(finalWorkCategoryIds||[]),...(finalWorkCategoryId?[finalWorkCategoryId]:[])],workVolumes||[],importedChildCatalog);


            const nextInputExpressions = { ...(importedInputExpressions || existingNorm?.inputExpressions || {}) };
            delete nextInputExpressions.unitNormPerM2;
            if (generalNormFormula) nextInputExpressions.unitNormPerM2 = generalNormFormula;

            const normData: MaterialNorm = {
              ...(existingNorm || {}),
              id: importedNormId,
              materialId: importedMaterialId,
              category: categoryStr,
              workCategory: workCategoryStr || existingNorm?.workCategory,
              workCategoryId: finalWorkCategoryId,
              workCategories: importedWorkCategories || existingNorm?.workCategories,
              workCategoryIds: finalWorkCategoryIds,
              workCategoryNormsById: importedWorkCategoryNormsById || existingNorm?.workCategoryNormsById,
              ...(importedChildMap!==undefined?{workCategoryChildCatalogIdsById:importedChildMap}:{}),
              materialName: materialNameStr,
              unit: normalizedImportedUnit,
              kgPerUnit: readCatalogMassFromExcel(
                row['KL/đơn vị (kg)'] ?? row['Khối lượng/đơn vị (kg)'] ?? row['kgPerUnit'],
                existingNorm?.kgPerUnit, rIdx + 2,
              ),
              quotaQuantity: quotaQuantityNum,
              unitNormPerM2: generalNormFormulaValue !== null ? generalNormFormulaValue : unitNormPerM2Num,
              inputExpressions: Object.keys(nextInputExpressions).length ? nextInputExpressions : undefined,
              normBasisUnit: normalizeUnit(row['ĐVT Khối Lượng Nguồn'] || row['Đơn Vị Khối Lượng Nguồn'] || row['normBasisUnit'] || '') || existingNorm?.normBasisUnit,
              notes: notesStr || undefined
            };

            if (existingIdx >= 0) {
              newNorms[existingIdx] = normData;
              normsUpdatedCount++;
            } else {
              newNorms.push(normData);
              normsAddedCount++;
            }
          });
        }

        // Sheet "Hạng Mục Thi Công (Chỉ xem)" is intentionally reference-only.
        // Hạng mục/Khối lượng has one authoritative editing surface: WorkVolumeTab.
        // Do not mutate WorkVolume from Kho/Định mức Excel.

        if (normsUpdatedCount + normsAddedCount > 0) assertConsistentMaterialCatalogMass(newNorms);
        const totalItemsFound = inCount + outCount + normsUpdatedCount + normsAddedCount;

        if (totalItemsFound === 0) {
          alert(
            `⚠️ Không tìm thấy dữ liệu hợp lệ trong các trang Excel của bạn!\n\n` +
            `• Danh sách Sheet tìm thấy trong file: [${workbook.SheetNames.join(', ')}]\n` +
            `• Yêu cầu tên Sheet (không phân biệt hoa thường):\n` +
            `  - Nhập Kho: chứa chữ 'nhap' hoặc 'nhập'\n` +
            `  - Xuất Kho: chứa chữ 'xuat' hoặc 'xuất'\n` +
            `  - Định Mức Vật Tư: chứa chữ 'dinh muc' hoặc 'định mức'\n` +
            `  - Hạng Mục Thi Công (Chỉ xem): bảng tham chiếu, không nhập ngược từ module Kho/Định mức\n\n` +
            `Vui lòng kiểm tra lại tên các Sheet và tiêu đề cột dữ liệu trong tệp.`
          );
          return;
        }

        const confirmMsg = 
          `📊 Kết quả phân tích tệp Excel:\n\n` +
          `📥 NHẬP KHO: ${inCount} phiếu nhập\n` +
          `📤 XUẤT KHO: ${outCount} phiếu xuất\n` +
          `📋 ĐỊNH MỨC VẬT TƯ: ${normsUpdatedCount} cập nhật, ${normsAddedCount} mới\n` +
          `🏗️ HẠNG MỤC THI CÔNG: chỉ tham chiếu, không sửa từ file này\n\n` +
          `Bạn có đồng ý áp dụng các thay đổi này vào hệ thống không?`;

        const confirmUpdate = await confirmAsync(confirmMsg);
        if (confirmUpdate) {
          if (onImportInventory && (inCount > 0 || outCount > 0)) {
            await onImportInventory(importedInventoryRows);
          }
          if (onImportNorms && (normsUpdatedCount > 0 || normsAddedCount > 0)) {
            onImportNorms(collectMaterialNormUpserts(materialNorms, newNorms));
          }
          alert('🎉 Đã cập nhật thành công dữ liệu từ tệp Excel!');
        }
      } catch (err: any) {
        alert(`❌ Lỗi đọc hoặc xử lý tệp Excel: ${err.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };
  const [unit, setUnit] = useState<string>(COMMON_UNITS[0]);
  const [customUnit, setCustomUnit] = useState<string>('');
  const [quotaQuantity, setQuotaQuantity] = useState<number | ''>(500);
  const [quotaQuantityStr, setQuotaQuantityStr] = useState<string>('500');
  const [unitNormPerM2, setUnitNormPerM2] = useState<number | ''>(0.35);
  const [unitNormPerM2Str, setUnitNormPerM2Str] = useState<string>('0.35');
  const [workCategoryNorms, setWorkCategoryNorms] = useState<Record<string, number>>({});
  const [workCategoryNormsStr, setWorkCategoryNormsStr] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<string>('');

  // Stock lookup must use canonical material identity (materialId, otherwise Name + Unit),
  // never display name alone because the same name may legitimately exist in two units.
  const stockMap = React.useMemo(() => {
    const map: Record<string, { inQty: number; outQty: number; balance: number }> = {};
    calculateStockSummary(inventory, activeMaterialNorms).forEach((summary) => {
      const key = getMaterialIdentityKey(summary.materialId, summary.materialName, summary.unit);
      map[key] = { inQty: summary.totalIn, outQty: summary.totalOut, balance: summary.currentStock };
    });
    return map;
  }, [inventory, activeMaterialNorms]);

  const categoriesInUse = React.useMemo<string[]>(
    () => Array.from(new Set<string>(
      activeMaterialNorms
        .map((norm) => norm.category?.trim())
        .filter((value): value is string => Boolean(value))
    )).sort((a, b) => compareMaterialGroupPriority(a, b)
      || a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' })),
    [activeMaterialNorms]
  );

  const materialCategoryOptions = React.useMemo(() => {
    const options = new Set<string>(COMMON_CATEGORIES);
    categoriesInUse.forEach((cat) => options.add(cat));
    return Array.from(options).sort((a, b) => compareMaterialGroupPriority(a, b)
      || a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' }));
  }, [categoriesInUse]);

  const normSearchTokens = displaySearchTokens(searchTerm);
  const filteredNorms = activeMaterialNorms.filter((norm) => {
    const matchesCategory = selectedCategoryFilter === 'all' || norm.category === selectedCategoryFilter;
    const matchesSearch = matchesDisplaySearch(normSearchTokens, norm.materialName, norm.category, norm.unit);
    return matchesCategory && matchesSearch;
  });

  const hasSavedNormOrder = activeMaterialNorms.some(item => catalogOrderRank(item.order) !== Number.MAX_SAFE_INTEGER);
  const compareDefaultNorms = (a: MaterialNorm, b: MaterialNorm) => {
    if (hasSavedNormOrder) {
      const rank = catalogOrderRank(a.order) - catalogOrderRank(b.order);
      if (rank) return rank;
    }
    return compareMaterialGroupPriority(a.category, b.category);
  };
  const fullManualNormOrder = [...activeMaterialNorms].sort(compareDefaultNorms);

  const sortedFilteredNorms = React.useMemo(() => {
    const norms = [...filteredNorms];
    if (normSortBy === 'none') {
      // Cloud order wins when present; legacy catalogs retain accessories last.
      return norms.sort(compareDefaultNorms);
    }
    
    return norms.sort((a, b) => {
      if (normSortBy === 'category' || normSortBy === 'unit') {
        const aKey = normSortBy === 'category' ? a.category : a.unit;
        const bKey = normSortBy === 'category' ? b.category : b.unit;
        const comp = String(aKey || '').localeCompare(String(bKey || ''), 'vi', { numeric: true, sensitivity: 'base' })
          || a.materialName.localeCompare(b.materialName, 'vi', { numeric: true, sensitivity: 'base' });
        return normSortOrder === 'asc' ? comp : -comp;
      }
      if (normSortBy === 'materialName') {
        const comp = a.materialName.localeCompare(b.materialName, 'vi', { numeric: true, sensitivity: 'base' });
        return normSortOrder === 'asc' ? comp : -comp;
      }
      if (normSortBy === 'quotaQuantity') {
        const comp = a.quotaQuantity - b.quotaQuantity;
        return normSortOrder === 'asc' ? comp : -comp;
      }
      if (normSortBy === 'stock') {
        const stockA = stockMap[getMaterialIdentityKey(resolveNormMaterialId(a), a.materialName, a.unit)]?.inQty || 0;
        const stockB = stockMap[getMaterialIdentityKey(resolveNormMaterialId(b), b.materialName, b.unit)]?.inQty || 0;
        const comp = stockA - stockB;
        return normSortOrder === 'asc' ? comp : -comp;
      }
      return 0;
    });
  }, [filteredNorms, normSortBy, normSortOrder, stockMap, hasSavedNormOrder]);

  const canReorderNorms = hasManageAccess && Boolean(onReorderNorms) && normSortBy === 'none';
  const moveVisibleNorm = (sourceId: string, targetId: string) => {
    if (!canReorderNorms || sourceId === targetId) return;
    const visibleIds = sortedFilteredNorms.map(item => item.id);
    const from = visibleIds.indexOf(sourceId);
    const to = visibleIds.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return;
    visibleIds.splice(from, 1);
    visibleIds.splice(to, 0, sourceId);
    const result = reorderVisibleCatalogItems(fullManualNormOrder, visibleIds);
    if (result) onReorderNorms?.(result.map(item => item.id));
  };

  const [workCategories, setWorkCategories] = useState<string[]>([]);
  const [childSelection,setChildSelection]=useState<MaterialChildSelectionMap>({});
  const [expandedChildParents,setExpandedChildParents]=useState<Set<string>>(()=>new Set());
  const catalogUid=getProjectChildDisplayUid(currentProjectId);
  const catalogScope=currentProjectId&&catalogUid?currentProjectId+'|'+catalogUid:'';
  const [childDisplay,setChildDisplay]=useState<{scope:string;rows:ProjectChildCatalogItem[];source:'server'|'offline'}>();
  React.useEffect(()=>{
    setChildDisplay(undefined);
    if(!isOpen||!hasManageAccess||!currentProjectId||!catalogUid)return;
    let active=true;let unsubscribe:(()=>void)|undefined;
    try{unsubscribe=observeProjectChildDisplay(currentProjectId,catalogUid,(rows,source)=>{if(active)setChildDisplay({scope:catalogScope,rows,source});},()=>{if(active)setChildDisplay(undefined);});}
    catch{setChildDisplay(undefined);}
    return ()=>{active=false;unsubscribe?.();};
  },[isOpen,hasManageAccess,currentProjectId,catalogUid,catalogScope]);
  const catalogRows=childDisplay?.scope===catalogScope?childDisplay.rows:[];
  const canEditChildren=hasManageAccess&&childDisplay?.scope===catalogScope&&childDisplay.source==='server';
  const parentIdsFor=(name:string):string[]=>Array.from(new Set<string>(materialCategoryMatches(name,activeWorkVolumes).map(w=>String(w.workCategoryId||w.id||'')).filter(Boolean)));
  const toggleParent=(name:string,checked:boolean)=>{
    if(!canEditChildren&&parentIdsFor(name).some(id=>Object.prototype.hasOwnProperty.call(childSelection,id))){
      alert('Danh mục hạng mục con chưa đồng bộ. Không thể thay đổi lựa chọn đã lưu.');return;
    }
    setWorkCategories(prev=>checked?Array.from(new Set([...prev,name])):prev.filter(x=>x!==name));
    // Re-selecting a parent always starts with all available children.
    setChildSelection(prev=>{const next={...prev};parentIdsFor(name).forEach(id=>delete next[id]);return next;});
    setMaterialDraftDirty(true);
  };
  const toggleChild=(name:string,parentId:string,id:string,available:readonly string[],checked:boolean)=>{
    if(!canEditChildren)return;
    if(!workCategories.includes(name)){
      if(!checked)return;
      setWorkCategories(prev=>Array.from(new Set([...prev,name])));
      setChildSelection(prev=>{const next={...prev};if(available.length===1)delete next[parentId];else next[parentId]=[id];return next;});
    }else setChildSelection(prev=>toggleMaterialChildSelection(prev,parentId,id,available,checked));
    setMaterialDraftDirty(true);
  };


  const selectedWorkCategoryUnits = React.useMemo(() => {
    const result: Record<string, string> = {};
    workCategories.forEach((cat) => {
      const units = Array.from(new Set(activeWorkVolumes
        .filter((v) => materialCategoryValue(v) === cat && (v.planned || 0) > 0)
        .map((v) => normalizeUnit(v.unit) || v.unit)
        .filter(Boolean)));
      result[cat] = units.length === 1 ? String(units[0]) : (units.length > 1 ? 'Nhiều ĐVT' : 'm²');
    });
    return result;
  }, [workVolumes, workCategories]);

  const selectedBasisUnits = React.useMemo(() => Array.from(new Set(
    Object.values(selectedWorkCategoryUnits).filter((u) => u && u !== 'Nhiều ĐVT').map(unitKey)
  )), [selectedWorkCategoryUnits]);
  const hasMixedBasisUnits = selectedBasisUnits.length > 1 || Object.values(selectedWorkCategoryUnits).includes('Nhiều ĐVT');

  const selectedWorkCategoriesVolumeByUnit = React.useMemo(() => {
    const byUnit: Record<string, { unit: string; value: number }> = {};
    activeWorkVolumes.filter((v) => workCategories.includes(materialCategoryValue(v))).forEach((v) => {
      const unit = normalizeUnit(v.unit) || v.unit || 'Đơn vị';
      const key = unitKey(unit) || 'đơn vị';
      if (!byUnit[key]) byUnit[key] = { unit, value: 0 };
      byUnit[key].value += v.planned || 0;
    });
    return Object.values(byUnit);
  }, [workVolumes, workCategories]);

  const selectedWorkCategoriesVolumeLabel = selectedWorkCategoriesVolumeByUnit
    .map((g) => `${formatDecimal(g.value)} ${g.unit}`)
    .join(' + ');

  const computedAutoQuota = React.useMemo(() => {
    if (activeWorkVolumes.length === 0 || workCategories.length === 0) return null;
    
    let totalQuota = 0;
    let hasNorms = false;
    
    workCategories.forEach(cat => {
      const catVolume = activeWorkVolumes
        .filter(v => materialCategoryValue(v) === cat)
        .reduce((sum, v) => sum + (v.planned || 0), 0);
      
      if (catVolume > 0) {
        let factor = 0;
        if (workCategoryNorms && workCategoryNorms[cat] !== undefined) {
          factor = workCategoryNorms[cat];
          hasNorms = true;
        } else if (!hasMixedBasisUnits && unitNormPerM2 !== '' && Number(unitNormPerM2) >= 0) {
          factor = Number(unitNormPerM2);
          hasNorms = true;
        }
        totalQuota += catVolume * factor;
      }
    });
    
    if (hasNorms) {
      return Math.round(totalQuota * 100) / 100;
    }
    return null;
  }, [activeWorkVolumes, workCategories, workCategoryNorms, unitNormPerM2, hasMixedBasisUnits]);

  const handleOpenAdd = async () => {
    setCategory(COMMON_CATEGORIES[0]);
    setCustomCategory('');
    setWorkCategories([workCategoriesList[0] || WORK_CATEGORIES_LIST[0]]);
    setChildSelection({});setExpandedChildParents(new Set());
    setMaterialName('');
    setKgPerUnitText('');
    setUnit(COMMON_UNITS[0]);
    setCustomUnit('');
    setQuotaQuantity(100);
    setQuotaQuantityStr('100');
    setUnitNormPerM2('');
    setUnitNormPerM2Str('');
    setWorkCategoryNorms({});
    setWorkCategoryNormsStr({});
    setNotes('');
    setEditingId(null);
    setMode('add');
  };

  const handleOpenEdit = async (norm: MaterialNorm) => {
    setEditingId(norm.id);
    setChildSelection(norm.workCategoryChildCatalogIdsById||{});setExpandedChildParents(new Set());
    if (materialCategoryOptions.includes(norm.category)) {
      setCategory(norm.category);
      setCustomCategory('');
    } else {
      setCategory('khac');
      setCustomCategory(norm.category);
    }

    const explicitIds=Array.from(new Set([...(norm.workCategoryIds||[]),...(norm.workCategoryId?[norm.workCategoryId]:[])]));
    if (explicitIds.length > 0 && activeWorkVolumes.length > 0) {
      const resolvedFromIds: string[] = [];
      explicitIds.forEach(id => {
        const foundVol = activeWorkVolumes.find(v => v.id === id || v.workCategoryId === id);
        if (foundVol && foundVol.title) {
          resolvedFromIds.push(materialCategoryValue(foundVol));
        } else {
          resolvedFromIds.push(id);
        }
      });
      if (resolvedFromIds.length > 0) {
        setWorkCategories(Array.from(new Set(resolvedFromIds)));
      } else if (norm.workCategories && norm.workCategories.length > 0) {
        setWorkCategories(norm.workCategories.map(name=>normalizeMaterialCategoryValue(name,activeWorkVolumes)));
      } else {
        setWorkCategories([workCategoriesList[0] || WORK_CATEGORIES_LIST[0]]);
      }
    } else if (norm.workCategories && norm.workCategories.length > 0) {
      setWorkCategories(norm.workCategories.map(name=>normalizeMaterialCategoryValue(name,activeWorkVolumes)));
    } else if (norm.workCategory) {
      setWorkCategories([normalizeMaterialCategoryValue(norm.workCategory,activeWorkVolumes)]);
    } else {
      setWorkCategories([workCategoriesList[0] || WORK_CATEGORIES_LIST[0]]);
    }
    setMaterialName(norm.materialName);
    setKgPerUnitText(formatWarehouseOrderEditableNumber(norm.kgPerUnit, 'kgPerUnit'));

    if (COMMON_UNITS.includes(norm.unit)) {
      setUnit(norm.unit);
      setCustomUnit('');
    } else {
      setUnit('khac');
      setCustomUnit(norm.unit);
    }

    setQuotaQuantity(norm.quotaQuantity);
    setQuotaQuantityStr(norm.quotaQuantity.toString());
    setUnitNormPerM2(norm.unitNormPerM2 ?? '');
    setUnitNormPerM2Str(norm.inputExpressions?.unitNormPerM2 || (norm.unitNormPerM2 !== undefined ? norm.unitNormPerM2.toString() : ''));
    const initialNorms: Record<string, number> = {};
    const initialNormsStr: Record<string, string> = {};
    if (norm.workCategoryNorms) {
      Object.entries(norm.workCategoryNorms).forEach(([cat, val]) => {
        const matched = materialCategoryMatches(cat,activeWorkVolumes)[0];
        const canonicalId = matched?.workCategoryId || matched?.id;
        const label=normalizeMaterialCategoryValue(cat,activeWorkVolumes);
        initialNorms[label]=val;
        initialNormsStr[label] = (canonicalId && norm.inputExpressions?.[`workCategoryNorm:${canonicalId}`]) || val.toString();
      });
    }
    // Canonical ID values take priority over legacy display-name aliases.
    activeWorkVolumes.forEach((work) => {
      const canonicalId = work.workCategoryId || work.id;
      const value = norm.workCategoryNormsById?.[canonicalId] ?? norm.workCategoryNormsById?.[work.id];
      if (value === undefined) return;
      const label=materialCategoryValue(work);
      initialNorms[label] = value;
      initialNormsStr[label] = norm.inputExpressions?.[`workCategoryNorm:${canonicalId}`] || String(value);
    });
    setWorkCategoryNorms(initialNorms);
    setWorkCategoryNormsStr(initialNormsStr);
    setNotes(norm.notes || '');
    setMode('edit');
  };

  // Warehouse rows group norms by name and unit, not by normative record ID.
  // Multiple hạng mục may legitimately share that identity; never pick one.
  useEffect(() => {
    if (!isOpen || !initialTarget || initialTab !== 'material' || catalogTab !== 'material'
        || directCatalogTargetHandled.current || !roleResolved) return;
    directCatalogTargetHandled.current = true;
    const sameName = (value: string) => value.trim().toLocaleLowerCase('vi-VN')
      === initialTarget.name.trim().toLocaleLowerCase('vi-VN');
    const expectedUnit = unitKey(normalizeUnit(initialTarget.unit) || initialTarget.unit);
    const matches = activeMaterialNorms.filter(norm => sameName(norm.materialName)
      && unitKey(normalizeUnit(norm.unit) || norm.unit) === expectedUnit);
    setDirectCatalogMatchCount(matches.length);
    setSearchTerm(initialTarget.name);
    setSelectedCategoryFilter('all');
    if (hasManageAccess && matches.length === 1) {
      void handleOpenEdit(matches[0]);
    } else {
      setMode('list');
    }
  }, [isOpen, initialTarget, initialTab, catalogTab, roleResolved, hasManageAccess, activeMaterialNorms]);

  const parseInteractiveNumericInput = (raw: string): number | null => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    const expressionValue = evaluateMathExpression(trimmed);
    if (expressionValue !== null && Number.isFinite(expressionValue)) return expressionValue;
    // If the user typed an operator, an invalid expression must stay invalid instead
    // of falling back to the visible numeric prefix (e.g. "100+" must NOT become 100).
    if (/[+\-*/xX×:÷()]/.test(trimmed)) return null;
    const localizedValue = parseExcelNumber(trimmed);
    return Number.isFinite(localizedValue) ? localizedValue : null;
  };

  const commitQuotaFormula = () => {
    const parsed = parseInteractiveNumericInput(quotaQuantityStr);
    if (parsed === null) {
      alert('Công thức định mức tổng không hợp lệ. Ví dụ: 100*5, 1220/3 hoặc (50+20)*2.');
      return false;
    }
    setQuotaQuantity(parsed);
    setQuotaQuantityStr(formatDecimal(parsed));
    return true;
  };

  const commitGeneralNormFormula = () => {
    const raw = unitNormPerM2Str.trim();
    if (!raw) {
      setUnitNormPerM2('');
      return true;
    }
    const parsed = parseInteractiveNumericInput(raw);
    if (parsed === null) {
      alert('Công thức định mức vật tư / đơn vị không hợp lệ. Ví dụ: 0.35, 1/2.88 hoặc 2*0.35.');
      return false;
    }
    setUnitNormPerM2(parsed);
    return true;
  };

  const commitCategoryNormFormula = (cat: string) => {
    const raw = String(workCategoryNormsStr[cat] || '').trim();
    if (!raw) {
      setWorkCategoryNorms(prev => {
        const next = { ...prev };
        delete next[cat];
        return next;
      });
      return true;
    }
    const parsed = parseInteractiveNumericInput(raw);
    if (parsed === null) {
      alert(`Công thức định mức riêng của “${cat}” không hợp lệ.`);
      return false;
    }
    setWorkCategoryNorms(prev => ({ ...prev, [cat]: parsed }));
    return true;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!hasManageAccess) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const submitMode = submitter?.value === 'continue' ? 'continue' : 'close';
    const finalCategory = category === 'khac' ? customCategory.trim() : category;
    const finalUnit = unit === 'khac' ? customUnit.trim() : unit;

    if (!finalCategory) {
      alert('Vui lòng chọn hoặc nhập chủng loại vật tư!');
      return;
    }
    if (!materialName.trim()) {
      alert('Vui lòng nhập tên vật tư!');
      return;
    }
    if (!finalUnit) {
      alert('Vui lòng chọn hoặc nhập đơn vị tính!');
      return;
    }

    const parsedKgPerUnit = kgPerUnitText.trim() ? evaluateWarehouseOrderInput(kgPerUnitText.trim(), 'kgPerUnit') : null;
    if (kgPerUnitText.trim() && (parsedKgPerUnit === null || parsedKgPerUnit <= 0)) {
      alert('Khối lượng/đơn vị phải là số kg dương. Ví dụ: 0,65 hoặc 12.5.');
      return;
    }

    if (unitNormPerM2Str.trim() && parseInteractiveNumericInput(unitNormPerM2Str) === null) {
      alert('Định mức vật tư / đơn vị có công thức hoặc số nhập không hợp lệ.');
      return;
    }
    const invalidOverrideCategory = workCategories.find((cat) => {
      const raw = workCategoryNormsStr[cat];
      return Boolean(raw && raw.trim()) && parseInteractiveNumericInput(raw) === null;
    });
    if (invalidOverrideCategory) {
      alert(`Định mức riêng của hạng mục "${invalidOverrideCategory}" có công thức hoặc số nhập không hợp lệ.`);
      return;
    }

    if (workCategories.length === 0) {
      alert('Vui lòng chọn ít nhất một hạng mục thi công áp dụng!');
      return;
    }

    if (mode === 'edit' && editingId) {
      const editingNorm = materialNorms.find((n) => n.id === editingId);
      if (editingNorm && !areSameUnit(editingNorm.unit, finalUnit)) {
        if (!onRenameWarehouseUnit) {
          alert('Không có dịch vụ đổi ĐVT Cloud an toàn. Dữ liệu chưa được thay đổi.');
          return;
        }
        const materialId = resolveNormMaterialId(editingNorm);
        if (!materialId) {
          alert('Vật tư chưa có materialId hợp lệ. Không được đổi ĐVT để tránh mất liên kết.');
          return;
        }
        const confirmed = await confirmAsync(
          `Đổi ĐVT cho toàn bộ “${editingNorm.materialName}” từ ${editingNorm.unit} thành ${finalUnit}?\n\n`
          + 'Tất cả định mức cùng materialId, các phiếu nhập/xuất và số dư tồn kho liên quan sẽ cập nhật cùng lúc trên Firebase.\n'
          + 'Đây CHỈ là đổi tên đơn vị tỷ lệ 1:1; số lượng và định mức hao phí không đổi.\n'
          + 'Nếu Hộp ↔ Con, Bao ↔ kg, Bộ ↔ Cái cần quy đổi số lượng, hãy HỦY.\n\n'
          + 'Các trường khác trong biểu mẫu không được lưu trong lần đổi ĐVT này; hãy chỉnh lại sau.'
        );
        if (!confirmed) return;
        try {
          const result = await onRenameWarehouseUnit({
            kind: 'material', materialId, materialName: editingNorm.materialName,
            fromUnit: editingNorm.unit, toUnit: finalUnit,
          });
          alert(`Đã cập nhật ${result.norms} định mức và ${result.vouchers} phiếu Nhập/Xuất. Chờ đồng bộ tự động để thấy ĐVT mới.`);
          setMode('list');
        } catch (error: any) {
          alert(`Không thể đổi ĐVT: ${error?.message || String(error)}\nDữ liệu chưa được thay đổi.`);
        }
        return;
      }
    }


    // Submit from current input text, not a previous React numeric state.
    const submittedCategoryNorms: Record<string, number> = {};
    workCategories.forEach((cat) => {
      const raw = String(workCategoryNormsStr[cat] || '').trim();
      const parsed = raw ? parseInteractiveNumericInput(raw) : null;
      if (parsed !== null) submittedCategoryNorms[cat] = parsed;
    });
    const submittedGeneralNorm = unitNormPerM2Str.trim() ? parseInteractiveNumericInput(unitNormPerM2Str) : null;
    const generalNormValue = submittedGeneralNorm ?? 0;
    if (hasMixedBasisUnits && generalNormValue > 0) {
      const categoriesWithoutOverride = workCategories.filter((cat) => submittedCategoryNorms[cat] === undefined || submittedCategoryNorms[cat] < 0);
      if (categoriesWithoutOverride.length > 0) {
        alert(
          'Các hạng mục đang dùng nhiều đơn vị khối lượng nguồn khác nhau.\n\n' +
          'Không thể dùng một định mức chung cho m², m, bộ... cùng lúc. ' +
          'Vui lòng nhập “Định mức riêng” cho từng hạng mục hoặc chỉ chọn các hạng mục cùng đơn vị.'
        );
        return;
      }
    }

    if(activeWorkVolumes.length && workCategories.some(cat=>materialCategoryMatches(cat,activeWorkVolumes).length===0)){
      alert('Hạng mục thi công không còn tồn tại hoặc trùng tên. Vui lòng chọn đúng dòng theo tầng; chưa lưu dữ liệu.');return;
    }
    // Resolve IDs for work categories
    const selectedWorkCategoryIds: string[] = [];
    const normCategoryNormsById: Record<string, number> = {};

    workCategories.forEach(catName => {
      const matches = materialCategoryMatches(catName,activeWorkVolumes);
      matches.forEach((matched) => {
        const canonicalCategoryId = matched.workCategoryId || matched.id;
        if (!canonicalCategoryId) return;
        if (!selectedWorkCategoryIds.includes(canonicalCategoryId)) selectedWorkCategoryIds.push(canonicalCategoryId);
        if (submittedCategoryNorms[catName] !== undefined) normCategoryNormsById[canonicalCategoryId] = submittedCategoryNorms[catName];
      });
    });

    const editingNormForQuota = mode === 'edit' && editingId ? materialNorms.find((item) => item.id === editingId) : undefined;
    let savedChildSelection:MaterialChildSelectionMap;
    try {savedChildSelection=pruneMaterialChildSelection(childSelection,selectedWorkCategoryIds);}
    catch {alert('Dữ liệu phân bổ hạng mục con không hợp lệ. Chưa lưu thay đổi.');return;}
    const previousChildSelection=editingNormForQuota?.workCategoryChildCatalogIdsById||{};
    const orphanKeys=Object.keys(previousChildSelection).filter(id=>!activeWorkVolumes.some(w=>(w.workCategoryId||w.id)===id));
    if(orphanKeys.length&&!(await confirmAsync('Định mức còn ID phân bổ hạng mục con không tồn tại trong danh mục. Xác nhận bỏ các liên kết cũ này? Nếu chưa đối chiếu, hãy Hủy.')))return;
    if(!canEditChildren&&Object.keys(previousChildSelection).some(id=>JSON.stringify(previousChildSelection[id])!==JSON.stringify(savedChildSelection[id]))){
      alert('Danh mục hạng mục con chưa đồng bộ. Chưa lưu thay đổi phân bổ.');return;
    }
    for(const [parentId,ids] of Object.entries(savedChildSelection)){
      if(JSON.stringify(ids)===JSON.stringify(previousChildSelection[parentId]))continue;
      const selection=materialChildSelection(savedChildSelection,parentId);
      if(selection.mode==='invalid'||!canEditChildren||ids.some(id=>!catalogRows.some(child=>child.id===id&&child.parentId===parentId&&!child.archived))){
        alert('Danh mục hạng mục con chưa đồng bộ hoặc mục chọn không còn hợp lệ. Vui lòng mở lại định mức và kiểm tra lựa chọn.');
        return;
      }
    }
    const derivedQuotaQuantity = computedAutoQuota !== null
      ? computedAutoQuota
      : Math.max(0, Number(editingNormForQuota?.quotaQuantity || 0));

    const inputExpressions = { ...(editingNormForQuota?.inputExpressions || {}) };
    delete inputExpressions.unitNormPerM2;
    Object.keys(inputExpressions).filter((key) => key.startsWith('workCategoryNorm:')).forEach((key) => delete inputExpressions[key]);
    if (hasMathExpression(unitNormPerM2Str) && parseInteractiveNumericInput(unitNormPerM2Str) !== null) {
      inputExpressions.unitNormPerM2 = unitNormPerM2Str.trim();
    }
    workCategories.forEach((catName) => {
      const raw = String(workCategoryNormsStr[catName] || '').trim();
      if (!hasMathExpression(raw) || parseInteractiveNumericInput(raw) === null) return;
      const matched = materialCategoryMatches(catName,activeWorkVolumes)[0];
      const canonicalId = matched?.workCategoryId || matched?.id;
      if (canonicalId) inputExpressions[`workCategoryNorm:${canonicalId}`] = raw;
    });

    const actualNames=workCategories.map(label=>materialCategoryMatches(label,activeWorkVolumes)[0]?.title||label);
    const legacyNorms=Object.fromEntries(workCategories.filter(label=>submittedCategoryNorms[label]!==undefined&&(!activeWorkVolumes.length||materialCategoryMatches(materialCategoryMatches(label,activeWorkVolumes)[0]?.title||label,activeWorkVolumes).length>0)).map(label=>[materialCategoryMatches(label,activeWorkVolumes)[0]?.title||label,submittedCategoryNorms[label]]));
    const normData: Omit<MaterialNorm, 'id'> = {
      category: finalCategory,
      workCategoryId: selectedWorkCategoryIds[0] || '',
      workCategoryIds: selectedWorkCategoryIds,
      workCategory: actualNames[0] || '',
      workCategories: actualNames,
      workCategoryNorms: legacyNorms,
      workCategoryNormsById: normCategoryNormsById,
      workCategoryChildCatalogIdsById: savedChildSelection,
      materialName: materialName.trim(),
      unit: finalUnit,
      kgPerUnit: parsedKgPerUnit,
      quotaQuantity: derivedQuotaQuantity,
      unitNormPerM2: submittedGeneralNorm ?? undefined,
      inputExpressions: Object.keys(inputExpressions).length ? inputExpressions : undefined,
      normBasisUnit: !hasMixedBasisUnits && selectedBasisUnits.length === 1
        ? (Object.values(selectedWorkCategoryUnits).find((u): u is string => typeof u === 'string' && Boolean(u) && u !== 'Nhiều ĐVT') || undefined)
        : undefined,
      notes: notes.trim(),
    };

    if (mode === 'add') {
      onAddNorm(normData);
      if (submitMode === 'continue') {
        setMaterialName('');
        setKgPerUnitText('');
        setQuotaQuantity(100);
        setQuotaQuantityStr('100');
        setUnitNormPerM2('');
        setUnitNormPerM2Str('');
        setWorkCategoryNorms({});
        setWorkCategoryNormsStr({});
        setChildSelection({});setExpandedChildParents(new Set());
        setNotes('');
        setEditingId(null);
        setMode('add');
        return;
      }
    } else if (mode === 'edit' && editingId) {
      onUpdateNorm(editingId, normData);
    }

    setMode('list');
  };

  if (!isOpen) return null;

  return (
    <ViewportModalPortal>
    <div data-hnl-pc-v32-window="material-norm" data-hnl-overlay-stack="elevated" className="hnl-ios-safe-modal fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[210] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="hnl-ios-safe-dialog bg-white w-full max-w-5xl rounded-t-3xl sm:rounded-2xl p-4 sm:p-5 space-y-4 max-h-[92vh] flex flex-col border border-slate-100 shadow-2xl">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Quản lý vật tư, thiết bị &amp; định mức</h3>
              <p className="text-xs text-slate-500">{hasManageAccess ? 'Quản lý thông số vật tư, định mức và thiết bị' : 'Xem danh mục · chỉ ADMIN được chỉnh sửa'}</p>
            </div>
          </div>
          <button type="button"
            onClick={() => void closeMaterialModal()}
            aria-label="Đóng quản lý vật tư thiết bị"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {onBackToWarehouseCatalog && (
          <ContextBackButton
            data-hnl-back-to-warehouse-catalog="true"
            label="Danh mục kho"
            disabled={equipmentBusy}
            onClick={() => void returnToWarehouseCatalog()}
            className="self-start"
          />
        )}
        <div data-hnl-pc-v32-region="catalog-tabs" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Vật tư, thiết bị và định mức">
          {([
            { key: 'material', label: 'Vật tư · Định mức' },
            { key: 'equipment', label: 'Thiết bị' },
          ] as const).map(tab => (
            <button key={tab.key} type="button" role="tab" aria-selected={catalogTab === tab.key}
              data-hnl-master-catalog-tab={tab.key}
              onClick={() => { setCatalogTab(tab.key); setMode('list'); }}
              className={`rounded-lg px-3 py-2 text-xs font-extrabold ${catalogTab === tab.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}`}>
              {tab.label}
            </button>
          ))}
        </div>

        {/* Equipment parameters deliberately do NOT participate in material norms. */}
        {catalogTab === 'equipment' ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <EquipmentCatalogPanel
              initialTarget={initialTab === 'equipment' ? initialTarget : undefined}
              onDraftDirtyChange={setEquipmentDraftDirty}
              onBusyChange={setEquipmentBusy}
              projectId={currentProjectId || ''}
              inventory={inventory}
              canManage={hasManageAccess}
              onRenameWarehouseUnit={onRenameWarehouseUnit}
            />
          </div>
        ) : mode === 'list' ? (
          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {initialTarget && initialTab === 'material' && directCatalogMatchCount > 1 && (
              <p data-hnl-catalog-target-ambiguous="true" className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                Có {directCatalogMatchCount} định mức cho “{initialTarget.name}” ({initialTarget.unit}).
                Hãy chọn đúng hạng mục để xem hoặc chỉnh sửa.
              </p>
            )}
            
            {/* Top Action & Search Bar */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Tìm tên vật tư, chủng loại, ĐVT..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {hasManageAccess && (
                <AddSourceMenu
                  triggerLabel="Thêm định mức"
                  createLabel="Tạo định mức mới"
                  align="right"
                  onCreateNew={handleOpenAdd}
                  onOpenSourcePicker={() => setShowNormTemplatePicker(true)}
                />
              )}
            </div>



            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <button
                onClick={() => setSelectedCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all shrink-0 ${
                  selectedCategoryFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Tất cả ({activeMaterialNorms.length})
              </button>
              {categoriesInUse.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all shrink-0 ${
                    selectedCategoryFilter === cat
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Quick Sort Materials Controls */}
            <QuickSortBar
              itemCount={sortedFilteredNorms.length}
              options={[
                { key: 'materialName', label: 'Tên vật tư', kind: 'alpha' },
                { key: 'category', label: 'Chủng loại vật tư', kind: 'alpha' },
                { key: 'unit', label: 'ĐVT', kind: 'alpha' },
                { key: 'quotaQuantity', label: 'Nhu cầu định mức', kind: 'number' },
                { key: 'stock', label: 'Số lượng nhập kho', kind: 'number' },
              ]}
              activeKey={normSortBy === 'none' ? null : normSortBy}
              order={normSortOrder}
              onChange={(key, order) => { setNormSortBy(key); setNormSortOrder(order); }}
              onToggleOrder={() => setNormSortOrder((order) => order === 'asc' ? 'desc' : 'asc')}
              onReset={() => { setNormSortBy('none'); setNormSortOrder('asc'); }}
            />

            {canReorderNorms && sortedFilteredNorms.length > 1 && (
              <p className="text-[11px] text-slate-500">Sắp xếp thủ công: kéo-thả trên PC hoặc dùng mũi tên lên/xuống trên điện thoại. Thứ tự được đồng bộ theo dự án.</p>
            )}
            {hasManageAccess && normSortBy !== 'none' && (
              <p className="text-[11px] text-slate-500">Tắt Sắp xếp nhanh để đổi vị trí thủ công; thứ tự đã lưu không bị mất.</p>
            )}
            {/* Material Norm List */}
            {sortedFilteredNorms.length === 0 ? (
              <div className="text-center py-8 text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200 p-4">
                <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-xs font-semibold text-slate-600">Chưa có định mức vật tư nào trong danh mục</p>
                <p className="text-[11px] text-slate-400 mt-1">{hasManageAccess ? 'Bấm "Thêm định mức" để thiết lập tiêu chuẩn chủng loại & ĐVT công trình.' : 'Chưa có định mức vật tư.'}</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* Bulk actions toolbar */}
                {hasManageAccess && <div className="flex items-center justify-between bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs gap-2">
                  <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sortedFilteredNorms.length > 0 && sortedFilteredNorms.every(item => selectedNormIds.includes(item.id))}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedNormIds(prev => Array.from(new Set([...prev, ...sortedFilteredNorms.map(item => item.id)])));
                        } else {
                          setSelectedNormIds(prev => prev.filter(id => !sortedFilteredNorms.some(item => item.id === id)));
                        }
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>Chọn tất cả ({sortedFilteredNorms.length})</span>
                  </label>

                  <div className="flex items-center gap-3 justify-end">
                    {selectedNormIds.some(id => sortedFilteredNorms.some(item => item.id === id)) && (
                      <button
                        type="button"
                        disabled={normDeleteBusy}
                        onClick={async () => {
                          const idsToDelete = selectedNormIds.filter(id => sortedFilteredNorms.some(item => item.id === id));
                          if (normDeleteBusy || !idsToDelete.length) return;
                          if (!(await confirmAsync(`Bạn có chắc muốn xóa ${idsToDelete.length} định mức đã chọn? Hệ thống sẽ kiểm tra kho và các liên kết trên Cloud.`))) return;
                          if (!onDeleteMultipleNorms) {
                            alert('Không có thao tác xóa hàng loạt an toàn. Hãy xóa từng vật tư.');
                            return;
                          }
                          setNormDeleteBusy(true);
                          try {
                            if (await onDeleteMultipleNorms(idsToDelete)) {
                              setSelectedNormIds(prev => prev.filter(id => !idsToDelete.includes(id)));
                            }
                          } finally { setNormDeleteBusy(false); }
                        }}
                        className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Xóa đã chọn ({selectedNormIds.filter(id => sortedFilteredNorms.some(item => item.id === id)).length})
                      </button>
                    )}
                  </div>
                </div>}

                {sortedFilteredNorms.map((norm, normIndex) => {
                  const stockKey = getMaterialIdentityKey(resolveNormMaterialId(norm), norm.materialName, norm.unit);
                  const actualStock = stockMap[stockKey]?.inQty || 0;
                  const percent = norm.quotaQuantity > 0 ? Math.round((actualStock / norm.quotaQuantity) * 100) : 0;
                  const isExceeded = actualStock > norm.quotaQuantity;

                  return (
                    <div
                      key={norm.id}
                      draggable={canReorderNorms}
                      onDragStart={() => setDraggedNormId(norm.id)}
                      onDragEnd={() => setDraggedNormId(null)}
                      onDragOver={event => { if (canReorderNorms && draggedNormId) event.preventDefault(); }}
                      onDrop={event => {
                        event.preventDefault();
                        if (draggedNormId) moveVisibleNorm(draggedNormId, norm.id);
                        setDraggedNormId(null);
                      }}
                      className="bg-slate-50 border border-slate-200/80 hover:border-indigo-300 rounded-2xl p-3 space-y-2 transition-all shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {hasManageAccess && <input
                            type="checkbox"
                            checked={selectedNormIds.includes(norm.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedNormIds(prev => [...prev, norm.id]);
                              } else {
                                setSelectedNormIds(prev => prev.filter(id => id !== norm.id));
                              }
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer mt-1 shrink-0"
                          />}
                          <div>
                            <div className="flex flex-wrap gap-1 mb-1">
                              <span className="inline-block px-2 py-0.5 bg-indigo-100 text-indigo-700 text-[10px] font-bold rounded-md uppercase">
                                {norm.category}
                              </span>
                              {(() => {
                                const resolvedCats = getResolvedNormWorkCategories(norm, activeWorkVolumes);
                                const expanded = expandedNormTagIds.has(norm.id);
                                const hiddenCount = Math.max(0, resolvedCats.length - 1);
                                return (
                                  <>
                                    {resolvedCats.map((wCat, wIdx) => (
                                      <span
                                        key={`${wCat}-${wIdx}`}
                                        className={`px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold rounded-md ${wIdx > 0 && !expanded ? 'hidden sm:inline-block' : 'inline-block'}`}
                                      >
                                        🏗️ {wCat}
                                      </span>
                                    ))}
                                    {hiddenCount > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setExpandedNormTagIds((current) => {
                                          const next = new Set(current);
                                          if (next.has(norm.id)) next.delete(norm.id);
                                          else next.add(norm.id);
                                          return next;
                                        })}
                                        className="sm:hidden inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-extrabold text-slate-600 active:scale-95"
                                        aria-expanded={expanded}
                                        title={expanded ? 'Thu gọn hạng mục' : 'Xem thêm hạng mục'}
                                      >
                                        {expanded ? 'Thu gọn' : `+${hiddenCount}`}
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                            <h4 className="text-xs font-bold text-slate-900 leading-snug">{norm.materialName}</h4>
                          </div>
                        </div>
                        {hasManageAccess && <div className="flex items-center gap-1 shrink-0 justify-end">
                          {canReorderNorms && <MoveOrderControls
                            label={'Sắp xếp ' + norm.materialName}
                            showDragHandle
                            onMoveUp={() => { if (normIndex > 0) moveVisibleNorm(norm.id, sortedFilteredNorms[normIndex - 1].id); }}
                            onMoveDown={() => { if (normIndex + 1 < sortedFilteredNorms.length) moveVisibleNorm(norm.id, sortedFilteredNorms[normIndex + 1].id); }}
                            disableUp={normIndex === 0}
                            disableDown={normIndex === sortedFilteredNorms.length - 1}
                          />}
                          <button type="button" onClick={() => void handleOpenEdit(norm)}
                             className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-indigo-700 transition-colors hover:bg-indigo-50 hover:text-indigo-800"
                             title="Sửa định mức" aria-label={`Sửa định mức ${norm.materialName}`}><Edit3 className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => setDeletingNormTarget(norm)}
                             className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700"
                             title="Xóa định mức" aria-label={`Xóa định mức ${norm.materialName}`}><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>}
                      </div>

                      {/* Norm details grid */}
                      <div className="grid grid-cols-3 gap-1.5 bg-white p-2 rounded-xl border border-slate-100 text-[11px]">
                        <div>
                          <p className="text-[10px] text-slate-400 font-semibold uppercase">Đơn vị tính</p>
                          <p className="font-bold text-slate-800">{norm.unit}</p>
                          <p className="text-[10px] text-indigo-700">KL/đơn vị: {norm.kgPerUnit == null ? '—' : `${formatAdaptiveDecimal(norm.kgPerUnit)} kg`}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400 font-semibold uppercase">Nhu cầu vật tư theo định mức</p>
                          <p className="font-bold text-indigo-600">{formatAdaptiveDecimal(norm.quotaQuantity)} {norm.unit}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400 font-semibold uppercase">Định mức vật tư / đơn vị</p>
                          <p className="font-semibold text-slate-700">
                            {norm.unitNormPerM2 !== undefined && norm.unitNormPerM2 !== null
                              ? `${formatAdaptiveDecimal(norm.unitNormPerM2)} ${norm.unit}/${norm.normBasisUnit || 'm²'}`
                              : 'Chưa nhập'}
                          </p>
                        </div>
                      </div>

                      {/* Stock vs Quota Progress */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] font-bold">
                          <span className="text-slate-500">Thực tế đã nhập: <strong className="text-slate-800">{formatDecimal(actualStock)} {norm.unit}</strong></span>
                          <span className={isExceeded ? 'text-amber-600' : 'text-emerald-600'}>
                            {percent}% định mức
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              isExceeded ? 'bg-amber-500' : percent >= 90 ? 'bg-emerald-500' : 'bg-indigo-500'
                            }`}
                            style={{ width: `${Math.min(100, percent)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Add / Edit Form */
          <form onSubmit={handleSubmit} data-hnl-pc-v32-region="norm-editor" data-hnl-norm-editor="true" className="mx-auto w-full max-w-3xl lg:max-w-none flex-1 overflow-y-auto space-y-3.5 pr-1 text-xs" onChangeCapture={() => setMaterialDraftDirty(true)}>
            <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <span className="font-bold text-slate-800">
                {mode === 'add' ? 'Tạo định mức mới' : 'Cập nhật định mức vật tư'}
              </span>
              <button
                type="button"
                onClick={() => setMode('list')}
                className="text-slate-500 hover:text-slate-800 font-bold underline text-[11px]"
              >
                Quay lại
              </button>
            </div>

            {/* Single column on mobile; paired core fields fill the equipment-sized desktop dialog. */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
            {/* Category Select */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Chủng loại vật tư công trình *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500"
              >
                {materialCategoryOptions.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value="khac">Chủng loại khác (Nhập tùy chỉnh)</option>
              </select>
              {category === 'khac' && (
                <input
                  type="text"
                  placeholder="Nhập tên chủng loại mới (VD: Vật tư điện, Vật tư sơn...)"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 mt-2 bg-white focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            {/* Work Category Select (Hạng Mục Thi Công Căn Hộ) */}
            <div>
              <label className="block font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                <span>Hạng mục thi công áp dụng *</span>
                <span className="text-[10px] text-indigo-600 font-bold">(Chọn một hoặc nhiều hạng mục)</span>
              </label>
              
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 max-h-48 overflow-y-auto">
                {Array.from(new Set([...workCategoriesList,...workCategories])).map((wCat) => {
                  const isChecked=workCategories.includes(wCat);
                  const parentIds=parentIdsFor(wCat);
                  const parentLabel=materialCategoryLabel(wCat,activeWorkVolumes);
                  const parentId=parentIds.length===1?parentIds[0]:'';
                  const children=parentId?catalogRows.filter(row=>row.parentId===parentId&&!row.archived).slice().sort((a,b)=>a.name.localeCompare(b.name,'vi',{numeric:true})): [];
                  const available=children.map(row=>row.id);
                  const choice=materialChildSelection(childSelection,parentId);
                  const expanded=expandedChildParents.has(wCat);
                  const stale=choice.mode==='invalid'||(choice.mode==='subset'&&choice.ids.some(id=>!available.includes(id)));
                  const hasDisclosure=children.length>0||stale;
                  return (
                    <div key={wCat} data-hnl-material-child-parent={parentId||undefined} className="rounded-lg">
                      <div className="flex items-start gap-1 p-1.5 hover:bg-white rounded-lg">
                        {hasDisclosure?<button type="button" aria-label={`${expanded?'Thu gọn':'Mở'} hạng mục con ${parentLabel}`} aria-expanded={expanded} onClick={()=>setExpandedChildParents(prev=>{const next=new Set(prev);if(next.has(wCat))next.delete(wCat);else next.add(wCat);return next;})} className="mt-0.5 shrink-0 p-0.5 rounded text-slate-500">
                          <ChevronDown data-open={expanded} className="hnl-disclosure-chevron h-4 w-4" aria-hidden="true" />
                        </button>:<span className="w-5 shrink-0" aria-hidden="true"/>}
                        <label className="flex min-w-0 flex-1 items-start gap-2.5 cursor-pointer text-xs font-semibold text-slate-700">
                          <input type="checkbox" checked={isChecked} onChange={e=>toggleParent(wCat,e.target.checked)} className="mt-0.5 shrink-0 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 w-4 h-4"/>
                          <span className="min-w-0 break-words">{parentLabel}</span>
                        </label>
                      </div>
                      {isChecked&&parentIds.length===0&&activeWorkVolumes.length>0&&<p className="ml-7 text-[10px] text-amber-700">Liên kết cũ chưa xác định. Bỏ chọn và chọn lại đúng hạng mục.</p>}
                      {isChecked&&parentIds.length>1&&<p className="ml-7 text-[10px] text-amber-700">Tên hạng mục chính trùng, chưa thể chọn mục con theo ID.</p>}
                      {expanded&&hasDisclosure&&<div data-hnl-material-child-list={parentId} className="ml-7 pl-2 border-l border-slate-200 space-y-0.5">
                        {children.map(child=>{
                          const checked=isChecked&&(choice.mode==='all'||choice.mode==='subset'&&choice.ids.includes(child.id));
                          return <label key={child.id} className="flex items-start gap-2.5 p-1.5 hover:bg-white rounded-lg text-xs font-normal text-slate-700 cursor-pointer">
                            <input type="checkbox" data-hnl-material-child-id={child.id} checked={checked} disabled={!canEditChildren} onChange={e=>toggleChild(wCat,parentId,child.id,available,e.target.checked)} className="mt-0.5 shrink-0 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 w-4 h-4"/>
                            <span className="min-w-0 break-words">{child.name}</span>
                          </label>;
                        })}
                        {isChecked&&stale&&<div className="text-[10px] text-amber-700 px-1.5 py-1">Có lựa chọn hạng mục con chưa xác định. {canEditChildren&&<button type="button" className="underline font-bold" onClick={()=>{setChildSelection(prev=>{const next={...prev};delete next[parentId];return next;});setMaterialDraftDirty(true);}}>Tích hết</button>}</div>}
                      </div>}
                    </div>
                  );
                })}
                {!canEditChildren&&catalogScope&&<p className="text-[10px] text-slate-500 px-1.5">Khi danh mục con đồng bộ xong mới cho thay đổi lựa chọn.</p>}
              </div>
              {workCategories.length === 0 && (
                <p className="text-[10px] text-rose-500 font-bold mt-1">⚠️ Vui lòng chọn ít nhất 1 hạng mục thi công liên kết.</p>
              )}
            </div>

            {/* Material Name */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tên Vật Tư Chi Tiết *</label>
              <input
                type="text"
                placeholder="VD: Tấm thạch cao tiêu chuẩn Gyproc 9mm"
                value={materialName}
                onChange={(e) => setMaterialName(e.target.value)}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            {/* Unit Select */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tên đơn vị tính (ĐVT) *</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500"
              >
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
                <option value="khac">Đơn vị tính khác (Nhập tự do)</option>
              </select>
              {unit === 'khac' && (
                <input
                  type="text"
                  placeholder="Nhập tên ĐVT mới (VD: Can, Cuộn, Cặp...)"
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 mt-2 bg-white focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            </div>

            <label className="block text-xs font-bold text-slate-700">
              Khối lượng/đơn vị (kg) · Không bắt buộc
              <ExpressionDisplayInput resolvedValue={evaluateWarehouseOrderInput(kgPerUnitText, 'kgPerUnit')} value={kgPerUnitText}
                onChange={event => setKgPerUnitText(event.target.value)}
                placeholder="Ví dụ: 0,65 kg/Thanh" aria-label="Khối lượng mỗi đơn vị vật tư tính bằng kg"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-semibold text-slate-800" />
              <span className="mt-1 block text-[10px] font-normal text-slate-500">
                Tự lấy vào Đặt hàng theo đúng tên + ĐVT; không ảnh hưởng định mức hoặc tồn kho.
              </span>
            </label>

            {/* Quotas Input Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:items-start">
              <div className="flex flex-col">
                <div className="flex items-start justify-between gap-2 mb-1 sm:min-h-[2.75rem]">
                  <label className="block font-bold text-slate-700 leading-tight pt-0.5">Nhu cầu vật tư theo định mức</label>
                  <span className="text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5">Tự tính</span>
                </div>
                <div className="w-full border border-slate-200 rounded-xl p-2.5 font-black text-indigo-700 bg-slate-50 min-h-[41px] flex items-center">
                  {computedAutoQuota !== null ? `${formatDecimal(computedAutoQuota)} ${unit === 'khac' ? customUnit : unit}` : '0'}
                </div>
                <span className="text-[10px] text-slate-500 mt-1 block leading-4">
                  Tự động = Σ(Khối lượng kế hoạch hạng mục × Định mức riêng/chung). Không nhập tay để tránh hai nguồn dữ liệu.
                </span>
              </div>
              <div className="flex flex-col">
                <div className="flex items-start justify-between gap-2 mb-1 sm:min-h-[2.75rem]">
                  <label className="block font-bold text-slate-700 leading-tight pt-0.5">Định mức vật tư / đơn vị (không bắt buộc)</label>
                  <div className="flex items-center gap-1 shrink-0">
                    {evaluateMathExpression(unitNormPerM2Str) !== null && /[+\-*/xX×:÷]/.test(unitNormPerM2Str) && (
                      <span className="text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded text-[10px] font-extrabold">
                        = {formatAdaptiveDecimal(evaluateMathExpression(unitNormPerM2Str))}
                      </span>
                    )}
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={commitGeneralNormFormula}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px] font-extrabold hover:bg-indigo-100"
                      title="Tính công thức đang nhập"
                    >
                      <Calculator className="w-3 h-3" /> Tính
                    </button>
                  </div>
                </div>
                <ExpressionDisplayInput
                  type="text"
                  placeholder="VD: 0.35 hoặc 1/2.88"
                  value={unitNormPerM2Str}
                  onChange={(e) => {
                    const typedVal = e.target.value;
                    setUnitNormPerM2Str(typedVal);
                    const parsed = parseInteractiveNumericInput(typedVal);
                    if (typedVal === '') setUnitNormPerM2('');
                    else if (parsed !== null) setUnitNormPerM2(parsed);
                  }}
                  onBlur={() => {
                    if (unitNormPerM2Str.trim()) commitGeneralNormFormula();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitGeneralNormFormula();
                    }
                  }}
                  className="w-full border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">{hasMixedBasisUnits ? 'Đang chọn nhiều ĐVT nguồn: hãy nhập định mức riêng theo từng hạng mục.' : `Ví dụ: 0,35 ${unit === 'khac' ? customUnit : unit} / ${Object.values(selectedWorkCategoryUnits)[0] || 'm²'}`}</span>
              </div>
            </div>

            {/* Specific Norm overrides for each selected work category */}
            {workCategories.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="text-xs font-extrabold text-indigo-700 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Định mức riêng cho từng hạng mục thi công (tùy chọn)</span>
                </div>
                <p className="text-[10px] text-slate-500 font-medium">Nếu có định mức khác nhau, hãy nhập riêng tại đây (mặc định sẽ dùng định mức chung ở trên):</p>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {workCategories.map(cat => {
                    return (
                      <div key={cat} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white border border-slate-100 rounded-lg p-2">
                        <span className="text-[11px] font-bold text-slate-700 whitespace-normal break-words sm:max-w-[180px]">{materialCategoryLabel(cat,activeWorkVolumes)}<span className="ml-1 text-[9px] text-slate-400">/{selectedWorkCategoryUnits[cat] || "m²"}</span></span>
                        <div className="flex items-center gap-1 shrink-0 justify-end">
                          <input
                            type="text"
                            placeholder="Mặc định"
                            value={workCategoryNormsStr[cat] !== undefined ? workCategoryNormsStr[cat] : ''}
                            onChange={(e) => {
                              const typedVal = e.target.value;
                              setWorkCategoryNormsStr(prev => ({
                                ...prev,
                                [cat]: typedVal
                              }));

                              const parsed = parseInteractiveNumericInput(typedVal);
                              const val = typedVal === '' ? undefined : parsed ?? undefined;
                              setWorkCategoryNorms(prev => {
                                const next = { ...prev };
                                if (val === undefined || !Number.isFinite(val)) {
                                  delete next[cat];
                                } else {
                                  next[cat] = val;
                                }
                                return next;
                              });
                            }}
                            onBlur={() => {
                              if ((workCategoryNormsStr[cat] || '').trim()) commitCategoryNormFormula(cat);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitCategoryNormFormula(cat);
                              }
                            }}
                            className="w-20 border border-slate-200 rounded px-1.5 py-1 text-right font-bold text-xs text-indigo-600 focus:ring-1 focus:ring-indigo-500"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => commitCategoryNormFormula(cat)}
                            className="p-1 rounded-md border border-indigo-100 bg-indigo-50 text-indigo-600 hover:bg-indigo-100"
                            title="Tính công thức định mức riêng"
                          >
                            <Calculator className="w-3 h-3" />
                          </button>
                          <span className="text-[10px] text-slate-400 font-bold">/{unit === 'khac' ? customUnit : unit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Notes */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Ghi chú / Tiêu chuẩn kỹ thuật</label>
              <textarea
                placeholder="VD: Quy cách 1220x2440mm, độ dày 9mm, chuẩn ASTM..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Submit Action */}
            <div data-hnl-pc-v35-actions="norm-save" className={`pt-2 grid gap-2 ${mode === 'edit' ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {mode === 'add' && (
                <button
                  type="submit"
                  name="submitMode"
                  value="continue"
                  className="py-3 border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold rounded-xl active:scale-95 transition-all"
                >
                  Lưu & thêm tiếp
                </button>
              )}
              <button
                type="submit"
                name="submitMode"
                value="close"
                className="py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                {mode === 'edit' ? 'Lưu thay đổi' : 'Lưu & đóng'}
              </button>
            </div>
          </form>
        )}
      </div>

      <CatalogTemplatePickerModal
        open={showNormTemplatePicker}
        onClose={() => setShowNormTemplatePicker(false)}
        currentProjectId={currentProjectId}
        currentItems={activeMaterialNorms}
        kind="materialNorms"
        title="Lấy Định mức vật tư từ công trình/mẫu"
        onImport={async (rows) => {
          if (!hasManageAccess || !onImportNorms) return;
          const targetWorksByName = new Map<string, WorkVolume[]>();
          activeWorkVolumes.forEach((work) => {
            const key = String(work.title || '').trim().toLocaleLowerCase('vi-VN');
            if (!key) return;
            targetWorksByName.set(key, [...(targetWorksByName.get(key) || []), work]);
          });
          const merged = [...activeMaterialNorms];
          const skipped: string[] = [];
          let changed = false;

          for (const row of rows) {
            const source = row.item as MaterialNorm;
            const sourceNames = Array.from(new Set([
              ...(Array.isArray(source.workCategories) ? source.workCategories : []),
              ...(source.workCategory ? [source.workCategory] : []),
            ].map((name) => String(name || '').trim()).filter(Boolean)));
            const targetWorks: WorkVolume[] = [];
            const unresolvedNames: string[] = [];
            sourceNames.forEach((name) => {
              const candidates = targetWorksByName.get(name.toLocaleLowerCase('vi-VN')) || [];
              const uniqueByCanonicalId = Array.from(new Map(
                candidates.map((work) => [String(work.workCategoryId || work.id), work] as [string, WorkVolume]),
              ).values());
              if (uniqueByCanonicalId.length !== 1) {
                unresolvedNames.push(`${name}${uniqueByCanonicalId.length > 1 ? ' (trùng tên)' : ' (không có)'}`);
                return;
              }
              targetWorks.push(uniqueByCanonicalId[0]);
            });
            if (unresolvedNames.length) {
              skipped.push(`${source.materialName}: Hạng mục ${unresolvedNames.join(', ')}`);
              continue;
            }

            const targetIds = targetWorks.map((work) => String(work.workCategoryId || work.id));
            const normalizedUnit = normalizeUnit(source.unit) || source.unit;
            const existingIndex = merged.findIndex((norm) =>
              norm.materialName.trim().toLocaleLowerCase('vi-VN') === String(source.materialName || '').trim().toLocaleLowerCase('vi-VN')
              && (normalizeUnit(norm.unit) || norm.unit) === normalizedUnit
            );

            const remappedNormsById: Record<string, number> = {};
            targetWorks.forEach((work) => {
              const name = String(work.title || '').trim();
              const sourceIdIndex = sourceNames.findIndex((candidate) => candidate.toLocaleLowerCase('vi-VN') === name.toLocaleLowerCase('vi-VN'));
              const sourceId = sourceIdIndex >= 0 ? source.workCategoryIds?.[sourceIdIndex] : undefined;
              const value = source.workCategoryNorms?.[name]
                ?? (sourceId ? source.workCategoryNormsById?.[sourceId] : undefined)
                ?? source.unitNormPerM2;
              if (value !== undefined && Number.isFinite(Number(value))) remappedNormsById[String(work.workCategoryId || work.id)] = Number(value);
            });

            if (existingIndex >= 0) {
              const existing = merged[existingIndex];
              const names = Array.from(new Set([...(existing.workCategories || (existing.workCategory ? [existing.workCategory] : [])), ...sourceNames]));
              const ids = Array.from(new Set([...(existing.workCategoryIds || (existing.workCategoryId ? [existing.workCategoryId] : [])), ...targetIds]));
              merged[existingIndex] = {
                ...existing,
                workCategories: names,
                workCategoryIds: ids,
                workCategory: names[0],
                workCategoryId: ids[0],
                workCategoryNorms: { ...(existing.workCategoryNorms || {}), ...(source.workCategoryNorms || {}) },
                workCategoryNormsById: { ...(existing.workCategoryNormsById || {}), ...remappedNormsById },
                unitNormPerM2: existing.unitNormPerM2 ?? source.unitNormPerM2,
                notes: [existing.notes, source.notes].filter(Boolean).join(' · '),
                updatedAt: Date.now(),
              };
              changed = true;
            } else {
              const id = createEntityId('norm-template');
              merged.push({
                ...source,
                workCategoryChildCatalogIdsById: {},
                id,
                materialId: resolveNormMaterialId({ id, materialName: source.materialName, unit: normalizedUnit }),
                unit: normalizedUnit,
                workCategories: sourceNames,
                workCategoryIds: targetIds,
                workCategory: sourceNames[0],
                workCategoryId: targetIds[0],
                workCategoryNormsById: remappedNormsById,
                quotaQuantity: 0,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                revision: 1,
                deletedAt: null,
              });
              changed = true;
            }
          }

          if (skipped.length) {
            alert('Một số định mức chưa được lấy vì Hạng mục ở công trình hiện tại đang thiếu hoặc trùng tên nên không thể remap an toàn:\n' + skipped.map((item) => '• ' + item).join('\n') + '\n\nHãy bổ sung hoặc làm rõ Hạng mục thi công, sau đó lấy lại Định mức.');
          }
          if (changed) onImportNorms(collectMaterialNormUpserts(activeMaterialNorms, merged));
        }}
      />

      {/* Delete Confirmation Modal Overlay */}
      {hasManageAccess && deletingNormTarget && (
        <ViewportModalPortal>
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[330] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-5 max-w-xs w-full space-y-4 border border-slate-100 shadow-2xl text-center">
            <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Xác nhận xóa định mức</h3>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn xóa định mức <strong className="text-slate-800">{deletingNormTarget.materialName}</strong>?
              </p>
              <p className="text-[11px] text-indigo-600 mt-1 font-medium">💡 Thao tác này có thể Hoàn tác.</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={normDeleteBusy}
                onClick={() => setDeletingNormTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={normDeleteBusy}
                onClick={async () => {
                  if (normDeleteBusy) return;
                  setNormDeleteBusy(true);
                  try {
                    if (await onDeleteNorm(deletingNormTarget.id)) setDeletingNormTarget(null);
                  } finally { setNormDeleteBusy(false); }
                }}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs shadow"
              >
                {normDeleteBusy ? 'Đang kiểm tra Cloud...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}
    </div>
    </ViewportModalPortal>
  );
};
