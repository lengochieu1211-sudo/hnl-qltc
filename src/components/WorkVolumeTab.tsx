import { doc, getDocFromServer } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from '../lib/firebase';
import { WorkVolumeFormActionButton, workVolumeInlineActionClass } from './WorkVolumeFormActionButton';
import { ProjectChildRateQuickGrid } from './ProjectChildRateQuickGrid';
import { ProjectChildCatalogPanel } from './ProjectChildCatalogPanel';
import { WorkVolumeProgressValue } from './WorkVolumeProgressValue';
import { readChildDetailView, type ChildDetailView } from './ProjectChildProgressDetail';
import { TableRowNumberHeader, TableRowNumberCell } from './TableRowNumber';
import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import { ExpressionDisplayInput } from './ExpressionDisplayInput';
import { DesktopWorkspaceMetrics } from './DesktopWorkspaceMetrics';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { assertSafeExcelImportFile, readExcelFormulaByHeaders } from '../utils/excelImportUtils';
import { 
  BarChart3, 
  TrendingUp, 
  CheckCircle2, 
  Clock, 
  Plus, 
  Coins, 
  Building,
  Edit2,
  Trash2,
  FileText,
  FileSpreadsheet,
  Download,
  Upload,
  ChevronDown,
  Calendar,
  AlertTriangle,
  Bell,
  ArrowUpDown,
  Eye,
  X,
  Layers3,
  Search,
  Copy
} from 'lucide-react';
import { WorkVolume, CategoryType, FloorPlan, RoomProgressItem, TeamInfo } from '../types';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDecimal, formatVND, evaluateMathExpression, hasMathExpression, useFormatSettings, parseVietnameseNumber, parseExcelNumber } from '../utils/numberUtils';
import { getTodayDateString, addDaysToDateString, formatDateVN, calculateDiffDays } from '../utils/dueDateUtils';
import { getCurrentUserRole, canViewFinancials, canManageWorkVolumeStructure, UserRole } from '../utils/securityUtils';
import { normalizeUnit, unitKey } from '../utils/unitUtils';
import { createEntityId } from '../utils/idUtils';
import { planWorkVolumeCopies } from '../utils/crossProjectCatalogCopy';
import { canonicalWorkCategoryId, validateWorkVolumeCatalog } from '../utils/linkageIntegrity';
import { buildWorkVolumeSelectedTeamMatcher, computeWorkVolumeDetailBreakdown } from '../utils/workVolumeComputation';
import type {ProjectProgressWeightContext} from '../utils/workVolumeComputation';
import { progressDisplayPair,roomProgressDisplayPair,summarizeRoomProgressDisplay,summarizeWorkVolumeProgress,progressOriginalQuantityDetail,type ProgressUnitSummary } from '../utils/workVolumeProgressDisplay';
import {
  getStructureGroupName,
  normalizeStructureGroupConfig,
  resolveFloorStructureGroupId,
  type ProjectStructureConfig,
} from '../utils/structureGroupUtils';

import { QuickSortBar } from './QuickSortBar';
import { QuickViewBar, QuickViewSortToolbar } from './QuickViewSortToolbar';
import { useViewPreferences } from '../hooks/useViewPreferences';
import { MoveOrderControls } from './MoveOrderControls';
import { compareWorkVolumeManualOrder } from '../utils/catalogDisplayOrder';
import { DataManagementMenu } from './DataManagementMenu';
import { AddSourceMenu } from './AddSourceMenu';
import type { QuickGridColumn, QuickGridRow } from './QuickEditGridModal';
const LazyQuickEditGridModal = React.lazy(() => import('./QuickEditGridModal').then((m) => ({ default: m.QuickEditGridModal })));
const LazyCatalogTemplatePickerModal = React.lazy(() => import('./CatalogTemplatePickerModal').then((m) => ({ default: m.CatalogTemplatePickerModal })));

const VOLUME_VIEW_LABELS = { card: 'Thẻ', list: 'Danh sách', details: 'Chi tiết' } as const;
const WORK_CATEGORY_SUGGESTIONS = ['Trần', 'Vách', 'Trần & Vách', 'Cửa', 'Khác'];
const GLOBAL_WORK_SCOPE_LABEL = 'Toàn công trình';
const isGlobalWorkScopeText = (value: unknown): boolean => {
  const normalized = String(value || '').trim().toLocaleLowerCase('vi-VN');
  return !normalized || ['toàn công trình', 'toàn nhà', 'công trình', 'all', 'tất cả'].includes(normalized);
};

const inferWorkCategoryGroup = (rawTitle: string): string => {
  const normalized = rawTitle
    .trim()
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!normalized) return '';
  const hasCeiling = /(^|\s)(tran|ceiling)(\s|$)/.test(normalized);
  const hasWall = /(^|\s)(vach|tuong|wall)(\s|$)/.test(normalized);
  if (hasCeiling && hasWall) return 'Trần & Vách';
  if (hasCeiling) return 'Trần';
  if (hasWall) return 'Vách';
  if (/(^|\s)(cua|door)(\s|$)/.test(normalized)) return 'Cửa';
  return '';
};

interface WorkVolumeTabProps {
  isActive?: boolean;
  quickEditEnabled?: boolean;
  workVolumes: WorkVolume[];
  loadChildReportCatalog?:()=>Promise<import('../utils/projectChildCatalog').ChildCatalogBackupProject>;
  progressWeights?:ProjectProgressWeightContext;
  weightUnavailable?:boolean;
  floorPlans?: FloorPlan[];
  roomProgressList?: RoomProgressItem[];
  teams?: TeamInfo[];
  structureConfig: ProjectStructureConfig;
  projectName?: string;
  currentProjectId?: string;
  catalogAdminEnabled?: boolean;
  onCatalogRatesChanged?: () => void;
  onOpenCatalogLegacyRates?: (parentId:string) => void;
  userRole?: UserRole;
  onAddWorkVolume: (item: Omit<WorkVolume, 'id'>) => void;
  onSaveWorkVolume?: (item: Omit<WorkVolume, 'id'> & { id?: string }) => void;
  onImportWorkVolumes?: (items: WorkVolume[]) => boolean;
  onUpdateActualVolume: (id: string, newActual: number) => void;
  onDeleteWorkVolume: (id: string) => void;
  onDeleteMultipleWorkVolumes?: (ids: string[]) => void;
  /** ADMIN-only persistent ordering; ids are the entire current visible subset. */
  onReorderWorkVolumes?: (visibleOrderedIds: string[]) => void;
  onOpenExportPdf?: () => void;
  onOpenRoomFromDetail?: (roomId: string, floorId: string) => void;
  onExportExcel?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export const WorkVolumeTab: React.FC<WorkVolumeTabProps> = ({
  isActive = true,
  quickEditEnabled = true,
  workVolumes,
  progressWeights,weightUnavailable=false,loadChildReportCatalog,
  floorPlans = [],
  roomProgressList = [],
  teams = [],
  structureConfig,
  projectName,
  currentProjectId,
  catalogAdminEnabled = false,
  onCatalogRatesChanged,
  onOpenCatalogLegacyRates,
  userRole,
  onAddWorkVolume,
  onSaveWorkVolume,
  onImportWorkVolumes,
  onUpdateActualVolume,
  onDeleteWorkVolume,
  onDeleteMultipleWorkVolumes,
  onReorderWorkVolumes,
  onOpenExportPdf,
  onOpenRoomFromDetail,
  onExportExcel,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}) => {
  const { t } = useLanguage();
  const weightedBreakdowns=useMemo<Map<string,ReturnType<typeof computeWorkVolumeDetailBreakdown>>>(()=>{
    const out=new Map<string,ReturnType<typeof computeWorkVolumeDetailBreakdown>>();
    if(progressWeights?.configs.size)for(const row of workVolumes)
      if(progressWeights.configs.has(row.workCategoryId||row.id))out.set(row.id,computeWorkVolumeDetailBreakdown(row,workVolumes,roomProgressList,floorPlans,undefined,progressWeights));
    return out;
  },[progressWeights,workVolumes,roomProgressList,floorPlans]);
  const progressEquivalent=(item:WorkVolume)=>weightedBreakdowns.get(item.id)?.totalProgressEquivalentActual??item.actual;
  const progressPair=(item:WorkVolume)=>progressDisplayPair(item.planned,progressEquivalent(item));
  const progressPercent=(item:WorkVolume)=>progressPair(item).percent;
  const hasWeighted=(item:WorkVolume)=>Boolean(weightedBreakdowns.get(item.id)?.weightedRows || weightedBreakdowns.get(item.id)?.fallbackRows);
  const hasAnyWeighted=Array.from(weightedBreakdowns.values() as Iterable<ReturnType<typeof computeWorkVolumeDetailBreakdown>>).some(info=>Boolean(info.weightedRows || info.fallbackRows));
  const weightDetail=(item:WorkVolume)=>{
    const p=progressPair(item);
    if(!hasWeighted(item))return undefined;
    return progressOriginalQuantityDetail(item.actual,p.actual,item.unit,formatDecimal);
  };
  const weightWarning=(item:WorkVolume)=>{
    const count=weightedBreakdowns.get(item.id)?.fallbackRows;
    return count?<span className="block text-[10px] font-normal text-slate-500">{count} căn cần đối chiếu</span>:null;
  };

  const [volumeQuickTab,setVolumeQuickTab]=useState('volume');
  const [catalogParent,setCatalogParent]=useState<WorkVolume>();
  const [catalogRestore,setCatalogRestore]=useState<{key:string;view:ChildDetailView}>();
  const [pendingCatalogParent,setPendingCatalogParent]=useState<{projectId:string;categoryId:string;uid:string;started:number}>();
  const catalogReturnFocus=useRef<HTMLElement|null>(null);
  const openCatalogAfterSubmit=useRef(false);
  useEffect(()=>{setCatalogParent(undefined);setCatalogRestore(undefined);setPendingCatalogParent(undefined);},[currentProjectId,isActive]);
  useEffect(()=>{
    if(!pendingCatalogParent)return;
    let active=true;let timer:ReturnType<typeof setTimeout>|undefined;
    const pending=pendingCatalogParent;
    const check=async()=>{
      if(!active)return;
      if(!isActive||pending.projectId!==currentProjectId||pending.uid!==getCurrentRealFirebaseUser()?.uid){setPendingCatalogParent(undefined);return;}
      const local=workVolumes.filter(row=>!row.deletedAt&&row.workCategoryId===pending.categoryId);
      if(local.length===1){
        try{
          const snap=await getDocFromServer(doc(db,'projects',pending.projectId,'work_volumes',local[0].id));
          if(!active)return;
          if(snap.exists()&&snap.data().workCategoryId===pending.categoryId&&!snap.data().deleted&&!snap.data().deletedAt){setCatalogParent(local[0]);setPendingCatalogParent(undefined);return;}
        }catch{/* wait only for confirmation; no child writes */}
      }
      if(!active)return;
      if(Date.now()-pending.started>=20000){setPendingCatalogParent(undefined);alert('Chưa xác nhận hạng mục chính đã đồng bộ. Mở Hạng mục con từ danh sách sau khi đồng bộ; chưa tạo dữ liệu con.');return;}
      timer=setTimeout(check,1000);
    };
    void check();return()=>{active=false;if(timer)clearTimeout(timer);};
  },[pendingCatalogParent,currentProjectId,isActive,workVolumes]);
  const formCatalogActionClass = workVolumeInlineActionClass+' shrink-0 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 hover:bg-indigo-100';
  const catalogEntry=(item:WorkVolume,inForm=false)=>isActive&&currentProjectId&&<button type="button"
    data-hnl-child-catalog-entry={item.workCategoryId||item.id}
    aria-haspopup="dialog"
    className={inForm?formCatalogActionClass:workVolumeInlineActionClass}
    onClick={event=>{
      event.stopPropagation();
      const current=workVolumes.find(row=>!row.deletedAt&&row.id===item.id&&(row.workCategoryId||row.id)===(item.workCategoryId||item.id));
      if(current){catalogReturnFocus.current=event.currentTarget;setCatalogRestore(undefined);setCatalogParent(current);}
    }}>
    <Layers3 className="h-3 w-3 shrink-0" aria-hidden="true" />
    <span>Hạng mục con</span>
  </button>;
  const effectiveRole = userRole || getCurrentUserRole();
  const hasFinancialAccess = canViewFinancials(effectiveRole);
  const volumeExcelScope=JSON.stringify([currentProjectId,getCurrentRealFirebaseUser()?.uid||'',effectiveRole]);
  const volumeExcelScopeRef=useRef(volumeExcelScope);volumeExcelScopeRef.current=volumeExcelScope;
  const volumeReportWeightsRef=useRef({progressWeights,weightUnavailable});volumeReportWeightsRef.current={progressWeights,weightUnavailable};
  const hasStructureManageAccess = canManageWorkVolumeStructure(effectiveRole);

  // Select physical floor IDs, never a name that may be shared by multiple Khu/Khối.
  const floorOptions = useMemo(() => {
    const counts = new Map<string, number>();
    floorPlans.forEach((floor) => {
      const name = floor.floorName.trim().toLocaleLowerCase('vi-VN');
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return floorPlans.map((floor) => ({
      id: floor.id,
      label: (counts.get(floor.floorName.trim().toLocaleLowerCase('vi-VN')) || 0) > 1
        ? `${floor.floorName} [${floor.id}]`
        : floor.floorName,
    }));
  }, [floorPlans]);

  // Extract unique categories from workVolumes
  const availableCategories = useMemo(() => {
    const categories = new Set<string>();
    workVolumes.forEach((v) => {
      if (v.category && v.category.trim()) {
        categories.add(v.category.trim());
      }
    });
    return Array.from(categories);
  }, [workVolumes]);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [volumeView, setVolumeView] = useViewPreferences<keyof typeof VOLUME_VIEW_LABELS>('hnl:work-volume:view-mode:v1', VOLUME_VIEW_LABELS, 'card');
  const [volSortBy, setVolSortBy] = useState<'none' | 'title' | 'planned' | 'progress'>('none');
  const [volSortOrder, setVolSortOrder] = useState<'asc' | 'desc'>('asc');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingVolume, setEditingVolume] = useState<WorkVolume | null>(null);
  const [deletingVolumeTarget, setDeletingVolumeTarget] = useState<WorkVolume | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [isImportFromRoomsOpen, setIsImportFromRoomsOpen] = useState(false);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [selectedRoomIdsForImport, setSelectedRoomIdsForImport] = useState<string[]>([]);
  const normalizedStructureConfig = useMemo(() => normalizeStructureGroupConfig(structureConfig), [structureConfig]);
  const [detailVolumeTarget, setDetailVolumeTarget] = useState<WorkVolume | null>(null);
  const detailReturnViewRef = useRef<{ top: number; left: number; roomId: string } | null>(null);
  const [detailStructureGroupIds, setDetailStructureGroupIds] = useState<string[]>([]);
  const [detailFloorIds, setDetailFloorIds] = useState<string[]>([]);
  const [detailRoomIds, setDetailRoomIds] = useState<string[]>([]);
  const [detailTeamNames, setDetailTeamNames] = useState<string[]>([]);
  const [detailSortBy, setDetailSortBy] = useState<'floor' | 'room' | 'team' | 'assigned' | 'actual' | 'progress'>('floor');
  const [detailSortOrder, setDetailSortOrder] = useState<'asc' | 'desc'>('asc');
  const [detailSearch, setDetailSearch] = useState<string>('');
  const [showDetailStructureGroupPicker, setShowDetailStructureGroupPicker] = useState(false);
  const [showDetailFloorPicker, setShowDetailFloorPicker] = useState(false);
  const [showDetailRoomPicker, setShowDetailRoomPicker] = useState(false);
  const [showDetailTeamPicker, setShowDetailTeamPicker] = useState(false);
  const [showQuickEdit, setShowQuickEdit] = useState(false);
  const closeVolumeQuickEdit = () => { setVolumeQuickTab('volume'); setShowQuickEdit(false); };

  useEffect(() => {
    if (!isActive) return;
    try {
      const raw = sessionStorage.getItem('qlct_volume_detail_return_v1');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved?.restore) return;
      if (saved.projectId !== currentProjectId || Date.now() - Number(saved.createdAt || 0) > 15 * 60_000) {
        sessionStorage.removeItem('qlct_volume_detail_return_v1');
        return;
      }
      const item = workVolumes.find((value) => value.id === saved.volumeId && !value.deletedAt);
      if (!item) return;
      if(saved.childDetail){
        const view=readChildDetailView(saved.childDetail.view);
        if(view&&typeof saved.childDetail.key==='string'&&saved.childDetail.parentId===(item.workCategoryId||item.id)){
          setCatalogRestore({key:saved.childDetail.key,view});
          setCatalogParent(item);
          // A read-only user originally opened the catalog from main detail.
          setDetailVolumeTarget(saved.childDetail.fromParentDetail?item:null);
        }
        sessionStorage.removeItem('qlct_volume_detail_return_v1');
        return;
      }
      detailReturnViewRef.current = {
        top: Math.max(0, Number(saved.scrollTop) || 0),
        left: Math.max(0, Number(saved.scrollLeft) || 0),
        roomId: String(saved.fromRoomId || ''),
      };
      setDetailVolumeTarget(item);
      setDetailSearch(typeof saved.search === 'string' ? saved.search : '');
      setDetailStructureGroupIds(Array.isArray(saved.structureGroupIds) ? saved.structureGroupIds : []);
      setDetailFloorIds(Array.isArray(saved.floorIds) ? saved.floorIds : []);
      setDetailRoomIds(Array.isArray(saved.roomIds) ? saved.roomIds : []);
      setDetailTeamNames(Array.isArray(saved.teamNames) ? saved.teamNames : []);
      if (['floor', 'room', 'team', 'assigned', 'actual', 'progress'].includes(saved.sortBy)) setDetailSortBy(saved.sortBy);
      if (['asc', 'desc'].includes(saved.sortOrder)) setDetailSortOrder(saved.sortOrder);
      sessionStorage.removeItem('qlct_volume_detail_return_v1');
    } catch (_) { try { sessionStorage.removeItem('qlct_volume_detail_return_v1'); } catch (_) {} }
  }, [isActive, currentProjectId, workVolumes]);

  useEffect(() => {
    if (!isActive || !detailVolumeTarget || !detailReturnViewRef.current) return;
    const id = window.requestAnimationFrame(() => {
      const origin = detailReturnViewRef.current;
      if (!origin) return;
      const body = document.querySelector<HTMLElement>('[data-hnl-volume-detail-scrollbody="true"]');
      if (body) { body.scrollTop = origin.top; body.scrollLeft = origin.left; }
      const target = Array.from(document.querySelectorAll<HTMLElement>('[data-hnl-volume-detail-room]'))
        .find(node => node.dataset.hnlVolumeDetailRoom === origin.roomId);
      target?.focus({ preventScroll: true });
      detailReturnViewRef.current = null;
    });
    return () => window.cancelAnimationFrame(id);
  }, [isActive, detailVolumeTarget, detailSearch, detailSortBy, detailSortOrder]);

  const openRoomFromVolumeDetail = (roomId: string, floorId: string) => {
    if (!detailVolumeTarget || !onOpenRoomFromDetail || !currentProjectId) return;
    try {
      sessionStorage.setItem('qlct_volume_detail_return_v1', JSON.stringify({
        projectId: currentProjectId, volumeId: detailVolumeTarget.id,
        search: detailSearch, structureGroupIds: detailStructureGroupIds,
        floorIds: detailFloorIds, roomIds: detailRoomIds, teamNames: detailTeamNames,
        sortBy: detailSortBy, sortOrder: detailSortOrder,
        scrollTop: document.querySelector<HTMLElement>('[data-hnl-volume-detail-scrollbody="true"]')?.scrollTop ?? 0,
        scrollLeft: document.querySelector<HTMLElement>('[data-hnl-volume-detail-scrollbody="true"]')?.scrollLeft ?? 0,
        fromRoomId: roomId,
        createdAt: Date.now(), restore: false,
      }));
    } catch (_) { /* contextual navigation remains available */ }
    setDetailVolumeTarget(null);
    onOpenRoomFromDetail(roomId, floorId);
  };

  const openRoomFromChildDetail = (key:string,roomId:string,floorId:string,view:ChildDetailView) => {
    if (!catalogParent || !onOpenRoomFromDetail || !currentProjectId || !isActive) return;
    if(!roomProgressList.some(room=>room.id===roomId&&room.floorId===floorId&&!room.deletedAt))return;
    try{
      sessionStorage.setItem('qlct_volume_detail_return_v1',JSON.stringify({
        projectId:currentProjectId,volumeId:catalogParent.id,createdAt:Date.now(),restore:false,
        childDetail:{key,parentId:catalogParent.workCategoryId||catalogParent.id,view,fromParentDetail:detailVolumeTarget?.id===catalogParent.id},
      }));
    }catch{/* preserve the existing map navigation even when session storage is unavailable */}
    setCatalogParent(undefined);setCatalogRestore(undefined);setDetailVolumeTarget(null);
    onOpenRoomFromDetail(roomId,floorId);
  };

  const quickEditFloorNameToIds = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!showQuickEdit) return map;
    floorPlans.forEach((floor) => {
      for (const token of [floor.floorName, `${floor.floorName} [${floor.id}]`, floor.id]) {
        const key = token.trim().toLocaleLowerCase('vi-VN');
        if (key) map.set(key, Array.from(new Set([...(map.get(key) || []), floor.id])));
      }
    });
    return map;
  }, [showQuickEdit, floorPlans]);

  const resolveQuickEditFloorIds = (raw: unknown): string[] => {
    if (isGlobalWorkScopeText(raw)) return [];
    const names = String(raw || '').split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
    const floorIds = names.map((name) => {
      const matches = quickEditFloorNameToIds.get(name.toLocaleLowerCase('vi-VN')) || [];
      if (matches.length !== 1) throw new Error(matches.length
        ? `Tên tầng “${name}” trùng tại nhiều khu. Dùng “Tên tầng [ID tầng]”.`
        : `Không tìm thấy tầng: ${name}`);
      return matches[0];
    });
    return Array.from(new Set(floorIds));
  };

  const quickEditRows = useMemo<QuickGridRow[]>(() => {
    if (!showQuickEdit) return [];
    return workVolumes.map((item) => {
    const ids = Array.from(new Set([...(item.floorIds || []), item.floorId || ''].filter(Boolean)));
    const floors = ids.map((id) => floorPlans.find((floor) => floor.id === id)).filter((floor): floor is FloorPlan => Boolean(floor));
    const groupNames = Array.from(new Set(floors.map((floor) =>
      getStructureGroupName(resolveFloorStructureGroupId(floor, normalizedStructureConfig), normalizedStructureConfig)
    ).filter(Boolean)));
    return {
      __rowKey: item.id,
      __recordId: item.id,
      title: item.title,
      structureGroups: groupNames.join(', '),
      floors: floors.length ? floors.map((floor) => {
        const duplicate = floorPlans.filter((candidate) => candidate.floorName.trim().toLocaleLowerCase('vi-VN') === floor.floorName.trim().toLocaleLowerCase('vi-VN')).length > 1;
        return duplicate ? `${floor.floorName} [${floor.id}]` : floor.floorName;
      }).join(', ') : (item.floor || GLOBAL_WORK_SCOPE_LABEL),
      category: item.category,
      planned: item.inputExpressions?.planned || item.planned,
      actual: item.actual,
      unit: item.unit,
      unitPrice: hasFinancialAccess ? (item.inputExpressions?.unitPrice || item.unitPrice) : '',
      dueDate: item.dueDate || '',
    };
  });
  }, [showQuickEdit, workVolumes, floorPlans, normalizedStructureConfig, hasFinancialAccess]);

  const quickEditColumns = useMemo<QuickGridColumn[]>(() => {
    if (!showQuickEdit) return [];
    const columns: QuickGridColumn[] = [
      { key: 'title', label: 'Hạng mục thi công', editable: hasStructureManageAccess, required: true, width: 230 },
      { key: 'structureGroups', label: normalizedStructureConfig.label || 'Khu/Khối', editable: false, width: 150 },
      {
        key: 'floors',
        label: 'Tầng / Vị trí',
        editable: hasStructureManageAccess,
        required: false,
        width: 190,
        validate: (value) => {
          if (isGlobalWorkScopeText(value)) return null;
          const names = String(value || '').split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
          const invalid = names.find((name) => (quickEditFloorNameToIds.get(name.toLocaleLowerCase('vi-VN')) || []).length !== 1);
          if (!invalid) return null;
          const matches = quickEditFloorNameToIds.get(invalid.toLocaleLowerCase('vi-VN')) || [];
          return matches.length > 1 ? `Trùng tên tầng “${invalid}”: nhập “Tên tầng [ID tầng]”` : `Không tìm thấy tầng: ${invalid}`;
        },
      },
      { key: 'category', label: 'Nhóm hạng mục', editable: hasStructureManageAccess, required: true, width: 160 },
      { key: 'planned', label: 'Khối lượng kế hoạch', editable: hasStructureManageAccess, type: 'number', allowExpression: true, required: true, width: 150, validate: (value) => { const parsed = evaluateMathExpression(String(value ?? '')); return parsed !== null && parsed < 0 ? 'Không được âm' : null; } },
      { key: 'actual', label: 'Khối lượng thực hiện', editable: false, type: 'number', width: 150 },
      { key: 'unit', label: 'Đơn vị', editable: hasStructureManageAccess, required: true, width: 100 },
    ];
    if (hasFinancialAccess) columns.push({ key: 'unitPrice', label: 'Đơn giá', editable: hasStructureManageAccess, type: 'number', allowExpression: true, width: 130, validate: (value) => { const parsed = evaluateMathExpression(String(value ?? '')); return parsed !== null && parsed < 0 ? 'Không được âm' : null; } });
    columns.push({ key: 'dueDate', label: 'Hạn hoàn thành', editable: hasStructureManageAccess, type: 'date', width: 145 });
    return columns;
  }, [showQuickEdit, hasStructureManageAccess, hasFinancialAccess, normalizedStructureConfig.label, quickEditFloorNameToIds]);

  const saveQuickEditRows = async (
    rows: QuickGridRow[],
    dirtyCellKeys: Set<string>,
    deletedRows: QuickGridRow[] = [],
  ) => {
    if (!hasStructureManageAccess) return;
    const dirtyRowKeys = new Set(Array.from(dirtyCellKeys).map((key) => key.split('::')[0]));
    const changedRows = rows.filter((row) => dirtyRowKeys.has(row.__rowKey));
    const deleteIds = deletedRows
      .map((row) => String(row.__recordId || row.__rowKey || '').trim())
      .filter((id) => Boolean(id) && workVolumes.some((item) => item.id === id));
    if (!changedRows.length && !deleteIds.length) return;

    const upserts: WorkVolume[] = changedRows.map((row) => {
      const existing = workVolumes.find((item) => item.id === String(row.__recordId || row.__rowKey));
      const rawFloorScope = String(row.floors || '').trim();
      // Editing any other column must not re-resolve (and silently reassign) floor IDs.
      const floorChanged = dirtyCellKeys.has(`${row.__rowKey}::floors`) || !existing;
      const floorIds = floorChanged ? resolveQuickEditFloorIds(rawFloorScope)
        : Array.from(new Set([...(existing.floorIds || []), existing.floorId || ''].filter(Boolean)));
      if (floorChanged && !isGlobalWorkScopeText(rawFloorScope) && !floorIds.length) {
        throw new Error(`Hạng mục “${String(row.title || '')}” chưa có tầng hợp lệ.`);
      }
      const recordId = existing?.id || createEntityId('HM');
      return {
        ...(existing || {} as WorkVolume),
        id: recordId,
        workCategoryId: existing?.workCategoryId || recordId,
        title: String(row.title || '').trim(),
        floorIds,
        floorId: floorIds[0],
        floor: !floorChanged && existing ? existing.floor : floorIds.length > 0
          ? floorIds.map((id) => floorPlans.find((floor) => floor.id === id)?.floorName).filter(Boolean).join(', ')
          : GLOBAL_WORK_SCOPE_LABEL,
        category: String(row.category || existing?.category || inferWorkCategoryGroup(String(row.title || '')) || 'Khác').trim(),
        planned: Math.max(0, evaluateMathExpression(String(row.planned ?? '')) ?? 0),
        actual: Number(existing?.actual || 0),
        unit: normalizeUnit(String(row.unit || existing?.unit || 'm²')) || String(row.unit || existing?.unit || 'm²'),
        unitPrice: hasFinancialAccess
          ? Math.max(0, evaluateMathExpression(String(row.unitPrice ?? existing?.unitPrice ?? 0)) ?? 0)
          : Number(existing?.unitPrice || 0),
        inputExpressions: (() => {
          const next = { ...(existing?.inputExpressions || {}) };
          const plannedRaw = String(row.planned ?? '').trim();
          delete next.planned;
          if (hasMathExpression(plannedRaw) && evaluateMathExpression(plannedRaw) !== null) next.planned = plannedRaw;
          if (hasFinancialAccess) {
            const priceRaw = String(row.unitPrice ?? '').trim();
            delete next.unitPrice;
            if (hasMathExpression(priceRaw) && evaluateMathExpression(priceRaw) !== null) next.unitPrice = priceRaw;
          }
          return Object.keys(next).length ? next : undefined;
        })(),
        status: existing?.status || 'Chưa thi công',
        dueDate: String(row.dueDate || '').trim() || undefined,
      };
    });

    const deleteSet = new Set(deleteIds);
    const nextCatalogById = new Map<string, WorkVolume>(
      workVolumes.filter((item) => !deleteSet.has(item.id)).map((item) => [item.id, item] as const)
    );
    upserts.forEach((item) => nextCatalogById.set(item.id, item));
    const issues = validateWorkVolumeCatalog(Array.from(nextCatalogById.values()));
    if (issues.length) throw new Error(issues.map((issue) => issue.message).join('\n'));

    const confirmed = await confirmAsync(
      `Bảng chỉnh nhanh đã kiểm tra:\n\n` +
      `• ${upserts.length} hạng mục thêm/sửa\n` +
      `• ${deleteIds.length} hạng mục chờ xóa\n\n` +
      'Khối lượng thực hiện là dữ liệu chỉ đọc. Xóa danh mục không tự remap ID lịch sử. Tiếp tục?'
    );
    if (!confirmed) return false;

    if (upserts.length > 0) {
      if (onImportWorkVolumes) {
        if (!onImportWorkVolumes(upserts)) throw new Error('Dữ liệu hạng mục đã thay đổi trên thiết bị khác; hệ thống đã hủy ghi.');
      } else if (onSaveWorkVolume) {
        upserts.forEach((item) => onSaveWorkVolume(item));
      } else {
        throw new Error('Phiên bản ứng dụng chưa có handler lưu hạng mục hàng loạt.');
      }
    }
    if (deleteIds.length > 0) {
      if (onDeleteMultipleWorkVolumes) onDeleteMultipleWorkVolumes(deleteIds);
      else deleteIds.forEach((id) => onDeleteWorkVolume(id));
    }
  };

  // Role changes can happen without remounting this tab. Never leave an ADMIN-only
  // modal/selection open after switching to EDITOR/VIEWER in the same browser session.
  useEffect(() => {
    if (!isActive) return;
    if (hasStructureManageAccess) return;
    setSelectedItemIds([]);
    setShowAddForm(false);
    setEditingVolume(null);
    setDeletingVolumeTarget(null);
    setIsImportFromRoomsOpen(false);
    setSelectedRoomIdsForImport([]);
  }, [isActive, hasStructureManageAccess]);

  // New Work Volume Form State
  const [title, setTitle] = useState('');
  const [selectedFloors, setSelectedFloors] = useState<string[]>([]);
  const [isFloorDropdownOpen, setIsFloorDropdownOpen] = useState(false);
  const floorDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isActive) return;
    function handleClickOutside(event: MouseEvent) {
      if (floorDropdownRef.current && !floorDropdownRef.current.contains(event.target as Node)) {
        setIsFloorDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isActive]);

  const [category, setCategory] = useState<string>('');
  const [categoryManuallyEdited, setCategoryManuallyEdited] = useState(false);
  const [unit, setUnit] = useState('m2');
  const [planned, setPlanned] = useState<number | ''>(350);
  const [plannedStr, setPlannedStr] = useState<string>('350');
  const [actual, setActual] = useState<number | ''>(0);
  const [unitPrice, setUnitPrice] = useState<number | ''>(110000);
  const [unitPriceStr, setUnitPriceStr] = useState<string>('110000');
  const [dueDate, setDueDate] = useState<string>('');

  // Read-only progress summary and separately retained financial actuals.
  const totals=useMemo<ReturnType<typeof summarizeWorkVolumeProgress>>(()=>summarizeWorkVolumeProgress(workVolumes,item=>({
    actual:progressEquivalent(item),weighted:hasWeighted(item),
  })),[workVolumes,weightedBreakdowns]);
  const summaryUnitDetail=(values:ProgressUnitSummary)=>values.hasWeighted
    ? progressOriginalQuantityDetail(values.physicalActual,values.equivalentActual,values.displayUnit,formatDecimal)
    : undefined;
  const summaryGroups=Object.values(totals.byUnit as Record<string,ProgressUnitSummary>);
  const summaryWeightedLines=summaryGroups.flatMap(values=>summaryUnitDetail(values)??[]);
  const summaryWeightDetail=summaryGroups.some(values=>values.hasWeighted||values.excess||values.unplanned)?[
    totals.mode==='value'?'Tổng tiến độ theo giá trị':'Tổng tiến độ trung bình theo nhóm ĐVT',
    ...summaryWeightedLines,
  ]:undefined;

  const livePlannedCalc = useMemo(() => {
    if (/[+\-*/xX×:÷]/.test(plannedStr)) {
      return evaluateMathExpression(plannedStr);
    }
    return null;
  }, [plannedStr]);

  const liveUnitPriceCalc = useMemo(() => {
    if (/[+\-*/xX×:÷]/.test(unitPriceStr)) {
      return evaluateMathExpression(unitPriceStr);
    }
    return null;
  }, [unitPriceStr]);

  const filteredVolumes = useMemo(() => {
    if (selectedCategory === 'all') return workVolumes;
    return workVolumes.filter((item) => item.category === selectedCategory);
  }, [workVolumes, selectedCategory]);

  const detailBreakdown = useMemo(() => {
    if (!detailVolumeTarget) return null;
    return computeWorkVolumeDetailBreakdown(detailVolumeTarget, workVolumes, roomProgressList, floorPlans, undefined, progressWeights);
  }, [detailVolumeTarget, workVolumes, roomProgressList, floorPlans, progressWeights]);

  const detailVisibleFloorOptions = useMemo(() => {
    if (!detailBreakdown) return [];
    const ids = new Set(detailBreakdown.rows.map((row) => row.floorId));
    return floorPlans.filter((floor) => ids.has(floor.id)).filter((floor) => detailStructureGroupIds.length === 0 || detailStructureGroupIds.includes(resolveFloorStructureGroupId(floor, normalizedStructureConfig)));
  }, [detailBreakdown, floorPlans, detailStructureGroupIds, normalizedStructureConfig]);

  const detailVisibleRoomOptions = useMemo(() => {
    if (!detailBreakdown) return [];
    return detailBreakdown.rows.filter((row) => {
      const floor = floorPlans.find((item) => item.id === row.floorId);
      const groupId = floor ? resolveFloorStructureGroupId(floor, normalizedStructureConfig) : normalizedStructureConfig.defaultGroupId;
      return (detailStructureGroupIds.length === 0 || detailStructureGroupIds.includes(groupId)) && (detailFloorIds.length === 0 || detailFloorIds.includes(row.floorId));
    });
  }, [detailBreakdown, detailStructureGroupIds, detailFloorIds, floorPlans, normalizedStructureConfig]);

  const detailVisibleTeamOptions = useMemo<string[]>(() => {
    const sourceRows = detailRoomIds.length > 0
      ? detailVisibleRoomOptions.filter((row) => detailRoomIds.includes(row.roomId))
      : detailVisibleRoomOptions;
    return Array.from(new Set<string>(sourceRows.flatMap((row) => row.teamNames.map((name) => String(name)))))
      .sort((a, b) => a.localeCompare(b, 'vi-VN', { numeric: true, sensitivity: 'base' }));
  }, [detailVisibleRoomOptions, detailRoomIds]);

  const detailRows = useMemo(() => {
    if (!detailBreakdown) return [];
    const query = displaySearchTokens(detailSearch);
    const teamMatcher = buildWorkVolumeSelectedTeamMatcher(roomProgressList, detailTeamNames);
    const scoped = detailVolumeTarget && teamMatcher
      ? computeWorkVolumeDetailBreakdown(detailVolumeTarget, workVolumes, roomProgressList, floorPlans, teamMatcher, progressWeights)
      : detailBreakdown;
    return scoped.rows.filter((row) => {
      const floor = floorPlans.find((item) => item.id === row.floorId);
      const groupId = floor ? resolveFloorStructureGroupId(floor, normalizedStructureConfig) : normalizedStructureConfig.defaultGroupId;
      if (detailStructureGroupIds.length > 0 && !detailStructureGroupIds.includes(groupId)) return false;
      if (detailFloorIds.length > 0 && !detailFloorIds.includes(row.floorId)) return false;
      if (detailRoomIds.length > 0 && !detailRoomIds.includes(row.roomId)) return false;
      return matchesDisplaySearch(query, row.roomName, row.floorName, ...row.teamNames);
    }).sort((a, b) => {
      let comparison = 0;
      if (detailSortBy === 'room') comparison = a.roomName.localeCompare(b.roomName, 'vi-VN', { numeric: true, sensitivity: 'base' });
      else if (detailSortBy === 'team') comparison = (a.teamNames[0] || '').localeCompare(b.teamNames[0] || '', 'vi-VN', { numeric: true, sensitivity: 'base' });
      else if (detailSortBy === 'assigned') comparison = roomProgressDisplayPair(a).assigned - roomProgressDisplayPair(b).assigned;
      else if (detailSortBy === 'actual') comparison = roomProgressDisplayPair(a).actual - roomProgressDisplayPair(b).actual;
      else if (detailSortBy === 'progress') comparison = a.progressPercent - b.progressPercent;
      else comparison = a.floorName.localeCompare(b.floorName, 'vi-VN', { numeric: true, sensitivity: 'base' });
      return detailSortOrder === 'asc' ? comparison : -comparison;
    });
  }, [detailBreakdown, detailVolumeTarget, workVolumes, roomProgressList, detailSearch, detailStructureGroupIds, detailFloorIds, detailRoomIds, detailTeamNames, detailSortBy, detailSortOrder, floorPlans, normalizedStructureConfig,progressWeights]);

  const detailDisplayTotals=useMemo(()=>summarizeRoomProgressDisplay(detailRows),[detailRows]);
  // Do not clear a saved breakdown's filters during the first render of a contextual return:
  // the selected volume is restored by an effect and its computed rows arrive one render later.
  useEffect(() => { if (!isActive || !detailBreakdown) return; setDetailFloorIds((ids) => ids.filter((id) => detailVisibleFloorOptions.some((floor) => floor.id === id))); }, [isActive, detailBreakdown, detailVisibleFloorOptions]);
  useEffect(() => { if (!isActive || !detailBreakdown) return; setDetailRoomIds((ids) => ids.filter((id) => detailVisibleRoomOptions.some((row) => row.roomId === id))); }, [isActive, detailBreakdown, detailVisibleRoomOptions]);
  useEffect(() => { if (!isActive || !detailBreakdown) return; setDetailTeamNames((names) => names.filter((name) => detailVisibleTeamOptions.includes(name))); }, [isActive, detailBreakdown, detailVisibleTeamOptions]);

  const detailStructureSummary = detailStructureGroupIds.length === 0
    ? `Tất cả ${normalizedStructureConfig.label}`
    : detailStructureGroupIds.length === 1
      ? (normalizedStructureConfig.groups.find((group) => group.id === detailStructureGroupIds[0])?.name || `1 ${normalizedStructureConfig.label}`)
      : `${detailStructureGroupIds.length} ${normalizedStructureConfig.label}`;
  const detailFloorSummary = detailFloorIds.length === 0 ? 'Tất cả tầng' : detailFloorIds.length === 1 ? (detailVisibleFloorOptions.find((floor) => floor.id === detailFloorIds[0])?.floorName || '1 tầng') : `${detailFloorIds.length} tầng`;
  const detailRoomSummary = detailRoomIds.length === 0 ? 'Tất cả Căn / Phòng' : detailRoomIds.length === 1 ? (detailVisibleRoomOptions.find((row) => row.roomId === detailRoomIds[0])?.roomName || '1 Căn / Phòng') : `${detailRoomIds.length} Căn / Phòng`;
  const detailTeamSummary = detailTeamNames.length === 0 ? 'Tất cả đội' : detailTeamNames.length === 1 ? detailTeamNames[0] : `${detailTeamNames.length} đội`;
  const hasDetailFilters = detailSearch.trim().length > 0 || detailStructureGroupIds.length > 0 || detailFloorIds.length > 0 || detailRoomIds.length > 0 || detailTeamNames.length > 0;

    const sortedFilteredVolumes = useMemo(() => {
    const volumes = [...filteredVolumes];
    if (volSortBy === 'none') return volumes.sort(compareWorkVolumeManualOrder);
    
    return volumes.sort((a, b) => {
      if (volSortBy === 'title') {
        const comp = a.title.localeCompare(b.title, 'vi', { numeric: true, sensitivity: 'base' });
        return volSortOrder === 'asc' ? comp : -comp;
      }
      if (volSortBy === 'planned') {
        const comp = a.planned - b.planned;
        return volSortOrder === 'asc' ? comp : -comp;
      }
      if (volSortBy === 'progress') {
        const progressA = progressPercent(a);
        const progressB = progressPercent(b);
        const comp = progressA - progressB;
        return volSortOrder === 'asc' ? comp : -comp;
      }
      return 0;
    });
  }, [filteredVolumes, volSortBy, volSortOrder,weightedBreakdowns]);

  const canReorderVolumes = hasStructureManageAccess && Boolean(onReorderWorkVolumes) && volSortBy === 'none';
  const reorderVisibleWorkVolumes = (draggedId: string, targetId: string, placeAfter = false) => {
    if (!canReorderVolumes || draggedId === targetId) return;
    const reordered = sortedFilteredVolumes.map(item => item.id);
    const sourceIndex = reordered.indexOf(draggedId);
    const destinationIndex = reordered.indexOf(targetId);
    if (sourceIndex < 0 || destinationIndex < 0) return;
    reordered.splice(sourceIndex, 1);
    const insertAt = reordered.indexOf(targetId) + (placeAfter ? 1 : 0);
    reordered.splice(insertAt, 0, draggedId);
    if (reordered.some((id, index) => id !== sortedFilteredVolumes[index]?.id)) {
      onReorderWorkVolumes?.(reordered);
    }
  };
  const moveVisibleWorkVolume = (id: string, direction: -1 | 1) => {
    if (!canReorderVolumes) return;
    const ordered = sortedFilteredVolumes.map(item => item.id);
    const source = ordered.indexOf(id);
    const destination = source + direction;
    if (source < 0 || destination < 0 || destination >= ordered.length) return;
    [ordered[source], ordered[destination]] = [ordered[destination], ordered[source]];
    onReorderWorkVolumes?.(ordered);
  };

  const handleCloseModal = async () => {
    setShowAddForm(false);
    setEditingVolume(null);
    setTitle('');
    setSelectedFloors([]);
    setCategory('');
    setCategoryManuallyEdited(false);
    setUnit('m2');
    setPlanned(350);
    setPlannedStr('350');
    setActual(0);
    setUnitPrice(110000);
    setUnitPriceStr('110000');
    setDueDate('');
  };

  const handleAddSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const submitMode = openCatalogAfterSubmit.current ? 'child-catalog' : submitter?.value === 'continue' ? 'continue' : 'close';
    openCatalogAfterSubmit.current=false;
    if (!hasStructureManageAccess) {
      alert('Chỉ ADMIN (Quản trị) được tạo hoặc sửa định nghĩa hạng mục khối lượng. Kỹ sư cập nhật tiến độ tại Mặt bằng.');
      handleCloseModal();
      return;
    }

    const parsedPlanned = evaluateMathExpression(plannedStr);
    if (plannedStr.trim() && parsedPlanned === null) {
      alert('Khối lượng kế hoạch có công thức/số không hợp lệ. Ví dụ: 100*5 hoặc 1220/3.');
      return;
    }
    const finalPlanned = parsedPlanned ?? Number(planned);

    const parsedUnitPrice = unitPriceStr.trim() ? evaluateMathExpression(unitPriceStr) : 0;
    if (unitPriceStr.trim() && parsedUnitPrice === null) {
      alert('Đơn giá có công thức/số không hợp lệ. Vui lòng kiểm tra lại trước khi lưu.');
      return;
    }
    const finalUnitPrice = parsedUnitPrice ?? 0;

    if (!title.trim() || !finalPlanned || finalPlanned <= 0) {
      alert('Vui lòng điền tên hạng mục và khối lượng kế hoạch hợp lệ!');
      return;
    }

    const matchedFloorIds = selectedFloors.filter((id) => floorPlans.some((floor) => floor.id === id));
    if (matchedFloorIds.length !== selectedFloors.length) {
      alert('Một số tầng đã bị xóa hoặc thay đổi. Vui lòng chọn lại trước khi lưu.');
      return;
    }
    const floorNames = matchedFloorIds.map((id) => floorPlans.find((fp) => fp.id === id)!.floorName);
    const floorScopeLabel = floorNames.length > 0 ? floorNames.join(', ') : GLOBAL_WORK_SCOPE_LABEL;
    const assignedWorkCategoryId = editingVolume?.workCategoryId || createEntityId('CAT');

    if (editingVolume) {
      if (onSaveWorkVolume) {
        onSaveWorkVolume({
          id: editingVolume.id,
          workCategoryId: assignedWorkCategoryId,
          floorId: matchedFloorIds[0],
          floorIds: matchedFloorIds,
          title: title.trim(),
          floor: floorScopeLabel,
          category: category.trim() || inferWorkCategoryGroup(title) || 'Khác',
          unit: normalizeUnit(unit) || unit,
          planned: finalPlanned,
          actual: Number(actual || 0),
          unitPrice: finalUnitPrice,
          inputExpressions: (() => {
            const next = { ...(editingVolume.inputExpressions || {}) };
            delete next.planned;
            delete next.unitPrice;
            if (hasMathExpression(plannedStr) && parsedPlanned !== null) next.planned = plannedStr.trim();
            if (hasMathExpression(unitPriceStr) && parsedUnitPrice !== null) next.unitPrice = unitPriceStr.trim();
            return Object.keys(next).length ? next : undefined;
          })(),
          status: Number(actual) >= finalPlanned ? 'Đã hoàn thành' : Number(actual) > 0 ? 'Đang thi công' : 'Chưa thi công',
          dueDate: dueDate ? dueDate : undefined,
        });
      }
    } else {
      onAddWorkVolume({
        workCategoryId: assignedWorkCategoryId,
        floorId: matchedFloorIds[0],
        floorIds: matchedFloorIds,
        title: title.trim(),
        floor: floorScopeLabel,
        category: category.trim() || inferWorkCategoryGroup(title) || 'Khác',
        unit: normalizeUnit(unit) || unit,
        planned: finalPlanned,
        actual: Number(actual || 0),
        unitPrice: finalUnitPrice,
        inputExpressions: (() => {
          const next: Record<string, string> = {};
          if (hasMathExpression(plannedStr) && parsedPlanned !== null) next.planned = plannedStr.trim();
          if (hasMathExpression(unitPriceStr) && parsedUnitPrice !== null) next.unitPrice = unitPriceStr.trim();
          return Object.keys(next).length ? next : undefined;
        })(),
        status: Number(actual) >= finalPlanned ? 'Đã hoàn thành' : Number(actual) > 0 ? 'Đang thi công' : 'Chưa thi công',
        dueDate: dueDate ? dueDate : undefined,
      });
    }

    if(!editingVolume&&submitMode==='child-catalog'&&currentProjectId){
      const uid=getCurrentRealFirebaseUser()?.uid;
      if(uid)setPendingCatalogParent({projectId:currentProjectId,categoryId:assignedWorkCategoryId,uid,started:Date.now()});
    }
    if (!editingVolume && submitMode === 'continue') {
      setTitle('');
      setCategory('');
      setCategoryManuallyEdited(false);
      setPlanned(350);
      setPlannedStr('350');
      setActual(0);
      setEditingVolume(null);
      return;
    }

    handleCloseModal();
  };

  const handleImportExcelWorkVolumes = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!hasStructureManageAccess) {
      alert('⚠️ Chỉ ADMIN (Quản trị) được nhập Excel để thay đổi cấu trúc hạng mục khối lượng.');
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try { assertSafeExcelImportFile(file); } catch (error) {
      alert(`❌ ${error instanceof Error ? error.message : 'Tệp Excel không hợp lệ.'}`);
      e.target.value = '';
      return;
    }

    const normalizeDate = (raw: unknown): string | undefined => {
      const value = String(raw ?? '').trim();
      if (!value) return undefined;
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
      const match = value.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
      if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
      return undefined;
    };

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<any>(worksheet);
        if (!rows.length) throw new Error('Tệp Excel không có dữ liệu.');

        const headers = Object.keys(rows[0]);
        const titleKey = headers.find((header) =>
          ['Tên hạng mục Công Việc', 'Tên hạng mục Thi Công', 'Hạng Mục Công Việc', 'Tên Hạng Mục', 'Hạng mục', 'title']
            .some((candidate) => header.toLocaleLowerCase('vi-VN').includes(candidate.toLocaleLowerCase('vi-VN'))),
        );
        if (!titleKey) throw new Error(`Không tìm thấy cột Tên Hạng Mục. Các cột hiện có: ${headers.join(', ')}`);

        const upserts: WorkVolume[] = [];
        const touchedIds = new Set<string>();
        let updatedCount = 0;
        let addedCount = 0;

        rows.forEach((row: any, rowIndex: number) => {
          const title = String(row[titleKey] || '').trim();
          if (!title) return;
          const rawRecordId = String(row['__recordId'] || row['Mã Hạng Mục'] || row['id'] || '').trim();
          const rawCategoryId = String(row['__workCategoryId'] || row['workCategoryId'] || '').trim();
          const floorText = String(row['Tầng / Khu Vực'] || row['Tầng'] || row['floor'] || '').trim();
          const unit = normalizeUnit(String(row['Đơn Vị Tính'] || row['Đơn vị Tính'] || row['Đơn vị'] || row['unit'] || 'm²').trim()) || 'm²';

          let existing: WorkVolume | undefined;
          if (rawRecordId) {
            existing = workVolumes.find((work) => work.id === rawRecordId);
            if (!existing) throw new Error(`Dòng ${rowIndex + 2}: __recordId không tồn tại trong dự án hiện tại: ${rawRecordId}. Hãy để trống ID cho hạng mục mới.`);
          }
          if (rawCategoryId) {
            const matches = workVolumes.filter((work) => canonicalWorkCategoryId(work) === rawCategoryId);
            if (matches.length === 0) throw new Error(`Dòng ${rowIndex + 2}: __workCategoryId không tồn tại trong dự án hiện tại: ${rawCategoryId}.`);
            if (matches.length > 1) throw new Error(`Dòng ${rowIndex + 2}: __workCategoryId ${rawCategoryId} không duy nhất.`);
            if (existing && matches[0].id !== existing.id) throw new Error(`Dòng ${rowIndex + 2}: __recordId và __workCategoryId tham chiếu hai hạng mục khác nhau.`);
            existing = existing || matches[0];
          }
          if (!existing && !rawRecordId && !rawCategoryId) {
            const matches = workVolumes.filter((work) =>
              work.title.trim().toLocaleLowerCase('vi-VN') === title.toLocaleLowerCase('vi-VN')
              && work.floor.trim().toLocaleLowerCase('vi-VN') === floorText.toLocaleLowerCase('vi-VN')
              && (normalizeUnit(work.unit) || work.unit) === unit,
            );
            if (matches.length > 1) throw new Error(`Dòng ${rowIndex + 2}: hạng mục từ dữ liệu cũ (legacy) ${title} / ${floorText} / ${unit} bị mơ hồ.`);
            existing = matches[0];
          }

          const rawFloorId = String(row['__floorId'] || row['floorId'] || '').trim();
          const rawFloorIds = String(row['__floorIds'] || row['floorIds'] || '').trim();
          let floorIds: string[] = [];
          if (rawFloorIds) {
            try {
              const parsed = rawFloorIds.startsWith('[') ? JSON.parse(rawFloorIds) : rawFloorIds.split(',');
              if (Array.isArray(parsed)) floorIds = parsed.map((value) => String(value || '').trim()).filter(Boolean);
            } catch {
              floorIds = rawFloorIds.split(',').map((value) => value.trim()).filter(Boolean);
            }
          }
          if (rawFloorId && !floorIds.includes(rawFloorId)) floorIds.unshift(rawFloorId);
          const unknownFloorIds = floorIds.filter((id) => !floorPlans.some((floor) => floor.id === id));
          if (unknownFloorIds.length) throw new Error(`Dòng ${rowIndex + 2}: __floorId/__floorIds không tồn tại: ${unknownFloorIds.join(', ')}.`);
          if (floorIds.length === 0 && floorText && !isGlobalWorkScopeText(floorText)) {
            const floorNames = floorText.split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean);
            floorIds = floorNames.map((name) => {
              const matches = floorPlans.filter((floor) => floor.floorName.trim().toLocaleLowerCase('vi-VN') === name.toLocaleLowerCase('vi-VN'));
              if (matches.length === 0) throw new Error(`Dòng ${rowIndex + 2}: không tìm thấy tầng “${name}”.`);
              if (matches.length > 1) throw new Error(`Dòng ${rowIndex + 2}: tên tầng “${name}” bị trùng; hãy dùng __floorId/__floorIds.`);
              return matches[0].id;
            });
          }

          const recordId = existing?.id || createEntityId('HM');
          if (touchedIds.has(recordId)) throw new Error(`Dòng ${rowIndex + 2}: ID bản ghi ${recordId} xuất hiện nhiều lần trong cùng tệp.`);
          touchedIds.add(recordId);
          const categoryId = existing ? canonicalWorkCategoryId(existing) : recordId;
          const plannedFormula = readExcelFormulaByHeaders(worksheet, XLSX.utils, rowIndex + 1, ['KL Định Mức', 'Khối lượng định mức', 'Khối lượng kế hoạch', 'planned']);
          const priceFormula = readExcelFormulaByHeaders(worksheet, XLSX.utils, rowIndex + 1, ['Đơn Giá (VNĐ)', 'Đơn Giá', 'unitPrice']);
          const plannedFormulaValue = plannedFormula ? evaluateMathExpression(plannedFormula) : null;
          const priceFormulaValue = priceFormula ? evaluateMathExpression(priceFormula) : null;
          if (plannedFormula && plannedFormulaValue === null) throw new Error(`Dòng ${rowIndex + 2}: công thức Khối lượng kế hoạch không an toàn/hợp lệ.`);
          if (priceFormula && priceFormulaValue === null) throw new Error(`Dòng ${rowIndex + 2}: công thức Đơn Giá không an toàn/hợp lệ.`);
          const plannedParsed = parseExcelNumber(row['KL Định Mức'] ?? row['Khối lượng định mức'] ?? row['Khối lượng kế hoạch'] ?? row['planned']);
          const priceParsed = parseExcelNumber(row['Đơn Giá (VNĐ)'] ?? row['Đơn Giá'] ?? row['unitPrice']);
          const planned = plannedFormulaValue !== null
            ? Math.max(0, plannedFormulaValue)
            : Number.isFinite(plannedParsed) ? Math.max(0, plannedParsed) : Math.max(0, Number(existing?.planned || 0));
          const unitPrice = priceFormulaValue !== null
            ? Math.max(0, priceFormulaValue)
            : Number.isFinite(priceParsed) ? priceParsed : Number(existing?.unitPrice || 0);
          const inputExpressions = { ...(existing?.inputExpressions || {}) };
          delete inputExpressions.planned;
          delete inputExpressions.unitPrice;
          if (plannedFormula) inputExpressions.planned = plannedFormula;
          if (priceFormula) inputExpressions.unitPrice = priceFormula;
          const dueDateRaw = row['Ngày Hạn Định'] ?? row['Hạn Định'] ?? row['Hạn Hoàn Thành'] ?? row['dueDate'];
          const dueDate = dueDateRaw === undefined || String(dueDateRaw).trim() === '' ? existing?.dueDate : normalizeDate(dueDateRaw);
          if (dueDateRaw && !dueDate) throw new Error(`Dòng ${rowIndex + 2}: ngày hạn không hợp lệ (${String(dueDateRaw)}).`);

          upserts.push({
            ...(existing || {} as WorkVolume),
            id: recordId,
            workCategoryId: categoryId,
            title,
            floor: floorText || (floorIds.length > 0 ? existing?.floor : GLOBAL_WORK_SCOPE_LABEL),
            floorId: floorIds[0],
            floorIds: Array.from(new Set(floorIds)),
            category: String(row['Nhóm Hạng Mục'] || row['Nhóm hạng mục'] || row['Phân Loại'] || row['category'] || existing?.category || inferWorkCategoryGroup(title) || 'Khác').trim() as CategoryType,
            unit,
            planned,
            // Excel actual/status are reporting fields only; never import them into master.
            actual: existing?.actual || 0,
            status: existing?.status || 'Chưa thi công',
            unitPrice,
            inputExpressions: Object.keys(inputExpressions).length ? inputExpressions : undefined,
            dueDate,
          });
          if (existing) updatedCount += 1; else addedCount += 1;
        });

        if (upserts.length === 0) throw new Error('Không có dòng hạng mục hợp lệ để nhập.');
        const byId = new Map<string, WorkVolume>(workVolumes.map((work) => [work.id, work] as const));
        upserts.forEach((work) => byId.set(work.id, work));
        const finalCatalog = Array.from(byId.values());
        const issues = validateWorkVolumeCatalog(finalCatalog);
        if (issues.length > 0) throw new Error(issues.map((issue) => issue.message).join('\n'));

        const confirmed = await confirmAsync(
          `Đã kiểm tra toàn bộ tệp trước khi nhập: ${updatedCount} cập nhật, ${addedCount} thêm mới.\n\n` +
          'Không nhập ngược khối lượng thực hiện/trạng thái; ID hạng mục và phạm vi tầng vẫn là dữ liệu chuẩn. Tiếp tục ghi một lần?',
        );
        if (!confirmed) return;
        if (!onImportWorkVolumes) throw new Error('Phiên bản ứng dụng hiện chưa hỗ trợ nhập Khối lượng theo cơ chế ghi toàn bộ hoặc không ghi.');
        if (!onImportWorkVolumes(upserts)) throw new Error('Danh mục đã thay đổi trong lúc nhập Excel; hệ thống đã hủy toàn bộ, chưa ghi dòng nào.');
        alert(`🎉 Nhập Khối lượng thành công: ${updatedCount} cập nhật, ${addedCount} thêm mới.`);
      } catch (err: any) {
        alert(`❌ Nhập Khối lượng từ Excel bị hủy trước khi ghi dữ liệu:\n${err?.message || String(err)}`);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  useFormatSettings();


  // All views are read-only projections of the same sorted catalog. Reuse the
  // original permission-gated actions; the mode is device-local presentation.
  const renderVolumeActions = (item: WorkVolume) => (
    <div data-hnl-volume-row-actions className="flex flex-wrap items-center gap-2 ml-auto">
        <button
          type="button"
          onClick={() => {
            setDetailVolumeTarget(item);
            setDetailStructureGroupIds([]);
            setDetailFloorIds([]);
            setDetailRoomIds([]);
            setDetailTeamNames([]);
            setDetailSortBy('floor');
            setDetailSortOrder('asc');
            setDetailSearch('');
          }}
          className="text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-extrabold text-[11px]"
          title="Xem chi tiết khối lượng theo Khu/Khối, Tầng, Căn / Phòng và đội"
        >
          <Eye className="w-3.5 h-3.5" /> Xem chi tiết
        </button>
      {hasStructureManageAccess && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              setEditingVolume(item);
              setTitle(item.title);
              const scopedFloorIds = Array.from(new Set([...(item.floorIds || []), item.floorId || ''].filter(Boolean)))
                .filter((id) => floorPlans.some((floor) => floor.id === id));
              setSelectedFloors(scopedFloorIds);
              setCategory(item.category || '');
              setCategoryManuallyEdited(Boolean(item.category));
              setUnit(item.unit);
              setPlanned(item.planned);
              setPlannedStr(item.inputExpressions?.planned || item.planned.toString());
              setActual(item.actual);
              setUnitPrice(item.unitPrice);
              setUnitPriceStr(item.inputExpressions?.unitPrice || item.unitPrice.toString());
              setDueDate(item.dueDate || '');
            }}
            className={workVolumeInlineActionClass}
            title="Sửa thông tin hạng mục khối lượng"
            aria-label={`Sửa hạng mục khối lượng ${item.title}`}
          >
            <Edit2 className="w-3 h-3" /> Sửa
          </button>
          <button
            type="button"
            onClick={() => setDeletingVolumeTarget(item)}
            className="text-rose-500 hover:text-rose-700 flex items-center gap-1 font-semibold text-[11px]"
            title="Xóa hạng mục khối lượng"
            aria-label={`Xóa hạng mục khối lượng ${item.title}`}
          >
            <Trash2 className="w-3.5 h-3.5" /> Xóa
          </button>
        </div>
      )}
      {hasStructureManageAccess&&catalogEntry(item)}
      </div>
  );
  const renderVolumeSelection = (item: WorkVolume) => (
    hasStructureManageAccess && (
    <input
      type="checkbox"
      aria-label={`Chọn hạng mục ${item.title}`}
      checked={selectedItemIds.includes(item.id)}
      onChange={(e) => {
        if (e.target.checked) {
          setSelectedItemIds(prev => Array.from(new Set([...prev, item.id])));
        } else {
          setSelectedItemIds(prev => prev.filter(id => id !== item.id));
        }
      }}
      className="mt-1 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
    />
  )
  );
  const renderVolumeDueDate = (item: WorkVolume, isDone: boolean) => (
    item.dueDate && (
          <div className="mt-1 flex items-center gap-1.5 text-[10px]">
            {(() => {
              const diffDays = calculateDiffDays(item.dueDate);
              if (isDone) {
                return (
                  <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md font-bold border border-emerald-200 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    Hạn: {formatDateVN(item.dueDate)} (Đã xong)
                  </span>
                );
              }
              if (diffDays < 0) {
                return (
                  <span className="bg-rose-100 text-rose-800 px-2 py-0.5 rounded-md font-extrabold border border-rose-300 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0 animate-bounce" />
                    Quá hạn {Math.abs(diffDays)} ngày ({formatDateVN(item.dueDate)})
                  </span>
                );
              }
              if (diffDays === 0) {
                return (
                  <span className="bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md font-extrabold border border-amber-300 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-600 shrink-0 animate-pulse" />
                    Hạn hôm nay ({formatDateVN(item.dueDate)})
                  </span>
                );
              }
              if (diffDays <= 3) {
                return (
                  <span className="bg-amber-50 text-amber-800 px-2 py-0.5 rounded-md font-bold border border-amber-200 flex items-center gap-1">
                    <Bell className="w-3 h-3 text-amber-600 shrink-0" />
                    Còn {diffDays} ngày ({formatDateVN(item.dueDate)})
                  </span>
                );
              }
              return (
                <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-medium border border-slate-200 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-slate-500 shrink-0" />
                  Hạn: {formatDateVN(item.dueDate)}
                </span>
              );
            })()}
          </div>
        )
  );
  const renderVolumeStatus = (item: WorkVolume, isDone: boolean) => (
    <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${isDone ? 'bg-emerald-100 text-emerald-800' : progressEquivalent(item) > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'}`}>
      {weightedBreakdowns.get(item.id)?.fallbackRows ? 'Cần đối chiếu' : isDone ? 'Đã hoàn thành' : progressEquivalent(item)>0 ? 'Đang thi công' : 'Chưa làm'}
    </span>
  );
  const renderVolumeRemaining = (item: WorkVolume, withUnit: boolean) => {
    const p=progressPair(item);
    const suffix=withUnit?' '+item.unit:'';
    return p.unplanned>0
      ? <span className="font-bold text-amber-700">Chưa KH: {formatDecimal(p.unplanned)}{suffix}</span>
      : p.excess>0
        ? <span className="font-bold text-amber-700">Vượt KH: +{formatDecimal(p.excess)}{suffix}</span>
        : <span>{withUnit?'Còn lại: ':''}{formatDecimal(p.remaining)}{suffix}</span>;
  };
  const renderVolumeOrder = (item: WorkVolume,index: number) => canReorderVolumes && (
    <MoveOrderControls showDragHandle label={`Sắp xếp thứ tự hạng mục ${item.title}`} disableUp={index===0}
      disableDown={index===sortedFilteredVolumes.length-1} onMoveUp={()=>moveVisibleWorkVolume(item.id,-1)}
      onMoveDown={()=>moveVisibleWorkVolume(item.id,1)} className="mt-1"/>
  );
  const volumeDragProps = (item: WorkVolume) => ({
    draggable: canReorderVolumes,
    onDragStart: canReorderVolumes ? (event: React.DragEvent) => {
      event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',item.id);
    } : undefined,
    onDragOver: canReorderVolumes ? (event: React.DragEvent) => event.preventDefault() : undefined,
    onDrop: canReorderVolumes ? (event: React.DragEvent) => {
      event.preventDefault();const id=event.dataTransfer.getData('text/plain');if(id)reorderVisibleWorkVolumes(id,item.id);
    } : undefined,
  });

  return (
    <div data-hnl-workspace-module="volume" className="p-4 space-y-4 pb-24 w-full max-w-6xl mx-auto">
      <DesktopWorkspaceMetrics eyebrow="THI CÔNG · KHỐI LƯỢNG"
        title="Theo dõi thực hiện" description="Số liệu từ hạng mục hiện có; quyền xem giá trị vẫn tuân theo vai trò người dùng."
        metrics={[
          { label: 'Hạng mục', value: workVolumes.length, detail: 'Đang theo dõi' },
          { label: 'Hạng mục phù hợp lọc', value: filteredVolumes.length, detail: 'Theo loại công việc' },
          { label: 'Tiến độ tổng hợp', value: `${totals.percent}%`, detail: 'Theo dữ liệu hiện tại', tone: 'success' },
        ]} />
      {/* Title + horizontal PC actions */}
      <div data-hnl-pc-region="commands" className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-indigo-600" />
            {t('volume_title')}
          </h2>
          <p className="text-xs text-slate-500">{t('volume_subtitle')}</p>
        </div>

        <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 sm:w-auto sm:grid-flow-col sm:auto-cols-max sm:grid-cols-none sm:items-center">
          {hasStructureManageAccess && (
            <div className="min-w-0">
              <AddSourceMenu
                triggerLabel="Thêm hạng mục"
                createLabel="Tạo hạng mục mới"
                fillMobile
                align="right"
                onCreateNew={() => {
                  setTitle('');
                  setSelectedFloors([]);
                  setCategory('');
                  setCategoryManuallyEdited(false);
                  setUnit('m2');
                  setPlanned(350);
                  setPlannedStr('350');
                  setActual(0);
                  setUnitPrice(110000);
                  setUnitPriceStr('110000');
                  setEditingVolume(null);
                  setShowAddForm(true);
                }}
                onOpenSourcePicker={() => setShowTemplatePicker(true)}
              />
            </div>
          )}
          <div className={hasStructureManageAccess ? 'min-w-0' : 'col-span-2 justify-self-end'}>
            <DataManagementMenu
              fillMobile
              triggerLabel="Quản lý dữ liệu"
              onQuickEdit={quickEditEnabled ? (() => setShowQuickEdit(true)) : undefined}
              onExportEdit={async()=>{
                try{
                  const {exportWorkVolumesTemplate}=await import('../utils/excelExport');
                  let verifiedCatalog:import('../utils/projectChildCatalog').ChildCatalogBackupProject|undefined;
                  if(hasFinancialAccess&&loadChildReportCatalog){
                    try{verifiedCatalog=await loadChildReportCatalog();}
                    catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;}
                  }
                  if(volumeExcelScopeRef.current!==volumeExcelScope||volumeExcelScope!==JSON.stringify([currentProjectId,getCurrentRealFirebaseUser()?.uid||'',effectiveRole]))return;
                  await exportWorkVolumesTemplate(workVolumes,projectName,hasFinancialAccess,{
                    projectId:currentProjectId,...volumeReportWeightsRef.current,verifiedCatalog,canViewChildRates:hasFinancialAccess,
                  });
                }catch(error){
                  if(error instanceof DOMException&&error.name==='AbortError')return;
                  alert('Chưa xuất danh mục hạng mục con: '+(error instanceof Error?error.message:String(error)));
                }
              }}
              onImportFile={hasStructureManageAccess ? handleImportExcelWorkVolumes : undefined}
              onDownloadTemplate={() => import('../utils/excelExport').then(({ exportWorkVolumesTemplate }) => exportWorkVolumesTemplate([], projectName, hasFinancialAccess))}
              exportLabel="Xuất hạng mục để chỉnh sửa"
              importLabel="Nhập hạng mục đã chỉnh sửa"
              templateLabel="Tải mẫu hạng mục"
            />
          </div>
        </div>
      </div>

      {weightUnavailable&&<p className="text-[11px] text-amber-700">Chưa xác nhận tỷ trọng từ máy chủ. Đang dùng cách tính tiến độ hiện tại.</p>}
      {/* Contract & Progress Overview Dashboard */}
      <div data-hnl-pc-region="progress" className="bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 text-white rounded-2xl p-4 shadow-lg space-y-3">
        <div className="flex items-center justify-between border-b border-slate-700/80 pb-2">
          <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            {hasFinancialAccess ? 'Tổng hợp tiến độ khối lượng & giá trị' : 'Tổng hợp tiến độ khối lượng'}
          </span>
          <WorkVolumeProgressValue className="text-[11px] font-extrabold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/40"
            detail={summaryWeightDetail}>
            {totals.percent}% Hoàn Thành
          </WorkVolumeProgressValue>
        </div>

        {/* Progress Bar */}
        <div>
          <div className="w-full bg-slate-700/80 h-2.5 rounded-full overflow-hidden p-0.5">
            <div 
              className="bg-gradient-to-r from-blue-500 to-emerald-400 h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.min(100, totals.percent)}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
          {Object.entries(totals.byUnit).length > 0 ? Object.entries(totals.byUnit as Record<string,ProgressUnitSummary>).map(([unitName, values]) => (
            <div key={unitName} className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/60">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-slate-400">{values.hasWeighted||values.excess||values.unplanned?'KL trong KH':'Khối lượng'} · {unitName}</p>
                <WorkVolumeProgressValue className="text-[10px] font-extrabold text-emerald-300"
                  detail={summaryUnitDetail(values)}>
                  {values.percent}%
                </WorkVolumeProgressValue>
              </div>
              <p className="text-sm font-extrabold text-slate-100">
                <span data-hnl-volume-summary-within className="text-emerald-400">{formatDecimal(values.within)}</span> / {formatDecimal(values.planned)} {values.displayUnit}
              </p>
              {(values.hasWeighted||values.excess>0||values.unplanned>0)&&<div className="flex flex-wrap gap-x-2 text-[10px] text-slate-300">
                <span>Còn lại: {formatDecimal(values.remaining)} {values.displayUnit}</span>
                {values.excess>0&&<span className="text-amber-300">Vượt KH: +{formatDecimal(values.excess)} {values.displayUnit}</span>}
                {values.unplanned>0&&<span className="text-amber-300">Chưa KH: {formatDecimal(values.unplanned)} {values.displayUnit}</span>}
              </div>}
            </div>
          )) : (
            <div className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/60 text-slate-400">Chưa có dữ liệu khối lượng.</div>
          )}
        </div>

        {hasFinancialAccess && (
          totals.pricedItemCount > 0 ? (
            <div className="space-y-1.5 pt-1">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/60">
                  <p className="text-[10px] text-slate-400">Giá trị định mức</p>
                  <p className="text-sm font-extrabold text-slate-100">{formatVND(totals.plannedValue)}</p>
                </div>
                <div className="bg-emerald-950/60 p-2.5 rounded-xl border border-emerald-700/40">
                  <p className="text-[10px] text-emerald-300" title="Tính theo KL thực tế gốc, không dùng KL quy đổi tiến độ">{hasAnyWeighted?'Giá trị thực tế (KL gốc)':'Giá trị đã thực hiện'}</p>
                  <p className="text-sm font-extrabold text-emerald-400">{formatVND(totals.actualValue)}</p>
                </div>
              </div>
              {totals.pricedItemCount < totals.plannedItemCount && (
                <p className="text-[10px] font-semibold text-amber-300">
                  Đã có giá: {totals.pricedItemCount}/{totals.plannedItemCount} hạng mục
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[10px] font-semibold text-amber-200">
              Chưa khai báo đơn giá. Khối lượng và tiến độ phía trên vẫn hiển thị đầy đủ; tổng giá trị tiền chưa được tính.
            </div>
          )
        )}
      </div>

      {/* Category filters and quick sorting share one desktop toolbar. */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="01" aria-label="Bộ lọc hạng mục">
        <span className="hnl-pc-v3-section-index">01</span>
        <div className="hnl-pc-v3-section-copy"><strong>Bộ lọc hạng mục</strong><small>Chọn nhóm công việc và sắp xếp theo tiến độ hoặc khối lượng.</small></div>
      </div>

      <div data-hnl-pc-v3-inner="volume-filter-panel" className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-center" data-hnl-volume-filter-sort="responsive-toolbar">
      {availableCategories.length > 0 && (
        <div className="flex min-w-0 gap-1 overflow-x-auto pb-1 text-xs no-scrollbar lg:pb-0 lg:max-w-[44%] lg:shrink-0" data-hnl-volume-category-filters="true" role="group" aria-label="Lọc theo hạng mục thi công">
          {['all', ...availableCategories].map((catId) => {
            const label = catId === 'all' ? 'Tất cả' : 
                          catId === 'khung_tran' ? ' Khung Trần' : 
                          catId === 'ban_tam' ? ' Bắn Tấm' : 
                          catId === 'son_ba' ? ' Sơn Bả' : catId;
            return (
              <button
                key={catId}
                aria-pressed={selectedCategory === catId}
                onClick={() => setSelectedCategory(catId)}
                className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all ${
                  selectedCategory === catId
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Quick Sort Work Volumes */}
      <div className="min-w-0 lg:flex-1" data-hnl-volume-sort-controls="true">
      <QuickViewSortToolbar itemCount={sortedFilteredVolumes.length} viewMinItems={1}
        view={<QuickViewBar labels={VOLUME_VIEW_LABELS} value={volumeView} onChange={setVolumeView} ariaLabel="Kiểu hiển thị khối lượng"/>}
        sort={<QuickSortBar
        itemCount={sortedFilteredVolumes.length}
        options={[
          { key: 'title', label: 'Tên hạng mục', kind: 'alpha' },
          { key: 'planned', label: 'Khối lượng', kind: 'number' },
          { key: 'progress', label: 'Tiến độ', kind: 'number' },
        ]}
        activeKey={volSortBy === 'none' ? null : volSortBy}
        order={volSortOrder}
        onChange={(key, order) => { setVolSortBy(key); setVolSortOrder(order); }}
        onToggleOrder={() => setVolSortOrder((order) => order === 'asc' ? 'desc' : 'asc')}
        onReset={() => { setVolSortBy('none'); setVolSortOrder('asc'); }}
        resetLabel="Thứ tự thủ công"
      />}/>
      </div>
      </div>
      {hasStructureManageAccess && volSortBy !== 'none' && (
        <p className="text-[11px] text-slate-500">Chọn “Thứ tự thủ công” để di chuyển hạng mục lên/xuống hoặc kéo thả.</p>
      )}

      {/* Items List */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="02" aria-label="Danh mục & tiến độ">
        <span className="hnl-pc-v3-section-index">02</span>
        <div className="hnl-pc-v3-section-copy"><strong>Danh mục & tiến độ</strong><small>Theo dõi từng hạng mục, phân bổ căn/phòng và hạn hoàn thành.</small></div>
      </div>

      <div data-hnl-pc-v3-inner="volume-cards" className="min-w-0 space-y-3">
        {sortedFilteredVolumes.length > 0 && (
          <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs gap-2">
            {hasStructureManageAccess ? (
              <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sortedFilteredVolumes.length > 0 && sortedFilteredVolumes.every(item => selectedItemIds.includes(item.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedItemIds(prev => Array.from(new Set([...prev, ...sortedFilteredVolumes.map(item => item.id)])));
                    } else {
                      setSelectedItemIds(prev => prev.filter(id => !sortedFilteredVolumes.some(item => item.id === id)));
                    }
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <span>Chọn tất cả trên trang ({sortedFilteredVolumes.length})</span>
              </label>
            ) : (
              <span className="font-bold text-slate-500">{sortedFilteredVolumes.length} hạng mục</span>
            )}

            <div className="flex items-center gap-3 justify-end">
              {hasStructureManageAccess && selectedItemIds.some(id => sortedFilteredVolumes.some(item => item.id === id)) && (
                <button
                  type="button"
                  onClick={async () => {
                    const idsToDelete = selectedItemIds.filter(id => sortedFilteredVolumes.some(item => item.id === id));
                    if (await confirmAsync(`Bạn có chắc muốn xóa ${idsToDelete.length} hạng mục đã chọn?`)) {
                      if (onDeleteMultipleWorkVolumes) {
                        onDeleteMultipleWorkVolumes(idsToDelete);
                      } else {
                        idsToDelete.forEach(id => onDeleteWorkVolume(id));
                      }
                      setSelectedItemIds(prev => prev.filter(id => !idsToDelete.includes(id)));
                    }
                  }}
                  className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa đã chọn ({selectedItemIds.filter(id => sortedFilteredVolumes.some(item => item.id === id)).length})
                </button>
              )}
            </div>
          </div>
        )}

        {sortedFilteredVolumes.length === 0 ? (
          <div className="bg-white rounded-2xl p-6 text-center text-slate-400 text-xs border border-dashed border-slate-300">
            Chưa có hạng mục khối lượng nào phù hợp
          </div>
        ) : volumeView === 'details' ? (
          <div data-hnl-volume-catalog-scroll="true" role="region" aria-label="Cuộn bảng chi tiết khối lượng" tabIndex={0} className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-indigo-500">
            <table data-hnl-volume-catalog-table="true" className="w-max min-w-full table-auto text-[11px] leading-4">
              <thead className="bg-slate-100 text-slate-700"><tr className="h-8">
                <TableRowNumberHeader tone="soft"/>
                {hasStructureManageAccess && <th scope="col" className="px-2 text-center">Chọn</th>}
                <th scope="col" className="px-2 py-2 text-left">Tên hạng mục</th>
                <th scope="col" className="px-2 text-left">Tầng / phạm vi</th>
                <th scope="col" className="px-2 text-left">Đơn vị</th>
                <th scope="col" className="px-2 text-right">Kế hoạch</th>
                <th scope="col" className="px-2 text-right">{hasAnyWeighted?'TH tiến độ':'Thực hiện'}</th>
                <th scope="col" className="px-2 text-right">Còn lại</th>
                <th scope="col" className="px-2 text-right">Tiến độ</th>
                <th scope="col" className="px-2 text-left">Trạng thái / hạn</th>
                {hasFinancialAccess && <><th scope="col" className="px-2 text-right">Đơn giá</th><th scope="col" className="px-2 text-right">{hasAnyWeighted?'Thành tiền (KL gốc)':'Thành tiền'}</th></>}
                <th scope="col" className="px-2 text-left">Thao tác</th>
              </tr></thead>
              <tbody>{sortedFilteredVolumes.map((item,index)=>{
                const itemPercent = progressPercent(item);
                const isDone = item.planned > 0 && progressEquivalent(item) >= item.planned && !weightedBreakdowns.get(item.id)?.fallbackRows;
                const selected = selectedItemIds.includes(item.id);
                return <tr key={item.id} data-hnl-volume-catalog-row={item.id} className={`border-t border-slate-100 align-top ${selected ? 'bg-indigo-50' : 'bg-white'}`} {...volumeDragProps(item)}>
                  <TableRowNumberCell index={index} selected={selected}/>
                  {hasStructureManageAccess && <td className="px-2 py-1.5 text-center">{renderVolumeSelection(item)}</td>}
                  <td className="max-w-64 px-2 py-1.5 font-semibold text-slate-900 break-words">{item.title}<div className="mt-0.5 text-[10px] font-normal text-slate-500">{item.category || 'Chung'}{item.subItems?.length ? ' · '+item.subItems.join(', ') : ''}</div>{renderVolumeOrder(item,index)}</td>
                  <td className="max-w-40 px-2 py-1.5 break-words">{item.floor}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{item.unit}</td>
                  <td data-hnl-volume-planned className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{formatDecimal(item.planned)}</td>
                  <td data-hnl-volume-actual className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{formatDecimal(progressPair(item).actual)}</td>
                  <td data-hnl-volume-remaining className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{renderVolumeRemaining(item,false)}</td>
                  <td data-hnl-volume-progress className="px-2 py-1.5 text-right font-bold tabular-nums text-blue-600"><WorkVolumeProgressValue detail={weightDetail(item)}>{itemPercent}%</WorkVolumeProgressValue>{weightWarning(item)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{renderVolumeStatus(item,isDone)}{renderVolumeDueDate(item,isDone)}</td>
                  {hasFinancialAccess && <><td className="px-2 py-1.5 text-right whitespace-nowrap">{formatVND(item.unitPrice)}</td><td className="px-2 py-1.5 text-right whitespace-nowrap">{formatVND((item.actual ?? 0) * (item.unitPrice ?? 0))}</td></>}
                  <td className="min-w-44 px-2 py-1.5">{renderVolumeActions(item)}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        ) : volumeView === 'list' ? (
          <div data-hnl-volume-catalog-list="true" className="space-y-2">
            {sortedFilteredVolumes.map((item,index)=>{
              const itemPercent = progressPercent(item);
              const isDone = item.planned > 0 && progressEquivalent(item) >= item.planned && !weightedBreakdowns.get(item.id)?.fallbackRows;
              return <article key={item.id} data-hnl-volume-catalog-row={item.id} {...volumeDragProps(item)} className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${selectedItemIds.includes(item.id) ? 'border-indigo-300 bg-indigo-50/10' : 'border-slate-200 bg-white'}`}>
                {renderVolumeSelection(item)}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1"><h4 className="font-bold text-slate-900 [overflow-wrap:anywhere]">{item.title}</h4><div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-600">{item.floor} · {item.category || 'Chung'} {renderVolumeStatus(item,isDone)}</div>{renderVolumeDueDate(item,isDone)}</div>
                    <span data-hnl-volume-progress className="shrink-0 font-bold text-blue-600"><WorkVolumeProgressValue detail={weightDetail(item)}>{itemPercent}%</WorkVolumeProgressValue>{weightWarning(item)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <span>KH: <strong data-hnl-volume-planned className="text-slate-900">{formatDecimal(item.planned)}</strong> {item.unit}</span>
                    <span>{hasWeighted(item)?'TH QĐ:':'TH:'} <strong data-hnl-volume-actual className="text-slate-900">{formatDecimal(progressPair(item).actual)}</strong> {item.unit}</span>
                    <span data-hnl-volume-remaining>{renderVolumeRemaining(item,true)}</span>
                  </div>
                  {item.subItems?.length ? <div className="break-words text-[10px] text-slate-500">Hạng mục con: {item.subItems.join(', ')}</div> : null}
                  {canReorderVolumes&&<div>{renderVolumeOrder(item,index)}</div>}
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-1.5">
                    {hasFinancialAccess && <span className="text-[10px] text-slate-600">Đơn giá: {formatVND(item.unitPrice)} · {hasWeighted(item)?'Thành tiền (KL gốc)':'Thành tiền'}: {formatVND((item.actual ?? 0) * (item.unitPrice ?? 0))}</span>}
                    {renderVolumeActions(item)}
                  </div>
                </div>
              </article>;
            })}
          </div>
        ) : (
          <div data-hnl-volume-catalog-cards="true" className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          {sortedFilteredVolumes.map((item, index) => {
            const itemPercent = progressPercent(item);
            const isDone = item.planned > 0 && progressEquivalent(item) >= item.planned && !weightedBreakdowns.get(item.id)?.fallbackRows;

            return (
              <div
                key={item.id}
                data-hnl-volume-catalog-row={item.id}
                draggable={canReorderVolumes}
                onDragStart={canReorderVolumes ? event => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', item.id);
                } : undefined}
                onDragOver={canReorderVolumes ? event => event.preventDefault() : undefined}
                onDrop={canReorderVolumes ? event => {
                  event.preventDefault();
                  const draggedId = event.dataTransfer.getData('text/plain');
                  // Drop BEFORE this item, preserving all hidden category rows.
                  if (draggedId) reorderVisibleWorkVolumes(draggedId, item.id);
                } : undefined}
                className={`bg-white rounded-2xl p-3.5 border transition-all duration-150 space-y-2.5 ${
                  selectedItemIds.includes(item.id)
                    ? 'border-indigo-300 bg-indigo-50/10 shadow-xs'
                    : 'border-slate-200 shadow-sm'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {renderVolumeSelection(item)}

                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="bg-slate-100 text-slate-700 font-extrabold text-[10px] px-1.5 py-0.5 rounded">
                            {item.floor}
                          </span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            isDone 
                              ? 'bg-emerald-100 text-emerald-800' 
                              : progressEquivalent(item) > 0
                              ? 'bg-blue-100 text-blue-800' 
                              : 'bg-slate-100 text-slate-500'
                          }`}>
                            {weightedBreakdowns.get(item.id)?.fallbackRows ? 'Cần đối chiếu' : isDone ? 'Đã hoàn thành' : progressEquivalent(item)>0 ? 'Đang thi công' : 'Chưa làm'}
                          </span>
                        </div>
                        <h4 className="text-xs font-bold text-slate-900 leading-snug [overflow-wrap:anywhere]">{item.title}</h4>
                        {canReorderVolumes && (
                          <MoveOrderControls
                            showDragHandle
                            label={`Sắp xếp thứ tự hạng mục ${item.title}`}
                            disableUp={index === 0}
                            disableDown={index === sortedFilteredVolumes.length - 1}
                            onMoveUp={() => moveVisibleWorkVolume(item.id, -1)}
                            onMoveDown={() => moveVisibleWorkVolume(item.id, 1)}
                            className="mt-1"
                          />
                        )}

                        {/* Due Date Badge */}
                        {renderVolumeDueDate(item, isDone)}
                      </div>

                      <div className="text-right shrink-0">
                        <WorkVolumeProgressValue className="text-xs font-extrabold text-blue-600" detail={weightDetail(item)}>
                          {itemPercent}%
                        </WorkVolumeProgressValue>{weightWarning(item)}
                      </div>
                    </div>

                    {/* Progress Bar per item */}
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div 
                        className={`h-full transition-all duration-300 ${
                          isDone ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${itemPercent}%` }}
                      />
                    </div>

                    {/* Numerical breakdown */}
                    <div className="flex flex-wrap items-center justify-between text-xs bg-slate-50 p-2 rounded-xl gap-2">
                      <div>
                        <span className="text-slate-500 text-[11px]">{hasWeighted(item)?'Thực hiện (QĐ): ':'Thực hiện: '}</span>
                        <span className="font-extrabold text-slate-900">
                          <span data-hnl-volume-actual>{formatDecimal(progressPair(item).actual)}</span> / {formatDecimal(item.planned)} {item.unit}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span data-hnl-volume-remaining className={`text-[11px] px-2 py-0.5 rounded-md ${progressPair(item).excess>0||progressPair(item).unplanned>0?'font-extrabold text-amber-700 bg-amber-100/80 border border-amber-200':'font-semibold text-slate-600 bg-slate-100'}`}>
                          {renderVolumeRemaining(item,true)}
                        </span>
                        {hasFinancialAccess && (
                          <div className="lg:col-span-3">
                            <span className="text-slate-500 text-[11px]">Đơn giá: </span>
                            <span className="font-semibold text-slate-700">{formatVND(item.unitPrice)}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Sub-items pulled from apartments */}
                    {item.subItems && item.subItems.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-100">
                        <span className="text-[10px] font-bold text-slate-500">Hạng mục con:</span>
                        {item.subItems.map((sub, sIdx) => (
                          <span key={sIdx} className="bg-indigo-50 text-indigo-700 text-[10px] px-2 py-0.5 rounded-full font-medium">
                            {sub}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Action and financial details */}
                    <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs gap-2 flex-wrap">
                      {hasFinancialAccess ? (
                        <span className="text-[11px] text-slate-500">
                          {hasWeighted(item)?'Thành tiền (KL gốc)':'Thành tiền'}: <strong className="text-slate-800">{formatVND((item.actual ?? 0) * (item.unitPrice ?? 0))}</strong>
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          Hạng mục: {item.category || 'Chung'}
                        </span>
                      )}
                      {renderVolumeActions(item)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </div>

      {showTemplatePicker && <React.Suspense fallback={null}>
      <LazyCatalogTemplatePickerModal
        open={showTemplatePicker}
        onClose={() => setShowTemplatePicker(false)}
        currentProjectId={currentProjectId}
        currentItems={workVolumes.filter((item) => !item.deletedAt)}
        kind="workVolumes"
        title="Lấy Hạng mục thi công từ công trình/mẫu"
        allowWorkCatalogCopy={catalogAdminEnabled&&hasStructureManageAccess&&hasFinancialAccess&&Boolean(currentProjectId)}
        onImport={async (rows,options) => {
          if (!hasStructureManageAccess || !onImportWorkVolumes) throw Error('Không có quyền thêm hạng mục.');
          const liveRows=rows.filter(row=>!row.sourceProjectId.startsWith('template:'));
          const templateRows=rows.filter(row=>row.sourceProjectId.startsWith('template:'));
          if(catalogAdminEnabled&&currentProjectId&&liveRows.length&&templateRows.length)throw Error('Hãy lấy từ công trình và mẫu đã lưu thành hai lượt riêng.');
          if(catalogAdminEnabled&&currentProjectId&&liveRows.length){
            const uid=getCurrentRealFirebaseUser()?.uid;
            if(!uid||!hasFinancialAccess)throw Error('Chỉ ADMIN được sao chép danh mục con.');
            const {copyProjectWorkCatalog}=await import('../lib/projectWorkCatalogCopyStore');
            const results:string[]=[];
            let copied=0,failed=0;
            for(const row of liveRows){
              if(volumeExcelScopeRef.current!==volumeExcelScope)throw Error('Phiên hoặc công trình đã thay đổi; đã lưu '+copied+' hạng mục trước đó.');
              try{
                const outcome=await copyProjectWorkCatalog(row.sourceProjectId,currentProjectId,row.item as WorkVolume,uid,options?.copyRates===true);
                if(outcome==='copied')copied++;
                else results.push(row.item.title+': đã có, bỏ qua.');
              }catch(error){failed++;results.push(row.item.title+': '+(error instanceof Error?error.message:'Chưa sao chép.'));}
            }
            if(copied)onCatalogRatesChanged?.();
            if(failed)throw Error('Đã sao chép '+copied+' hạng mục; '+failed+' mục chưa sao chép. Có thể thử lại, mục đã có sẽ bỏ qua.\n'+results.join('\n'));
            if(results.length)alert(results.join('\n'));
          } 
          const remaining=catalogAdminEnabled&&currentProjectId?templateRows:rows;
          const {rows: imported,skipped}=planWorkVolumeCopies(remaining.map(row=>row.item as WorkVolume),workVolumes,()=>createEntityId('work-template'),Date.now());
          if (skipped.length) alert('Đã bỏ qua hạng mục trùng hoặc không hợp lệ:\n'+skipped.join('\n'));
          if (imported.length && onImportWorkVolumes(imported)===false) throw Error('Danh mục hạng mục chưa được cập nhật.');
        }}
      />
      </React.Suspense>}

      {quickEditEnabled && showQuickEdit && <React.Suspense fallback={null}>
      {volumeQuickTab==='catalog-rates' && catalogAdminEnabled && hasStructureManageAccess && hasFinancialAccess && currentProjectId
        ? <ProjectChildRateQuickGrid projectId={currentProjectId} workVolumes={workVolumes} rooms={roomProgressList} floorPlans={floorPlans}
            onTabChange={setVolumeQuickTab} onRatesChanged={onCatalogRatesChanged} onClose={closeVolumeQuickEdit} />
        : <LazyQuickEditGridModal
        open={showQuickEdit}
        tabs={catalogAdminEnabled&&hasStructureManageAccess&&hasFinancialAccess?[{key:'volume',label:'Khối lượng'},{key:'catalog-rates',label:'Hạng mục con'}]:undefined}
        activeTab="volume" onTabChange={setVolumeQuickTab}
        title="Bảng chỉnh nhanh · Khối lượng"
        subtitle="Khu/Khối tự đồng bộ từ các tầng đã gán. KL đã làm là dữ liệu thực tế chỉ đọc."
        columns={quickEditColumns}
        rows={quickEditRows}
        canEdit={hasStructureManageAccess}
        canAddRows={hasStructureManageAccess}
        canDeleteRows={hasStructureManageAccess}
        createEmptyRow={(index) => ({
          __rowKey: `new-work-${Date.now()}-${index}`,
          __new: true,
          __recordId: '',
          title: '',
          structureGroups: '',
          floors: GLOBAL_WORK_SCOPE_LABEL,
          category: '',
          planned: 0,
          actual: 0,
          unit: 'm²',
          unitPrice: 0,
          dueDate: '',
        })}
        onClose={closeVolumeQuickEdit}
        onSave={saveQuickEditRows}
      />}
      </React.Suspense>}

      {/* Add / Edit Work Volume Modal */}
      {hasStructureManageAccess && (showAddForm || editingVolume !== null) && (
        <div className="hnl-ios-safe-modal fixed inset-y-0 right-0 left-0 lg:left-[84px] bg-slate-900/60 backdrop-blur-xs z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="hnl-ios-safe-dialog bg-white w-full sm:max-w-2xl lg:max-w-[1100px] rounded-t-3xl sm:rounded-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col shadow-2xl">
            <div className="shrink-0 flex items-center justify-between border-b border-slate-100 px-5 pt-5 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingVolume ? 'Sửa hạng mục khối lượng' : 'Tạo hạng mục mới'}
              </h3>
              <button
                onClick={handleCloseModal}
                className="w-8 h-8 bg-slate-100 rounded-full font-bold text-slate-500"
              >
                ✕
              </button>
            </div>

            <form data-hnl-pc-v3-form="volume" onSubmit={handleAddSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 pt-4 grid grid-cols-1 lg:grid-cols-6 gap-3 text-xs">
              <div className="lg:col-span-6">
                <div data-hnl-volume-name-row className="mb-1 flex items-center justify-between gap-2">
                  <label className="min-w-0 flex-1 text-slate-700 font-bold">Tên hạng mục Công Việc *</label>
                  <div data-hnl-child-catalog-context={editingVolume?'parent-edit':'parent-create'} className="shrink-0 whitespace-nowrap">
                    {editingVolume ? catalogEntry(editingVolume,true) : currentProjectId&&<button type="button" className={formCatalogActionClass} title="Lưu hạng mục chính rồi mở Hạng mục con sau khi đồng bộ" onClick={event=>{
                      const form=event.currentTarget.form;
                      if(!form||!form.reportValidity()||!window.confirm('Lưu hạng mục chính đang nhập rồi mở danh mục hạng mục con khi đã đồng bộ?'))return;
                      openCatalogAfterSubmit.current=true;try{form.requestSubmit();}finally{openCatalogAfterSubmit.current=false;}
                    }}>
                      <Layers3 className="h-3 w-3 shrink-0" aria-hidden="true" /> Hạng mục con
                    </button>}
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Ví dụ: Trần thạch cao khung chìm"
                  value={title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setTitle(nextTitle);
                    if (!categoryManuallyEdited) setCategory(inferWorkCategoryGroup(nextTitle));
                  }}
                  className="w-full border border-slate-200 rounded-xl p-2.5 font-medium"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:col-span-6 items-start">
                <div className="flex flex-col min-w-0">
                  <label className="h-6 text-slate-700 font-bold mb-1 flex items-center justify-between gap-2">
                    <span>Phạm vi tầng <span className="font-medium text-slate-400">(không bắt buộc)</span></span>
                    {floorPlans && floorPlans.length > 0 && (
                      <span className="text-[10px] text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100 font-bold">
                        Đồng bộ từ Mặt bằng
                      </span>
                    )}
                  </label>
                  <div className="relative" ref={floorDropdownRef}>
                    <div 
                      className="w-full min-h-11 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 bg-white cursor-pointer flex justify-between items-center"
                      onClick={() => setIsFloorDropdownOpen(!isFloorDropdownOpen)}
                    >
                      <span className="truncate">
                        {selectedFloors.length > 0 ? selectedFloors.map((id) => floorOptions.find((floor) => floor.id === id)?.label || id).join(', ') : 'Toàn công trình'}
                      </span>
                      <ChevronDown data-open={isFloorDropdownOpen} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                    </div>
                    {isFloorDropdownOpen && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 max-h-48 overflow-y-auto">
                        <div
                          className="p-2.5 flex items-center hover:bg-indigo-50 cursor-pointer border-b border-slate-100"
                          onClick={() => setSelectedFloors([])}
                        >
                          <input type="checkbox" checked={selectedFloors.length === 0} readOnly className="mr-2.5 w-4 h-4 text-blue-600 rounded border-slate-300" />
                          <span className="font-bold text-indigo-700 truncate">Toàn công trình</span>
                        </div>
                        {floorOptions.map(floorOption => (
                          <div 
                            key={floorOption.id} 
                            className="p-2.5 flex items-center hover:bg-slate-50 cursor-pointer border-b border-slate-100 last:border-0"
                            onClick={() => {
                              setSelectedFloors(prev => {
                                if (prev.includes(floorOption.id)) {
                                  return prev.filter(f => f !== floorOption.id);
                                }
                                return [...prev, floorOption.id];
                              });
                            }}
                          >
                            <input 
                              type="checkbox" 
                              checked={selectedFloors.includes(floorOption.id)} 
                              readOnly 
                              className="mr-2.5 w-4 h-4 text-blue-600 rounded border-slate-300"
                            />
                            <span className="font-medium text-slate-700 truncate">{floorOption.label}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">Không chọn tầng = áp dụng toàn công trình; khi gán vào Căn/Mặt bằng, tầng thực tế lấy từ liên kết của Căn.</p>
                </div>
                <div className="flex flex-col min-w-0">
                  <label className="h-6 text-slate-700 font-bold mb-1 flex items-center">Nhóm hạng mục</label>
                  <input
                    type="text"
                    list="category-options"
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setCategoryManuallyEdited(true);
                    }}
                    className="w-full min-h-11 border border-slate-200 rounded-xl p-2.5 font-bold text-indigo-700"
                    placeholder="Nhập hoặc chọn nhóm"
                  />
                  <datalist id="category-options">
                    {Array.from(new Set([...WORK_CATEGORY_SUGGESTIONS, ...availableCategories])).map((group) => (
                      <option key={group} value={group} />
                    ))}
                  </datalist>
                  <p className="mt-1 text-[10px] text-slate-500">Gợi ý tự động theo tên hạng mục; vẫn có thể nhập nhóm khác.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end lg:col-span-6">
                <div>
                  <div className="h-6 flex items-center justify-between text-slate-700 font-bold text-[11px] sm:text-xs truncate mb-1">
                    <span>Khối lượng kế hoạch *</span>
                    {livePlannedCalc !== null && (
                      <span className="text-blue-600 bg-blue-50 px-1 py-0.5 rounded text-[9px] font-extrabold animate-pulse" title="Kết quả tính toán">
                        = {formatDecimal(livePlannedCalc)}
                      </span>
                    )}
                  </div>
                  <ExpressionDisplayInput
                    type="text"
                    value={plannedStr}
                    onChange={(e) => {
                      const typedVal = e.target.value;
                      setPlannedStr(typedVal);
                      const parsed = evaluateMathExpression(typedVal);
                      setPlanned(parsed !== null ? parsed : (typedVal === '' ? '' : Number(typedVal)));
                    }}
                    onBlur={() => {
                      const parsed = evaluateMathExpression(plannedStr);
                      if (parsed !== null) setPlanned(parsed);
                    }}
                    className="w-full border border-slate-200 rounded-xl p-2.5 font-bold text-blue-600 focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div>
                  <div className="h-6 flex items-center justify-between gap-1 text-slate-700 font-bold text-[11px] sm:text-xs truncate mb-1">
                    <span className="truncate">Khối lượng thực hiện</span>
                    <span className="text-[9px] text-emerald-600 font-semibold bg-emerald-50 px-1 py-0.5 rounded border border-emerald-100 shrink-0" title="Khối lượng thực hiện tự động cập nhật từ Mặt bằng">🔗 MB</span>
                  </div>
                  <input
                    type="text"
                    value={actual !== '' ? formatDecimal(Number(actual)) : '0'}
                    disabled
                    readOnly
                    className="w-full border border-slate-200 rounded-xl p-2.5 font-bold bg-slate-50 text-slate-500 cursor-not-allowed text-center"
                    title="Khối lượng thực hiện tự động cập nhật từ danh sách nghiệm thu ở mục Mặt bằng"
                  />
                </div>
                <div>
                  <div className="h-6 flex items-center text-slate-700 font-bold text-[11px] sm:text-xs truncate mb-1">
                    Đơn vị
                  </div>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5"
                  />
                </div>
              </div>

              {hasFinancialAccess && (
                <div data-hnl-volume-unit-price="true" className="lg:col-span-3 min-w-0">
                  <label className="h-6 text-slate-700 font-bold mb-1 flex items-center justify-between">
                    <span>Đơn giá VNĐ / {unit}</span>
                    {liveUnitPriceCalc !== null && (
                      <span className="text-indigo-600 bg-indigo-50 px-1 py-0.5 rounded text-[9px] font-extrabold animate-pulse" title="Kết quả tính toán">
                        = {formatDecimal(liveUnitPriceCalc)}
                      </span>
                    )}
                  </label>
                  <ExpressionDisplayInput
                    type="text"
                    value={unitPriceStr}
                    onChange={(e) => {
                      const typedVal = e.target.value;
                      setUnitPriceStr(typedVal);
                      const parsed = evaluateMathExpression(typedVal);
                      setUnitPrice(parsed !== null ? parsed : (typedVal === '' ? '' : Number(typedVal)));
                    }}
                    onBlur={() => {
                      const parsed = evaluateMathExpression(unitPriceStr);
                      if (parsed !== null) setUnitPrice(parsed);
                    }}
                    className="w-full border border-slate-200 rounded-xl p-2.5 font-bold focus:ring-2 focus:ring-indigo-500 lg:h-9"
                  />
                </div>
              )}

              {/* Ngày Hạn Định (DueDate) */}
              <div data-hnl-volume-due-date="true" className={`min-w-0 ${hasFinancialAccess ? 'lg:col-span-3' : 'lg:col-span-6'}`}>
                <div className="h-6 mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="hnl-volume-due-date" className="text-slate-700 font-bold">Hạn hoàn thành</label>
                  {dueDate && (
                    <button
                      type="button"
                      onClick={() => setDueDate('')}
                      data-hnl-volume-due-clear="true"
                      className="h-6 min-h-0 shrink-0 text-[11px] text-rose-600 hover:underline font-bold cursor-pointer"
                    >
                      ✕ Xóa hạn
                    </button>
                  )}
                </div>
                <input
                  id="hnl-volume-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 lg:h-9"
                />
                <div data-hnl-volume-due-quick="true" className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[10px]">
                  <span className="text-slate-500 font-semibold">Chọn nhanh:</span>
                  <button
                    type="button"
                    onClick={() => setDueDate(getTodayDateString())}
                    className="px-2 py-1 bg-white hover:bg-slate-200 border border-slate-200 rounded-lg font-bold text-slate-700 cursor-pointer shadow-2xs"
                  >
                    Hôm nay
                  </button>
                  <button
                    type="button"
                    onClick={() => setDueDate(addDaysToDateString(getTodayDateString(), 1))}
                    className="px-2 py-1 bg-white hover:bg-slate-200 border border-slate-200 rounded-lg font-bold text-slate-700 cursor-pointer shadow-2xs"
                  >
                    +1 ngày
                  </button>
                  <button
                    type="button"
                    onClick={() => setDueDate(addDaysToDateString(getTodayDateString(), 3))}
                    className="px-2 py-1 bg-white hover:bg-slate-200 border border-slate-200 rounded-lg font-bold text-slate-700 cursor-pointer shadow-2xs"
                  >
                    +3 ngày
                  </button>
                  <button
                    type="button"
                    onClick={() => setDueDate(addDaysToDateString(getTodayDateString(), 7))}
                    className="px-2 py-1 bg-white hover:bg-slate-200 border border-slate-200 rounded-lg font-bold text-slate-700 cursor-pointer shadow-2xs"
                  >
                    +7 ngày
                  </button>
                </div>
              </div>

              <div data-hnl-pc-v35-actions="volume-save" className={`sticky bottom-0 z-10 -mx-5 -mb-5 mt-1 grid gap-2 border-t border-slate-100 bg-white px-5 py-4 lg:col-span-6 ${editingVolume ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {!editingVolume && (
                  <WorkVolumeFormActionButton type="submit" name="submitMode" value="continue" tone="secondary">
                    Lưu & thêm tiếp
                  </WorkVolumeFormActionButton>
                )}
                <WorkVolumeFormActionButton type="submit" name="submitMode" value="close">
                  {editingVolume ? 'Cập nhật hạng mục' : 'Lưu & đóng'}
                </WorkVolumeFormActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailVolumeTarget && detailBreakdown && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/65 backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl md:max-w-3xl lg:max-w-5xl rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[94vh] overflow-hidden flex flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Layers3 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <h3 className="font-extrabold text-slate-900 truncate">Chi tiết khối lượng · {detailVolumeTarget.title}</h3>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Tổng danh mục: <strong>{formatDecimal(progressPair(detailVolumeTarget).actual)}</strong> / {formatDecimal(detailVolumeTarget.planned)} {detailVolumeTarget.unit}
                  {' · '}{hasDetailFilters?'Phân bổ đang xem: ':'Phân bổ qua Căn / Phòng: '}<strong>{formatDecimal(detailDisplayTotals.within)}</strong> / {formatDecimal(detailDisplayTotals.assigned)} {detailVolumeTarget.unit}
                  {' · '}<WorkVolumeProgressValue className="font-bold text-blue-700"
                    detail={(detailDisplayTotals.weightedRows||detailDisplayTotals.fallbackRows)?progressOriginalQuantityDetail(detailDisplayTotals.physicalActual,detailDisplayTotals.actual,detailVolumeTarget.unit,formatDecimal):undefined}>
                    {detailDisplayTotals.percent}%
                  </WorkVolumeProgressValue>
                  {detailDisplayTotals.excess>0?<span> · Vượt KH: +{formatDecimal(detailDisplayTotals.excess)} {detailVolumeTarget.unit}</span>:null}{detailDisplayTotals.unplanned>0?<span> · Chưa KH: {formatDecimal(detailDisplayTotals.unplanned)} {detailVolumeTarget.unit}</span>:null}
                  {detailDisplayTotals.fallbackRows?<span className="block">{detailDisplayTotals.fallbackRows} căn cần đối chiếu, chưa tính vào KL xác nhận</span>:null}
                </p>
                {!hasStructureManageAccess&&<div data-hnl-child-catalog-context="parent-detail">{catalogEntry(detailVolumeTarget)}</div>}
              </div>
              <button type="button" onClick={() => setDetailVolumeTarget(null)} className="p-2 rounded-xl hover:bg-slate-100 text-slate-500" aria-label="Đóng chi tiết khối lượng">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div data-hnl-pc-v3-inner="volume-breakdown-filter" className="p-3 sm:p-4 border-b border-slate-200 bg-slate-50/80 space-y-2">
              <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${normalizedStructureConfig.enabled ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
                {normalizedStructureConfig.enabled && (
                  <div className="relative">
                    <button type="button" aria-expanded={showDetailStructureGroupPicker} onClick={() => { setShowDetailStructureGroupPicker((value) => !value); setShowDetailFloorPicker(false); setShowDetailRoomPicker(false); setShowDetailTeamPicker(false); }} className="flex w-full items-center justify-between rounded-xl border border-indigo-200 bg-white p-2.5 text-left text-xs font-semibold">
                      <span className="truncate">{detailStructureSummary}</span><ChevronDown data-open={showDetailStructureGroupPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                    </button>
                    {showDetailStructureGroupPicker && (
                      <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50">
                          <input type="checkbox" checked={detailStructureGroupIds.length === 0} onChange={() => setDetailStructureGroupIds([])} /> Tất cả {normalizedStructureConfig.label}
                        </label>
                        {normalizedStructureConfig.groups.map((group) => (
                          <label key={group.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50">
                            <input type="checkbox" checked={detailStructureGroupIds.includes(group.id)} onChange={() => setDetailStructureGroupIds((ids) => ids.includes(group.id) ? ids.filter((id) => id !== group.id) : [...ids, group.id])} /> {group.name}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="relative">
                  <button type="button" aria-expanded={showDetailFloorPicker} onClick={() => { setShowDetailFloorPicker((value) => !value); setShowDetailStructureGroupPicker(false); setShowDetailRoomPicker(false); setShowDetailTeamPicker(false); }} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold">
                    <span className="truncate">{detailFloorSummary}</span><ChevronDown data-open={showDetailFloorPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                  </button>
                  {showDetailFloorPicker && (
                    <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50"><input type="checkbox" checked={detailFloorIds.length === 0} onChange={() => setDetailFloorIds([])} /> Tất cả tầng</label>
                      {detailVisibleFloorOptions.map((floor) => <label key={floor.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50"><input type="checkbox" checked={detailFloorIds.includes(floor.id)} onChange={() => setDetailFloorIds((ids) => ids.includes(floor.id) ? ids.filter((id) => id !== floor.id) : [...ids, floor.id])} /> {floor.floorName}</label>)}
                    </div>
                  )}
                </div>
                <div className="relative">
                  <button type="button" aria-expanded={showDetailRoomPicker} onClick={() => { setShowDetailRoomPicker((value) => !value); setShowDetailStructureGroupPicker(false); setShowDetailFloorPicker(false); setShowDetailTeamPicker(false); }} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold">
                    <span className="truncate">{detailRoomSummary}</span><ChevronDown data-open={showDetailRoomPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                  </button>
                  {showDetailRoomPicker && (
                    <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50"><input type="checkbox" checked={detailRoomIds.length === 0} onChange={() => setDetailRoomIds([])} /> Tất cả Căn / Phòng</label>
                      {detailVisibleRoomOptions.map((row) => <label key={row.roomId} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50"><input type="checkbox" checked={detailRoomIds.includes(row.roomId)} onChange={() => setDetailRoomIds((ids) => ids.includes(row.roomId) ? ids.filter((id) => id !== row.roomId) : [...ids, row.roomId])} /><span className="min-w-0 truncate"><span className="font-semibold">{row.roomName}</span><span className="text-slate-500"> · {row.floorName}</span></span></label>)}
                    </div>
                  )}
                </div>
                <div className="relative">
                  <button type="button" aria-expanded={showDetailTeamPicker} onClick={() => { setShowDetailTeamPicker((value) => !value); setShowDetailStructureGroupPicker(false); setShowDetailFloorPicker(false); setShowDetailRoomPicker(false); }} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold">
                    <span className="truncate">{detailTeamSummary}</span><ChevronDown data-open={showDetailTeamPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                  </button>
                  {showDetailTeamPicker && (
                    <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50"><input type="checkbox" checked={detailTeamNames.length === 0} onChange={() => setDetailTeamNames([])} /> Tất cả đội</label>
                      {detailVisibleTeamOptions.map((name) => <label key={name} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50"><input type="checkbox" checked={detailTeamNames.includes(name)} onChange={() => setDetailTeamNames((names) => names.includes(name) ? names.filter((item) => item !== name) : [...names, name])} /> {name}</label>)}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input value={detailSearch} onChange={(event) => setDetailSearch(event.target.value)} placeholder="Tìm Căn / Phòng, tầng hoặc đội..." className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
                </div>
                {hasDetailFilters && (
                  <button type="button" onClick={() => { setDetailSearch(''); setDetailStructureGroupIds([]); setDetailFloorIds([]); setDetailRoomIds([]); setDetailTeamNames([]); }} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-extrabold text-indigo-700 hover:bg-indigo-50">Đặt lại bộ lọc</button>
                )}
              </div>
              <QuickSortBar
                itemCount={detailRows.length}
                minItems={0}
                options={[
                  { key: 'floor', label: 'Tầng', kind: 'floor' },
                  { key: 'room', label: 'Căn / Phòng', kind: 'alpha' },
                  { key: 'team', label: 'Đội', kind: 'alpha' },
                  { key: 'assigned', label: 'KL giao', kind: 'number' },
                  { key: 'actual', label: 'Đã thực hiện', kind: 'number' },
                  { key: 'progress', label: 'Tiến độ', kind: 'number' },
                ]}
                activeKey={detailSortBy}
                order={detailSortOrder}
                onChange={(key, order) => { setDetailSortBy(key as typeof detailSortBy); setDetailSortOrder(order); }}
                onReset={() => { setDetailSortBy('floor'); setDetailSortOrder('asc'); }}
                summary={`${detailRows.length} Căn / Phòng`}
              />
            </div>

            <div className="flex-1 overflow-auto p-3 sm:p-4" data-hnl-volume-detail-scrollbody="true">
              {detailRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">Không có Căn / Phòng phù hợp phạm vi lọc.</div>
              ) : (
                <div className="min-w-max rounded-2xl border border-slate-200">
                  <table className="w-max min-w-full table-auto whitespace-nowrap text-[11px] leading-4" data-hnl-table-row-height="32" data-hnl-volume-detail-table="true">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr className="h-8">
                        <TableRowNumberHeader tone="soft" />
                        {normalizedStructureConfig.enabled && <th className="px-2 py-0 text-left">{normalizedStructureConfig.label}</th>}
                        <th className="px-2 py-0 text-left">Tầng</th>
                        <th className="px-2 py-0 text-left">Căn / Phòng</th>
                        <th className="px-2 py-0 text-left">Đội thi công</th>
                        <th className="px-2 py-0 text-right">KL giao</th>
                        <th className="px-2 py-0 text-right">{detailDisplayTotals.weightedRows?'Đã thực hiện (QĐ)':'Đã thực hiện'}</th>
                        <th className="px-2 py-0 text-right">Tiến độ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailRows.map((row, index) => {
                        const floor = floorPlans.find((item) => item.id === row.floorId);
                        const groupId = floor ? resolveFloorStructureGroupId(floor, normalizedStructureConfig) : normalizedStructureConfig.defaultGroupId;
                        return (
                          <tr key={row.roomId} className="h-8 bg-white hover:bg-indigo-50/40">
                            <TableRowNumberCell index={index} />
                            {normalizedStructureConfig.enabled && <td className="px-2 py-0 font-bold text-indigo-700">{getStructureGroupName(groupId, normalizedStructureConfig)}</td>}
                            <td className="px-2 py-0 font-semibold text-slate-700">{row.floorName}</td>
                            <td className="px-2 py-0 font-extrabold text-slate-900">
                              {onOpenRoomFromDetail ? (
                                <button type="button" data-hnl-volume-detail-room={row.roomId} onClick={() => openRoomFromVolumeDetail(row.roomId, row.floorId)}
                                  className="h-8 min-h-8 rounded-md px-1 text-left text-indigo-700 underline decoration-dotted underline-offset-2 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500"
                                  title={`Mở căn/phòng ${row.roomName} trên Mặt bằng; có thể quay lại Chi tiết khối lượng`}>
                                  {row.roomName}
                                </button>
                              ) : row.roomName}
                            </td>
                            <td className="px-2 py-0 text-slate-600">{row.teamNames.length > 0 ? row.teamNames.join(', ') : 'Chưa gán đội'}</td>
                            <td data-hnl-volume-detail-assigned className="px-2 py-0 text-right font-semibold">{formatDecimal(roomProgressDisplayPair(row).assigned)} {detailVolumeTarget.unit}</td>
                            <td data-hnl-volume-detail-actual className="px-2 py-0 text-right font-extrabold text-emerald-700">{formatDecimal(roomProgressDisplayPair(row).actual)} {detailVolumeTarget.unit}</td>
                            <td className="px-2 py-0 text-right">
                              <WorkVolumeProgressValue className={`inline-flex min-w-[48px] justify-center rounded-full px-2 py-1 font-extrabold ${row.progressPercent >= 100 ? 'bg-emerald-100 text-emerald-800' : row.progressPercent > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'}`}
                                detail={(row.progressEquivalentActual!==undefined||row.weightReason)?progressOriginalQuantityDetail(row.actualVolume,roomProgressDisplayPair(row).actual,detailVolumeTarget.unit,formatDecimal):undefined}>
                                {row.weightReason ? "—" : row.progressPercent+"%"}
                              </WorkVolumeProgressValue>{row.weightReason?<span className="block text-[10px] text-amber-700">Cần đối chiếu</span>:null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-50 font-extrabold text-slate-800">
                      <tr className="h-8">
                        <td colSpan={normalizedStructureConfig.enabled ? 5 : 4} className="px-2 py-0">TỔNG TRONG PHẠM VI ĐANG XEM · {detailRows.length} Căn / Phòng{detailTeamNames.length > 0 && <span className="block text-amber-800">Chỉ tính phần được xác định theo đội; không gộp tên trùng mã hoặc dòng cũ chưa rõ đội.</span>}</td>
                        <td data-hnl-volume-detail-total-assigned className="px-2 py-0 text-right">{formatDecimal(detailDisplayTotals.assigned)} {detailVolumeTarget.unit}</td>
                        <td data-hnl-volume-detail-total-actual className="px-2 py-0 text-right text-emerald-700">{formatDecimal(detailDisplayTotals.within)} {detailVolumeTarget.unit}{detailDisplayTotals.excess>0?<span className="block text-amber-700">Vượt: +{formatDecimal(detailDisplayTotals.excess)}</span>:null}{detailDisplayTotals.unplanned>0?<span className="block text-amber-700">Chưa KH: {formatDecimal(detailDisplayTotals.unplanned)}</span>:null}</td>
                        <td data-hnl-volume-detail-total-progress className="px-2 py-0 text-right">{detailDisplayTotals.percent}%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

            {/* Delete Volume Confirmation Modal */}
      {hasStructureManageAccess && deletingVolumeTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-5 max-w-xs w-full space-y-4 border border-slate-100 shadow-2xl text-center">
            <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Xác nhận xóa hạng mục</h3>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn xóa hạng mục <strong className="text-slate-800">{deletingVolumeTarget.title} ({deletingVolumeTarget.floor})</strong> không?
              </p>
              <p className="text-[11px] text-indigo-600 mt-1 font-medium">💡 Thao tác này có thể Hoàn tác.</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeletingVolumeTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  onDeleteWorkVolume(deletingVolumeTarget.id);
                  setDeletingVolumeTarget(null);
                }}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs shadow"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {isActive&&currentProjectId&&catalogParent&&<div key={currentProjectId+'|'+(catalogParent.workCategoryId||catalogParent.id)}><ProjectChildCatalogPanel
        projectId={currentProjectId} parentId={catalogParent.workCategoryId||catalogParent.id}
        title={catalogParent.title} restoreDetail={catalogRestore} onOpenRoom={onOpenRoomFromDetail?openRoomFromChildDetail:undefined} teams={teams} structureConfig={structureConfig} rooms={roomProgressList} workVolumes={workVolumes} floorPlans={floorPlans} returnFocusRef={catalogReturnFocus} onRatesChanged={onCatalogRatesChanged} canEdit={catalogAdminEnabled&&hasStructureManageAccess}
        onOpenLegacyRates={onOpenCatalogLegacyRates?()=>{
          onOpenCatalogLegacyRates(catalogParent.workCategoryId||catalogParent.id);
          setCatalogParent(undefined);
        }:undefined}
        onClose={()=>{setCatalogRestore(undefined);setCatalogParent(undefined);}} /></div>}
    </div>
  );
};
