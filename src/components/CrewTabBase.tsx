import {getCurrentRealFirebaseUser} from '../lib/firebase';
import type {TeamPaymentRateSnapshot} from '../utils/teamPaymentForm';
import { teamRateVietnamDate } from '../utils/projectTeamRates';
import { isAdvancePeriod, type TeamAdvanceDraft } from '../utils/teamPaymentAdvance';
import { getCrewTaskDescription } from '../utils/crewTaskDescription';
import { TableRowNumberHeader, TableRowNumberCell } from './TableRowNumber';
import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import { DesktopWorkspaceMetrics } from './DesktopWorkspaceMetrics';
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { assertSafeExcelImportFile } from '../utils/excelImportUtils';
import { 
  Users, 
  Calendar, 
  Plus, 
  Trash2, 
  Edit2, 
  Copy, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown, 
  MapPin, 
  Clipboard, 
  User, 
  X, 
  TrendingUp,
  Briefcase,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Download,
  Upload,
  FileSpreadsheet,
  Banknote,
  BarChart3,
  Home,
  CheckCircle,
  ArrowUpDown,
  PackageSearch,
  Wrench
} from 'lucide-react';
import { CrewRecord, FloorPlan, TeamInfo, RoomProgressItem, DefectItem, CrewFloorWork, CrewFloorCategoryWork, AcceptanceStatus, RoomInspectionResult, WorkVolume, InventoryItem, MaterialNorm } from '../types';
import { formatDateDDMMYYYY, formatExcelDate, toLocalDateInputValue, addLocalCalendarDaysToDateInput } from '../utils/dateFormatter';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDecimal, evaluateMathExpression, useFormatSettings, parseExcelNumber } from '../utils/numberUtils';
import { isTeamMatch, calculateTeamStatistics, teamCategoryKey, FloorGroupDetail } from '../utils/teamUtils';
import type { ProjectProgressWeightContext } from '../utils/workVolumeComputation';
import { confirmedProgressPercent } from '../utils/progressPercent';
import { SortOrder, applySortOrder, compareDateValues, compareFloorValues, naturalCompare } from '../utils/sortUtils';
import { PhotoAttachmentPicker } from './PhotoAttachmentPicker';
import { MathNumberInput } from './MathNumberInput';
import { deleteEntityPhotos } from '../utils/photoStorage';
import { saveWorkbookFile } from '../utils/fileExport';
import { createEntityId } from '../utils/idUtils';
import { QuickSortBar } from './QuickSortBar';
import { DataManagementMenu } from './DataManagementMenu';
import { AddSourceMenu } from './AddSourceMenu';
import type { QuickGridColumn, QuickGridRow } from './QuickEditGridModal';
const LazyQuickEditGridModal = React.lazy(() => import('./QuickEditGridModal').then((m) => ({ default: m.QuickEditGridModal })));
const LazyCatalogTemplatePickerModal = React.lazy(() => import('./CatalogTemplatePickerModal').then((m) => ({ default: m.CatalogTemplatePickerModal })));
import { UserRole, canEditCrewData, canDeleteBusinessData, canDeleteCrewRecord, canManageTeams, canImportData } from '../utils/securityUtils';
import { findWorsenedTeamNameConflict, normalizeTeamDirectoryName, resolveUniqueTeamByDirectoryName } from '../utils/teamDirectoryIntegrity';
import { canonicalWorkCategoryId, isActiveRecord, buildTeamResolver, resolveTeamId, resolveStageTeamId, normalizeLinkText, resolveWorkVolumeRef, workVolumeAppliesToFloor } from '../utils/linkageIntegrity';
import { buildCrewDailyIdentityResolver, getCrewShiftCounts } from '../utils/crewUtils';
import { ContactMenu } from './ContactMenu';
import { ShareEntityMenu } from './ShareEntityMenu';
import { CrewReportShareModal } from './CrewReportShareModal';
import { computeTeamMaterialReconciliation } from '../utils/teamMaterialReconciliation';
import { computeTeamEquipmentIssues } from '../utils/teamEquipmentIssues';
import { TeamIssuedVoucherHistory } from './TeamIssuedVoucherHistory';
import { SettingsFeatureSheet } from './SettingsFeatureSheet';
import { useProjectEquipmentLabels } from '../hooks/useProjectEquipmentLabels';
import { createWarehouseDisplayNames } from '../utils/warehouseDisplayName';
import {
  getStructureGroupName,
  normalizeStructureGroupConfig,
  resolveFloorStructureGroupId,
  type ProjectStructureConfig,
} from '../utils/structureGroupUtils';

const CrewPhotoCount: React.FC<{ projectId?: string; recordId: string }> = ({ projectId, recordId }) => {
  if (!projectId) {
    return (
      <div className="mt-2.5 pt-2 border-t border-slate-100">
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] font-extrabold text-slate-500">
          <FileText className="w-3.5 h-3.5" />
          Chưa có ảnh hiện trường
        </span>
      </div>
    );
  }

  return (
    <div className="mt-2.5 pt-2 border-t border-slate-100">
      <PhotoAttachmentPicker
        projectId={projectId}
        entityType="crewRecord"
        entityId={recordId}
        category="crew_progress"
        label="Ảnh hiện trường"
        readOnly
        compactViewerButton
      />
    </div>
  );
};

/** Ephemeral UI snapshot for exact return from an issued warehouse voucher. No Firestore write. */
type TeamHistorySelection = { projectId: string; teamId: string; kind: 'material' | 'equipment'; rowKey: string; tableScrollTop: number; expandedDate?: string };
export interface CrewVoucherOrigin {
  projectId: string;
  teamId: string;
  tab: 'rooms' | 'materials' | 'equipment' | 'defects' | 'logs';
  activeSubTab: 'logs' | 'teams';
  defectFilter: 'all' | 'open' | 'resolved';
  teamDefectSortBy: 'floor' | 'room' | 'status' | 'due';
  teamDefectSortOrder: 'asc' | 'desc';
  teamMaterialSortBy: 'name' | 'issued' | 'expected' | 'variance';
  teamMaterialSortOrder: 'asc' | 'desc';
  viewport: { scrollTop: number; pageScrollY: number; history?: TeamHistorySelection };
}
export type CrewVoucherReturnRequest = CrewVoucherOrigin & { token: number };

interface CrewTabProps {
  loadChildReportCatalog?:()=>Promise<import('../utils/projectChildCatalog').ChildCatalogBackupProject>;
  progressWeights?: ProjectProgressWeightContext;
  materialChildCatalog?: readonly import('../utils/projectChildCatalog').ProjectChildCatalogItem[];
  weightUnavailable?: boolean;
  isActive?: boolean;
  quickEditEnabled?: boolean;
  projectId?: string;
  userRole: UserRole;
  roleResolved: boolean;
  currentUserUid?: string;
  projectName?: string;
  projectLocation?: string;
  contractorName?: string;
  crewRecords: CrewRecord[];
  floorPlans: FloorPlan[];
  structureConfig: ProjectStructureConfig;
  roomProgressList?: RoomProgressItem[];
  defects?: DefectItem[];
  workVolumes?: WorkVolume[];
  inventory?: InventoryItem[];
  materialNorms?: MaterialNorm[];
  onAddCrewRecord: (record: Omit<CrewRecord, 'id'> & { id?: string }) => void;
  onSaveCrewLogWithTeam?: (record: CrewRecord, editing: boolean) => boolean | Promise<boolean>;
  onUpdateCrewRecord: (id: string, record: Partial<CrewRecord>) => void;
  onDeleteCrewRecord: (id: string) => void;
  onDeleteMultipleCrewRecords?: (ids: string[]) => void;
  onCopyCrewRecordsFromDate: (sourceDate: string, targetDate: string) => void;
  onOpenTeamRateSheet?: () => void;
  renderTeamRateQuick?: (controls:{tabs:Array<{key:string;label:string}>;activeTab:string;onTabChange:(key:string)=>void;onClose:()=>void})=>React.ReactNode;
  loadTeamPaymentRates?: () => Promise<TeamPaymentRateSnapshot>;
  teamRateRefreshKey?: number;
  teamAdvanceDrafts?: ReadonlyMap<string,TeamAdvanceDraft>;
  onPaymentHistoryScope?: (scope:{key:string;editing:boolean}|null)=>void;
  onTeamAdvanceDraftChange?: (key:string,draft:TeamAdvanceDraft,expected:TeamAdvanceDraft)=>Promise<boolean>;
  verifyTeamPaymentForExport?: (key:string)=>Promise<TeamAdvanceDraft>;
  paymentDraftReady?: boolean;
  paymentDraftSaving?: boolean;
  paymentDraftError?: string;
  onOpenExportPdf?: () => void;
  onExportExcel?: () => void;
  /** Open a current-project source voucher by immutable ID; navigation only. */
  onOpenWarehouseVoucher?: (voucherId: string, origin: CrewVoucherOrigin) => void;
  voucherReturnRequest?: CrewVoucherReturnRequest | null;
  onVoucherReturnRestored?: (token: number) => void;
  teams?: TeamInfo[];
  onUpdateTeams?: (teams: TeamInfo[], options?: { quickEditUpsertIds: string[] }) => void;
}

const buildCrewRecordShareText = (record: CrewRecord, projectName?: string, projectLocation?: string) => {
  const counts = getCrewShiftCounts(record);
  const floors = Array.from(new Set([
    record.floorName,
    ...(record.floorWorks || []).map((work) => work.floorName),
  ].map((value) => String(value || '').trim()).filter(Boolean)));
  const tasks = Array.from(new Set([
    getCrewTaskDescription(record),
    ...(record.floorWorks || []).flatMap((work) => (work.categories || []).flatMap((category) => [
      category.categoryName,
      ...(category.subItems || []),
    ])),
  ].map((value) => String(value || '').trim()).filter(Boolean)));
  return [
    'Bảng theo dõi nhân công theo ngày',
    projectName ? `Dự án: ${projectName}` : '',
    projectLocation ? `Địa điểm: ${projectLocation}` : '',
    `Ngày: ${formatDateDDMMYYYY(record.date)}`,
    `Đội: ${record.teamName || 'Chưa cập nhật'}`,
    record.leaderName ? `Đội trưởng: ${record.leaderName}` : '',
    floors.length ? `Tầng / khu vực: ${floors.join(', ')}` : '',
    `Sáng: ${counts.morning} người`,
    `Chiều: ${counts.afternoon} người`,
    `Tối: ${counts.evening} người`,
    `Quân số tham chiếu: ${Number(record.workerCount || 0)} người`,
    tasks.length ? `Công việc: ${tasks.join(' · ')}` : '',
    record.notes ? `Ghi chú: ${record.notes}` : '',
    'Lưu ý: Sáng/Chiều/Tối là quân số theo ca, không cộng thành số người duy nhất trong ngày.',
  ].filter(Boolean).join('\n');
};

type TeamSortOrder = SortOrder;
type TeamLogSortMode = 'date' | 'floor';

const getFloorPlanById = (floorPlans: FloorPlan[], floorId?: string | null) =>
  floorId ? floorPlans.find(floor => floor.id === floorId) : undefined;

const getDefectRoomSortLabel = (defect: DefectItem, rooms: RoomProgressItem[]) => {
  const roomName = defect.roomId ? rooms.find(room => room.id === defect.roomId)?.roomName : '';
  return roomName || defect.roomId || defect.axisGrid || defect.positionDetail || '';
};

const getCrewLogFloorEntries = (log: CrewRecord, floorPlans: FloorPlan[]) => {
  const entries: Array<{ floorId?: string; floorName?: string }> = [];
  const floorIds = Array.isArray((log as CrewRecord & { floorIds?: string[] }).floorIds)
    ? (log as CrewRecord & { floorIds?: string[] }).floorIds || []
    : [];

  floorIds.forEach(floorId => {
    const floor = getFloorPlanById(floorPlans, floorId);
    entries.push({ floorId, floorName: floor?.floorName });
  });

  if (Array.isArray(log.floorWorks)) {
    log.floorWorks.forEach(work => {
      entries.push({ floorId: work.floorId, floorName: work.floorName });
    });
  }

  if (entries.length === 0 && (log.floorId || log.floorName)) {
    const names = log.floorName
      ? log.floorName.split(/\s*,\s*/).map(name => name.trim()).filter(Boolean)
      : [];
    if (names.length > 1) {
      names.forEach(name => entries.push({ floorName: name }));
    } else {
      const floor = getFloorPlanById(floorPlans, log.floorId);
      entries.push({ floorId: log.floorId, floorName: log.floorName || floor?.floorName });
    }
  }

  const seen = new Set<string>();
  return entries.filter(entry => {
    const key = `${entry.floorId || ''}|${entry.floorName || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return Boolean(entry.floorId || entry.floorName);
  });
};

const getCrewLogPrimaryFloor = (log: CrewRecord, floorPlans: FloorPlan[]) => {
  const entries = getCrewLogFloorEntries(log, floorPlans);
  return [...entries].sort(compareFloorValues)[0] || { floorName: log.floorName || '' };
};

const getCrewLogFloorLabel = (log: CrewRecord, floorPlans: FloorPlan[]) => {
  const entries = getCrewLogFloorEntries(log, floorPlans);
  if (entries.length === 0) return log.floorName || 'Chưa chọn tầng';
  return entries
    .sort(compareFloorValues)
    .map(entry => entry.floorName || entry.floorId || 'Chưa chọn tầng')
    .join(', ');
};



const LazyCrewTeamPaymentPreview = React.lazy(() => import('./CrewTeamPaymentPreview').then(m => ({default:m.CrewTeamPaymentPreview})));
export const CrewTab: React.FC<CrewTabProps> = ({
  progressWeights, weightUnavailable=false,loadChildReportCatalog,
  materialChildCatalog,
  isActive = true,
  quickEditEnabled = true,
  projectId = 'default-project',
  userRole,
  roleResolved,
  currentUserUid = '',
  projectName,
  projectLocation,
  contractorName,
  crewRecords,
  floorPlans,
  structureConfig,
  roomProgressList = [],
  defects = [],
  workVolumes = [],
  inventory = [],
  materialNorms = [],
  onAddCrewRecord,
  onSaveCrewLogWithTeam,
  onUpdateCrewRecord,
  onDeleteCrewRecord,
  onDeleteMultipleCrewRecords,
  onCopyCrewRecordsFromDate,
  onOpenTeamRateSheet,
  renderTeamRateQuick,
  loadTeamPaymentRates,
  teamRateRefreshKey,
  teamAdvanceDrafts,
  onTeamAdvanceDraftChange,
  verifyTeamPaymentForExport,
  paymentDraftReady=false,paymentDraftSaving=false,paymentDraftError='',
  onPaymentHistoryScope,
  onOpenExportPdf,
  onExportExcel,
  onOpenWarehouseVoucher,
  voucherReturnRequest = null,
  onVoucherReturnRestored,
  teams: propTeams,
  onUpdateTeams,
}) => {
  const { t } = useLanguage();
  const isDesktopRuntime = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('app') === 'desktop';
  const crewModalRailInsetClass = isDesktopRuntime ? 'left-[84px]' : 'left-0 lg:left-[84px]';
  const canOperate = roleResolved && canEditCrewData(userRole);
  // Bulk deletion remains ADMIN-only. EDITOR can remove only a record they created,
  // and that record still goes through the normal Trash / soft-delete sync pipeline.
  const canDelete = roleResolved && canDeleteBusinessData(userRole);
  const canDeleteRecord = (record: CrewRecord) =>
    roleResolved && canDeleteCrewRecord(userRole, currentUserUid, record.createdByUid);
  const canManageTeamDirectory = roleResolved && canManageTeams(userRole);
  const canImportTeams = roleResolved && canImportData(userRole) && canManageTeams(userRole);
  // Navigation Tabs: 'logs' (Daily logs) or 'teams' (Manage team directory)
  const [activeSubTab, setActiveSubTab] = useState<'logs' | 'teams'>('logs');
  useFormatSettings();
  const [selectedRecordIds, setSelectedRecordIds] = useState<string[]>([]);
  const normalizedStructureConfig = useMemo(() => normalizeStructureGroupConfig(structureConfig), [structureConfig]);
  // Khu/Khối remains in persisted data; Crew lists/statistics stay project-wide and show location per item.
  const selectedStructureGroupId = 'all';
  // Explicit Khu/Khối selector for the crew log editor. This is separate from the
  // project-wide list scope so users can see/control the hierarchy without hiding logs.
  const [selectedLogStructureGroupId, setSelectedLogStructureGroupId] = useState('');
  const activeLogStructureGroupId = normalizedStructureConfig.enabled
    && normalizedStructureConfig.groups.some((group) => group.id === selectedLogStructureGroupId)
      ? selectedLogStructureGroupId
      : normalizedStructureConfig.defaultGroupId;

  const floorById = useMemo(
    () => new Map<string, FloorPlan>(floorPlans.map((floor) => [floor.id, floor] as const)),
    [floorPlans],
  );

  const getRecordStructureGroupIds = useCallback((record: CrewRecord): string[] => {
    const ids = new Set<string>();
    const floorRefs = [
      ...(record.floorId ? [record.floorId] : []),
      ...((record.floorWorks || []).map((work) => work.floorId)),
    ].filter(Boolean);
    floorRefs.forEach((floorId) => {
      const floor = floorById.get(floorId);
      if (floor) ids.add(resolveFloorStructureGroupId(floor, normalizedStructureConfig));
    });
    // Floor linkage is authoritative after Khu/Khối is introduced. An explicit
    // structureGroupId is only a fallback for records that have no resolvable floor.
    // This prevents a stale legacy group id from making one record appear in two groups
    // after its floor is moved to another Khu/Khối.
    if (ids.size === 0 && record.structureGroupId && normalizedStructureConfig.groups.some((group) => group.id === record.structureGroupId)) {
      ids.add(record.structureGroupId);
    }
    if (ids.size === 0) ids.add(normalizedStructureConfig.defaultGroupId);
    return Array.from(ids);
  }, [floorById, normalizedStructureConfig]);

  const recordMatchesStructureGroup = (record: CrewRecord, groupId: string): boolean =>
    groupId === 'all' || getRecordStructureGroupIds(record).includes(groupId);

  const floorMatchesStructureGroup = (floorId?: string, groupId = selectedStructureGroupId): boolean => {
    if (groupId === 'all') return true;
    const floor = floorId ? floorById.get(floorId) : undefined;
    return Boolean(floor && resolveFloorStructureGroupId(floor, normalizedStructureConfig) === groupId);
  };

  const structureScopedRooms = useMemo(
    () => selectedStructureGroupId === 'all'
      ? roomProgressList
      : roomProgressList.filter((room) => floorMatchesStructureGroup(room.floorId)),
    [roomProgressList, selectedStructureGroupId, floorPlans, normalizedStructureConfig],
  );

  const structureScopedDefects = useMemo(
    () => selectedStructureGroupId === 'all'
      ? defects
      : defects.filter((defect) => floorMatchesStructureGroup(defect.floorId)),
    [defects, selectedStructureGroupId, floorPlans, normalizedStructureConfig],
  );

  const structureScopedCrewRecords = useMemo(
    () => selectedStructureGroupId === 'all'
      ? crewRecords
      : crewRecords.filter((record) => recordMatchesStructureGroup(record, selectedStructureGroupId)),
    [crewRecords, selectedStructureGroupId, floorPlans, normalizedStructureConfig],
  );

  const structureScopedInventory = useMemo(
    () => selectedStructureGroupId === 'all'
      ? inventory
      : inventory.filter((item) => {
          if (item.type !== 'out') return true;
          if (item.sourceStructureGroupId) return item.sourceStructureGroupId === selectedStructureGroupId;
          if (item.sourceFloorId) {
            const floor = floorById.get(item.sourceFloorId);
            return Boolean(floor && resolveFloorStructureGroupId(floor, normalizedStructureConfig) === selectedStructureGroupId);
          }
          // Team-only/project-only issues cannot be proven to belong to one Khu/Khối.
          return false;
        }),
    [inventory, selectedStructureGroupId, floorById, normalizedStructureConfig],
  );

  const logFloorPlans = useMemo(
    () => normalizedStructureConfig.enabled
      ? floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === activeLogStructureGroupId)
      : floorPlans,
    [floorPlans, normalizedStructureConfig, activeLogStructureGroupId],
  );

  // Load custom teams list from props
  const [teams, setTeams] = useState<TeamInfo[]>(() => propTeams || []);

  // Team detail & statistics modal state
  const [selectedTeamForDetail, setSelectedTeamForDetail] = useState<TeamInfo | null>(null);
  const [detailModalTab, setDetailModalTab] = useState<CrewVoucherOrigin['tab'] | 'payment'>('rooms');
  const [paymentCellEditing,setPaymentCellEditing]=useState(false);
  const canReadTeamPayment = roleResolved && userRole === 'ADMIN' && Boolean(loadTeamPaymentRates);
  const teamExcelScope=JSON.stringify([projectId,currentUserUid,userRole,roleResolved]);
  const teamExcelScopeRef=useRef(teamExcelScope);teamExcelScopeRef.current=teamExcelScope;
  const teamReportWeightsRef=useRef({progressWeights,weightUnavailable});teamReportWeightsRef.current={progressWeights,weightUnavailable};
  const paymentDraftKey = (teamId:string) => canReadTeamPayment && projectId && currentUserUid ? JSON.stringify([projectId,currentUserUid,teamId]) : '';
  useEffect(() => {
    if (!canReadTeamPayment && detailModalTab === 'payment') setDetailModalTab('rooms');
  }, [canReadTeamPayment, detailModalTab]);
  const activeHistoryKey=isActive&&detailModalTab==='payment'&&selectedTeamForDetail?paymentDraftKey(selectedTeamForDetail.id):'';
  const teamStatisticsDialogRef=useRef<HTMLDivElement|null>(null);
  const [paymentKeyboardViewport,setPaymentKeyboardViewport]=useState<{height:number;top:number}|null>(null);
  useEffect(()=>{
    if(!paymentCellEditing||!activeHistoryKey){setPaymentKeyboardViewport(null);return;}
    const viewport=window.visualViewport;
    const media=window.matchMedia('(max-width: 639px), (hover: none) and (pointer: coarse) and (max-width: 900px)');
    const measure=()=>{
      const height=Math.floor(viewport?.height||window.innerHeight);
      const top=Math.round(viewport?.offsetTop||0);
      setPaymentKeyboardViewport(previous=>!media.matches?null:previous?.height===height&&previous.top===top?previous:{height,top});
    };
    measure(); window.addEventListener('resize',measure);
    viewport?.addEventListener('resize',measure);viewport?.addEventListener('scroll',measure);
    return ()=>{
      window.removeEventListener('resize',measure);
      viewport?.removeEventListener('resize',measure);viewport?.removeEventListener('scroll',measure);
    };
  },[paymentCellEditing,activeHistoryKey]);
  const paymentKeyboardFrame=paymentCellEditing&&activeHistoryKey?paymentKeyboardViewport:null;
  useEffect(()=>{
    if(!paymentKeyboardFrame)return;
    // Chromium and Android WebView may finish native focus panning after the
    // resize event. Re-align briefly after the layout settles, without touching
    // the page's scroll or detaching the editor from its cell.
    const align=()=>{
      const dialog=teamStatisticsDialogRef.current;
      const input=dialog?.querySelector<HTMLInputElement>('[data-hnl-payment-edit-input]');
      const body=dialog?.querySelector<HTMLElement>('[data-hnl-crew-team-modal-body]');
      const edited=input?.parentElement;
      const rail=input?.closest<HTMLElement>('[data-hnl-payment-scroll]');
      if(!edited||!body||!rail)return;
      const area=body.getBoundingClientRect(), table=rail.getBoundingClientRect();
      const visible=window.visualViewport, top=visible?.offsetTop??0;
      const bottom=top+(visible?.height??window.innerHeight);
      const left=visible?.offsetLeft??0, right=left+(visible?.width??window.innerWidth);
      const cell=edited.getBoundingClientRect();
      const availableBottom=Math.min(area.bottom, bottom), availableTop=Math.max(area.top,top);
      if(cell.bottom+8>availableBottom)body.scrollTop+=Math.ceil(cell.bottom+8-availableBottom);
      else if(cell.top-8<availableTop)body.scrollTop-=Math.ceil(availableTop-cell.top+8);
      const availableRight=Math.min(table.right,right),availableLeft=Math.max(table.left,left);
      if(cell.right+8>availableRight)rail.scrollLeft+=Math.ceil(cell.right+8-availableRight);
      else if(cell.left-8<availableLeft)rail.scrollLeft-=Math.ceil(availableLeft-cell.left+8);
    };
    const frame=requestAnimationFrame(align);
    const late=[50,120,240].map(ms=>window.setTimeout(align,ms));
    return ()=>{cancelAnimationFrame(frame); late.forEach(id=>window.clearTimeout(id));};
  },[paymentKeyboardFrame]);
  // Publish payment history scope before paint so global shortcut cannot fall through.
  React.useLayoutEffect(()=>{
    onPaymentHistoryScope?.(activeHistoryKey?{key:activeHistoryKey,editing:paymentCellEditing}:null);
    return ()=>onPaymentHistoryScope?.(null);
  },[activeHistoryKey,paymentCellEditing,onPaymentHistoryScope]);
  // Preserve the active payment tab on narrow screens and orientation changes
  // without moving the vertically scrolling modal or other voucher tabs.
  useEffect(() => {
    if (!selectedTeamForDetail || detailModalTab !== 'payment') return;
    const alignPaymentTab = () => {
      const tab = document.querySelector<HTMLElement>('[data-hnl-crew-payment-tab]');
      const rail = tab?.parentElement;
      if (!tab || !rail) return;
      const t = tab.getBoundingClientRect(), r = rail.getBoundingClientRect();
      if (t.right > r.right) rail.scrollLeft += t.right-r.right+12;
      else if (t.left < r.left) rail.scrollLeft -= r.left-t.left+12;
    };
    const frame = requestAnimationFrame(alignPaymentTab);
    window.addEventListener('resize',alignPaymentTab);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize',alignPaymentTab); };
  }, [selectedTeamForDetail,detailModalTab]);
  const [defectFilter, setDefectFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [teamFloorSortOrder, setTeamFloorSortOrder] = useState<TeamSortOrder>('asc');
  const [teamDefectSortBy, setTeamDefectSortBy] = useState<'floor' | 'room' | 'status' | 'due'>('floor');
  const [teamDefectSortOrder, setTeamDefectSortOrder] = useState<TeamSortOrder>('asc');
  const [teamMaterialSortBy, setTeamMaterialSortBy] = useState<'name' | 'issued' | 'expected' | 'variance'>('name');
  const [teamMaterialSortOrder, setTeamMaterialSortOrder] = useState<TeamSortOrder>('asc');
  const [teamLogSortMode, setTeamLogSortMode] = useState<TeamLogSortMode>('date');
  const [teamLogDateSortOrder, setTeamLogDateSortOrder] = useState<TeamSortOrder>('desc');
  const [teamLogFloorSortOrder, setTeamLogFloorSortOrder] = useState<TeamSortOrder>('asc');
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [dailyRecordSortBy, setDailyRecordSortBy] = useState<'team' | 'floor' | 'workers'>('team');
  const [dailyRecordSortOrder, setDailyRecordSortOrder] = useState<TeamSortOrder>('asc');
  const [teamListSortBy, setTeamListSortBy] = useState<'structure' | 'name' | 'leader' | 'count'>('structure');
  const [teamListSortOrder, setTeamListSortOrder] = useState<TeamSortOrder>('asc');
  const teamReturnViewportRef = useRef<CrewVoucherOrigin['viewport'] | null>(null);

  const [teamHistory, setTeamHistory] = useState<TeamHistorySelection | null>(null);
  const activeTeamHistory = teamHistory && teamHistory.projectId === projectId
    && teamHistory.teamId === selectedTeamForDetail?.id && roleResolved ? teamHistory : null;
  const openTeamHistory = (kind: TeamHistorySelection['kind'], rowKey: string) => {
    if (!projectId || !selectedTeamForDetail || !roleResolved || !onOpenWarehouseVoucher) return;
    const tableScrollTop = document.querySelector<HTMLElement>('[data-hnl-crew-team-modal-body]')?.scrollTop || 0;
    setTeamHistory({ projectId, teamId: selectedTeamForDetail.id, kind, rowKey, tableScrollTop });
  };
  const closeTeamHistory = () => {
    if (!activeTeamHistory) return;
    teamReturnViewportRef.current = { scrollTop: activeTeamHistory.tableScrollTop, pageScrollY: window.scrollY };
    setTeamHistory(null);
  };
  const readTeamDetailBody = () => document.querySelector<HTMLElement>(
    '[data-hnl-settings-sheet-scrollbody="team-issued-vouchers"], [data-hnl-crew-team-modal-body]');
  const captureCrewVoucherOrigin = (): CrewVoucherOrigin | null => {
    if (!selectedTeamForDetail || !projectId) return null;
    const body = readTeamDetailBody();
    return {
      projectId, teamId: selectedTeamForDetail.id, tab: detailModalTab === 'payment' ? 'rooms' : detailModalTab, activeSubTab,
      defectFilter, teamDefectSortBy, teamDefectSortOrder, teamMaterialSortBy, teamMaterialSortOrder,
      viewport: { scrollTop: body?.scrollTop || 0, pageScrollY: window.scrollY, history: activeTeamHistory ?? undefined },
    };
  };

  const rememberCrewDetailForReturn = () => {
    const snapshot = captureCrewVoucherOrigin();
    if (!snapshot) return;
    try {
      sessionStorage.setItem('qlct_crew_detail_return_v1', JSON.stringify({
        ...snapshot, createdAt: Date.now(), restore: false,
      }));
    } catch (_) { /* Navigation still works with App-held snapshot when storage is blocked. */ }
  };

  // Mobile unmounts inactive modules. Recreate only the requested, same-project modal.
  useEffect(() => {
    if (!isActive) return;
    try {
      const raw = sessionStorage.getItem('qlct_crew_detail_return_v1');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved?.restore) return;
      if (saved.projectId !== projectId || Date.now() - Number(saved.createdAt || 0) > 15 * 60_000) {
        sessionStorage.removeItem('qlct_crew_detail_return_v1');
        return;
      }
      const team = teams.find((item) => item.id === saved.teamId);
      if (!team) return; // Wait for authorized team data; never synthesize a team.
      setSelectedTeamForDetail(team);
      if (['logs', 'teams'].includes(saved.activeSubTab)) setActiveSubTab(saved.activeSubTab);
      setDetailModalTab(['rooms', 'materials', 'equipment', 'defects', 'logs'].includes(saved.tab) ? saved.tab : 'rooms');
      setDefectFilter(['all', 'open', 'resolved'].includes(saved.defectFilter) ? saved.defectFilter : 'all');
      if (['floor', 'room', 'status', 'due'].includes(saved.teamDefectSortBy)) setTeamDefectSortBy(saved.teamDefectSortBy);
      if (['asc', 'desc'].includes(saved.teamDefectSortOrder)) setTeamDefectSortOrder(saved.teamDefectSortOrder);
      if (['name', 'issued', 'expected', 'variance'].includes(saved.teamMaterialSortBy)) setTeamMaterialSortBy(saved.teamMaterialSortBy);
      if (['asc', 'desc'].includes(saved.teamMaterialSortOrder)) setTeamMaterialSortOrder(saved.teamMaterialSortOrder);
      const savedViewport = saved.viewport;
      teamReturnViewportRef.current = savedViewport && Number.isFinite(savedViewport.scrollTop)
        ? {
            scrollTop: Math.max(0, savedViewport.scrollTop),
            history: savedViewport.history?.projectId === projectId && savedViewport.history?.teamId === team.id
              && ['material', 'equipment'].includes(savedViewport.history.kind) && typeof savedViewport.history.rowKey === 'string'
              && Number.isFinite(savedViewport.history.tableScrollTop) ? savedViewport.history : undefined,
            pageScrollY: Number.isFinite(savedViewport.pageScrollY) ? Math.max(0, savedViewport.pageScrollY) : window.scrollY,
          }
        : null;
      setTeamHistory(teamReturnViewportRef.current?.history ?? null);
      sessionStorage.removeItem('qlct_crew_detail_return_v1');
    } catch (_) { try { sessionStorage.removeItem('qlct_crew_detail_return_v1'); } catch (_) {} }
  }, [isActive, projectId, teams]);

  // App owns the return snapshot while a phone unmounts the Crew tab. Do not rely on
  // sessionStorage (private mode / WebView can block it), and do not refetch Firestore.
  const handledVoucherReturnRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isActive || !roleResolved || !voucherReturnRequest
      || voucherReturnRequest.projectId !== projectId
      || handledVoucherReturnRef.current === voucherReturnRequest.token) return;
    const team = teams.find(item => item.id === voucherReturnRequest.teamId && item.deletedAt == null);
    if (!team) return; // Wait for authorized team state; never resurrect a deleted team.
    handledVoucherReturnRef.current = voucherReturnRequest.token;
    setActiveSubTab(voucherReturnRequest.activeSubTab);
    setSelectedTeamForDetail(team);
    setDetailModalTab(voucherReturnRequest.tab);
    setDefectFilter(voucherReturnRequest.defectFilter);
    setTeamDefectSortBy(voucherReturnRequest.teamDefectSortBy);
    setTeamDefectSortOrder(voucherReturnRequest.teamDefectSortOrder);
    setTeamMaterialSortBy(voucherReturnRequest.teamMaterialSortBy);
    setTeamMaterialSortOrder(voucherReturnRequest.teamMaterialSortOrder);
    teamReturnViewportRef.current = voucherReturnRequest.viewport;
    setTeamHistory(voucherReturnRequest.viewport.history ?? null);
    onVoucherReturnRestored?.(voucherReturnRequest.token);
  }, [isActive, roleResolved, voucherReturnRequest, projectId, teams, onVoucherReturnRestored]);

  useEffect(() => {
    if (!isActive || !selectedTeamForDetail || !teamReturnViewportRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const body = readTeamDetailBody();
      const saved = teamReturnViewportRef.current;
      if (!body || !saved) return;
      body.scrollTop = saved.scrollTop;
      window.scrollTo(0, saved.pageScrollY);
      teamReturnViewportRef.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isActive, selectedTeamForDetail, detailModalTab, teamHistory, inventory.length, teams.length]);

  const openTeamWarehouseVoucher = (voucherId: string) => {
    if (!roleResolved || !selectedTeamForDetail || !onOpenWarehouseVoucher) return;
    if (!inventory.some(tx => tx.id === voucherId && tx.type === 'out' && tx.deletedAt == null
      && tx.sourceTeamId === selectedTeamForDetail.id)) return;
    const origin = captureCrewVoucherOrigin();
    if (!origin) return;
    rememberCrewDetailForReturn();
    // Keep the existing modal alive on desktop; mobile restores from the App-owned origin.
    onOpenWarehouseVoucher(voucherId, origin);
  };

  const openRoomOnFloorPlan = (room: RoomProgressItem) => {
    const request = {
      entityType: 'room',
      contextReturn: 'crew-detail',
      projectId: projectId || '',
      entityId: room.id,
      roomId: room.id,
      floorId: room.floorId,
    };
    try {
      sessionStorage.setItem('qlct_diagnostic_navigation_request', JSON.stringify(request));
    } catch (_) {}
    rememberCrewDetailForReturn();
    setSelectedTeamForDetail(null);
    window.dispatchEvent(new CustomEvent('qlct-diagnostic-open-entity', { detail: request }));
  };

  const openDefectOnFloorPlan = (defect: DefectItem) => {
    const request = {
      entityType: 'defect',
      contextReturn: 'crew-detail',
      projectId: projectId || '',
      defectId: defect.id,
      floorId: defect.floorId,
      roomId: defect.roomId,
      x: defect.x,
      y: defect.y,
    };
    try {
      sessionStorage.setItem('qlct_pending_defect_navigation', JSON.stringify(request));
    } catch (_) {}
    rememberCrewDetailForReturn();
    setSelectedTeamForDetail(null);
    window.dispatchEvent(new CustomEvent('qlct-diagnostic-open-entity', { detail: request }));
    // Desktop keeps the FloorPlan module mounted: storage is only read on mount/dependency
    // changes. Send the same event as notification links after App switches tabs.
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('qlct-defect-navigation-request', { detail: request })), 50);
  };

  // Sync state if prop changes
  useEffect(() => {
    if (!isActive) return;
    if (propTeams) {
      setTeams(propTeams);
    }
  }, [isActive, propTeams]);

  // Validate before mutating local state so a rejected duplicate never appears as saved
  // and no form state needs to be destroyed/remounted to recover.
  const updateTeamsAndParent = (nextTeams: TeamInfo[]): boolean => {
    if (!canManageTeamDirectory) return false;
    const conflict = findWorsenedTeamNameConflict(teams, nextTeams);
    if (conflict) {
      alert(
        `Không thể lưu vì tên đội “${conflict.displayName}” bị trùng. ` +
        'Mỗi tên đội phải đại diện cho một teamId duy nhất. Hãy đổi tên một đội rồi lưu lại.'
      );
      return false;
    }
    setTeams(nextTeams);
    onUpdateTeams?.(nextTeams);
    return true;
  };

  // One shared Vietnam business date even when a device uses another timezone.
  const getTodayString = () => toLocalDateInputValue(new Date());

  const [selectedDate, setSelectedDate] = useState<string>(getTodayString());
  // View one team's original daily log, without changing the saved project records.
  // Restore the previous day, team list and detail modal on Back.
  const [crewLogDrilldown, setCrewLogDrilldown] = useState<{
    projectId: string;
    teamId: string;
    recordId: string;
    previousDate: string;
    previousSubTab: 'logs' | 'teams';
  } | null>(null);

  const openTeamCrewLog = (team: TeamInfo, record: CrewRecord) => {
    if (!projectId || !selectedTeamForDetail || selectedTeamForDetail.id !== team.id) return;
    // Reject stale/deleted or foreign-team rows; never navigate by name only.
    const existing = crewRecords.find((item) => item.id === record.id);
    if (!existing || !isActiveRecord(existing) || (existing.teamId && existing.teamId !== team.id)
      || resolveTeamId(existing.teamId,existing.teamName,canonicalTeamResolver) !== team.id) return;
    setCrewLogDrilldown({
      projectId, teamId: team.id, recordId: record.id,
      previousDate: selectedDate, previousSubTab: activeSubTab,
    });
    setSelectedTeamForDetail(null);
    setSelectedDate(existing.date);
    setActiveSubTab('logs');
  };

  const returnFromTeamCrewLog = () => {
    if (!crewLogDrilldown || crewLogDrilldown.projectId !== projectId) return;
    const team = teams.find((item) => item.id === crewLogDrilldown.teamId);
    setCrewLogDrilldown(null);
    setSelectedDate(crewLogDrilldown.previousDate);
    setActiveSubTab(crewLogDrilldown.previousSubTab);
    if (team) {
      setDetailModalTab('logs');
      setSelectedTeamForDetail(team);
    }
  };

  useEffect(() => { setCrewLogDrilldown(null); }, [projectId]);
  useEffect(() => {
    if (!isActive || !crewLogDrilldown || crewLogDrilldown.projectId !== projectId || activeSubTab !== 'logs') return;
    // Only scroll the original record into view when it is on the selected date.
    const target = crewRecords.find((item) => item.id === crewLogDrilldown.recordId);
    if (!target || target.date !== selectedDate) return;
    const element = Array.from(document.querySelectorAll<HTMLElement>('[data-crew-record-id]'))
      .find((item) => item.dataset.crewRecordId === crewLogDrilldown.recordId);
    element?.scrollIntoView({ block: 'center' });
  }, [isActive, projectId, activeSubTab, selectedDate, crewLogDrilldown, crewRecords]);

  // Modals visibility states
  const [showAddLogModal, setShowAddLogModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const returnToHealthCenterIfPending = () => {
    try {
      if (sessionStorage.getItem('qlct_health_center_return_state')) window.dispatchEvent(new Event('qlct-health-center-return'));
    } catch (_) {}
  };
  
  // Editing targets
  const [editingRecord, setEditingRecord] = useState<CrewRecord | null>(null);
  const [editingTeam, setEditingTeam] = useState<TeamInfo | null>(null);

  // A diagnostic request is stored before App switches tabs, so lazy mounting cannot
  // lose the target. Editors open the exact record; read-only users land on its date
  // and the matching card is scrolled into view.
  useEffect(() => {
    let raw = '';
    try { raw = sessionStorage.getItem('qlct_diagnostic_navigation_request') || ''; } catch (_) {}
    if (!raw) return;
    try {
      const request = JSON.parse(raw);
      if (request?.entityType !== 'crewRecord') return;
      if (request?.projectId && request.projectId !== projectId) return;
      const target = crewRecords.find((record) => record.id === request.entityId);
      if (!target) {
        sessionStorage.removeItem('qlct_diagnostic_navigation_request');
        alert('Bản ghi quân số liên quan không còn tồn tại hoặc đã bị xóa.');
        return;
      }
      setActiveSubTab('logs');
      setSelectedDate(target.date);
      if (canOperate) {
        setEditingRecord(target);
        setShowAddLogModal(true);
      }
      sessionStorage.removeItem('qlct_diagnostic_navigation_request');
      window.setTimeout(() => {
        document.querySelector(`[data-crew-record-id="${target.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    } catch (_) {
      try { sessionStorage.removeItem('qlct_diagnostic_navigation_request'); } catch (_) {}
    }
  }, [projectId, crewRecords, canOperate]);

  // Custom confirmation modal states
  const [deletingRecordTarget, setDeletingRecordTarget] = useState<CrewRecord | null>(null);
  const [deletingTeamTarget, setDeletingTeamTarget] = useState<TeamInfo | null>(null);
  const [showCopyConfirm, setShowCopyConfirm] = useState(false);
  const [copySourceDate, setCopySourceDate] = useState('');
  const [showCopyDatePicker, setShowCopyDatePicker] = useState(false);
  const [copyDatePickerValue, setCopyDatePickerValue] = useState('');
  const [showCrewReportShare, setShowCrewReportShare] = useState(false);
  const [showQuickEdit, setShowQuickEdit] = useState(false);
  const [showTeamTemplatePicker, setShowTeamTemplatePicker] = useState(false);
  const [quickEditMode, setQuickEditMode] = useState<'logs' | 'teams' | 'payment' | 'rates'>('logs');
  const [quickPaymentTeamId,setQuickPaymentTeamId]=useState('');
  const [quickPaymentPeriod,setQuickPaymentPeriod]=useState('');
  useEffect(()=>{
    setShowQuickEdit(false);setQuickPaymentTeamId('');setQuickPaymentPeriod('');
  },[projectId,currentUserUid]);
  useEffect(()=>{
    if((!canReadTeamPayment&&quickEditMode==='payment')||(!renderTeamRateQuick&&quickEditMode==='rates'))setQuickEditMode('teams');
  },[canReadTeamPayment,renderTeamRateQuick,quickEditMode]);


  useEffect(() => {
    if (!isActive) return;
    if (!canOperate) {
      setShowAddLogModal(false);
      setEditingRecord(null);
      returnToHealthCenterIfPending();
      setShowCopyConfirm(false);
    }
    if (!canDelete) {
      // EDITOR has no bulk-delete selection. A single own-record delete target is
      // allowed to remain open; any stale/foreign target is closed.
      setDeletingRecordTarget((target) => target && canDeleteRecord(target) ? target : null);
      setSelectedRecordIds([]);
    }
    if (!canManageTeamDirectory) {
      setShowTeamModal(false);
      setEditingTeam(null);
      setDeletingTeamTarget(null);
      setSelectedTeamIds([]);
    }
  }, [isActive, canOperate, canDelete, canManageTeamDirectory, roleResolved, userRole, currentUserUid]);

  // Daily Log Form State
  const [teamName, setTeamName] = useState('');
  const [teamId, setTeamId] = useState('');
  const [leaderName, setLeaderName] = useState('');
  const [workerCount, setWorkerCount] = useState<number>(5);
  const [morningCount, setMorningCount] = useState<number>(5);
  const [afternoonCount, setAfternoonCount] = useState<number>(5);
  const [eveningCount, setEveningCount] = useState<number>(0);
  const [selectedFloorId, setSelectedFloorId] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [floorWorks, setFloorWorks] = useState<CrewFloorWork[]>([]);
  const [crewPicker, setCrewPicker] = useState<{ floorIndex: number; categoryIndex: number; kind: 'category' | 'subitem' } | null>(null);
  const [crewPickerQuery, setCrewPickerQuery] = useState('');
  const [crewCustomEntry, setCrewCustomEntry] = useState(false);
  const openCrewPicker = (floorIndex: number, categoryIndex: number, kind: 'category' | 'subitem') => {
    setCrewPicker({ floorIndex, categoryIndex, kind });
    setCrewPickerQuery('');
    setCrewCustomEntry(false);
  };


  const activeWorkVolumeCatalog = useMemo(
    () => workVolumes.filter((item) => isActiveRecord(item) && String(item.title || '').trim()),
    [workVolumes],
  );

  const getWorkVolumeOptionsForFloor = (floorId?: string, floorName?: string) => (
    [...activeWorkVolumeCatalog].sort((a, b) => {
      const aScoped = workVolumeAppliesToFloor(a, floorId, floorName) ? 1 : 0;
      const bScoped = workVolumeAppliesToFloor(b, floorId, floorName) ? 1 : 0;
      if (aScoped !== bScoped) return bScoped - aScoped;
      return naturalCompare(String(a.title || ''), String(b.title || ''));
    })
  );

  const getSubItemSuggestions = (floorId: string | undefined, floorName: string | undefined, categoryName: string) => {
    const resolved = resolveWorkVolumeRef({
      workVolumes: activeWorkVolumeCatalog,
      workCategoryName: categoryName,
      floorId,
      floorName,
    });
    const categoryId = resolved.state === 'resolved' ? canonicalWorkCategoryId(resolved.work) : '';
    const normalizedCategory = normalizeLinkText(categoryName);
    const suggestions = new Set<string>();
    roomProgressList.forEach((room) => {
      (room.subItems || []).forEach((sub) => {
        const subId = String(sub.workCategoryId || '').trim();
        const sameById = Boolean(categoryId && subId && subId === categoryId);
        const sameByName = Boolean(normalizedCategory && normalizeLinkText(sub.category) === normalizedCategory);
        if (sameById || sameByName) {
          const name = String(sub.name || '').trim();
          if (name) suggestions.add(name);
        }
      });
    });
    return Array.from(suggestions).sort((a, b) => naturalCompare(a, b));
  };

  const createDefaultFloorWork = (floor?: FloorPlan): CrewFloorWork | null => {
    if (!floor) return null;
    const firstCatalogItem = getWorkVolumeOptionsForFloor(floor.id, floor.floorName)[0];
    const categoryName = String(firstCatalogItem?.title || 'Thi công thạch cao').trim();
    const suggestedSubItems = getSubItemSuggestions(floor.id, floor.floorName, categoryName);
    return {
      floorId: floor.id,
      floorName: floor.floorName,
      categories: [
        {
          categoryName,
          subItems: suggestedSubItems.length > 0 ? [suggestedSubItems[0]] : []
        }
      ]
    };
  };

  const handleLogStructureGroupChange = (groupId: string) => {
    setSelectedLogStructureGroupId(groupId);
    const availableFloors = normalizedStructureConfig.enabled
      ? floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === groupId)
      : floorPlans;
    const next = createDefaultFloorWork(availableFloors[0]);
    setFloorWorks(next ? [next] : []);
    setSelectedFloorId(next?.floorId || '');
  };

  const addFloorWork = () => {
    const defaultFp = logFloorPlans[0];
    const next = createDefaultFloorWork(defaultFp);
    if (!next) {
      alert('Chưa có tầng nào trong dự án.');
      return;
    }
    setFloorWorks(prev => [...prev, next]);
  };


  const removeFloorWork = async (floorIndex: number) => {
    setFloorWorks(prev => prev.filter((_, idx) => idx !== floorIndex));
  };

  const updateFloorWorkFloor = (floorIndex: number, floorId: string) => {
    const fp = logFloorPlans.find(f => f.id === floorId) || floorPlans.find(f => f.id === floorId);
    setFloorWorks(prev => prev.map((fw, idx) => {
      if (idx === floorIndex) {
        return {
          ...fw,
          floorId,
          floorName: fp ? fp.floorName : fw.floorName
        };
      }
      return fw;
    }));
  };

  const addCategoryToFloor = (floorIndex: number) => {
    setFloorWorks(prev => prev.map((fw, idx) => {
      if (idx === floorIndex) {
        const usedNames = new Set(fw.categories.map((item) => normalizeLinkText(item.categoryName)));
        const nextCatalogItem = getWorkVolumeOptionsForFloor(fw.floorId, fw.floorName)
          .find((item) => !usedNames.has(normalizeLinkText(item.title)));
        const categoryName = String(nextCatalogItem?.title || 'Hạng mục mới').trim();
        const suggestedSubItems = getSubItemSuggestions(fw.floorId, fw.floorName, categoryName);
        return {
          ...fw,
          categories: [
            ...fw.categories,
            {
              categoryName,
              subItems: suggestedSubItems.length > 0 ? [suggestedSubItems[0]] : []
            }
          ]
        };
      }
      return fw;
    }));
  };

  const removeCategoryFromFloor = (floorIndex: number, catIndex: number) => {
    setFloorWorks(prev => prev.map((fw, idx) => {
      if (idx === floorIndex) {
        return {
          ...fw,
          categories: fw.categories.filter((_, cIdx) => cIdx !== catIndex)
        };
      }
      return fw;
    }));
  };

  const updateCategoryName = (floorIndex: number, catIndex: number, categoryName: string) => {
    setFloorWorks(prev => prev.map((fw, idx) => {
      if (idx === floorIndex) {
        return {
          ...fw,
          categories: fw.categories.map((cat, cIdx) => {
            if (cIdx === catIndex) {
              return { ...cat, categoryName };
            }
            return cat;
          })
        };
      }
      return fw;
    }));
  };

  const addSubItemToCategory = (floorIndex: number, catIndex: number, subItemName: string) => {
    if (!subItemName.trim()) return;
    setFloorWorks(prev => prev.map((fw, idx) => {
      if (idx === floorIndex) {
        return {
          ...fw,
          categories: fw.categories.map((cat, cIdx) => {
            if (cIdx === catIndex) {
              return { ...cat, subItems: [...cat.subItems, subItemName.trim()] };
            }
            return cat;
          })
        };
      }
      return fw;
    }));
  };

  const removeSubItemFromCategory = (floorIndex: number, catIndex: number, subIdx: number) => {
    setFloorWorks(prev => prev.map((fw, idx) => {
      if (idx === floorIndex) {
        return {
          ...fw,
          categories: fw.categories.map((cat, cIdx) => {
            if (cIdx === catIndex) {
              return { ...cat, subItems: cat.subItems.filter((_, sIdx) => sIdx !== subIdx) };
            }
            return cat;
          })
        };
      }
      return fw;
    }));
  };

  const syncWorkerCountFromShifts = (morning: number, afternoon: number, evening: number) => {
    setWorkerCount(Math.max(0, morning || 0, afternoon || 0, evening || 0));
  };

  const setShiftCount = (shift: 'Sáng' | 'Chiều' | 'Tối', value: number) => {
    const safe = Math.max(0, Number(value) || 0);
    const nextMorning = shift === 'Sáng' ? safe : morningCount;
    const nextAfternoon = shift === 'Chiều' ? safe : afternoonCount;
    const nextEvening = shift === 'Tối' ? safe : eveningCount;
    setMorningCount(nextMorning);
    setAfternoonCount(nextAfternoon);
    setEveningCount(nextEvening);
    syncWorkerCountFromShifts(nextMorning, nextAfternoon, nextEvening);
  };



  // Manage Team Form State
  const [tName, setTName] = useState('');
  const [tLeader, setTLeader] = useState('');
  const [tCount, setTCount] = useState<number>(5);
  const [tPhone, setTPhone] = useState('');
  const [tNotes, setTNotes] = useState('');

  // Synchronize Daily Log Form values
  const [activeLogEntityId, setActiveLogEntityId] = useState<string>(()=>createEntityId('crew'));
  const crewSaveBusyRef = useRef(false);
  const [crewSaveBusy,setCrewSaveBusy] = useState(false);
  const [crewSaveMessage, setCrewSaveMessage] = useState('');

  useEffect(() => {
    if (!isActive) return;
    if (editingRecord) {
      setActiveLogEntityId(editingRecord.id);
      const editingGroupId = normalizedStructureConfig.enabled
        ? (getRecordStructureGroupIds(editingRecord)[0] || normalizedStructureConfig.defaultGroupId)
        : normalizedStructureConfig.defaultGroupId;
      setSelectedLogStructureGroupId(editingGroupId);
      setTeamName(editingRecord.teamName);
      setTeamId(editingRecord.teamId || '');
      setLeaderName(editingRecord.leaderName);
      setWorkerCount(editingRecord.workerCount);
      const legacyShiftText = editingRecord.shift || 'Sáng, Chiều';
      const legacyShifts = legacyShiftText === 'Hành chính' ? ['Sáng', 'Chiều'] : legacyShiftText === 'Tăng ca' ? ['Tối'] : legacyShiftText.split(',').map(v => v.trim());
      const legacyCount = Math.max(0, Number(editingRecord.workerCount) || 0);
      setMorningCount(editingRecord.morningCount ?? (legacyShifts.includes('Sáng') ? legacyCount : 0));
      setAfternoonCount(editingRecord.afternoonCount ?? (legacyShifts.includes('Chiều') ? legacyCount : 0));
      setEveningCount(editingRecord.eveningCount ?? (legacyShifts.includes('Tối') ? legacyCount : 0));
      if (editingRecord.floorWorks && editingRecord.floorWorks.length > 0) {
        setFloorWorks(editingRecord.floorWorks);
      } else if (editingRecord.floorId) {
        setFloorWorks([{
          floorId: editingRecord.floorId,
          floorName: editingRecord.floorName || 'Tầng',
          categories: [{
            categoryName: editingRecord.taskDescription || 'Thi công thạch cao',
            subItems: []
          }]
        }]);
      } else {
        setFloorWorks([]);
      }
      setSelectedFloorId(editingRecord.floorId || '');
      setTaskDescription(editingRecord.taskDescription);
      
      setNotes(editingRecord.notes || '');
    } else {
      setActiveLogEntityId(createEntityId('crew'));
      setCrewSaveMessage('');
      const defaultGroupId = normalizedStructureConfig.defaultGroupId;
      setSelectedLogStructureGroupId(defaultGroupId);
      // Set to first team in directory if available, otherwise blank
      if (teams.length > 0) {
        setTeamName(teams[0].name);
        setTeamId(teams[0].id || '');
        setLeaderName(teams[0].leader);
        setWorkerCount(teams[0].defaultCount);
        setMorningCount(teams[0].defaultCount);
        setAfternoonCount(teams[0].defaultCount);
        setEveningCount(0);
      } else {
        setTeamName('');
        setTeamId('');
        setLeaderName('');
        setWorkerCount(5);
        setMorningCount(5);
        setAfternoonCount(5);
        setEveningCount(0);
      }
      const availableFloors = normalizedStructureConfig.enabled
        ? floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === defaultGroupId)
        : floorPlans;
      if (availableFloors.length > 0) {
        const defaultFloorWork = createDefaultFloorWork(availableFloors[0]);
        setFloorWorks(defaultFloorWork ? [defaultFloorWork] : []);
        setSelectedFloorId(availableFloors[0].id);
      } else {
        setFloorWorks([]);
        setSelectedFloorId('');
      }
      setTaskDescription('');
      setNotes('');
    }
  // Refreshing the team directory must not reset a live draft / Save & Continue.
  }, [isActive, editingRecord, showAddLogModal, floorPlans, normalizedStructureConfig]);

  // Synchronize Manage Team Form values
  useEffect(() => {
    if (!isActive) return;
    if (editingTeam) {
      setTName(editingTeam.name);
      setTLeader(editingTeam.leader);
      setTCount(editingTeam.defaultCount);
      setTPhone(editingTeam.phone || '');
      setTNotes(editingTeam.notes || '');
    } else {
      setTName('');
      setTLeader('');
      setTCount(5);
      setTPhone('');
      setTNotes('');
    }
  }, [isActive, editingTeam, showTeamModal]);

  // Paste from Clipboard or Prompt
  const handlePasteClipboard = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setTPhone(text.trim());
          return;
        }
      }
    } catch (err) {
      console.log('Clipboard read permission error:', err);
    }
    const p = prompt('Dán hoặc nhập số điện thoại từ danh bạ:');
    if (p) {
      setTPhone(p.trim());
    }
  };

  // Pick Contact from Device Contact List. The APK uses a native ACTION_PICK bridge
  // (user-selected contact only, no blanket READ_CONTACTS permission). Chromium-based
  // browsers can use the Contact Picker API. Unsupported desktop/iOS web surfaces fall
  // back explicitly to paste/manual entry instead of pretending direct access worked.
  const handlePickContact = async () => {
    const androidBridge = (window as any).AndroidContact;
    if (androidBridge && typeof androidBridge.pickContact === 'function') {
      const requestId = `contact-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const picked = await new Promise<{ success: boolean; name?: string; phone?: string; cancelled?: boolean }>((resolve) => {
        const timeout = window.setTimeout(() => {
          window.removeEventListener('android-contact-result', onResult as EventListener);
          resolve({ success: false });
        }, 30_000);
        const onResult = (event: Event) => {
          const detail = (event as CustomEvent<any>).detail || {};
          if (detail.requestId !== requestId) return;
          window.clearTimeout(timeout);
          window.removeEventListener('android-contact-result', onResult as EventListener);
          resolve({
            success: Boolean(detail.success),
            name: String(detail.name || ''),
            phone: String(detail.phone || ''),
            cancelled: Boolean(detail.cancelled),
          });
        };
        window.addEventListener('android-contact-result', onResult as EventListener);
        try {
          const started = androidBridge.pickContact(requestId);
          if (started === false) {
            window.clearTimeout(timeout);
            window.removeEventListener('android-contact-result', onResult as EventListener);
            resolve({ success: false });
          }
        } catch (_) {
          window.clearTimeout(timeout);
          window.removeEventListener('android-contact-result', onResult as EventListener);
          resolve({ success: false });
        }
      });
      if (picked.cancelled) return;
      if (picked.success && picked.phone) {
        setTPhone(picked.phone.replace(/[^\d+]/g, '') || picked.phone);
        if (picked.name && !tLeader) setTLeader(picked.name);
        return;
      }
    }

    if ('contacts' in navigator && 'select' in (navigator as any).contacts) {
      try {
        const props = ['name', 'tel'];
        const contacts = await (navigator as any).contacts.select(props, { multiple: false });
        if (contacts && contacts.length > 0) {
          const contact = contacts[0];
          if (contact.tel && contact.tel.length > 0) {
            const rawPhone = contact.tel[0].replace(/[^\d+]/g, '');
            setTPhone(rawPhone || contact.tel[0]);
            if (contact.name && contact.name.length > 0 && !tLeader) setTLeader(contact.name[0]);
            return;
          }
        } else {
          return;
        }
      } catch (err) {
        console.log('Contact picker not allowed or failed:', err);
      }
    }

    alert('Thiết bị/trình duyệt này chưa cho Web truy cập trực tiếp danh bạ. Hãy dùng nút Dán hoặc nhập số điện thoại. APK Android hỗ trợ chọn trực tiếp từ danh bạ.');
    await handlePasteClipboard();
  };

  // Navigate Date
  const handlePrevDay = () => {
    setSelectedDate(addLocalCalendarDaysToDateInput(new Date(`${selectedDate}T00:00:00Z`), -1));
  };

  const handleNextDay = () => {
    const today = getTodayString();
    if (selectedDate >= today) {
      alert('Không thể chọn quân số của ngày hôm sau!');
      return;
    }
    const nextDate = addLocalCalendarDaysToDateInput(new Date(`${selectedDate}T00:00:00Z`), 1);
    if (nextDate > today) {
      alert('Không thể chọn quân số của ngày hôm sau!');
      return;
    }
    setSelectedDate(nextDate);
  };

  // Filter records for the selected date and optional Khu/Khối scope.
  const filteredRecords = useMemo(() => {
    return structureScopedCrewRecords.filter((record) => record.date === selectedDate);
  }, [structureScopedCrewRecords, selectedDate]);

  // The daily statistics still describe the whole site; the drilldown list is
  // scoped to one authorized team. Other teams and dates remain untouched.
  const drilledTeam = crewLogDrilldown?.projectId === projectId
    ? teams.find((item) => item.id === crewLogDrilldown.teamId)
    : undefined;
  const canonicalTeamResolver = useMemo(() => buildTeamResolver(teams), [teams]);
  const visibleDayRecords = useMemo(() => !crewLogDrilldown
    ? filteredRecords
    : drilledTeam
      ? filteredRecords.filter((record) => resolveTeamId(record.teamId,record.teamName,canonicalTeamResolver) === drilledTeam.id)
      : [], [filteredRecords, crewLogDrilldown, drilledTeam, canonicalTeamResolver]);

  const sortedFilteredRecords = useMemo(() => {
    const list = [...visibleDayRecords];
    list.sort((a, b) => {
      let comparison = 0;
      if (dailyRecordSortBy === 'team') {
        comparison = (a.teamName || '').localeCompare(b.teamName || '', 'vi', { numeric: true, sensitivity: 'base' });
      } else if (dailyRecordSortBy === 'floor') {
        comparison = compareFloorValues(getCrewLogPrimaryFloor(a, floorPlans), getCrewLogPrimaryFloor(b, floorPlans));
      } else {
        comparison = (Number(a.workerCount) || 0) - (Number(b.workerCount) || 0);
      }
      return dailyRecordSortOrder === 'asc' ? comparison : -comparison;
    });
    return list;
  }, [visibleDayRecords, dailyRecordSortBy, dailyRecordSortOrder]);

  const getTeamStructureGroupNames = (team: TeamInfo): string[] => {
    if (!normalizedStructureConfig.enabled) return [];
    const groupIds = new Set<string>();

    crewRecords.forEach((record) => {
      if (resolveTeamId(record.teamId,record.teamName,canonicalTeamResolver) !== team.id) return;
      getRecordStructureGroupIds(record).forEach((groupId) => groupIds.add(groupId));
    });
    roomProgressList.forEach((room) => {
      if (room.deletedAt !== undefined && room.deletedAt !== null) return;
      const assigned = resolveTeamId(room.teamId,room.assignedTeam,canonicalTeamResolver) === team.id
        || (room.subItems || []).some((sub) => resolveStageTeamId(sub,room,canonicalTeamResolver) === team.id);
      if (!assigned || !room.floorId) return;
      const floor = floorById.get(room.floorId);
      if (floor) groupIds.add(resolveFloorStructureGroupId(floor, normalizedStructureConfig));
    });
    defects.forEach((defect) => {
      if (defect.archivedAt || resolveTeamId(defect.teamId,defect.assignedTo,canonicalTeamResolver) !== team.id || !defect.floorId) return;
      const floor = floorById.get(defect.floorId);
      if (floor) groupIds.add(resolveFloorStructureGroupId(floor, normalizedStructureConfig));
    });

    return Array.from(groupIds)
      .map((groupId) => getStructureGroupName(groupId, normalizedStructureConfig))
      .filter(Boolean)
      .sort((a, b) => naturalCompare(a, b));
  };

  const sortedTeams = useMemo(() => {
    const list = [...teams];
    list.sort((a, b) => {
      let comparison = 0;
      if (teamListSortBy === 'structure') {
        comparison = naturalCompare(
          getTeamStructureGroupNames(a).join(' · ') || 'zzzz',
          getTeamStructureGroupNames(b).join(' · ') || 'zzzz',
        );
        if (comparison === 0) comparison = naturalCompare(a.name || '', b.name || '');
      } else if (teamListSortBy === 'name') {
        comparison = (a.name || '').localeCompare(b.name || '', 'vi', { numeric: true, sensitivity: 'base' });
      } else if (teamListSortBy === 'leader') {
        comparison = (a.leader || '').localeCompare(b.leader || '', 'vi', { numeric: true, sensitivity: 'base' });
      } else {
        comparison = (Number(a.defaultCount) || 0) - (Number(b.defaultCount) || 0);
      }
      return teamListSortOrder === 'asc' ? comparison : -comparison;
    });
    return list;
  }, [teams, teamListSortBy, teamListSortOrder, crewRecords, roomProgressList, defects, floorById, normalizedStructureConfig]);

  // Statistics for the selected date
  const stats = useMemo(() => {
    // “Quân số trong ngày” is headcount, not the sum of morning + afternoon shifts.
    // For each team, take the highest recorded headcount of the day so the same
    // workers are not counted twice when they work both Sáng and Chiều.
    const teamMaxMap: Record<string, number> = {};
    const teamSet = new Set<string>();
    const resolveTeamKey = buildCrewDailyIdentityResolver<CrewRecord>(filteredRecords, teams, (record) => {
      if (!normalizedStructureConfig.enabled) return '';
      // Do not reconcile unresolved or multi-Khu legacy aliases by guesswork.
      const hasKnownFloor = Boolean(record.floorId && floorById.has(record.floorId))
        || (record.floorWorks || []).some((work) => Boolean(work.floorId && floorById.has(work.floorId)));
      const hasKnownGroup = normalizedStructureConfig.groups.some((group) => group.id === record.structureGroupId);
      if (!hasKnownFloor && !hasKnownGroup) return undefined;
      const groups = getRecordStructureGroupIds(record);
      return groups.length === 1 ? groups[0] : undefined;
    });

    filteredRecords.forEach((r) => {
      const teamKey = resolveTeamKey(r);
      teamSet.add(teamKey);
      teamMaxMap[teamKey] = Math.max(teamMaxMap[teamKey] || 0, Number(r.workerCount) || 0);
    });

    const totalWorkers = Object.values(teamMaxMap).reduce((sum, count) => sum + count, 0);
    const totalTeams = teamSet.size;

    // Distribution by floor must use the same daily headcount semantics as the total:
    // max headcount per team/floor, not a raw sum of repeated shift records.
    const floorTeamMax = new Map<string, { name: string; teams: Map<string, number> }>();
    filteredRecords.forEach((r) => {
      if (!r.floorId) return;
      const teamKey = resolveTeamKey(r);
      const bucket = floorTeamMax.get(r.floorId) || { name: r.floorName || 'Tầng', teams: new Map<string, number>() };
      bucket.teams.set(teamKey, Math.max(bucket.teams.get(teamKey) || 0, Number(r.workerCount) || 0));
      floorTeamMax.set(r.floorId, bucket);
    });
    const activeFloorsList = Array.from(floorTeamMax.values())
      .map((floor) => ({ name: floor.name, count: Array.from(floor.teams.values()).reduce((sum, count) => sum + count, 0) }))
      .sort((a, b) => b.count - a.count);

    return {
      totalWorkers,
      totalTeams,
      activeFloorsList
    };
  }, [filteredRecords, teams, normalizedStructureConfig, floorById, getRecordStructureGroupIds]);

  // Centralized calculations for all construction teams
  const allTeamStatsMap = useMemo(() => {
    return calculateTeamStatistics({
      teams,
      roomProgressList: structureScopedRooms || [],
      defects: structureScopedDefects || [],
      crewRecords: structureScopedCrewRecords || [],
      floorPlans: floorPlans || [],
      workVolumes
    });
  }, [teams, structureScopedRooms, structureScopedDefects, structureScopedCrewRecords, floorPlans, workVolumes]);

  // Display-only map, never passed to stock or payment.
  const displayTeamStatsMap=useMemo(()=>progressWeights?.configs.size?calculateTeamStatistics({
    teams,roomProgressList:structureScopedRooms||[],defects:structureScopedDefects||[],
    crewRecords:structureScopedCrewRecords||[],floorPlans:floorPlans||[],workVolumes,
    constructionProgressWeights:progressWeights,
  }):allTeamStatsMap,[progressWeights,allTeamStatsMap,teams,structureScopedRooms,structureScopedDefects,structureScopedCrewRecords,floorPlans,workVolumes]);

  const selectedTeamMaterialReconciliation = useMemo(() => {
    if (!selectedTeamForDetail) return [];
    const stat = allTeamStatsMap[selectedTeamForDetail.id];
    if (!stat) return [];
    return computeTeamMaterialReconciliation({
      team: selectedTeamForDetail,
      stats: stat,
      rooms: structureScopedRooms || [],
      teams,
      inventory: structureScopedInventory,
      materialNorms,
      workVolumes,
      materialChildCatalog,
    });
  }, [selectedTeamForDetail, allTeamStatsMap, structureScopedRooms, teams, structureScopedInventory, materialNorms, workVolumes, materialChildCatalog]);

  const teamEquipmentMaster = useProjectEquipmentLabels(projectId, isActive && roleResolved);
  const teamDisplayNames = useMemo(() => createWarehouseDisplayNames([], teamEquipmentMaster), [teamEquipmentMaster]);
  const selectedTeamEquipmentIssues = useMemo(() => {
    if (!selectedTeamForDetail) return [];
    // Equipment is project-wide; never use the selected Khu/Khối as an equipment filter.
    return computeTeamEquipmentIssues(selectedTeamForDetail.id, inventory).map(line => ({
      ...line, equipmentName: teamDisplayNames.forItem({ itemKind: 'equipment', materialName: line.equipmentName, unit: line.unit }),
    }));
  }, [selectedTeamForDetail, inventory, teamDisplayNames]);

  // Handle Daily Log Submission
  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOperate || crewSaveBusyRef.current) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const saveAndContinue = !editingRecord && submitter?.value === 'continue';
    if (!teamName.trim()) {
      alert('Vui lòng chọn hoặc nhập tên đội thi công!');
      return;
    }
    if (!leaderName.trim()) {
      alert('Vui lòng nhập tên trưởng nhóm/đội trưởng!');
      return;
    }
    if (Math.max(morningCount, afternoonCount, eveningCount) <= 0) {
      alert('Phải có ít nhất một ca có quân số lớn hơn 0!');
      return;
    }

    const normalizedTeamName = teamName.trim();
    const selectedGroupIds = Array.from(new Set(
      floorWorks
        .map((work) => floorById.get(work.floorId))
        .filter(Boolean)
        .map((floor) => resolveFloorStructureGroupId(floor!, normalizedStructureConfig)),
    ));
    if (normalizedStructureConfig.enabled && selectedGroupIds.length > 1) {
      alert(`Một bản ghi quân số chỉ được chọn các tầng trong cùng ${normalizedStructureConfig.label}.`);
      return;
    }
    const currentGroupId = normalizedStructureConfig.enabled
      ? activeLogStructureGroupId
      : normalizedStructureConfig.defaultGroupId;
    if (normalizedStructureConfig.enabled && selectedGroupIds.some((groupId) => groupId !== currentGroupId)) {
      alert(`Tầng đã chọn không thuộc ${normalizedStructureConfig.label} “${getStructureGroupName(currentGroupId, normalizedStructureConfig)}”. Hãy chọn lại tầng.`);
      return;
    }
    const existingRecord = crewRecords.find(
      (r) => r.date === selectedDate
        && r.teamName.toLowerCase() === normalizedTeamName.toLowerCase()
        && recordMatchesStructureGroup(r, currentGroupId)
    );

    if (existingRecord && (!editingRecord || existingRecord.id !== editingRecord.id)) {
      const groupName = normalizedStructureConfig.enabled
        ? getStructureGroupName(currentGroupId, normalizedStructureConfig)
        : '';
      alert(`Đội "${normalizedTeamName}" đã được ghi nhận quân số trong ngày này${groupName ? ` tại ${groupName}` : ''}!`);
      return;
    }

    // Auto-commit any currently typed but unadded sub-items / work categories
    if (normalizedStructureConfig.enabled) {
      const crossGroupFloor = floorWorks.find((work) => !floorMatchesStructureGroup(work.floorId, currentGroupId));
      if (crossGroupFloor) {
        alert(`Tầng "${crossGroupFloor.floorName}" không thuộc ${normalizedStructureConfig.label} đang chọn. Hãy chọn lại trước khi lưu.`);
        return;
      }
    }
    let finalFloorWorks = [...floorWorks];
    floorWorks.forEach((fw, fIdx) => {
      fw.categories.forEach((cat, cIdx) => {
        const inputEl = document.getElementById(`sub-input-${fIdx}-${cIdx}`) as HTMLInputElement;
        if (inputEl && inputEl.value.trim()) {
          const val = inputEl.value.trim();
          finalFloorWorks = finalFloorWorks.map((fItem, fI) => {
            if (fI === fIdx) {
              return {
                ...fItem,
                categories: fItem.categories.map((cItem, cI) => {
                  if (cI === cIdx) {
                    return {
                      ...cItem,
                      subItems: [...cItem.subItems, val]
                    };
                  }
                  return cItem;
                })
              };
            }
            return fItem;
          });
          inputEl.value = ''; // clear the input field
        }
      });
    });

    setFloorWorks(finalFloorWorks); // preserve typed sub-items if cloud validation fails
    const firstFw = finalFloorWorks[0];
    const floorId = firstFw ? firstFw.floorId : selectedFloorId;
    const floorName = finalFloorWorks.length > 0
      ? finalFloorWorks.map(fw => fw.floorName).join(', ')
      : (floorPlans.find(fp => fp.id === selectedFloorId)?.floorName || 'Tầng');

    const taskDesc = finalFloorWorks.length > 0
      ? finalFloorWorks.map(fw => `[${fw.floorName}]: ` + fw.categories.map(c => `${c.categoryName} (${c.subItems.join(', ')})`).join('; ')).join(' | ')
      : taskDescription;

    const activeShifts = [morningCount > 0 ? 'Sáng' : '', afternoonCount > 0 ? 'Chiều' : '', eveningCount > 0 ? 'Tối' : ''].filter(Boolean);
    const shiftValue = activeShifts.length > 0 ? activeShifts.join(', ') : 'Nghỉ';

    // Explicit teamId is authoritative. Legacy display-name fallback is allowed only
    // when the current directory has exactly one matching team. Never guess the first
    // duplicate, otherwise Crew/Material Need attribution can drift to the wrong team.
    const matchingTeam = resolveUniqueTeamByDirectoryName(teams, teamName);
    const finalTeamId = teamId || matchingTeam?.id || '';

    const recordData = {
      date: selectedDate,
      teamId: finalTeamId || undefined,
      teamName: teamName.trim(),
      leaderName: leaderName.trim(),
      workerCount: Math.max(0, morningCount, afternoonCount, eveningCount),
      morningCount: Math.max(0, morningCount),
      afternoonCount: Math.max(0, afternoonCount),
      eveningCount: Math.max(0, eveningCount),
      floorId,
      floorName,
      structureGroupId: normalizedStructureConfig.enabled ? currentGroupId : undefined,
      floorWorks: finalFloorWorks,
      taskDescription: taskDesc,
      shift: shiftValue,
      notes: notes.trim() || undefined
    };

    if (onSaveCrewLogWithTeam) {
      crewSaveBusyRef.current = true;
      setCrewSaveBusy(true);
      try {
        if (!await onSaveCrewLogWithTeam({...recordData,teamId:teamId || undefined,id:editingRecord?.id || activeLogEntityId,...(editingRecord?{revision:editingRecord.revision,updatedAt:editingRecord.updatedAt}:{})},!!editingRecord)) return;
      } catch (error) {
        alert(error instanceof Error ? error.message : String(error));
        return;
      } finally {
        crewSaveBusyRef.current = false;
        setCrewSaveBusy(false);
      }
      if (editingRecord) setEditingRecord(null);
    } else {
      if (canManageTeamDirectory && !finalTeamId) {
        alert('Chức năng lưu đội mới chưa sẵn sàng. Chưa lưu ghi nhận.');
        return;
      }
      if (editingRecord) {
        onUpdateCrewRecord(editingRecord.id, recordData);
        setEditingRecord(null);
      } else {
        onAddCrewRecord({ ...recordData, id: activeLogEntityId });
      }
    }
    if (saveAndContinue) {
      // A follow-up crew record is a NEW independent entity. Never reuse the
      // saved photo/entity ID, work details, team identity or count values.
      // Keep only the selected date/structure group/floor for fast site entry.
      setActiveLogEntityId(createEntityId('crew'));
      setTeamName('');
      setTeamId('');
      setLeaderName('');
      setWorkerCount(0);
      setMorningCount(0);
      setAfternoonCount(0);
      setEveningCount(0);
      setTaskDescription('');
      setFloorWorks([]);
      setNotes('');
      setCrewPicker(null);
      setCrewSaveMessage('Đã gửi ghi nhận để lưu. Chọn đội tiếp theo và nhập quân số mới.');
      return;
    }
    setShowAddLogModal(false);
    returnToHealthCenterIfPending();
  };

  // Handle Team Directory Submission
  const handleTeamSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canManageTeamDirectory) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const submitMode = submitter?.value === 'continue' ? 'continue' : 'close';
    if (!tName.trim()) {
      alert('Vui lòng nhập tên đội thi công!');
      return;
    }
    if (!tLeader.trim()) {
      alert('Vui lòng nhập tên đội trưởng!');
      return;
    }
    if (tCount <= 0) {
      alert('Quân số định biên mặc định phải lớn hơn 0!');
      return;
    }

    const teamData: TeamInfo = {
      id: editingTeam ? editingTeam.id : createEntityId('team'),
      name: tName.trim(),
      leader: tLeader.trim(),
      defaultCount: tCount,
      phone: tPhone.trim() || undefined,
      notes: tNotes.trim() || undefined
    };

    let nextTeams: TeamInfo[];
    if (editingTeam) {
      nextTeams = teams.map((t) => (t.id === editingTeam.id ? teamData : t));
    } else {
      nextTeams = [...teams, teamData];
    }
    if (!updateTeamsAndParent(nextTeams)) return;
    setEditingTeam(null);
    if (!editingTeam && submitMode === 'continue') {
      setTName('');
      setTLeader('');
      setTCount(5);
      setTPhone('');
      setTNotes('');
      return;
    }
    setShowTeamModal(false);
  };

  // Copy the complete crew log from the immediately previous calendar day.
  const requestCopyFromDate = (sourceDate: string) => {
    if (!canOperate || !sourceDate) return;
    if (sourceDate === selectedDate) {
      alert('Ngày nguồn phải khác ngày đang ghi nhận.');
      return;
    }
    const sourceRecords = crewRecords.filter((r) => r.date === sourceDate);
    if (sourceRecords.length === 0) {
      alert(`Không tìm thấy dữ liệu quân số của ngày ${formatDateDDMMYYYY(sourceDate)} để sao chép!`);
      return;
    }
    setCopySourceDate(sourceDate);
    // This operation overwrites the ENTIRE destination date, including records
    // hidden by the current Khu/Khối filter. Always preview it when any exist.
    if (crewRecords.some((record) => record.date === selectedDate)) setShowCopyConfirm(true);
    else onCopyCrewRecordsFromDate(sourceDate, selectedDate);
  };

  const handleOpenCopyDatePicker = () => {
    if (!canOperate) return;
    setCopyDatePickerValue(addLocalCalendarDaysToDateInput(new Date(`${selectedDate}T00:00:00Z`), -1));
    setShowCopyDatePicker((value) => !value);
  };

  const confirmCopy = () => {
    if (!canOperate) return;
    onCopyCrewRecordsFromDate(copySourceDate, selectedDate);
    setShowCopyConfirm(false);
  };

  const executeDeleteRecord = async () => {
    if (!deletingRecordTarget || !canDeleteRecord(deletingRecordTarget)) return;
    if (deletingRecordTarget) {
      // Retain photos until the Cloud confirms deletion and reference-safe purge.
      // With Trash OFF there is no recovery snapshot, so deleting binary or photo
      // metadata first would irreversibly lose evidence if the log write fails.
      onDeleteCrewRecord(deletingRecordTarget.id);
      setDeletingRecordTarget(null);
    }
  };

  const executeDeleteTeam = () => {
    if (!canManageTeamDirectory) return;
    if (deletingTeamTarget) {
      const nextTeams = teams.filter((t) => t.id !== deletingTeamTarget.id);
      if (!updateTeamsAndParent(nextTeams)) return;
      setDeletingTeamTarget(null);
    }
  };

  const handleExportTeamsTemplate = async (templateOnly = false) => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const sourceData = !templateOnly && teams.length > 0 ? teams : [
      {
        name: 'Đội Thạch Cao Hà Nội',
        leader: 'Đội trưởng Hùng',
        defaultCount: 12,
        phone: '0912345678',
        notes: 'Đội chính đóng tấm Gyproc'
      }
    ];

    const data = sourceData.map((item, idx) => ({
      'STT': idx + 1,
      '__teamId': item.id,
      'Tên Đội Thi Công': item.name,
      'Trưởng Nhóm / Đội Trưởng': item.leader,
      'Quân số định biên': item.defaultCount,
      'Số Điện Thoại': item.phone || '',
      'Ghi Chú': item.notes || '',
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    
    // Auto-fit column widths
    const maxLens = data.reduce((acc: any, row: any) => {
      Object.keys(row).forEach((key) => {
        const valLen = String(row[key] || '').length;
        acc[key] = Math.max(acc[key] || 10, valLen + 4);
      });
      return acc;
    }, {});
    const excelColumnKeys = Object.keys(maxLens);
    ws['!cols'] = excelColumnKeys.map((key) => ({
      wch: maxLens[key],
      ...(key === '__teamId' ? { hidden: true } : {}),
    }));

    XLSX.utils.book_append_sheet(wb, ws, 'Danh Sach Doi Thi Cong');
    return saveWorkbookFile(wb, 'Mau_Danh_Sach_Doi_Thi_Cong.xlsx');
  };

  const handleExportTeamStats = async (teamName?: string) => {
    const matchingTeams=teamName ? teams.filter(t=>isTeamMatch(teamName,t)) : [];
    if(teamName && matchingTeams.length!==1){alert('Tên đội chưa xác định được duy nhất.');return;}
    const affected = (teamName ? matchingTeams : teams).flatMap(t=>allTeamStatsMap[t.id]?.integrityWarnings || []);
    if(affected.length){alert('Chưa thể xuất thống kê: '+affected.join('\n'));return;}
    const draftKey=matchingTeams.length===1 ? paymentDraftKey(matchingTeams[0].id) : '';
    if(teamName&&(!roleResolved||(userRole==='ADMIN'&&(!draftKey||!verifyTeamPaymentForExport||!paymentDraftReady||paymentDraftSaving)))){
      alert('Chưa đồng bộ xong thanh toán. Vui lòng thử lại sau.');return;
    }
    const { exportTeamStatisticsToExcel } = await import('../utils/excelExport');
    const paymentExportDate = teamName ? teamRateVietnamDate() : undefined;
    let paymentUnitRates: TeamPaymentRateSnapshot | undefined;
    if (teamName && paymentExportDate && roleResolved && userRole === 'ADMIN' && loadTeamPaymentRates
        && teams.filter(t=>isTeamMatch(teamName,t)).length === 1) {
      try {
        paymentUnitRates = await loadTeamPaymentRates();
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (!await confirmAsync('Chưa tải được bảng giá dự án. Xuất Excel với cột Đơn giá để trống?', {
          title: 'Không đọc được đơn giá', confirmLabel: 'Xuất không có giá', cancelLabel: 'Hủy',
        })) return;
      }
    }
    const currentProjName = projectName || 'Công Trình';
    let verifiedCatalog:import('../utils/projectChildCatalog').ChildCatalogBackupProject|undefined;
    if(roleResolved&&userRole==='ADMIN'&&loadChildReportCatalog){
      try {verifiedCatalog=await loadChildReportCatalog();}
      catch(error){
        if(error instanceof DOMException&&error.name==='AbortError')return;
        if(!await confirmAsync('Chưa xác nhận được đơn giá danh mục. Xuất báo cáo với đơn giá danh mục để trống?',{
          title:'Không đọc được đơn giá danh mục',confirmLabel:'Xuất không có giá',cancelLabel:'Hủy',
        }))return;
      }
    }
    try {
      // Read the live saved payment cells after any rate fetch or confirmation,
      // immediately before generating the workbook.
      const draft=draftKey&&verifyTeamPaymentForExport?await verifyTeamPaymentForExport(draftKey):undefined;
      const paymentAdvance=draft?{period:draft.period,amount:draft.amounts[draft.period]}:undefined;
      if(teamExcelScopeRef.current!==teamExcelScope||currentUserUid&&(getCurrentRealFirebaseUser()?.uid||'')!==currentUserUid)return;
      await exportTeamStatisticsToExcel({
      teams,
      roomProgressList: structureScopedRooms || [],
      defects: structureScopedDefects || [],
      crewRecords: structureScopedCrewRecords || [],
      floorPlans,
      projectName: currentProjName,
      selectedTeamName: teamName,
      paymentUnitRates,
      paymentExportDate,
      paymentAdvance,
      paymentCellValues:draft?.cells?.[draft.period],
      ...teamReportWeightsRef.current,
      childReportContext:{projectId,...teamReportWeightsRef.current,verifiedCatalog,canViewChildRates:roleResolved&&userRole==='ADMIN'},
      workVolumes,
      inventory: structureScopedInventory,
      equipmentInventory: inventory,
      equipmentMaster: teamEquipmentMaster,
      materialNorms,
      materialChildCatalog,
    }); } catch(error) { alert(error instanceof Error ? error.message : String(error)); }
  };

  const handleExportCrewLogsEdit = async () => {
    const { exportCrewRecordsToExcel } = await import('../utils/excelExport');
    exportCrewRecordsToExcel(structureScopedCrewRecords, teams, projectName || 'Công Trình');
  };

  const handleDownloadCrewLogTemplate = async () => {
    const { exportCrewRecordsToExcel } = await import('../utils/excelExport');
    exportCrewRecordsToExcel([], teams, projectName || 'Công Trình');
  };

  const handleImportCrewLogsExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canOperate) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file) return;
    try { assertSafeExcelImportFile(file); } catch (error) {
      alert(`❌ ${error instanceof Error ? error.message : 'Tệp Excel không hợp lệ.'}`);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const normalizeSheetName = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi-VN');
      const mainName = workbook.SheetNames.find((name) => normalizeSheetName(name).includes('nhat ky')) || workbook.SheetNames[0];
        const mainRows = XLSX.utils.sheet_to_json<any>(workbook.Sheets[mainName]);
        if (!mainRows.length) throw new Error('Sheet Nhật ký quân số không có dữ liệu.');

        const detailName = workbook.SheetNames.find((name) => normalizeSheetName(name).includes('chi tiet cong viec'));
        const detailRows = detailName ? XLSX.utils.sheet_to_json<any>(workbook.Sheets[detailName]) : [];
        const floorByName = new Map<string, FloorPlan>(floorPlans.map((floor) => [floor.floorName.trim().toLocaleLowerCase('vi-VN'), floor] as const));
        const mainRecordIds = new Set<string>(mainRows.map((row: any) => String(row['__recordId'] || '').trim()).filter(Boolean));
        detailRows.forEach((row: any, detailIndex: number) => {
          const detailRecordId = String(row['__recordId'] || '').trim();
          if (detailRecordId && !mainRecordIds.has(detailRecordId) && !crewRecords.some((record) => record.id === detailRecordId)) {
            throw new Error(`Dòng chi tiết ${detailIndex + 2}: __recordId không tồn tại trong dự án hiện tại: ${detailRecordId}.`);
          }
          const detailFloorId = String(row['__floorId'] || '').trim();
          if (detailFloorId && !floorPlans.some((floor) => floor.id === detailFloorId)) {
            throw new Error(`Dòng chi tiết ${detailIndex + 2}: __floorId không tồn tại trong dự án hiện tại: ${detailFloorId}.`);
          }
        });
        const detailByRecord = new Map<string, any[]>();
        const detailByDateTeam = new Map<string, any[]>();
        detailRows.forEach((row: any) => {
          const recordId = String(row['__recordId'] || '').trim();
          const date = formatExcelDate(row['Ngày Ghi Nhận'] || row['Ngày'] || '');
          const teamName = String(row['Tên Đội Thi Công'] || row['Đội Thi Công'] || '').trim();
          if (recordId) detailByRecord.set(recordId, [...(detailByRecord.get(recordId) || []), row]);
          if (date && teamName) {
            const key = `${date}::${normalizeTeamDirectoryName(teamName)}`;
            detailByDateTeam.set(key, [...(detailByDateTeam.get(key) || []), row]);
          }
        });

        const prepared: Array<{ existing?: CrewRecord; record: CrewRecord }> = [];
        const seenExistingIds = new Set<string>();

        mainRows.forEach((row: any, rowIndex: number) => {
          const recordId = String(row['__recordId'] || '').trim();
          const date = formatExcelDate(row['Ngày Ghi Nhận'] || row['Ngày'] || row['date']);
          const teamIdRaw = String(row['__teamId'] || '').trim();
          const teamNameRaw = String(row['Tên Đội Thi Công'] || row['Đội Thi Công'] || row['teamName'] || '').trim();
          if (!date || !teamNameRaw) throw new Error(`Dòng ${rowIndex + 2}: thiếu Ngày hoặc Tên Đội Thi Công.`);

          const teamById = teamIdRaw ? teams.find((team) => team.id === teamIdRaw) : undefined;
          if (teamIdRaw && !teamById) throw new Error(`Dòng ${rowIndex + 2}: __teamId không tồn tại trong dự án hiện tại: ${teamIdRaw}.`);
          const teamByName = resolveUniqueTeamByDirectoryName(teams, teamNameRaw);
          const linkedTeam = teamById || teamByName;

          let existing = recordId ? crewRecords.find((record) => record.id === recordId) : undefined;
          if (recordId && !existing) throw new Error(`Dòng ${rowIndex + 2}: __recordId không tồn tại trong dự án hiện tại: ${recordId}. Hãy để trống ID cho Nhật ký mới.`);
          if (!existing && !recordId) {
            const matches = crewRecords.filter((record) =>
              record.date === date && normalizeTeamDirectoryName(record.teamName) === normalizeTeamDirectoryName(teamNameRaw)
            );
            if (matches.length > 1) throw new Error(`Dòng ${rowIndex + 2}: Nhật ký ${date} / ${teamNameRaw} bị mơ hồ; hãy dùng file xuất từ ứng dụng có __recordId.`);
            existing = matches[0];
          }
          if (existing && seenExistingIds.has(existing.id)) throw new Error(`Dòng ${rowIndex + 2}: __recordId ${existing.id} xuất hiện nhiều lần.`);
          if (existing) seenExistingIds.add(existing.id);

          const morning = Math.max(0, parseExcelNumber(row['Ca Sáng (Người)'] ?? row['Sáng'] ?? existing?.morningCount ?? 0));
          const afternoon = Math.max(0, parseExcelNumber(row['Ca Chiều (Người)'] ?? row['Chiều'] ?? existing?.afternoonCount ?? 0));
          const evening = Math.max(0, parseExcelNumber(row['Ca Tối (Người)'] ?? row['Tối'] ?? existing?.eveningCount ?? 0));
          const detailKey = `${date}::${normalizeTeamDirectoryName(teamNameRaw)}`;
          const workRows = recordId ? (detailByRecord.get(recordId) || detailByDateTeam.get(detailKey) || []) : (detailByDateTeam.get(detailKey) || []);

          const floorWorksById = new Map<string, CrewFloorWork>();
          workRows.forEach((detail: any) => {
            const floorIdRaw = String(detail['__floorId'] || '').trim();
            const floorNameRaw = String(detail['Tầng / Khu Vực'] || detail['Tầng'] || '').trim();
            const floorById = floorIdRaw ? floorPlans.find((item) => item.id === floorIdRaw) : undefined;
            if (floorIdRaw && !floorById) throw new Error(`Chi tiết Nhật ký tham chiếu __floorId không tồn tại: ${floorIdRaw}.`);
            const floor = floorById || floorByName.get(floorNameRaw.toLocaleLowerCase('vi-VN'));
            if (!floor) return;
            const categoryName = String(detail['Hạng Mục Chính'] || detail['Hạng Mục Thi Công'] || '').trim();
            const subItems = String(detail['Hạng Mục Phụ / Công Đoạn'] || detail['Công Đoạn'] || '')
              .split(/[;\n]+/).map((item) => item.trim()).filter(Boolean);
            const current = floorWorksById.get(floor.id) || { floorId: floor.id, floorName: floor.floorName, categories: [] };
            if (categoryName) {
              const category = current.categories.find((item) => normalizeLinkText(item.categoryName) === normalizeLinkText(categoryName));
              if (category) category.subItems = Array.from(new Set([...category.subItems, ...subItems]));
              else current.categories.push({ categoryName, subItems });
            }
            floorWorksById.set(floor.id, current);
          });

          const floorWorks = floorWorksById.size ? Array.from(floorWorksById.values()) : (existing?.floorWorks || []);
          const firstFloor = floorWorks[0];
          const floorName = floorWorks.length ? floorWorks.map((item) => item.floorName).join(', ') : String(row['Vị Trí Làm Việc (Tầng)'] || existing?.floorName || '');
          const taskDescription = floorWorks.length
            ? floorWorks.map((fw) => `[${fw.floorName}]: ` + fw.categories.map((category) => `${category.categoryName} (${category.subItems.join(', ')})`).join('; ')).join(' | ')
            : String(row['Nhiệm Vụ / Hạng Mục'] || existing?.taskDescription || '');

          const record: CrewRecord = {
            ...(existing || {} as CrewRecord),
            id: existing?.id || createEntityId('crew'),
            date,
            teamId: linkedTeam?.id || existing?.teamId,
            teamName: linkedTeam?.name || teamNameRaw,
            leaderName: String(row['Trưởng Nhóm / Đội Trưởng'] || linkedTeam?.leader || existing?.leaderName || '').trim(),
            workerCount: Math.max(morning, afternoon, evening),
            morningCount: morning,
            afternoonCount: afternoon,
            eveningCount: evening,
            floorId: firstFloor?.floorId || existing?.floorId,
            floorName,
            structureGroupId: firstFloor && normalizedStructureConfig.enabled
              ? resolveFloorStructureGroupId(floorPlans.find((floor) => floor.id === firstFloor.floorId), normalizedStructureConfig)
              : existing?.structureGroupId,
            floorWorks,
            taskDescription,
            shift: [morning > 0 ? 'Sáng' : '', afternoon > 0 ? 'Chiều' : '', evening > 0 ? 'Tối' : ''].filter(Boolean).join(', ') || 'Nghỉ',
            notes: String(row['Ghi Chú'] ?? existing?.notes ?? '').trim() || undefined,
            updatedAt: existing?.updatedAt,
          };
          prepared.push({ existing, record });
        });

        const updatedCount = prepared.filter((item) => item.existing).length;
        const addedCount = prepared.length - updatedCount;
        const confirmed = await confirmAsync(
          `Kiểm tra Nhật ký Excel hoàn tất:\n\n• Cập nhật: ${updatedCount}\n• Thêm mới: ${addedCount}\n• Ảnh hiện trường: giữ nguyên\n\nTiếp tục ghi dữ liệu?`
        );
        if (!confirmed) return;

        prepared.forEach(({ existing, record }) => {
          if (existing) {
            const { id, ...updates } = record;
            onUpdateCrewRecord(existing.id, updates);
          } else {
            onAddCrewRecord(record);
          }
        });
        alert(`🎉 Nhập Nhật ký quân số thành công: ${updatedCount} cập nhật, ${addedCount} thêm mới.`);
      } catch (error: any) {
        alert(`❌ Nhập Nhật ký Excel bị hủy trước khi ghi dữ liệu:\n${error?.message || String(error)}`);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleImportExcelTeams = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canImportTeams) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file) return;
    try { assertSafeExcelImportFile(file); } catch (error) {
      alert(`❌ ${error instanceof Error ? error.message : 'Tệp Excel không hợp lệ.'}`);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const jsonData = XLSX.utils.sheet_to_json<any>(worksheet);

        if (!jsonData || jsonData.length === 0) {
          alert('❌ Thất bại: Tệp Excel không có dữ liệu hoặc định dạng không đúng! Vui lòng tải lại tệp chuẩn.');
          return;
        }

        // Resolve the human-facing team-name column exactly. The old "contains team"
        // matcher could select __teamId before "Tên Đội Thi Công", then overwrite
        // the visible team name with the technical ID during re-import.
        const firstRow = jsonData[0];
        const foundHeaders = Object.keys(firstRow);
        const normalizeExcelHeader = (value: unknown) => String(value || '').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g, ' ');
        const teamNameAliases = new Set([
          'tên đội thi công',
          'teamname',
          'tên đội',
          'đội thi công',
          'team',
        ]);
        const nameMatchKey = foundHeaders.find((header) => {
          const normalized = normalizeExcelHeader(header);
          if (!normalized || normalized.startsWith('__')) return false;
          if (normalized === 'teamid' || normalized === 'team id' || normalized === 'id' || normalized === 'mã đội') return false;
          return teamNameAliases.has(normalized);
        });

        if (!nameMatchKey) {
          alert(
            `⚠️ Không tìm thấy cột thông tin bắt buộc 'Tên Đội Thi Công'!\n\n` +
            `• Các cột tìm thấy trong file: [${foundHeaders.join(', ')}]\n` +
            `• Vui lòng đặt lại tiêu đề cột trong file Excel trùng với mẫu để hệ thống nhận diện đúng.`
          );
          return;
        }

        let updatedCount = 0;
        let addedCount = 0;
        let skippedCount = 0;
        let newTeams = [...teams];

        jsonData.forEach((row: any) => {
          const rawTeamId = String(row['__teamId'] || row['Mã Đội'] || row['id'] || '').trim();
          const nameStr = String(row[nameMatchKey] || '').trim();
          const leaderStr = String(row['Trưởng Nhóm / Đội Trưởng'] || row['Trưởng Nhóm'] || row['Đội Trưởng'] || row['leader'] || '').trim();
          const countNum = parseExcelNumber(row['Quân số định biên'] || row['defaultCount'] || row['Quân số'] || row['Số người'] || 0);
          const phoneStr = String(row['Số Điện Thoại'] || row['phone'] || row['sdt'] || '').trim();
          const notesStr = String(row['Ghi Chú'] || row['notes'] || '').trim();

          if (!nameStr || !leaderStr || countNum <= 0) {
            skippedCount++;
            return;
          }
          // Fail closed for workbooks already damaged by the previous header bug.
          // A human-facing team name must never be silently replaced by its technical ID.
          if (rawTeamId && nameStr === rawTeamId) {
            skippedCount++;
            return;
          }

          let existingIdx = -1;
          if (rawTeamId) {
            existingIdx = newTeams.findIndex(t => t.id === rawTeamId);
          } else {
            const normalizedName = normalizeTeamDirectoryName(nameStr);
            const matchingIndices = newTeams
              .map((team, index) => normalizeTeamDirectoryName(team.name) === normalizedName ? index : -1)
              .filter((index) => index >= 0);
            if (matchingIndices.length > 1) {
              // Legacy duplicate names are ambiguous without __teamId. Do not silently
              // update the first team; skip this row and require an exported ID-based file.
              skippedCount++;
              return;
            }
            existingIdx = matchingIndices[0] ?? -1;
          }

          const teamData: TeamInfo = {
            id: existingIdx !== -1 ? newTeams[existingIdx].id : (rawTeamId || createEntityId('team')),
            name: nameStr,
            leader: leaderStr,
            defaultCount: countNum,
            phone: phoneStr || undefined,
            notes: notesStr || undefined
          };

          if (existingIdx !== -1) {
            newTeams[existingIdx] = teamData;
            updatedCount++;
          } else {
            newTeams.push(teamData);
            addedCount++;
          }
        });

        if (!updateTeamsAndParent(newTeams)) return;
        alert(
          `🎉 Nhập Đội Thi Công từ Excel thành công!\n\n` +
          `• Đã cập nhật/chỉnh sửa: ${updatedCount} đội\n` +
          `• Đã thêm mới: ${addedCount} đội\n` +
          `• Bỏ qua do thiếu thông tin, tên đội trùng ID kỹ thuật hoặc tên đội từ dữ liệu cũ (legacy) bị trùng/thiếu mã đội kỹ thuật (teamId): ${skippedCount} dòng`
        );
      } catch (err: any) {
        alert(`❌ Lỗi đọc hoặc phân tích tệp Excel:\n${err.message || err}`);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const crewQuickRows = useMemo<QuickGridRow[]>(() => {
    if (!showQuickEdit) return [];
    return crewRecords.flatMap((record) => {
    const counts = getCrewShiftCounts(record);
    const floorWorks = record.floorWorks?.length
      ? record.floorWorks
      : [{ floorId: record.floorId || '', floorName: record.floorName || '', categories: [{ categoryName: '', subItems: [] }] }];
    return floorWorks.flatMap((floorWork, floorIndex) => {
      const categories = floorWork.categories?.length ? floorWork.categories : [{ categoryName: '', subItems: [] }];
      const linkedFloor = floorById.get(floorWork.floorId);
      const groupId = linkedFloor
        ? resolveFloorStructureGroupId(linkedFloor, normalizedStructureConfig)
        : (record.structureGroupId || normalizedStructureConfig.defaultGroupId);
      const structureGroup = getStructureGroupName(groupId, normalizedStructureConfig);
      return categories.map((category, categoryIndex) => ({
        __rowKey: `${record.id}--${floorIndex}--${categoryIndex}`,
        __recordId: record.id,
        __floorId: floorWork.floorId,
        __groupKey: record.id,
        __groupPrimary: floorIndex === 0 && categoryIndex === 0,
        date: record.date,
        teamName: record.teamName,
        morning: counts.morning,
        afternoon: counts.afternoon,
        evening: counts.evening,
        structureGroup,
        floorName: floorWork.floorName || record.floorName || '',
        categoryName: category.categoryName || '',
        subItems: (category.subItems || []).join('; '),
      }));
    });
  });
  }, [showQuickEdit, crewRecords, floorById, normalizedStructureConfig]);

  const teamQuickRows = useMemo<QuickGridRow[]>(() => showQuickEdit ? teams.map((team) => ({
    __rowKey: team.id,
    __teamId: team.id,
    __baseRevision: Number(team.revision || 0),
    __baseUpdatedAt: Number(team.updatedAt || 0),
    name: team.name,
    leader: team.leader,
    defaultCount: team.defaultCount,
    phone: team.phone || '',
    notes: team.notes || '',
  })) : [], [showQuickEdit, teams]);

  const crewTeamOptions = useMemo(() => showQuickEdit ? Array.from(new Set([
    ...teams.map((team) => team.name),
    ...crewRecords.map((record) => record.teamName),
  ].filter(Boolean))) : [], [showQuickEdit, teams, crewRecords]);
  const crewStructureOptions = useMemo(
    () => showQuickEdit ? normalizedStructureConfig.groups.map((group) => group.name) : [],
    [showQuickEdit, normalizedStructureConfig],
  );
  const crewFloorOptions = useMemo(() => showQuickEdit ? Array.from(new Set([
    ...floorPlans.map((floor) => floor.floorName),
    ...crewRecords.flatMap((record) => (record.floorWorks || []).map((work) => work.floorName)),
  ].filter(Boolean))) : [], [showQuickEdit, floorPlans, crewRecords]);
  const crewCategoryOptions = useMemo(() => showQuickEdit ? Array.from(new Set([
    ...activeWorkVolumeCatalog.map((item) => item.title),
    ...crewRecords.flatMap((record) => (record.floorWorks || []).flatMap((work) => (work.categories || []).map((category) => category.categoryName))),
  ].filter(Boolean))) : [], [showQuickEdit, activeWorkVolumeCatalog, crewRecords]);

  const crewQuickColumns = useMemo<QuickGridColumn[]>(() => showQuickEdit ? [
    { key: 'date', label: 'Ngày', type: 'date', editable: (row) => canOperate && Boolean(row.__groupPrimary), required: true, width: 135 },
    { key: 'teamName', label: 'Đội thi công', type: 'select', options: crewTeamOptions, editable: (row) => canOperate && Boolean(row.__groupPrimary), required: true, width: 180 },
    { key: 'morning', label: 'Ca sáng', type: 'number', editable: (row) => canOperate && Boolean(row.__groupPrimary), width: 95, validate: (value) => Number(value) < 0 ? 'Không được âm' : null },
    { key: 'afternoon', label: 'Ca chiều', type: 'number', editable: (row) => canOperate && Boolean(row.__groupPrimary), width: 95, validate: (value) => Number(value) < 0 ? 'Không được âm' : null },
    { key: 'evening', label: 'Ca tối', type: 'number', editable: (row) => canOperate && Boolean(row.__groupPrimary), width: 95, validate: (value) => Number(value) < 0 ? 'Không được âm' : null },
    {
      key: 'structureGroup',
      label: normalizedStructureConfig.label || 'Khu/Khối',
      type: 'select',
      options: crewStructureOptions,
      editable: canOperate && normalizedStructureConfig.enabled,
      required: normalizedStructureConfig.enabled,
      width: 160,
      validate: (value, row) => {
        if (!normalizedStructureConfig.enabled) return null;
        const group = normalizedStructureConfig.groups.find((item) => normalizeLinkText(item.name) === normalizeLinkText(String(value || '')));
        if (!group) return 'Khu/Khối không hợp lệ';
        const floor = floorPlans.find((item) => normalizeLinkText(item.floorName) === normalizeLinkText(String(row.floorName || '')));
        if (floor && resolveFloorStructureGroupId(floor, normalizedStructureConfig) !== group.id) return 'Tầng không thuộc Khu/Khối này';
        return null;
      },
    },
    { key: 'floorName', label: 'Tầng', type: 'select', options: crewFloorOptions, editable: canOperate, required: true, width: 150 },
    { key: 'categoryName', label: 'Hạng mục chính', type: 'select', options: crewCategoryOptions, editable: canOperate, width: 220 },
    { key: 'subItems', label: 'Hạng mục phụ / Công đoạn', editable: canOperate, width: 260 },
  ] : [], [showQuickEdit, canOperate, crewTeamOptions, crewStructureOptions, crewFloorOptions, crewCategoryOptions, normalizedStructureConfig, floorPlans]);

  const teamQuickColumns = useMemo<QuickGridColumn[]>(() => showQuickEdit ? [
    { key: 'name', label: 'Tên đội', editable: canManageTeamDirectory, required: true, width: 200 },
    { key: 'leader', label: 'Trưởng nhóm', editable: canManageTeamDirectory, required: true, width: 190 },
    { key: 'defaultCount', label: 'Quân số định biên', editable: canManageTeamDirectory, type: 'number', required: true, width: 135, validate: (value) => Number(value) <= 0 ? 'Phải lớn hơn 0' : null },
    { key: 'phone', label: 'Số điện thoại', editable: canManageTeamDirectory, width: 150 },
    { key: 'notes', label: 'Mô tả / Ghi chú', editable: canManageTeamDirectory, width: 280 },
  ] : [], [showQuickEdit, canManageTeamDirectory]);

  const saveQuickCrewRows = async (rows: QuickGridRow[], dirtyCellKeys: Set<string>) => {
    if (!canOperate) return;
    const dirtyRowKeys = new Set(Array.from(dirtyCellKeys).map((key) => key.split('::')[0]));
    const dirtyRows = rows.filter((row) => dirtyRowKeys.has(row.__rowKey));
    const grouped = new Map<string, QuickGridRow[]>();
    dirtyRows.forEach((row) => {
      const key = String(row.__recordId || row.__rowKey);
      grouped.set(key, [...(grouped.get(key) || []), row]);
    });

    // Existing floorWork keeps exact floorId; label lookups must be unambiguous.
    const prepared: Array<{ existing?: CrewRecord; record: CrewRecord }> = [];

    for (const [recordKey, changedGroup] of grouped) {
      const existing = crewRecords.find((record) => record.id === recordKey);
      const allRowsForRecord = rows.filter((row) => String(row.__recordId || row.__rowKey) === recordKey);
      const sourceRows = allRowsForRecord.length ? allRowsForRecord : changedGroup;
      const pickShared = (key: string, fallback: unknown) => {
        const changed = changedGroup.filter((row) => dirtyCellKeys.has(`${row.__rowKey}::${key}`));
        const values = Array.from(new Set(changed.map((row) => String(row[key] ?? ''))));
        if (values.length > 1) throw new Error(`Nhật ký ${existing?.date || ''} / ${existing?.teamName || ''}: cột ${key} có nhiều giá trị khác nhau.`);
        return changed.length ? changed[changed.length - 1][key] : fallback;
      };

      const date = String(pickShared('date', existing?.date || sourceRows[0]?.date || selectedDate) || '').trim();
      const teamNameValue = String(pickShared('teamName', existing?.teamName || sourceRows[0]?.teamName || '') || '').trim();
      const teamChanged = changedGroup.some((row) => dirtyCellKeys.has(`${row.__rowKey}::teamName`));
      const team = teamChanged || !existing ? resolveUniqueTeamByDirectoryName(teams, teamNameValue)
        : teams.find((item) => item.id === existing.teamId);
      const morning = Math.max(0, Number(pickShared('morning', existing ? getCrewShiftCounts(existing).morning : 0) || 0));
      const afternoon = Math.max(0, Number(pickShared('afternoon', existing ? getCrewShiftCounts(existing).afternoon : 0) || 0));
      const evening = Math.max(0, Number(pickShared('evening', existing ? getCrewShiftCounts(existing).evening : 0) || 0));
      const fallbackGroupId = existing ? (getRecordStructureGroupIds(existing)[0] || normalizedStructureConfig.defaultGroupId) : normalizedStructureConfig.defaultGroupId;
      const fallbackGroupName = getStructureGroupName(fallbackGroupId, normalizedStructureConfig);
      const structureGroupName = String(pickShared('structureGroup', sourceRows[0]?.structureGroup || fallbackGroupName) || '').trim();
      const structureGroup = normalizedStructureConfig.groups.find((group) => normalizeLinkText(group.name) === normalizeLinkText(structureGroupName));
      if (normalizedStructureConfig.enabled && !structureGroup) throw new Error(`Không tìm thấy ${normalizedStructureConfig.label} “${structureGroupName}”.`);
      const structureGroupId = structureGroup?.id || fallbackGroupId;

      const floorWorksById = new Map<string, CrewFloorWork>();
      sourceRows.forEach((row) => {
        const floorNameValue = String(row.floorName || '').trim();
        const originalFloorId = String(row.__floorId || '').trim();
        const floorChanged = dirtyCellKeys.has(`${row.__rowKey}::floorName`);
        const candidates = floorPlans.filter((item) =>
          normalizeLinkText(item.floorName) === normalizeLinkText(floorNameValue)
          && (!normalizedStructureConfig.enabled || resolveFloorStructureGroupId(item, normalizedStructureConfig) === structureGroupId));
        const floor = originalFloorId && !floorChanged
          ? floorById.get(originalFloorId)
          : candidates.length === 1 ? candidates[0] : undefined;
        if (!floor) throw new Error(`Tầng “${floorNameValue}” chưa xác định duy nhất trong Khu/Khối. Hãy chọn lại tầng đúng định danh.`);
        if (normalizedStructureConfig.enabled && resolveFloorStructureGroupId(floor, normalizedStructureConfig) !== structureGroupId) {
          throw new Error(`Tầng “${floor.floorName}” không thuộc ${normalizedStructureConfig.label} “${getStructureGroupName(structureGroupId, normalizedStructureConfig)}”.`);
        }
        const categoryName = String(row.categoryName || '').trim();
        const subItems = String(row.subItems || '').split(/[;\n]+/).map((item) => item.trim()).filter(Boolean);
        const current = floorWorksById.get(floor.id) || { floorId: floor.id, floorName: floor.floorName, categories: [] };
        if (categoryName) {
          const existingCategory = current.categories.find((item) => normalizeLinkText(item.categoryName) === normalizeLinkText(categoryName));
          if (existingCategory) existingCategory.subItems = Array.from(new Set([...existingCategory.subItems, ...subItems]));
          else current.categories.push({ categoryName, subItems });
        }
        floorWorksById.set(floor.id, current);
      });
      const floorWorks = Array.from(floorWorksById.values());
      const firstFloor = floorWorks[0];
      const taskDescriptionValue = floorWorks.map((fw) => `[${fw.floorName}]: ` + fw.categories.map((category) => `${category.categoryName} (${category.subItems.join(', ')})`).join('; ')).join(' | ');
      const record: CrewRecord = {
        ...(existing || {} as CrewRecord),
        id: existing?.id || createEntityId('crew'),
        date,
        teamId: team?.id || existing?.teamId,
        teamName: team?.name || teamNameValue,
        leaderName: team?.leader || existing?.leaderName || '',
        workerCount: Math.max(morning, afternoon, evening),
        morningCount: morning,
        afternoonCount: afternoon,
        eveningCount: evening,
        floorId: firstFloor?.floorId || existing?.floorId,
        floorName: floorWorks.map((fw) => fw.floorName).join(', ') || existing?.floorName,
        structureGroupId: normalizedStructureConfig.enabled ? structureGroupId : existing?.structureGroupId,
        floorWorks,
        taskDescription: taskDescriptionValue || existing?.taskDescription || '',
        shift: [morning > 0 ? 'Sáng' : '', afternoon > 0 ? 'Chiều' : '', evening > 0 ? 'Tối' : ''].filter(Boolean).join(', ') || 'Nghỉ',
        notes: existing?.notes,
        updatedAt: existing?.updatedAt,
      };
      prepared.push({ existing, record });
    }

    const confirmed = await confirmAsync(`Bảng chỉnh nhanh sẽ lưu ${prepared.length} Nhật ký. Ảnh hiện trường và ID bản ghi được giữ nguyên. Tiếp tục?`);
    if (!confirmed) return false;
    prepared.forEach(({ existing, record }) => {
      if (existing) {
        const { id, ...updates } = record;
        onUpdateCrewRecord(existing.id, updates);
      } else {
        onAddCrewRecord(record);
      }
    });
  };

  const saveQuickTeamRows = async (rows: QuickGridRow[], dirtyCellKeys: Set<string>, deletedRows: QuickGridRow[] = []) => {
    if (!canManageTeamDirectory || !onUpdateTeams) return false;
    if (deletedRows.length) throw new Error('Không xóa đội bằng Bảng chỉnh nhanh. Hãy dùng thao tác Xóa đội riêng có xác nhận.');
    const dirtyRowKeys = new Set(Array.from(dirtyCellKeys).map((key) => key.split('::')[0]));
    const changedRows = rows.filter((row) => dirtyRowKeys.has(row.__rowKey));
    if (!changedRows.length) return false;
    const updates: TeamInfo[] = changedRows.map((row) => {
      const id = String(row.__teamId || '').trim() || createEntityId('team');
      const original = teams.find((team) => team.id === id);
      if (String(row.__teamId || '').trim() && !original) throw new Error(`Đội ${id} đã bị thay đổi/xóa. Hãy tải lại danh mục.`);
      if (original && (Number(original.revision || 0) !== Number(row.__baseRevision || 0)
        || Number(original.updatedAt || 0) !== Number(row.__baseUpdatedAt || 0))) {
        throw new Error(`Đội “${original.name}” đã được tài khoản khác cập nhật. Hãy tải lại trước khi lưu.`);
      }
      const value = (key: 'name' | 'leader' | 'defaultCount' | 'phone' | 'notes', fallback: unknown) =>
        dirtyCellKeys.has(`${row.__rowKey}::${key}`) ? row[key] : fallback;
      return {
        ...(original || {} as TeamInfo), id,
        name: String(value('name', original?.name || '') || '').trim(),
        leader: String(value('leader', original?.leader || '') || '').trim(),
        defaultCount: Math.max(1, Number(value('defaultCount', original?.defaultCount || 1) || 1)),
        phone: String(value('phone', original?.phone || '') || '').trim() || undefined,
        notes: String(value('notes', original?.notes || '') || '').trim() || undefined,
      };
    });
    const byId = new Map<string, TeamInfo>(teams.map((team) => [team.id, team] as const));
    updates.forEach((team) => byId.set(team.id, team));
    const nextTeams = Array.from(byId.values());
    if (findWorsenedTeamNameConflict(teams, nextTeams)) throw new Error('Tên đội bị trùng/không rõ liên kết. Hãy đổi tên đội trước khi lưu.');
    const confirmed = await confirmAsync(`Lưu ${updates.length} đội đã chỉnh? Không xóa đội ngoài bảng và giữ nguyên metadata của đội cũ.`);
    if (!confirmed) return false;
    onUpdateTeams(nextTeams, { quickEditUpsertIds: updates.map((team) => team.id) });
    setTeams(nextTeams);
  };

  const quickPaymentTeams=useMemo(()=>teams.filter(team=>!team.deletedAt&&teams.filter(item=>isTeamMatch(team.name,item)).length===1),[teams]);
  const quickPaymentTeam=quickPaymentTeams.find(team=>team.id===quickPaymentTeamId);
  const quickPaymentKey=quickPaymentTeam?paymentDraftKey(quickPaymentTeam.id):'';
  const quickStat=quickPaymentTeam?allTeamStatsMap[quickPaymentTeam.id]:undefined;
  const quickPaymentDraft=quickPaymentKey?teamAdvanceDrafts?.get(quickPaymentKey):undefined;
  const quickPeriod=quickPaymentPeriod || quickPaymentDraft?.period || teamRateVietnamDate();
  const switchDirectoryQuickTab=(key:string)=>{
    if(key==='teams'){setQuickEditMode('teams');return;}
    if(key==='rates'&&renderTeamRateQuick&&canReadTeamPayment){setQuickEditMode('rates');return;}
    if(key!=='payment'||!canReadTeamPayment||!projectId||!currentUserUid)return;
    if(!quickPaymentTeam&&quickPaymentTeams.length===1)setQuickPaymentTeamId(quickPaymentTeams[0].id);
    setQuickEditMode('payment');
  };
  const quickTabs=canReadTeamPayment&&projectId&&currentUserUid?[{key:'teams',label:'Danh mục đội'},{key:'payment',label:'Thanh toán'},...(renderTeamRateQuick?[{key:'rates',label:'Đơn giá thi công'}]:[])]:undefined;
  const renderPaymentScope=(locked:boolean)=><div data-hnl-payment-quick-scope className="flex min-w-0 flex-wrap items-center gap-2">
    <label className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold">Đội
      <select aria-label="Đội" disabled={locked} className="h-9 min-w-0 max-w-[210px] rounded-lg border border-slate-300 bg-white px-2 text-[13px]"
        value={quickPaymentTeam?.id??''} onChange={e=>{setQuickPaymentTeamId(e.target.value);setQuickPaymentPeriod('');}}>
        <option value="">Chọn đội</option>
        {quickPaymentTeams.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}
      </select>
    </label>
    <label className="inline-flex items-center gap-1.5 text-xs font-semibold">Kỳ thanh toán
      <input type="date" disabled={locked||!quickPaymentTeam} value={quickPeriod} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px]"
        onChange={e=>{if(isAdvancePeriod(e.target.value))setQuickPaymentPeriod(e.target.value);}}/>
    </label>
    {locked&&<span className="text-[11px] text-slate-600">Lưu hoặc bỏ thay đổi trước khi chuyển đội/kỳ.</span>}
  </div>;
  const activeQuickRows = quickEditMode === 'logs' ? crewQuickRows : teamQuickRows;
  const activeQuickColumns = quickEditMode === 'logs' ? crewQuickColumns : teamQuickColumns;

  return (
    <div data-hnl-workspace-module="crew" className="pb-24 pt-4 px-4 w-full max-w-6xl mx-auto bg-slate-50 min-h-screen text-slate-800" id="crew-tab-container">
      <DesktopWorkspaceMetrics eyebrow="HIỆN TRƯỜNG · NHÂN SỰ"
        title="Điều phối quân số & nhật ký" description="Tra cứu nhật ký theo ngày, quản lý đội và báo cáo từ dữ liệu dự án."
        metrics={[
          { label: 'Nhật ký trong ngày', value: filteredRecords.length, detail: 'Toàn công trình' },
          { label: 'Đội thi công', value: teams.length, detail: 'Danh sách đội dự án' },
          { label: 'Tầng', value: floorPlans.length, detail: 'Theo cấu trúc dự án' },
        ]} />

      {crewLogDrilldown?.projectId === projectId && (
        <div data-hnl-crew-log-return="true" className="sticky top-1 z-40 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 shadow-sm">
          <div className="min-w-0 text-xs text-indigo-900">
            <strong>Nhật ký quân số · {drilledTeam?.name || 'Đội đã chọn'}</strong>
            <p className="mt-0.5 text-[11px] text-indigo-700">Đang xem nhật ký gốc ngày {formatDateDDMMYYYY(selectedDate)}. Chỉ hiển thị bản ghi của đội này.</p>
          </div>
          <button type="button" onClick={returnFromTeamCrewLog}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
            aria-label="Quay lại thống kê đội thi công">
            <ChevronLeft className="h-4 w-4" /> Quay lại thống kê đội
          </button>
        </div>
      )}

      {/* Sub-tab Navigation Selector */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="01" aria-label="Nhật ký & đội thi công">
        <span className="hnl-pc-v3-section-index">01</span>
        <div className="hnl-pc-v3-section-copy"><strong>Nhật ký & đội thi công</strong><small>Chuyển qua nhật ký theo ngày hoặc quản lý thông tin đội.</small></div>
      </div>

      <div data-hnl-pc-region="subtabs" role="group" aria-label="Nhật ký và quản lý đội thi công" className="flex bg-slate-200 p-1.5 rounded-xl mb-4 shadow-sm" id="crew-subtab-navigation">
        <button
          onClick={() => setActiveSubTab('logs')}
          aria-pressed={activeSubTab === 'logs'}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold rounded-lg transition-all ${
            activeSubTab === 'logs' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Calendar className="w-4 h-4" /> {t('daily_diary')}
        </button>
        <button
          onClick={() => setActiveSubTab('teams')}
          aria-pressed={activeSubTab === 'teams'}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold rounded-lg transition-all ${
            activeSubTab === 'teams' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" /> {t('team_directory')}
        </button>
      </div>

      {activeSubTab === 'logs' ? (
        <>
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="02" aria-label="Điều hành theo ngày">
        <span className="hnl-pc-v3-section-index">02</span>
        <div className="hnl-pc-v3-section-copy"><strong>Điều hành theo ngày</strong><small>Chọn ngày, ghi quân số, chia sẻ hoặc nhập / xuất Excel.</small></div>
      </div>

          <div data-hnl-pc-region="commands" className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)] lg:items-stretch">
            <div className="order-1 col-span-2 lg:order-none lg:col-span-1">
              <div className="flex h-10 items-center justify-between rounded-xl border border-slate-200 bg-white px-2.5 shadow-sm">
                <button
                  onClick={handlePrevDay}
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition"
                  title="Ngày trước"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="flex min-w-0 items-center justify-center gap-1.5">
                  <Calendar className="w-4 h-4 shrink-0 text-indigo-600" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      const today = getTodayString();
                      if (val > today) {
                        alert('Không thể chọn quân số của ngày hôm sau!');
                        setSelectedDate(today);
                      } else {
                        setSelectedDate(val);
                      }
                    }}
                    max={getTodayString()}
                    className="hnl-crew-date-input min-w-0 bg-transparent text-sm font-bold text-slate-800 border-none focus:outline-none focus:ring-0 cursor-pointer"
                    aria-label="Chọn ngày quân số"
                  />
                </div>
                <button
                  onClick={handleNextDay}
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition"
                  title="Ngày tiếp theo"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>

            {canOperate && (
              <button
                onClick={async () => {
                  setEditingRecord(null);
                  setShowAddLogModal(true);
                }}
                data-hnl-primary-action="crew-record-create"
                className="order-2 col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-extrabold text-white shadow-md transition hover:bg-blue-700 active:scale-[0.99] lg:order-none lg:col-span-1 lg:h-10 lg:text-xs"
              >
                <Plus className="w-4 h-4" /> Ghi nhận quân số
              </button>
            )}

            <div data-hnl-secondary-action-group="crew" className={`order-3 col-span-2 grid gap-2 ${canOperate ? 'grid-cols-3' : 'grid-cols-2'} lg:contents`}>
              {canOperate && (
                <button
                  onClick={handleOpenCopyDatePicker}
                  className="flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 lg:px-3 lg:text-xs"
                  title="Chọn ngày nguồn để sao chép quân số"
                >
                  <Copy className="h-4 w-4 shrink-0 text-slate-600" />
                  <span className="sm:hidden">Sao chép</span>
                  <span className="hidden sm:inline">Sao chép quân số</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowCrewReportShare(true)}
                aria-label="Chia sẻ bảng theo dõi nhân công"
                title="Chia sẻ bảng theo dõi nhân công"
                className="flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 lg:px-3 lg:text-xs"
              >
                <FileText className="h-4 w-4 shrink-0 text-slate-600" />
                <span className="sm:hidden">Nhân công</span>
                <span className="hidden sm:inline">Bảng theo dõi nhân công</span>
              </button>

              <DataManagementMenu
                fillWidth
                triggerLabel="Quản lý dữ liệu"
                onQuickEdit={quickEditEnabled ? (() => { setQuickEditMode('logs'); setShowQuickEdit(true); }) : undefined}
                onExportEdit={handleExportCrewLogsEdit}
                onImportFile={canOperate ? handleImportCrewLogsExcel : undefined}
                onDownloadTemplate={handleDownloadCrewLogTemplate}
                exportLabel="Xuất Nhật ký để chỉnh sửa"
                importLabel="Nhập Nhật ký đã chỉnh sửa"
                templateLabel="Tải mẫu Nhật ký"
              />
            </div>
          </div>

          {showCopyDatePicker && (
            <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
              <div className="text-[11px] font-bold text-indigo-800 mb-2">Chọn ngày cần sao chép quân số</div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  max={getTodayString()}
                  value={copyDatePickerValue}
                  onChange={(e) => setCopyDatePickerValue(e.target.value)}
                  className="flex-1 min-w-0 bg-white border border-indigo-200 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-800"
                  aria-label="Ngày nguồn sao chép quân số"
                />
                <button
                  type="button"
                  disabled={!copyDatePickerValue || copyDatePickerValue === selectedDate}
                  onClick={() => {
                    requestCopyFromDate(copyDatePickerValue);
                    setShowCopyDatePicker(false);
                  }}
                  className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Sao chép
                </button>
              </div>
            </div>
          )}

          {/* Statistics widgets */}
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="bg-gradient-to-br from-blue-500 to-blue-700 text-white p-4 rounded-xl shadow-md">
              <div className="flex justify-between items-start">
                <span className="text-white/80 text-[10px] font-bold tracking-wider uppercase">
                  {selectedDate === getTodayString() ? 'Tổng quân số hôm nay' : `Tổng Quân Số Ngày ${formatDateDDMMYYYY(selectedDate)}`}
                </span>
                <Users className="w-4 h-4 text-white/80" />
              </div>
              <div className="text-2xl font-black mt-1 leading-none">{stats.totalWorkers}</div>
              <div className="flex justify-between text-[10px] text-white/90 mt-1.5 border-t border-white/20 pt-1">
                <span>Lực lượng thi công: <strong>{stats.totalTeams} tổ/đội</strong></span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-start">
                  <span className="text-slate-400 text-[10px] font-bold tracking-wider uppercase">Khu vực đông nhất</span>
                  <TrendingUp className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="text-sm font-bold mt-1 text-slate-800 truncate">
                  {stats.activeFloorsList[0] ? stats.activeFloorsList[0].name : 'Chưa có'}
                </div>
              </div>
              <p className="text-slate-400 text-[10px] mt-1.5">
                {stats.activeFloorsList[0] ? `Tập trung ${stats.activeFloorsList[0].count} thợ` : 'Không có hoạt động'}
              </p>
            </div>
          </div>

          {/* Allocation visualization bar chart */}
          {stats.activeFloorsList.length > 0 && (
            <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm mb-4">
              <h3 className="text-[11px] font-bold text-slate-400 tracking-wider uppercase mb-3 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-indigo-500" /> Phân bổ quân số theo tầng làm việc
              </h3>
              <div className="space-y-3">
                {stats.activeFloorsList.map((floor) => {
                  const pct = stats.totalWorkers > 0 ? (floor.count / stats.totalWorkers) * 100 : 0;
                  return (
                    <div key={floor.name} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold">
                        <span className="text-slate-700">{floor.name}</span>
                        <span className="text-indigo-600 font-bold">{floor.count} người ({Math.round(pct)}%)</span>
                      </div>
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                        <div 
                          className="bg-indigo-500 h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {/* Daily Records List */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="03" aria-label="Lịch sử ghi nhận">
        <span className="hnl-pc-v3-section-index">03</span>
        <div className="hnl-pc-v3-section-copy"><strong>Lịch sử ghi nhận</strong><small>Tìm và mở nhật ký theo đội, tầng, số lượng nhân công.</small></div>
      </div>

          <div data-hnl-pc-v3-inner="crew-records" className="space-y-3">
            <h2 className="text-xs font-bold text-slate-400 tracking-wider uppercase flex items-center gap-1.5 px-1">
              <Clipboard className="w-3.5 h-3.5 text-indigo-500" /> Nhật ký làm việc ({formatDateDDMMYYYY(selectedDate)})
              {drilledTeam && <span className="font-semibold normal-case text-indigo-700">· {drilledTeam.name}</span>}
            </h2>

            <QuickSortBar
              itemCount={visibleDayRecords.length}
              options={[
                { key: 'team', label: 'Đội thi công', kind: 'alpha' },
                { key: 'floor', label: 'Tầng', kind: 'floor' },
                { key: 'workers', label: 'Quân số', kind: 'number' },
              ]}
              activeKey={dailyRecordSortBy}
              order={dailyRecordSortOrder}
              onChange={(key, order) => { setDailyRecordSortBy(key); setDailyRecordSortOrder(order); }}
              onReset={() => { setDailyRecordSortBy('team'); setDailyRecordSortOrder('asc'); }}
              summary={`${visibleDayRecords.length} ghi nhận`}
            />

            {canDelete && !crewLogDrilldown && filteredRecords.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs gap-2">
                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={filteredRecords.length > 0 && filteredRecords.every(item => selectedRecordIds.includes(item.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedRecordIds(prev => Array.from(new Set([...prev, ...filteredRecords.map(item => item.id)])));
                      } else {
                        setSelectedRecordIds(prev => prev.filter(id => !filteredRecords.some(item => item.id === id)));
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>Chọn tất cả quân số ngày này ({filteredRecords.length})</span>
                </label>

                <div className="flex items-center gap-3 justify-end">
                  {selectedRecordIds.some(id => filteredRecords.some(item => item.id === id)) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const idsToDelete = selectedRecordIds.filter(id => filteredRecords.some(item => item.id === id));
                        if (await confirmAsync(`Bạn có chắc muốn xóa ${idsToDelete.length} bản ghi quân số đã chọn?`)) {
                          if (onDeleteMultipleCrewRecords) {
                            onDeleteMultipleCrewRecords(idsToDelete);
                          } else {
                            idsToDelete.forEach(id => onDeleteCrewRecord(id));
                          }
                          setSelectedRecordIds(prev => prev.filter(id => !idsToDelete.includes(id)));
                        }
                      }}
                      className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa đã chọn ({selectedRecordIds.filter(id => filteredRecords.some(item => item.id === id)).length})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      const allFilteredIds = filteredRecords.map(item => item.id);
                      if (await confirmAsync(`⚠️ Bạn có chắc muốn xóa TOÀN BỘ ${allFilteredIds.length} bản ghi quân số của ngày này không?`)) {
                        if (onDeleteMultipleCrewRecords) {
                          onDeleteMultipleCrewRecords(allFilteredIds);
                        } else {
                          allFilteredIds.forEach(id => onDeleteCrewRecord(id));
                        }
                        setSelectedRecordIds(prev => prev.filter(id => !allFilteredIds.includes(id)));
                      }
                    }}
                    className="text-slate-500 hover:text-rose-600 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" /> Xóa Tất Cả
                  </button>
                </div>
              </div>
            )}

            {visibleDayRecords.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center flex flex-col items-center justify-center shadow-sm">
                <Users className="w-8 h-8 text-slate-300 mb-2" />
                <p className="text-xs text-slate-400 font-medium">{crewLogDrilldown ? 'Đội này chưa có nhật ký vào ngày đang chọn.' : 'Chưa có ghi nhận quân số cho ngày này.'}</p>
                <p className="text-[10px] text-slate-400 mt-1">{crewLogDrilldown ? 'Chọn ngày khác hoặc bấm Quay lại thống kê đội.' : 'Ấn nút "Ghi nhận quân số" hoặc "Sao chép quân số" để điền nhanh.'}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              {sortedFilteredRecords.map((record) => (
                <div 
                  key={record.id}
                  data-crew-record-id={record.id}
                  className={`bg-white border rounded-xl p-4 transition-all duration-150 relative hover:border-slate-300 ${
                    crewLogDrilldown?.recordId === record.id
                      ? 'border-indigo-500 bg-indigo-50/40 shadow-md ring-2 ring-indigo-200'
                      : selectedRecordIds.includes(record.id)
                        ? 'border-indigo-300 bg-indigo-50/10 shadow-xs'
                        : 'border-slate-200 shadow-sm'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {canDelete && <input
                      type="checkbox"
                      checked={selectedRecordIds.includes(record.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedRecordIds(prev => [...prev, record.id]);
                        } else {
                          setSelectedRecordIds(prev => prev.filter(id => id !== record.id));
                        }
                      }}
                      className="mt-1 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />}

                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-4 mb-2">
                        <div>
                          <h4 className="font-bold text-slate-800 text-sm leading-tight">{record.teamName}</h4>
                          <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1">
                            <User className="w-3.5 h-3.5 text-slate-300" />
                            <span>Đội trưởng: <strong>{record.leaderName}</strong></span>
                          </div>
                          {normalizedStructureConfig.enabled && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {getRecordStructureGroupIds(record).map((groupId) => (
                                <span key={groupId} className="inline-flex items-center gap-1 rounded-md border border-indigo-100 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700">
                                  <MapPin className="h-3 w-3" />
                                  {getStructureGroupName(groupId, normalizedStructureConfig)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <div className="bg-indigo-50 text-indigo-700 border border-indigo-100 px-2.5 py-1 rounded-lg text-center font-black text-xs min-w-[50px]">
                            {formatDecimal(record.workerCount)} thợ
                          </div>
                          <div className="flex flex-wrap gap-1 justify-end">
                            {(() => {
                              const counts = getCrewShiftCounts(record);
                              const parts = [
                                counts.morning > 0 ? `Sáng ${formatDecimal(counts.morning)}` : '',
                                counts.afternoon > 0 ? `Chiều ${formatDecimal(counts.afternoon)}` : '',
                                counts.evening > 0 ? `Tối ${formatDecimal(counts.evening)}` : '',
                              ].filter(Boolean);
                              return (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                  {parts.length > 0 ? parts.join(' • ') : 'Không có quân số'}
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 pt-2 border-t border-slate-100 text-xs">
                        <div className="flex items-center gap-1.5 text-slate-600">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>Tầng làm việc: <strong className="text-indigo-600">{record.floorName}</strong></span>
                        </div>

                        <div className="flex items-center gap-1.5 text-slate-600">
                          <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>Nhiệm vụ: <span className="font-medium text-slate-700">{getCrewTaskDescription(record)}</span></span>
                        </div>
                      </div>

                      {record.notes && (
                        <div className="mt-2 text-[11px] text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-100">
                          <strong>Ghi chú:</strong> {record.notes}
                        </div>
                      )}

                      {/* Lightweight list mode: count only; thumbnails load on demand. */}
                      <CrewPhotoCount projectId={projectId} recordId={record.id} />

                      <div className="mt-2 flex justify-end">
                        <ShareEntityMenu
                          projectId={projectId}
                          entityType="crewRecord"
                          entityId={record.id}
                          title={`Quân số ${record.teamName || 'Đội thi công'} · ${formatDateDDMMYYYY(record.date)}`}
                          text={buildCrewRecordShareText(record, projectName, projectLocation)}
                          triggerLabel="Chia sẻ báo cáo"
                        />
                      </div>

                      {/* Actions buttons */}
                      {(canOperate || canDeleteRecord(record)) && <div className="flex items-center justify-end gap-3 mt-3 pt-2 border-t border-slate-100">
                        {canOperate && <button
                          onClick={async () => {
                            setEditingRecord(record);
                            setShowAddLogModal(true);
                          }}
                          className="flex items-center gap-1 text-xs text-indigo-700 hover:text-indigo-800 transition"
                          title="Sửa bản ghi"
                        >
                          <Edit2 className="w-3.5 h-3.5" /> <span>Sửa</span>
                        </button>}
                        {canDeleteRecord(record) && <button
                          type="button"
                          onClick={() => {
                            setDeletingRecordTarget(record);
                          }}
                          className="flex items-center gap-1 text-xs text-rose-600 hover:text-rose-700 transition"
                          title={canDelete ? 'Xóa bản ghi' : 'Xóa bản ghi do bạn tạo (có thể khôi phục trong Thùng rác)'}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> <span className="text-rose-500 font-semibold">Xóa</span>
                        </button>}
                      </div>}
                    </div>
                  </div>
                </div>
              ))}
              </div>
            )}
          </div>
        </>
      ) : (
        // TEAM INFORMATION DIRECTORY SUB-TAB
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm">
            <div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:justify-between">
                {canManageTeamDirectory && (
                  <AddSourceMenu
                    triggerLabel="Thêm đội"
                    createLabel="Tạo đội mới"
                    fillMobile
                    onCreateNew={() => {
                      setEditingTeam(null);
                      setShowTeamModal(true);
                    }}
                    onOpenSourcePicker={() => setShowTeamTemplatePicker(true)}
                  />
                )}

                <div data-hnl-crew-directory-data className={canManageTeamDirectory ? 'min-w-0 sm:ml-auto' : 'col-span-2 justify-self-end sm:ml-auto'}>
                  <DataManagementMenu
                    fillMobile
                    triggerLabel="Quản lý dữ liệu"
                    onQuickEdit={quickEditEnabled ? (() => { setQuickPaymentTeamId(''); setQuickPaymentPeriod(''); setQuickEditMode('teams'); setShowQuickEdit(true); }) : undefined}
                    onExportEdit={() => handleExportTeamsTemplate(false)}
                    onImportFile={canImportTeams ? handleImportExcelTeams : undefined}
                    onDownloadTemplate={() => handleExportTeamsTemplate(true)}
                    onExportReport={() => handleExportTeamStats()}
                    exportLabel="Xuất danh mục đội để chỉnh sửa"
                    importLabel="Nhập danh mục đội đã chỉnh sửa"
                    templateLabel="Tải mẫu danh mục đội"
                    reportLabel="Báo cáo chi tiết tất cả đội"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-xs font-bold text-slate-400 tracking-wider uppercase flex items-center gap-1.5 px-1">
              <Users className="w-3.5 h-3.5 text-indigo-500" /> Danh sách ({teams.length} đội thi công)
            </h2>

            <QuickSortBar
              itemCount={teams.length}
              options={[
                { key: 'structure', label: normalizedStructureConfig.enabled ? normalizedStructureConfig.label : 'Khu/Khối', kind: 'alpha' },
                { key: 'name', label: 'Tên đội', kind: 'alpha' },
                { key: 'leader', label: 'Đội trưởng', kind: 'alpha' },
                { key: 'count', label: 'Quân số định biên', kind: 'number' },
              ]}
              activeKey={teamListSortBy}
              order={teamListSortOrder}
              onChange={(key, order) => { setTeamListSortBy(key); setTeamListSortOrder(order); }}
              onReset={() => { setTeamListSortBy('structure'); setTeamListSortOrder('asc'); }}
              summary={`${teams.length} đội thi công`}
            />

            {canManageTeamDirectory && teams.length > 0 && (
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs gap-2">
                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={teams.length > 0 && teams.every(item => selectedTeamIds.includes(item.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedTeamIds(prev => Array.from(new Set([...prev, ...teams.map(item => item.id)])));
                      } else {
                        setSelectedTeamIds(prev => prev.filter(id => !teams.some(item => item.id === id)));
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>Chọn tất cả đội ({teams.length})</span>
                </label>

                <div className="flex items-center gap-3 justify-end">
                  {selectedTeamIds.some(id => teams.some(item => item.id === id)) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const idsToDelete = selectedTeamIds.filter(id => teams.some(item => item.id === id));
                        if (await confirmAsync(`Bạn có chắc muốn xóa ${idsToDelete.length} đội thi công đã chọn?`)) {
                          const nextTeams = teams.filter((t) => !idsToDelete.includes(t.id));
                          updateTeamsAndParent(nextTeams);
                          setSelectedTeamIds(prev => prev.filter(id => !idsToDelete.includes(id)));
                        }
                      }}
                      className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa đã chọn ({selectedTeamIds.filter(id => teams.some(item => item.id === id)).length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {teams.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center flex flex-col items-center justify-center shadow-sm">
                <Users className="w-8 h-8 text-slate-300 mb-2" />
                <p className="text-xs text-slate-400 font-medium">Chưa có đội thi công nào được thêm.</p>
                <p className="text-[10px] text-slate-400 mt-1">{canManageTeamDirectory ? 'Bấm Thêm đội để bắt đầu.' : 'Chỉ ADMIN (Quản trị) được quản lý danh mục đội thi công.'}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch">
              {sortedTeams.map((team) => {
                const stat = displayTeamStatsMap[team.id];
                if (!stat) return null;
                const {
                  teamRooms: assignedRooms,
                  totalTeamVol,
                  openDefectsCount,
                  totalMandays: totalManDays,
                  categoryBreakdown
                } = stat;

                const teamFloorNames = (Object.values(stat.floorGroupMap) as FloorGroupDetail[]).map(f=>f.floorName);
                const teamStructureGroupNames = getTeamStructureGroupNames(team);
                const teamWorkCategories = categoryBreakdown;

                return (
                  <div 
                    key={team.id}
                    className="h-full flex flex-col bg-white border border-slate-200 rounded-xl p-4 shadow-sm hover:border-indigo-300 transition-all duration-200 hover:shadow-md"
                  >
                    <div className="flex justify-between items-start gap-4 mb-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canManageTeamDirectory && (
                          <input
                            type="checkbox"
                            checked={selectedTeamIds.includes(team.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedTeamIds(prev => [...prev, team.id]);
                              } else {
                                setSelectedTeamIds(prev => prev.filter(id => id !== team.id));
                              }
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer mt-0.5 shrink-0"
                          />
                        )}
                        <div>
                          <h4 
                            onClick={async () => {
                              setSelectedTeamForDetail(team);
                              setDetailModalTab('rooms');
                            }}
                            className="font-bold text-slate-800 text-sm leading-tight hover:text-indigo-600 cursor-pointer transition flex items-center gap-1.5"
                            title="Bấm để xem chi tiết thống kê căn & defect"
                          >
                            <span>{team.name}</span>
                            <BarChart3 className="w-3.5 h-3.5 text-indigo-500 opacity-80" />
                          </h4>
                          <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1">
                            <User className="w-3.5 h-3.5 text-slate-300" />
                            <span>Đội trưởng: <strong className="text-slate-700">{team.leader}</strong></span>
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-100 text-slate-700 border border-slate-200/80 px-2.5 py-1 rounded-lg text-center font-bold text-[11px] shrink-0">
                        Định biên: {team.defaultCount} thợ
                      </div>
                    </div>

                    {teamStructureGroupNames.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
                          <MapPin className="h-3 w-3 text-indigo-500" />
                          {normalizedStructureConfig.label}:
                        </span>
                        {teamStructureGroupNames.map((groupName) => (
                          <span key={groupName} className="rounded-md border border-indigo-100 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700">
                            {groupName}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Quick Stat Pill Widgets */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 my-2.5 pt-2 border-t border-slate-100 text-xs">
                      <div 
                        onClick={async () => {
                          setSelectedTeamForDetail(team);
                          setDetailModalTab('rooms');
                        }}
                        className="col-span-2 sm:col-span-1 min-w-0 bg-indigo-50/70 border border-indigo-100 p-2 rounded-lg cursor-pointer hover:bg-indigo-100/70 transition text-center"
                        title="Xem các Căn / Phòng & khối lượng đội đang phụ trách"
                      >
                        <div className="text-[10px] text-indigo-500 font-bold uppercase tracking-wider">Căn / Phòng & khối lượng</div>
                        <div className="text-xs font-black text-indigo-700 flex flex-col items-center justify-center gap-0.5 mt-0.5">
                          <span className="flex items-center gap-1">
                            <Home className="w-3.5 h-3.5" />
                            {assignedRooms.length} căn
                          </span>
                          {categoryBreakdown && categoryBreakdown.length > 0 ? (
                            <div className="w-full min-w-0 text-[10px] text-indigo-950 bg-indigo-100/50 px-2 py-1 rounded font-extrabold flex flex-col gap-1 mt-1 text-left">
                              {categoryBreakdown.map(cb => (
                                <div key={teamCategoryKey(cb)} className="break-words">
                                  {cb.categoryName}: {formatDecimal(cb.assignedVol)} {cb.unit}
                                  {progressWeights?.configs.has(cb.workCategoryId||"")&&<span className="block font-medium text-indigo-700">Thi công: {formatDecimal(cb.constructedVol)} / {formatDecimal(cb.assignedVol)} · {confirmedProgressPercent(cb.assignedVol,cb.constructedVol)}%</span>}
                                </div>
                              ))}
                            </div>
                          ) : (
                            stat.volumeByUnit && Object.keys(stat.volumeByUnit).length > 0 ? (
                              <div className="flex flex-wrap gap-1 mt-0.5">
                                {Object.entries(stat.volumeByUnit).map(([unit, val]) => (
                                  <span key={unit} className="text-[10px] text-indigo-900 bg-indigo-100/80 px-1.5 py-0.2 rounded font-extrabold">
                                    {formatDecimal(Number(val))} {unit}
                                  </span>
                                ))}
                              </div>
                            ) : null
                          )}
                        </div>
                      </div>

                      <div 
                        onClick={async () => {
                          setSelectedTeamForDetail(team);
                          setDetailModalTab('defects');
                        }}
                        className={`border p-2 rounded-lg cursor-pointer transition text-center ${
                          openDefectsCount > 0 
                            ? 'bg-rose-50/70 border-rose-200 hover:bg-rose-100/70' 
                            : 'bg-emerald-50/70 border-emerald-100 hover:bg-emerald-100/70'
                        }`}
                        title="Xem các Defect gán cho đội"
                      >
                        <div className={`text-[10px] font-bold uppercase tracking-wider ${openDefectsCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          Defect tồn đọng
                        </div>
                        <div className={`text-sm font-black flex items-center justify-center gap-1 mt-0.5 ${openDefectsCount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{openDefectsCount}</span>
                        </div>
                      </div>

                      <div 
                        onClick={async () => {
                          setSelectedTeamForDetail(team);
                          setDetailModalTab('logs');
                        }}
                        className="bg-slate-50 border border-slate-200 p-2 rounded-lg cursor-pointer hover:bg-slate-100 transition text-center"
                        title="Xem lịch sử ghi nhận quân số"
                      >
                        <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Tổng công đã làm</div>
                        <div className="text-sm font-black text-slate-700 flex items-center justify-center gap-1 mt-0.5">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span>{formatDecimal(totalManDays)}</span>
                        </div>
                      </div>
                    </div>

                    {teamFloorNames.length > 0 && (
                      <div className="text-[11px] bg-slate-50 border border-slate-100 rounded-lg p-2 mt-2 flex items-center justify-between text-slate-600">
                        <span className="font-semibold flex items-center gap-1 text-slate-500 shrink-0">
                          <MapPin className="w-3 h-3 text-indigo-500" />
                          Tầng thi công ({teamFloorNames.length}):
                        </span>
                        <span className="font-bold text-indigo-900 truncate max-w-[200px] text-right">
                          {teamFloorNames.join(', ')}
                        </span>
                      </div>
                    )}

                    {(stat.progressWarnings?.length||weightUnavailable)?<p className="text-xs text-amber-700">{weightUnavailable?"Chưa xác nhận tỷ trọng":stat.progressWarnings!.length+" nhóm cần đối chiếu tỷ trọng"}</p>:null}
                    {stat.integrityWarnings.length > 0 && <div role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-2">Có {stat.integrityWarnings.length} nhóm KL cần đối chiếu. Mở thống kê để kiểm tra.</div>}
                    {teamWorkCategories.length > 0 && (
                      <div className="text-[11px] bg-indigo-50/20 border border-indigo-100/50 rounded-lg p-2 my-2 space-y-1 text-slate-600">
                        <span className="font-semibold flex items-center gap-1 text-indigo-700 shrink-0">
                          <Briefcase className="w-3 h-3 text-indigo-500" />
                          Hạng mục thi công ({teamWorkCategories.length}):
                        </span>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {teamWorkCategories.map(cat => (
                            <span key={teamCategoryKey(cat)} className="bg-white border border-indigo-100/80 text-indigo-700 text-[10px] font-extrabold px-1.5 py-0.5 rounded-md">
                              🏗️ {cat.categoryName}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5 text-xs text-slate-600">
                      {team.phone && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span className="text-xs text-slate-600 flex items-center gap-1.5">
                            <span>SĐT:</span>
                            <span className="font-extrabold text-indigo-800">{team.phone}</span>
                            <ContactMenu
                              target={{ name: team.leader || team.name, phone: team.phone }}
                              context={{
                                type: 'crew',
                                projectId,
                                entityId: team.id,
                                shareText: `HNL QLTC – Liên hệ đội thi công\nĐội: ${team.name}\nĐội trưởng: ${team.leader || 'Chưa cập nhật'}\nSĐT: ${team.phone}`,
                              }}
                              triggerLabel="Liên hệ"
                            />
                          </span>
                        </div>
                      )}

                      {team.notes && (
                        <div className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">Ghi chú: <span className="text-slate-600 italic">{team.notes}</span></span>
                        </div>
                      )}
                    </div>

                    {/* Keep at least 12px below the contact row, even when mt-auto has no spare space. */}
                    <div className="mt-auto pt-3" data-hnl-team-statistics-action="true" data-hnl-team-statistics-team-id={team.id}>
                      <button
                        onClick={async () => {
                          setSelectedTeamForDetail(team);
                          setDetailModalTab('rooms');
                        }}
                        className="inline-flex w-full sm:w-auto sm:max-w-full items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 px-3 rounded-xl transition text-xs shadow-xs active:scale-98"
                      >
                        <BarChart3 className="w-4 h-4 text-indigo-400" />
                        <span>Xem thống kê Căn / Phòng & Defect</span>
                      </button>
                    </div>

                    {/* Team edit / delete actions */}
                    {canManageTeamDirectory && <div className="flex items-center justify-end gap-3 mt-2.5 pt-2 border-t border-slate-100">
                      <button
                        onClick={async () => {
                          setEditingTeam(team);
                          setShowTeamModal(true);
                        }}
                        className="flex items-center gap-1 text-xs text-indigo-700 hover:text-indigo-800 transition"
                        title="Sửa thông tin đội"
                      >
                        <Edit2 className="w-3.5 h-3.5" /> <span>Sửa</span>
                      </button>
                      <button
                        onClick={async () => {
                          setDeletingTeamTarget(team);
                        }}
                        className="flex items-center gap-1 text-xs text-rose-600 hover:text-rose-700 transition"
                        title="Xóa đội"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> <span className="text-rose-500 font-semibold">Xóa</span>
                      </button>
                    </div>}
                  </div>
                );
              })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================= MODALS ========================================= */}

      {/* Ghi nhận quân số Modal */}
      {canOperate && showAddLogModal && (
        <div className={`hnl-ios-safe-modal fixed inset-y-0 right-0 ${crewModalRailInsetClass} z-50 flex items-center justify-center px-2 py-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm`}>
          <div 
            className="hnl-ios-safe-dialog bg-white rounded-xl shadow-xl w-full max-w-sm sm:max-w-2xl lg:max-w-[1180px] xl:max-w-[1240px] max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="shrink-0 flex justify-between items-center bg-slate-900 px-4 py-3 text-white">
              <h3 className="font-bold text-sm">
                {editingRecord ? '✍️ Sửa Ghi Nhận Quân Số' : '👷 Ghi Nhận Quân Số Mới'}
              </h3>
              <button disabled={crewSaveBusy}
                onClick={async () => {
                  if (crewSaveBusyRef.current) return;
                  if (!editingRecord && activeLogEntityId && projectId) {
                    try {
                      await deleteEntityPhotos(projectId, 'crewRecord', activeLogEntityId);
                    } catch (_) {}
                  }
                  setShowAddLogModal(false);
                  setEditingRecord(null);
                  returnToHealthCenterIfPending();
                }}
                className="text-slate-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form data-hnl-pc-v3-form="crew-log" aria-busy={crewSaveBusy} onSubmit={handleLogSubmit} className="flex min-h-0 flex-1 flex-col">
              <div data-hnl-form-content-scroll="crew-log" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 lg:p-5">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {/* Date (Informative) */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Ngày Ghi Nhận</label>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg text-xs font-semibold text-slate-500">
                  <Calendar className="w-4 h-4 text-slate-400" />
                  <span>{formatDateDDMMYYYY(selectedDate)}</span>
                </div>
              </div>

              {normalizedStructureConfig.enabled && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">{normalizedStructureConfig.label}</label>
                  <select
                    value={activeLogStructureGroupId}
                    onChange={(e) => handleLogStructureGroupChange(e.target.value)}
                    className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-semibold"
                  >
                    {normalizedStructureConfig.groups.map((group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </select>
                  <div className="mt-1 text-[10px] text-slate-400">Danh sách Tầng bên dưới chỉ hiện trong {normalizedStructureConfig.label} đã chọn.</div>
                </div>
              )}

              {/* Dynamic Team selection with Auto-fill */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Đội Thi Công</label>
                <div className="space-y-1.5">
                  <select
                    value={teams.some(t=>t.id===teamId) ? teamId : ''}
                    onChange={(e) => {
                      const selectedVal = e.target.value;
                      if (!selectedVal) {
                        setTeamName('');
                        setTeamId('');
                        setLeaderName('');
                      } else {
                        // Select by durable ID, not potentially ambiguous display name.
                        const selectedTeam = teams.find(t=>t.id===selectedVal);
                        if (selectedTeam) {
                          setTeamName(selectedTeam.name);
                          setTeamId(selectedTeam.id || '');
                          setLeaderName(selectedTeam.leader);
                          setWorkerCount(selectedTeam.defaultCount);
                          setMorningCount(selectedTeam.defaultCount);
                          setAfternoonCount(selectedTeam.defaultCount);
                          setEveningCount(0);
                        } else {
                          setTeamId('');
                        }
                      }
                    }}
                    className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-semibold"
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name} ({t.leader})</option>
                    ))}
                    <option value="">-- Tự nhập tên đội khác --</option>
                  </select>

                  {(!teams.some(t=>t.id===teamId) || teamName === '') && (
                    <input 
                      type="text"
                      placeholder="Nhập tên đội thi công tùy chỉnh..."
                      value={teamName}
                      onChange={(e) => {
                        setTeamName(e.target.value);
                        setTeamId('');
                      }}
                      className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 mt-1.5"
                      required
                    />
                  )}
                </div>
              </div>

              {/* Leader Name */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Trưởng Nhóm / Đội Trưởng</label>
                <input 
                  type="text"
                  placeholder="Ví dụ: Đội trưởng Hùng, Anh Cường..."
                  value={leaderName}
                  onChange={(e) => setLeaderName(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-medium"
                  required
                />
              </div>

              {/* Per-shift Worker Count */}
              <div className="md:col-span-2 lg:col-span-4">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Quân số theo ca</label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['Sáng', morningCount, (v: number) => setShiftCount('Sáng', v)],
                    ['Chiều', afternoonCount, (v: number) => setShiftCount('Chiều', v)],
                    ['Tối', eveningCount, (v: number) => setShiftCount('Tối', v)],
                  ] as const).map(([label, value, setter]) => (
                    <div key={label}>
                      <div className="text-[10px] font-extrabold text-slate-500 mb-1">{label}</div>
                      <MathNumberInput
                        minValue={0}
                        placeholder="0"
                        value={value}
                        onValueChange={(val) => setter(Number(val || 0))}
                        className="w-full text-xs bg-white border border-slate-200 px-2 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-bold text-indigo-700"
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 text-[10px] text-slate-400">Quân số ngày dùng giá trị lớn nhất giữa các ca: <strong>{formatDecimal(workerCount)}</strong> người.</div>
              </div>

              {/* Multi-floor & Multi-category Work Configuration */}
              <div className="space-y-3 bg-slate-50 p-3 rounded-xl border border-slate-200 md:col-span-2 lg:col-span-4">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                    Phân phối tầng, hạng mục & hạng mục con
                  </label>
                  <button
                    type="button"
                    onClick={addFloorWork}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded flex items-center gap-1 transition"
                  >
                    <Plus className="w-3 h-3" /> Thêm Tầng Làm Việc
                  </button>
                </div>

                {floorWorks.length === 0 ? (
                  <div className="text-center py-4 text-xs text-slate-400">
                    Chưa có tầng nào được thêm. Bấm "Thêm Tầng Làm Việc" để phân công.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {floorWorks.map((fw, fIdx) => (
                      <div key={fIdx} className="bg-white p-3 rounded-lg border border-slate-200 space-y-2.5 relative shadow-sm">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1">
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Tầng</label>
                            <select
                              value={fw.floorId}
                              onChange={(e) => updateFloorWorkFloor(fIdx, e.target.value)}
                              className="w-full text-xs bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            >
                              {logFloorPlans.filter((fp) => {
                                if (!normalizedStructureConfig.enabled) return true;
                                const anchorWork = floorWorks.find((other, otherIndex) => otherIndex !== fIdx && Boolean(other.floorId));
                                const anchorFloor = anchorWork ? floorById.get(anchorWork.floorId) : undefined;
                                if (!anchorFloor) return true;
                                return resolveFloorStructureGroupId(fp, normalizedStructureConfig) === resolveFloorStructureGroupId(anchorFloor, normalizedStructureConfig);
                              }).map(fp => (
                                <option key={fp.id} value={fp.id}>{fp.floorName}</option>
                              ))}
                            </select>
                          </div>
                          {floorWorks.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeFloorWork(fIdx)}
                              className="text-rose-600 hover:text-rose-700 p-1 rounded transition mt-4"
                              title="Xoá tầng này"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {crewPicker?.floorIndex === fIdx && (() => {
                          const selected = fw.categories[crewPicker.categoryIndex];
                          if (!selected) return null;
                          const options = crewPicker.kind === 'category'
                            ? getWorkVolumeOptionsForFloor(fw.floorId, fw.floorName).map(item => item.title)
                            : getSubItemSuggestions(fw.floorId, fw.floorName, selected.categoryName);
                          const uniqueOptions = Array.from(new Set(options.filter(Boolean)));
                          const searchTokens = displaySearchTokens(crewPickerQuery);
                          const matches = uniqueOptions.filter(name => matchesDisplaySearch(searchTokens, name));
                          const selectName = (name: string) => {
                            const normalizedName = name.trim();
                            if (!normalizedName) return;
                            if (crewPicker.kind === 'category') {
                              const duplicate = fw.categories.some((category, index) =>
                                index !== crewPicker.categoryIndex && normalizeLinkText(category.categoryName) === normalizeLinkText(normalizedName));
                              if (duplicate) {
                                alert('Hạng mục thi công này đã có trong tầng đang chọn.');
                                return;
                              }
                              updateCategoryName(fIdx, crewPicker.categoryIndex, normalizedName);
                            } else if (!selected.subItems.some(existing => normalizeLinkText(existing) === normalizeLinkText(normalizedName))) {
                              addSubItemToCategory(fIdx, crewPicker.categoryIndex, normalizedName);
                            }
                            setCrewPicker(null);
                          };
                          const confirmCustomName = () => {
                            const name = crewPickerQuery.trim();
                            if (name) selectName(uniqueOptions.find(item => normalizeLinkText(item) === normalizeLinkText(name)) || name);
                          };
                          return (
                            <div className="fixed inset-0 z-[110] flex items-end sm:items-center sm:justify-center bg-black/50" onClick={() => setCrewPicker(null)}>
                              <div role="dialog" aria-modal="true" aria-label={crewPicker.kind === 'category' ? 'Chọn hạng mục thi công' : 'Chọn công đoạn'} onClick={e => e.stopPropagation()} className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[70dvh] min-h-0 overflow-hidden">
                                <div className="flex justify-between items-center gap-3 p-4 border-b border-slate-200">
                                  <h3 className="font-bold text-slate-800 text-sm">{crewPicker.kind === 'category' ? 'Chọn hạng mục thi công' : 'Chọn công đoạn'}</h3>
                                  <button type="button" onClick={() => setCrewPicker(null)} aria-label="Đóng danh sách" className="p-2 rounded hover:bg-slate-100"><X className="w-5 h-5" /></button>
                                </div>
                                <div className="p-3 border-b border-slate-100 space-y-2">
                                  {/* Confirming a category/sub-item must never submit the surrounding crew record form. */}
                                  {crewCustomEntry ? (
                                    <div className="flex gap-2">
                                      <input
                                        autoFocus
                                        value={crewPickerQuery}
                                        onChange={e => setCrewPickerQuery(e.target.value)}
                                        onKeyDown={e => {
                                          if (e.key !== 'Enter') return;
                                          e.preventDefault();
                                          e.stopPropagation();
                                          if (!e.nativeEvent.isComposing) confirmCustomName();
                                        }}
                                        placeholder="Nhập tên mới..."
                                        className="min-w-0 flex-1 border rounded-lg px-3 py-2 text-sm"
                                      />
                                      <button type="button" onClick={confirmCustomName} disabled={!crewPickerQuery.trim()} className="bg-indigo-600 disabled:opacity-50 text-white px-3 rounded-lg text-sm">Xác nhận</button>
                                    </div>
                                  ) : (
                                    <input value={crewPickerQuery} onChange={e => setCrewPickerQuery(e.target.value)} placeholder="Tìm trong danh sách..." className="w-full border rounded-lg px-3 py-2 text-sm" />
                                  )}
                                  <button type="button" onClick={() => { setCrewCustomEntry(!crewCustomEntry); setCrewPickerQuery(''); }} className="text-sm font-medium text-indigo-700">
                                    {crewCustomEntry ? '← Quay lại danh sách' : '+ Nhập tên mới'}
                                  </button>
                                </div>
                                {!crewCustomEntry && <div className="overflow-y-auto overscroll-contain flex-1 min-h-0 p-2">
                                  {matches.length ? matches.map(name => (
                                    <button key={name} type="button" onClick={() => selectName(name)} className="w-full text-left break-words px-3 py-3 border-b border-slate-100 hover:bg-indigo-50 text-sm text-slate-800">{name}</button>
                                  )) : <p className="p-3 text-sm text-slate-500">Không có mục phù hợp. Chọn “Nhập tên mới” để thêm.</p>}
                                </div>}
                              </div>
                            </div>
                          );
                        })()}
                        {/* Categories on this floor */}
                        <div className="space-y-2 pt-1 border-t border-slate-100">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-600">Hạng mục thi công trên tầng này:</span>
                            <button
                              type="button"
                              onClick={() => addCategoryToFloor(fIdx)}
                              className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-0.5"
                            >
                              <Plus className="w-3 h-3" /> Thêm hạng mục
                            </button>
                          </div>

                          {fw.categories.map((cat, cIdx) => (
                            <div key={cIdx} className="bg-slate-50 p-2 rounded border border-slate-200 space-y-2">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button" aria-haspopup="dialog" aria-expanded={crewPicker?.floorIndex === fIdx && crewPicker?.categoryIndex === cIdx && crewPicker?.kind === 'category'}
                                  onClick={() => openCrewPicker(fIdx, cIdx, 'category')}
                                  className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left text-xs bg-white border border-slate-200 px-3 py-2.5 rounded font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                  <span className="min-w-0 break-words">{cat.categoryName || 'Chọn hạng mục thi công...'}</span>
                                  <ChevronDown data-open={crewPicker?.floorIndex === fIdx && crewPicker?.categoryIndex === cIdx && crewPicker?.kind === 'category'} className="hnl-disclosure-chevron w-4 h-4" aria-hidden="true" />
                                </button>
                                {fw.categories.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => removeCategoryFromFloor(fIdx, cIdx)}
                                    className="text-slate-400 hover:text-rose-600 p-1"
                                    title="Xoá hạng mục"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              {/* Sub-items / Hạng mục phụ */}
                              <div className="pl-2 space-y-1">
                                <div className="text-[10px] text-slate-500 font-semibold">Hạng mục phụ / Công đoạn:</div>
                                <div className="flex flex-wrap gap-1 items-center">
                                  {cat.subItems.map((sub, sIdx) => (
                                    <span key={sIdx} className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 text-[10px] px-2 py-0.5 rounded-full font-medium">
                                      {sub}
                                      <button
                                        type="button"
                                        onClick={() => removeSubItemFromCategory(fIdx, cIdx, sIdx)}
                                        className="hover:text-rose-600"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </span>
                                  ))}
                                  <button
                                    type="button" aria-haspopup="dialog" aria-expanded={crewPicker?.floorIndex === fIdx && crewPicker?.categoryIndex === cIdx && crewPicker?.kind === 'subitem'}
                                    onClick={() => openCrewPicker(fIdx, cIdx, 'subitem')}
                                    className="flex items-center justify-between gap-2 text-left text-xs bg-white border border-slate-200 px-3 py-2.5 rounded min-h-10 w-full"
                                  >
                                    <span>Chọn hoặc thêm công đoạn...</span>
                                    <ChevronDown data-open={crewPicker?.floorIndex === fIdx && crewPicker?.categoryIndex === cIdx && crewPicker?.kind === 'subitem'} className="hnl-disclosure-chevron w-4 h-4" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Ghi chú */}
              <div className="md:col-span-2 lg:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Ghi chú thêm (tùy chọn)</label>
                <textarea 
                  placeholder="Ví dụ: Đã nhận đủ vật tư, tăng ca hoàn thành trần phòng A102..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 h-16 resize-none"
                />
              </div>

              {/* Hình ảnh đính kèm */}
              <div className="pt-1 md:col-span-2 lg:col-span-4">
                <PhotoAttachmentPicker
                  key={activeLogEntityId}
                  projectId={projectId}
                  entityType="crewRecord"
                  entityId={activeLogEntityId}
                  category="crew_progress"
                  label="HÌNH ẢNH HIỆN TRƯỜNG"
                />
              </div>

              {/* One-step close / multi-entry actions; the header X remains available for cancelling. */}
              {crewSaveMessage && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 md:col-span-2 lg:col-span-4">{crewSaveMessage}</p>}
                </div>
              </div>
              <div data-hnl-pc-v35-actions="crew-save" className="flex shrink-0 gap-2.5 border-t border-slate-100 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-5">
                {!editingRecord && (
                  <button disabled={crewSaveBusy} type="submit" name="submitMode" value="continue"
                    className="flex-1 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100">
                    Lưu &amp; thêm tiếp
                  </button>
                )}
                <button disabled={crewSaveBusy} type="submit" name="submitMode" value="close"
                  className="flex-1 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-500">
                  {crewSaveBusy ? 'Đang lưu…' : editingRecord ? 'Lưu thay đổi' : 'Lưu & đóng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Thêm / Sửa thông tin Đội thi công Modal */}
      {canManageTeamDirectory && showTeamModal && (
        <div className={`hnl-ios-safe-modal fixed inset-y-0 right-0 ${crewModalRailInsetClass} z-50 flex items-center justify-center px-2 py-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm`}>
          <div 
            className="hnl-ios-safe-dialog bg-white rounded-xl shadow-xl w-full max-w-sm sm:max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="shrink-0 flex justify-between items-center bg-slate-900 px-4 py-3 text-white">
              <h3 className="font-bold text-sm">
                {editingTeam ? 'Sửa thông tin đội' : 'Thêm đội'}
              </h3>
              <button 
                onClick={async () => {
                  setShowTeamModal(false);
                  setEditingTeam(null);
                }}
                className="text-slate-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form data-hnl-pc-v3-form="crew-team" onSubmit={handleTeamSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Team Name */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Tên Đội Thi Công</label>
                <input 
                  type="text"
                  placeholder="Ví dụ: Đội Thạch Cao Hà Nội..."
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  required
                />
              </div>

              {/* Leader Name */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Trưởng Nhóm / Đội Trưởng</label>
                <input 
                  type="text"
                  placeholder="Ví dụ: Đội trưởng Hùng, Anh Tiến..."
                  value={tLeader}
                  onChange={(e) => setTLeader(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  required
                />
              </div>

              {/* Default worker count */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Quân số định biên</label>
                <MathNumberInput
                  minValue={0.01}
                  value={tCount}
                  onValueChange={(val) => setTCount(Number(val || 0))}
                  placeholder="Ví dụ: 10+2"
                  className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-bold"
                  required
                />
              </div>

              {/* Phone number */}
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider truncate">Số Điện Thoại Liên Hệ</label>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handlePickContact}
                      className="text-[10px] text-indigo-700 font-bold bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-md flex items-center gap-0.5 active:scale-95 transition-all cursor-pointer shadow-2xs"
                      title="Chèn từ danh bạ điện thoại thiết bị"
                    >
                      <span>📱 Danh bạ</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePasteClipboard}
                      className="text-[10px] text-emerald-700 font-bold bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 px-2 py-0.5 rounded-md flex items-center gap-0.5 active:scale-95 transition-all cursor-pointer shadow-2xs"
                      title="Dán nhanh số điện thoại từ bộ nhớ tạm Clipboard"
                    >
                      <span>📋 Dán</span>
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <input 
                    type="tel"
                    autoComplete="tel"
                    placeholder="Ví dụ: 0912345678"
                    value={tPhone}
                    onChange={(e) => setTPhone(e.target.value)}
                    className="w-full text-xs bg-white border border-slate-200 pl-3 pr-9 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-bold text-indigo-900"
                  />
                  {tPhone && (
                    <div className="absolute right-2 top-1/2 -translate-y-1/2">
                      <ContactMenu
                        target={{ name: tLeader || tName || 'Đội thi công', phone: tPhone }}
                        context={{ type: 'crew', projectId, shareText: `HNL QLTC – Liên hệ đội thi công\nĐội: ${tName || 'Chưa đặt tên'}\nĐội trưởng: ${tLeader || 'Chưa cập nhật'}\nSĐT: ${tPhone}` }}
                        triggerLabel=""
                        triggerClassName="inline-flex items-center justify-center rounded-md bg-emerald-50 p-1 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700 active:scale-95 transition-all"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Notes */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Mô tả / Ghi chú</label>
                <textarea 
                  placeholder="Ví dụ: Đội chuyên thạch cao trần giật cấp, khoán khối lượng..."
                  value={tNotes}
                  onChange={(e) => setTNotes(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 h-16 resize-none"
                />
              </div>

              {/* Buttons */}
              <div className={`grid gap-2.5 pt-2 sm:col-span-2 sm:flex sm:flex-wrap sm:justify-end ${editingTeam ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {!editingTeam && (
                  <button
                    type="submit"
                    name="submitMode"
                    value="continue"
                    className="min-w-0 sm:min-w-[130px] sm:w-auto border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold py-2.5 px-4 rounded-lg text-xs transition active:scale-95"
                  >
                    Lưu & thêm tiếp
                  </button>
                )}
                <button
                  type="submit"
                  name="submitMode"
                  value="close"
                  className="min-w-0 sm:min-w-[130px] sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2.5 px-4 rounded-lg text-xs transition"
                >
                  {editingTeam ? 'Lưu thay đổi' : 'Lưu & đóng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE DAILY LOG RECORD MODAL */}
      {deletingRecordTarget && canDeleteRecord(deletingRecordTarget) && (
        <div className={`fixed inset-y-0 right-0 ${crewModalRailInsetClass} z-50 flex items-center justify-center px-2 py-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm`}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-3 border border-rose-100">
                <AlertTriangle className="w-6 h-6 text-rose-500" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm mb-1">Xác nhận xóa nhật ký</h3>
              <p className="text-xs text-slate-500 leading-relaxed mb-4">
                Bạn có chắc chắn muốn xóa bản ghi quân số của <strong className="text-slate-800">{deletingRecordTarget.teamName}</strong> tại <strong className="text-indigo-600">{deletingRecordTarget.floorName}</strong> không? Nếu Thùng rác đang bật, bản ghi có thể được ADMIN khôi phục trong thời hạn lưu.
              </p>
              <div className="flex gap-2.5">
                <button
                  onClick={() => setDeletingRecordTarget(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 px-4 rounded-lg text-xs transition"
                >
                  Quay lại
                </button>
                <button
                  onClick={executeDeleteRecord}
                  className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 px-4 rounded-lg text-xs transition"
                >
                  Xác nhận xóa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE TEAM FROM DIRECTORY MODAL */}
      {canManageTeamDirectory && deletingTeamTarget && (
        <div className={`fixed inset-y-0 right-0 ${crewModalRailInsetClass} z-50 flex items-center justify-center px-2 py-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm`}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-3 border border-rose-100">
                <AlertTriangle className="w-6 h-6 text-rose-500" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm mb-1">Xóa Danh Mục Đội</h3>
              <p className="text-xs text-slate-500 leading-relaxed mb-4">
                Bạn có chắc muốn xóa <strong className="text-slate-800">{deletingTeamTarget.name}</strong> khỏi danh bạ không? Ghi nhận quân số hằng ngày trong lịch sử vẫn được giữ nguyên.
              </p>
              <div className="flex gap-2.5">
                <button
                  onClick={() => setDeletingTeamTarget(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 px-4 rounded-lg text-xs transition"
                >
                  Quay lại
                </button>
                <button
                  onClick={executeDeleteTeam}
                  className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 px-4 rounded-lg text-xs transition"
                >
                  Xác nhận xóa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM OVERWRITE COPY MODAL */}
      {canOperate && showCopyConfirm && (
        <div className={`fixed inset-y-0 right-0 ${crewModalRailInsetClass} z-50 flex items-center justify-center px-2 py-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm`}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-12 h-12 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-3 border border-amber-100">
                <Copy className="w-5 h-5 text-amber-500" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm mb-1">Trùng bản ghi nhật ký</h3>
              <p className="text-xs text-slate-500 leading-relaxed mb-4">
                Toàn bộ ngày <strong className="text-slate-800">{formatDateDDMMYYYY(selectedDate)}</strong> hiện có <strong>{crewRecords.filter((record) => record.date === selectedDate).length} bản ghi</strong> (bao gồm các Khu/Khối không hiển thị trong bộ lọc). Xác nhận thay thế toàn bộ bằng <strong>{crewRecords.filter((record) => record.date === copySourceDate).length} bản ghi</strong> từ ngày {formatDateDDMMYYYY(copySourceDate)}? Ảnh gắn với bản ghi cũ không được tự động xóa khỏi Cloud.
              </p>
              <div className="flex gap-2.5">
                <button
                  onClick={() => setShowCopyConfirm(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 px-4 rounded-lg text-xs transition"
                >
                  Hủy bỏ
                </button>
                <button
                  onClick={confirmCopy}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 px-4 rounded-lg text-xs transition"
                >
                  Sao chép đè
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TEAM DETAIL & STATISTICS MODAL */}
      {selectedTeamForDetail && (() => {
        const team = selectedTeamForDetail;
        const stat = displayTeamStatsMap[team.id];
        if (!stat) return null;
        const materialVouchers = (line: (typeof selectedTeamMaterialReconciliation)[number]) =>
          line.issuedQty > 0 && roleResolved && onOpenWarehouseVoucher
            ? [...new Set(line.voucherIds ?? [])].flatMap(id => {
              const voucher = structureScopedInventory.find(item => item.id === id && item.type === 'out'
                && item.deletedAt == null && item.sourceTeamId === team.id);
              return voucher ? [voucher] : [];
            }).sort((a, b) => compareDateValues(b.date, a.date) || a.id.localeCompare(b.id)) : [];
        if (activeTeamHistory) {
          const material = activeTeamHistory.kind === 'material'
            ? selectedTeamMaterialReconciliation.find(line => line.materialKey === activeTeamHistory.rowKey) : undefined;
          const equipment = activeTeamHistory.kind === 'equipment'
            ? selectedTeamEquipmentIssues.find(line => line.equipmentKey === activeTeamHistory.rowKey) : undefined;
          const name = material?.materialName ?? equipment?.equipmentName ?? 'Vật tư / thiết bị';
          const unit = material?.unit ?? equipment?.unit ?? '';
          const vouchers = material ? materialVouchers(material) : equipment?.vouchers ?? [];
          return <SettingsFeatureSheet open={isActive} mounted={isActive} manageBrowserHistory={false} onClose={closeTeamHistory} onHeaderBack={closeTeamHistory}
            headerBackLabel={activeTeamHistory.kind === 'material' ? 'Vật tư đối chiếu' : 'Thiết bị đã cấp'}
            sheetKey="team-issued-vouchers" icon={PackageSearch} title="Chi tiết xuất kho"
            description={name + ' · ' + team.name + (unit ? ' · ' + unit : '')}>
            <TeamIssuedVoucherHistory kind={activeTeamHistory.kind} unit={unit} vouchers={vouchers}
              issuedQty={material?.issuedQty ?? equipment?.issuedQty ?? 0}
              expandedDate={activeTeamHistory.expandedDate}
              onChangeExpandedDate={date=>setTeamHistory(current=>current ? {...current,expandedDate:date} : current)}
              disabled={!roleResolved || !onOpenWarehouseVoucher} onOpen={openTeamWarehouseVoucher} />
          </SettingsFeatureSheet>;
        }

        const {
          teamRooms,
          totalTeamVol: totalTeamVolume,
          completedFrameVol,
          completedBoardVol,
          inspectedVol,
          floorGroupMap,
          totalMandays: totalWorkdays,
          categoryBreakdown
        } = stat;
        
        const teamDefects = stat.teamDefects;
        const teamLogs = stat.teamLogs;
        
        const openDefectsList = teamDefects.filter(d => d.status === 'Mới phát hiện' || d.status === 'Đang sửa');
        const resolvedDefectsList = teamDefects.filter(d => d.status === 'Đã khắc phục' || d.status === 'Đã nghiệm thu');
        const completedRoomsCount = stat.completedRoomsCount;

        const floorStatList: FloorGroupDetail[] = (Object.values(floorGroupMap) as FloorGroupDetail[])
          .map(floorGroup => ({
            ...floorGroup,
            rooms: [...floorGroup.rooms].sort((a, b) =>
              naturalCompare(a.roomName, b.roomName)
            )
          }))
          .sort((a, b) => {
            const comparison = compareFloorValues(
              { floorId: a.rooms[0]?.floorId, floorName: a.floorName },
              { floorId: b.rooms[0]?.floorId, floorName: b.floorName }
            );
            return applySortOrder(comparison, teamFloorSortOrder);
          });

        const teamWorkCategories = categoryBreakdown;

        // Filter defects by tab state
        const unsortedDisplayedDefects = teamDefects.filter(d => {
          if (defectFilter === 'open') return d.status === 'Mới phát hiện' || d.status === 'Đang sửa';
          if (defectFilter === 'resolved') return d.status === 'Đã khắc phục' || d.status === 'Đã nghiệm thu';
          return true;
        });

        const displayedDefects = [...unsortedDisplayedDefects].sort((a, b) => {
          let comparison = 0;
          if (teamDefectSortBy === 'room') {
            comparison = naturalCompare(getDefectRoomSortLabel(a, roomProgressList), getDefectRoomSortLabel(b, roomProgressList));
          } else if (teamDefectSortBy === 'status') {
            comparison = naturalCompare(a.status || '', b.status || '');
          } else if (teamDefectSortBy === 'due') {
            comparison = compareDateValues(a.dueDate, b.dueDate);
          } else {
            comparison = compareFloorValues(
              { floorId: a.floorId, floorName: a.floorName },
              { floorId: b.floorId, floorName: b.floorName }
            );
          }
          if (comparison !== 0) return applySortOrder(comparison, teamDefectSortOrder);
          const roomComparison = naturalCompare(getDefectRoomSortLabel(a, roomProgressList), getDefectRoomSortLabel(b, roomProgressList));
          if (roomComparison !== 0) return roomComparison;
          return naturalCompare(a.id, b.id);
        });

        const displayedMaterials = [...selectedTeamMaterialReconciliation].sort((a, b) => {
          let comparison = 0;
          if (teamMaterialSortBy === 'issued') comparison = a.issuedQty - b.issuedQty;
          else if (teamMaterialSortBy === 'expected') comparison = a.expectedConstructedQty - b.expectedConstructedQty;
          else if (teamMaterialSortBy === 'variance') comparison = a.varianceQty - b.varianceQty;
          else comparison = naturalCompare(a.materialName, b.materialName);
          return applySortOrder(comparison, teamMaterialSortOrder);
        });

        const displayedTeamLogs = [...teamLogs].sort((a, b) => {
          const floorComparison = compareFloorValues(
            getCrewLogPrimaryFloor(a, floorPlans),
            getCrewLogPrimaryFloor(b, floorPlans)
          );

          if (teamLogSortMode === 'floor') {
            const orderedFloorComparison = applySortOrder(floorComparison, teamLogFloorSortOrder);
            if (orderedFloorComparison !== 0) return orderedFloorComparison;

            const newestFirstComparison = applySortOrder(compareDateValues(a.date, b.date), 'desc');
            if (newestFirstComparison !== 0) return newestFirstComparison;
          } else {
            const orderedDateComparison = applySortOrder(compareDateValues(a.date, b.date), teamLogDateSortOrder);
            if (orderedDateComparison !== 0) return orderedDateComparison;

            if (floorComparison !== 0) return floorComparison;
          }

          return naturalCompare(a.id, b.id);
        });
        const latestTeamLog = [...teamLogs].sort((a, b) => compareDateValues(b.date, a.date))[0];
        const latestTeamShifts = latestTeamLog ? getCrewShiftCounts(latestTeamLog) : { morning: 0, afternoon: 0, evening: 0 };
        const latestTeamHeadcount = latestTeamLog
          ? Math.max(Number(latestTeamLog.workerCount) || 0, latestTeamShifts.morning, latestTeamShifts.afternoon, latestTeamShifts.evening)
          : 0;
        const issuedEquipmentVoucherCount = selectedTeamEquipmentIssues.reduce((sum, line) => sum + line.voucherCount, 0);
        const issuedMaterialCount = selectedTeamMaterialReconciliation.filter((line) => line.issuedQty > 0).length;
        const materialVarianceCount = selectedTeamMaterialReconciliation.filter((line) => Math.abs(line.varianceQty) > 0.01).length;


        // Collect unique floors where this team worked from daily logs
        const loggedFloors = Array.from(new Set(teamLogs.map(l => l.floorName).filter(Boolean)));

        return (
          <div
            className={`fixed inset-y-0 right-0 ${crewModalRailInsetClass} z-50 hnl-ios-safe-modal flex items-center justify-center px-2 py-2 sm:p-4 bg-slate-900/70 backdrop-blur-md`}
            style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))', paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
              ...(paymentKeyboardFrame?{top:paymentKeyboardFrame.top,height:paymentKeyboardFrame.height,bottom:'auto'}:{}) }}
          >
            <div ref={teamStatisticsDialogRef}
              style={paymentKeyboardFrame?{maxHeight:Math.max(80,paymentKeyboardFrame.height-24)}:undefined}
              data-hnl-payment-keyboard-frame={paymentKeyboardFrame?'true':undefined}
              data-hnl-team-statistics-dialog className="hnl-ios-safe-dialog bg-slate-50 rounded-2xl shadow-2xl w-full sm:max-w-3xl lg:max-w-[1180px] xl:max-w-[1280px] overflow-hidden flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] border border-slate-200 animate-in fade-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div style={paymentKeyboardFrame?{display:'none'}:undefined} className="bg-slate-900 p-3 sm:p-4 text-white flex justify-between items-start gap-3 border-b border-slate-800">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 pr-1">
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 uppercase tracking-wider">
                      Thống kê Căn / Phòng & Defect
                    </span>
                    <span className="text-xs text-slate-400">Định biên: {team.defaultCount} thợ</span>
                  </div>
                  <h2 className="text-lg font-black text-white mt-1 leading-tight">{team.name}</h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 mt-1.5">
                    <span className="flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-indigo-400" />
                      Đội trưởng: <strong className="text-white">{team.leader}</strong>
                    </span>
                    {team.phone && (
                      <span className="flex items-center gap-1.5">
                        <span className="text-slate-300">SĐT:</span>
                        <span className="font-extrabold text-emerald-300">{team.phone}</span>
                        <ContactMenu
                          target={{ name: team.leader || team.name, phone: team.phone }}
                          context={{
                            type: 'crew',
                            projectId,
                            entityId: team.id,
                            shareText: `HNL QLTC – Liên hệ đội thi công\nĐội: ${team.name}\nĐội trưởng: ${team.leader || 'Chưa cập nhật'}\nSĐT: ${team.phone}`,
                          }}
                          triggerLabel="Liên hệ"
                          triggerClassName="inline-flex items-center gap-1 rounded-md border border-emerald-700/80 bg-emerald-950/80 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300 hover:text-white active:scale-95 transition-all"
                        />
                      </span>
                    )}
                  </div>

                  {teamWorkCategories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-slate-800">
                      {teamWorkCategories.map(cat => (
                        <span key={teamCategoryKey(cat)} className="bg-slate-800 border border-slate-700/80 text-indigo-200 text-[10px] font-extrabold px-2 py-0.5 rounded-md">
                          🏗️ {cat.categoryName}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  data-hnl-team-statistics-close="true"
                  onClick={() => setSelectedTeamForDetail(null)}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300 transition hover:bg-slate-700 hover:text-white focus-visible:ring-2 focus-visible:ring-indigo-300"
                  aria-label="Đóng thống kê đội"
                  title="Đóng thống kê đội"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {/* KPI Summary Strip */}
              <div style={paymentKeyboardFrame?{display:'none'}:undefined} className="grid grid-cols-2 lg:grid-cols-4 gap-2 p-3 bg-white border-b border-slate-200 text-xs">
                <button type="button" onClick={() => setDetailModalTab('rooms')} className="bg-indigo-50/80 border border-indigo-100 p-2 rounded-xl text-center hover:bg-indigo-100/80 transition cursor-pointer" title="Xem các Căn / Phòng đội đang làm">
                  <div className="text-[10px] font-bold text-indigo-500 uppercase tracking-wider">Căn / Phòng & Tầng</div>
                  <div className="text-sm sm:text-base font-black text-indigo-900 mt-0.5 flex items-center justify-center gap-1">
                    <Home className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>{teamRooms.length} Căn / Phòng ({floorStatList.length} tầng)</span>
                  </div>
                  <div className="text-[10px] text-indigo-600 mt-0.5 font-medium">
                    {completedRoomsCount}/{teamRooms.length} Căn / Phòng nghiệm thu
                  </div>
                </button>

                <button type="button" onClick={() => setDetailModalTab('rooms')} className="bg-emerald-50/80 border border-emerald-100 p-2 rounded-xl text-center hover:bg-emerald-100/80 transition cursor-pointer" title="Xem chi tiết khối lượng theo Căn / Phòng và tầng">
                  <div className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Khối lượng thi công</div>
                  <div className="text-sm sm:text-base font-black text-emerald-900 mt-0.5 flex items-center justify-center gap-1 min-w-0">
                    <BarChart3 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="min-w-0 break-words leading-snug">
                      {stat.volumeByUnit && Object.keys(stat.volumeByUnit).length > 0
                        ? Object.entries(stat.volumeByUnit).map(([unit, val]) => `${formatDecimal(Number(val))} ${unit}`).join(' + ')
                        : (totalTeamVolume > 0 ? `${formatDecimal(totalTeamVolume)} m²` : 'Chưa nhập')}
                    </span>
                  </div>
                  <div className="text-[10px] text-emerald-700 mt-0.5 font-semibold break-words leading-snug">
                    {stat.completedVolumeByUnit && Object.keys(stat.completedVolumeByUnit).length > 0
                      ? `NT: ${Object.entries(stat.completedVolumeByUnit).map(([unit, val]) => `${formatDecimal(Number(val))} ${unit}`).join(' + ')}`
                      : (inspectedVol > 0 ? `NT: ${formatDecimal(inspectedVol)} m²` : `Khung: ${formatDecimal(completedFrameVol)} m² | Tấm: ${formatDecimal(completedBoardVol)} m²`)}
                  </div>
                </button>

                <button type="button" onClick={() => setDetailModalTab('defects')} className={`border p-2 rounded-xl text-center cursor-pointer transition ${
                  openDefectsList.length > 0 ? 'bg-rose-50/80 border-rose-200' : 'bg-slate-50 border-slate-200'
                }`}>
                  <div className={`text-[10px] font-bold uppercase tracking-wider ${
                    openDefectsList.length > 0 ? 'text-rose-600' : 'text-slate-500'
                  }`}>
                    Defect tồn đọng
                  </div>
                  <div className={`text-sm sm:text-base font-black mt-0.5 flex items-center justify-center gap-1 ${
                    openDefectsList.length > 0 ? 'text-rose-900' : 'text-slate-800'
                  }`}>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{openDefectsList.length} Defect</span>
                  </div>
                  <div className={`text-[10px] mt-0.5 font-medium ${
                    openDefectsList.length > 0 ? 'text-rose-700' : 'text-slate-500'
                  }`}>
                    {teamDefects.length} tổng Defect
                  </div>
                </button>

                <button type="button" onClick={() => setDetailModalTab('logs')} className="bg-slate-100/80 border border-slate-200 p-2 rounded-xl text-center hover:bg-slate-200/80 transition cursor-pointer" title="Xem lịch sử nhật ký và quân số">
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Tổng công đã làm</div>
                  <div className="text-sm sm:text-base font-black text-slate-800 mt-0.5 flex items-center justify-center gap-1">
                    <Users className="w-3.5 h-3.5 text-slate-600" />
                    <span>{formatDecimal(totalWorkdays)} công</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 font-medium">
                    {teamLogs.length} lượt nhật ký
                  </div>
                </button>
              </div>

              {/* Crew overview: desktop/EXE only. Mobile already has the KPI strip and tabs below, so avoid duplicating content and consuming vertical space. */}
              <div className="hidden 2xl:grid 2xl:grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50/70 p-3">
                <button type="button" onClick={() => setDetailModalTab('logs')} className="rounded-xl border border-indigo-200 bg-white p-3 text-left transition hover:bg-indigo-50/60">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
                      <Users className="h-4 w-4" /> Thống kê quân số
                    </div>
                    <span className="text-[10px] font-bold text-slate-400">{teamLogs.length} lượt nhật ký</span>
                  </div>
                  {latestTeamLog ? (
                    <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
                      <span className="text-slate-500">Gần nhất</span><span className="font-extrabold text-slate-900">{formatDateDDMMYYYY(latestTeamLog.date)} · {latestTeamHeadcount} người</span>
                      <span className="text-slate-500">Theo ca</span><span className="font-semibold text-slate-700">Sáng {latestTeamShifts.morning} · Chiều {latestTeamShifts.afternoon} · Tối {latestTeamShifts.evening}</span>
                      <span className="text-slate-500">Tổng công</span><span className="font-extrabold text-indigo-700">{formatDecimal(totalWorkdays)} công</span>
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] font-semibold text-slate-500">Chưa có bản ghi quân số của đội trong phạm vi đang xem.</div>
                  )}
                </button>

                <button type="button" onClick={() => setDetailModalTab('materials')} className="rounded-xl border border-cyan-200 bg-white p-3 text-left transition hover:bg-cyan-50/60">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-cyan-700">
                      <PackageSearch className="h-4 w-4" /> Vật tư đối chiếu
                    </div>
                    <span className="text-[10px] font-bold text-slate-400">{selectedTeamMaterialReconciliation.length} loại</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[10px]">
                    <div className="rounded-lg bg-cyan-50 p-2"><div className="font-black text-cyan-900">{issuedMaterialCount}</div><div className="mt-0.5 text-cyan-700">Đã xuất</div></div>
                    <div className="rounded-lg bg-slate-50 p-2"><div className="font-black text-slate-900">{selectedTeamMaterialReconciliation.length}</div><div className="mt-0.5 text-slate-600">Theo dõi</div></div>
                    <div className={`rounded-lg p-2 ${materialVarianceCount > 0 ? 'bg-amber-50' : 'bg-emerald-50'}`}><div className={`font-black ${materialVarianceCount > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>{materialVarianceCount}</div><div className={`mt-0.5 ${materialVarianceCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>Có chênh lệch</div></div>
                  </div>
                </button>
                <button type="button" onClick={() => setDetailModalTab('equipment')} className="rounded-xl border border-blue-200 bg-white p-3 text-left transition hover:bg-blue-50/60" data-hnl-crew-equipment-summary="true">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-blue-700"><Wrench className="h-4 w-4" /> Thiết bị đã cấp</span>
                    <span className="text-[10px] font-bold text-slate-500">{selectedTeamEquipmentIssues.length} loại</span>
                  </div>
                  <div className="mt-2 text-[11px] font-semibold text-slate-700">{issuedEquipmentVoucherCount} phiếu xuất theo mã đội · Toàn dự án</div>
                  <div className="mt-1 text-[10px] text-slate-500">Không suy đoán số đang giữ khi chưa có nghiệp vụ thu hồi.</div>
                </button>
              </div>

              {/* Modal Tabs */}
              <div data-hnl-pc-deep-tabs="crew-team-detail" style={paymentKeyboardFrame?{display:'none'}:undefined} role="group" aria-label="Chi tiết đội thi công" className="flex border-b border-slate-200 bg-white px-3 pt-2 gap-1 overflow-x-auto shrink-0">
                <button
                  onClick={() => setDetailModalTab('rooms')}
                  aria-pressed={detailModalTab === 'rooms'}
                  className={`flex items-center gap-1.5 py-2 px-3 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                    detailModalTab === 'rooms'
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>Căn / Phòng đang làm ({teamRooms.length})</span>
                </button>

                <button
                  onClick={() => setDetailModalTab('defects')}
                  aria-pressed={detailModalTab === 'defects'}
                  className={`flex items-center gap-1.5 py-2 px-3 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                    detailModalTab === 'defects'
                      ? 'border-rose-600 text-rose-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Danh sách Defect ({teamDefects.length})</span>
                  {openDefectsList.length > 0 && (
                    <span className="bg-rose-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                      {openDefectsList.length}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setDetailModalTab('materials')}
                  aria-pressed={detailModalTab === 'materials'}
                  className={`flex items-center gap-1.5 py-2 px-3 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                    detailModalTab === 'materials'
                      ? 'border-cyan-600 text-cyan-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <PackageSearch className="w-3.5 h-3.5" />
                  <span>Vật tư đối chiếu ({selectedTeamMaterialReconciliation.length})</span>
                </button>

                <button
                  onClick={() => setDetailModalTab('equipment')}
                  aria-pressed={detailModalTab === 'equipment'}
                  data-hnl-crew-equipment-tab="true"
                  className={`flex items-center gap-1.5 py-2 px-3 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                    detailModalTab === 'equipment'
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Thiết bị đã cấp ({selectedTeamEquipmentIssues.length})</span>
                </button>

                <button
                  onClick={() => setDetailModalTab('logs')}
                  aria-pressed={detailModalTab === 'logs'}
                  className={`flex items-center gap-1.5 py-2 px-3 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                    detailModalTab === 'logs'
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Clipboard className="w-3.5 h-3.5" />
                  <span>Lịch sử nhật ký ({teamLogs.length})</span>
                </button>
                {canReadTeamPayment && (
                  <button type="button" data-hnl-crew-payment-tab="true" onClick={() => setDetailModalTab('payment')}
                    aria-pressed={detailModalTab === 'payment'}
                    className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-bold transition ${detailModalTab === 'payment'
                      ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    Thanh toán
                  </button>
                )}
              </div>

              {/* Modal Body */}
              <div data-hnl-crew-team-modal-body="true" className="min-h-0 min-w-0 p-3 sm:p-4 overflow-y-auto flex-1 space-y-3">
                {stat.integrityWarnings.length > 0 && <div role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-2">{stat.integrityWarnings.map((warning,index)=><div key={index}>{warning}</div>)}</div>}
                {detailModalTab==='rooms'&&(stat.progressWarnings?.length||weightUnavailable)?<div role="status" className="text-xs text-amber-700">{weightUnavailable?'Chưa xác nhận tỷ trọng; đang hiển thị KL gốc':stat.progressWarnings!.join(' · ')}</div>:null}
                {detailModalTab === 'payment' && canReadTeamPayment && loadTeamPaymentRates && !stat.integrityWarnings.length && (
                  teams.filter(item=>isTeamMatch(team.name,item)).length === 1 ? (
                    <React.Suspense fallback={<p role="status" className="text-[13px] text-slate-600">Đang mở bảng Thanh toán…</p>}>
                      <LazyCrewTeamPaymentPreview key={JSON.stringify([projectId,team.id,currentUserUid])}
                        team={team} teams={teams} rooms={structureScopedRooms}
                        main={allTeamStatsMap[team.id]?.teamRoomDetails || []} children={allTeamStatsMap[team.id]?.teamSubItemDetails || []}
                        projectName={projectName || 'Công Trình'} loadRates={loadTeamPaymentRates} refreshKey={teamRateRefreshKey}
                        onEditingChange={setPaymentCellEditing} compactCellEditing={Boolean(paymentKeyboardFrame)}
                        advanceDraft={teamAdvanceDrafts?.get(paymentDraftKey(team.id)) ?? {period:teamRateVietnamDate(),amounts:{}}}
                        draftReady={paymentDraftReady} draftSaving={paymentDraftSaving} draftError={paymentDraftError}
                        onAdvanceDraftChange={(draft,expected)=>{const key=paymentDraftKey(team.id);return key&&onTeamAdvanceDraftChange?onTeamAdvanceDraftChange(key,draft,expected):Promise.resolve(false);}} />
                    </React.Suspense>
                  ) : <p role="alert" className="text-[13px] text-amber-800">Tên đội chưa xác định được duy nhất. Kiểm tra danh mục đội trước khi xem hoặc tải bảng Thanh toán.</p>
                )}

                {/* SUB TAB 1: ROOMS / APARTMENTS */}
                {detailModalTab === 'rooms' && (
                  <div>
                    {teamRooms.length === 0 ? (
                      <div className="bg-white border border-dashed border-slate-300 rounded-xl p-6 text-center">
                        <Home className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <h4 className="text-xs font-bold text-slate-700">Đội chưa được gán trực tiếp cho căn / phòng cụ thể nào</h4>
                        <p className="text-[11px] text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
                          Để gán đội thi công cho từng Căn / Phòng, bạn hãy vào tab <strong className="text-slate-700">"Mặt bằng"</strong>, chọn vùng Căn / Phòng cần giao và chọn đội <strong className="text-indigo-600">{team.name}</strong>.
                        </p>
                        
                        {loggedFloors.length > 0 && (
                          <div className="mt-4 pt-3 border-t border-slate-100 text-left bg-indigo-50/50 p-3 rounded-lg">
                            <span className="text-[11px] font-bold text-indigo-900 block mb-1">
                              📍 Tầng đội đã từng ghi nhận thi công (theo nhật ký):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {loggedFloors.map(floor => (
                                <span key={floor} className="bg-white border border-indigo-200 text-indigo-800 text-[11px] font-medium px-2 py-0.5 rounded-md">
                                  {floor}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 text-xs text-slate-500 font-medium px-1 mb-2">
                          <span>Thống kê chi tiết theo tầng đang thi công</span>
                          <div className="flex items-center gap-2 flex-wrap">
                            <QuickSortBar
                              itemCount={floorStatList.length}
                              options={[{ key: 'floor', label: 'Tầng', kind: 'floor' }]}
                              activeKey="floor"
                              order={teamFloorSortOrder}
                              onChange={(_key, order) => setTeamFloorSortOrder(order)}
                              onToggleOrder={() => setTeamFloorSortOrder((order) => order === 'asc' ? 'desc' : 'asc')}
                              onReset={() => setTeamFloorSortOrder('asc')}
                              summary={`${floorStatList.length} tầng · ${teamRooms.length} Căn / Phòng`}
                            />
                          </div>
                        </div>

                        <div className="space-y-4">
                          {floorStatList.map((f) => {
                            return (
                              <div key={f.floorKey} className="bg-slate-50/70 border border-slate-200/60 rounded-xl p-3.5 space-y-3">
                                {/* Floor Header Group */}
                                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 pb-2.5 border-b border-slate-200/60">
                                  <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs sm:text-sm uppercase tracking-wider">
                                    <MapPin className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                    <span>{f.floorName}</span>
                                  </div>
                                  <div className="flex gap-1.5 text-[10px] font-semibold flex-wrap w-full sm:w-auto sm:justify-end">
                                    <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200/40">
                                      {f.rooms.length} Căn / Phòng
                                    </span>
                                    <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md border border-emerald-100">
                                      {f.categoryDetails && Object.keys(f.categoryDetails).length > 0
                                        ? (() => {
                                            const byUnit: Record<string, number> = {};
                                            Object.values(f.categoryDetails).forEach((d) => {
                                              const unit = d.unit || 'm²';
                                              byUnit[unit] = (byUnit[unit] || 0) + Number(d.totalVol || 0);
                                            });
                                            return Object.entries(byUnit).map(([unit, value]) => `${formatDecimal(value)} ${unit}`).join(' + ');
                                          })()
                                        : `${formatDecimal(f.totalVol)} m²`}
                                    </span>
                                  </div>
                                </div>

                                {/* Rooms list inside this floor */}
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                                  {f.rooms.map((room) => {
                                    const canonicalDetails = stat.teamRoomDetails.filter((detail) => detail.roomId === room.id);
                                    const byUnit: Record<string, number> = {};
                                    canonicalDetails.forEach((detail) => {
                                      byUnit[detail.unit || 'm²'] = (byUnit[detail.unit || 'm²'] || 0) + Number(detail.assignedVolume || 0);
                                    });
                                    const roomStats = {
                                      totalVol: canonicalDetails.reduce((sum, detail) => sum + Number(detail.assignedVolume || 0), 0),
                                      doneFrameVol: canonicalDetails.reduce((sum, detail) => sum + Number(detail.frameVolume || 0), 0),
                                      doneBoardVol: canonicalDetails.reduce((sum, detail) => sum + Number(detail.boardVolume || 0), 0),
                                      doneInspectedVol: canonicalDetails.reduce((sum, detail) => sum + Number(detail.inspectedVolume || 0), 0),
                                      volumeLabel: Object.entries(byUnit).map(([unit, value]) => `${formatDecimal(value)} ${unit}`).join(' + '),
                                      categories: canonicalDetails.map((detail) => ({
                                        key: teamCategoryKey({workCategoryId:detail.workCategoryId,categoryName:detail.workCategoryName,unit:detail.unit}),
                                        name: detail.workCategoryName,
                                        unit: detail.unit || 'm²',
                                        vol: detail.assignedVolume,
                                        constructedVol: detail.constructedVolume,
                                        weighted: Boolean(detail.workCategoryId&&progressWeights?.configs.has(detail.workCategoryId)),
                                        frameVol: detail.frameVolume,
                                        boardVol: detail.boardVolume,
                                        inspectedVol: detail.inspectedVolume,
                                        frameStatus: detail.frameStatus,
                                        boardStatus: detail.boardStatus,
                                        inspectionStatus: detail.inspectionStatus,
                                        subItems: (stat.teamSubItemDetails || []).filter((sub) => sub.roomId === room.id && sub.parentUnit === detail.unit &&
                                          (detail.workCategoryId ? sub.workCategoryId === detail.workCategoryId : !sub.workCategoryId && sub.workCategoryName === detail.workCategoryName)),
                                      })),
                                    };

                                    return (
                                      <div 
                                        key={room.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => openRoomOnFloorPlan(room)}
                                        onKeyDown={(event) => {
                                          if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            openRoomOnFloorPlan(room);
                                          }
                                        }}
                                        className="bg-white border border-slate-200/80 rounded-lg p-3 hover:border-indigo-300 hover:shadow-sm transition flex flex-col justify-between shadow-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-200"
                                        title={`Mở ${room.roomName} trên mặt bằng`}
                                      >
                                        <div>
                                          {/* Room Title */}
                                          <div className="flex justify-between items-start gap-2 mb-2.5">
                                            <div>
                                              <h4 className="font-semibold text-slate-900 text-xs sm:text-sm leading-tight flex items-center gap-1.5 flex-wrap">
                                                <Home className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                                <span>{room.roomName}</span>
                                                <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                                  Tổng KL: {roomStats.volumeLabel || '0'}
                                                </span>
                                              </h4>
                                            </div>

                                            {/* Room Acceptance Status */}
                                            <span className={`text-[9.5px] font-bold tracking-wide uppercase px-2 py-0.5 rounded shrink-0 ${
                                              room.inspectionStatus === 'Đạt nghiệm thu'
                                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/50'
                                                : room.inspectionStatus === 'Chưa đạt (Cần sửa)'
                                                ? 'bg-rose-50 text-rose-700 border border-rose-200/50'
                                                : 'bg-slate-50 text-slate-500 border border-slate-200/40'
                                            }`}>
                                              {room.inspectionStatus}
                                            </span>
                                          </div>

                                          {/* Detailed Main Categories list in this apartment */}
                                          <div className="space-y-3 mt-2.5 pt-2.5 border-t border-slate-100">
                                            {roomStats.categories.map((c) => {
                                              return (
                                                <div key={c.key} className="pb-3 last:pb-0 border-b last:border-0 border-slate-100 space-y-1.5">
                                                  {/* Category Title Header */}
                                                  <div data-hnl-team-category-row="true" className="flex flex-wrap justify-between items-start gap-x-2 gap-y-1 min-w-0 text-[11px] font-bold text-slate-800">
                                                    <span className="min-w-0 flex-[1_1_160px] font-semibold text-slate-700 flex items-start gap-1.5">
                                                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span>
                                                      <span className="min-w-0 [overflow-wrap:anywhere]" style={{overflowWrap:"anywhere"}} title={c.name}>{c.name}</span>
                                                    </span>
                                                    <span className="shrink-0 ml-auto whitespace-nowrap bg-slate-50 text-slate-600 text-[10px] px-1.5 py-0.5 rounded font-medium border border-slate-200/40">
                                                      {formatDecimal(c.vol)} {c.unit}
                                                    </span>
                                                  </div>

                                                  <div className="space-y-1.5 text-[10px]">
                                                    {c.weighted&&<div className="text-slate-600">Thi công: <b>{formatDecimal(c.constructedVol)} / {formatDecimal(c.vol)} {c.unit} · {confirmedProgressPercent(c.vol,c.constructedVol)}%</b></div>}
                                                    {/* Sub-items list with clean flat layout */}
                                                    {c.subItems && c.subItems.length > 0 && (
                                                      <div className="mt-1.5 pl-3.5 border-l border-slate-200 space-y-1.5">
                                                        <div className="text-[9.5px] font-medium text-slate-400 flex items-center gap-1">
                                                          <span>Hạng mục con:</span>
                                                        </div>
                                                        <div data-hnl-team-subitem-list="true" className="grid grid-cols-1 min-w-0 gap-1 text-[10px] text-slate-600">
                                                          {c.subItems.map((sub) => {
                                                            const hasStarted = sub.status && sub.status !== 'Chưa làm';
                                                            const isDone = sub.status === 'Đã hoàn thành';
                                                            const isApproved = sub.inspectionStatus === 'Đạt nghiệm thu';

                                                            let statusTextStr = "Chưa làm";
                                                            let statusColorStr = "bg-slate-50 text-slate-400 border border-slate-100";
                                                            if (isDone) {
                                                              statusTextStr = "Đã hoàn thành";
                                                              statusColorStr = "bg-emerald-50 text-emerald-700 border border-emerald-100 font-medium";
                                                            } else if (hasStarted) {
                                                              statusTextStr = "Đang làm";
                                                              statusColorStr = "bg-amber-50 text-amber-700 border border-amber-100 font-medium";
                                                            }

                                                            let inspectionTextStr = "Chưa nghiệm thu";
                                                            let inspectionColorStr = "bg-slate-50 text-slate-400 border border-slate-100";
                                                            if (isApproved) {
                                                              inspectionTextStr = "Đạt NT";
                                                              inspectionColorStr = "bg-emerald-500 text-white font-bold";
                                                            } else if (sub.inspectionStatus === 'Chưa đạt (Cần sửa)') {
                                                              inspectionTextStr = "Chưa đạt (Sửa)";
                                                              inspectionColorStr = "bg-rose-500 text-white font-bold";
                                                            }

                                                            return (
                                                              <div key={sub.subItemId} data-hnl-team-subitem-row="true" className="flex flex-wrap justify-between items-start min-w-0 gap-x-2 gap-y-1 py-0.5 border-b border-dashed border-slate-100/60 last:border-0 hover:bg-slate-50/50 transition">
                                                                <span className="min-w-0 flex-[1_1_130px] [overflow-wrap:anywhere] font-medium" style={{overflowWrap:"anywhere"}} title={sub.name}>• {sub.name}</span>
                                                                <div className="flex flex-wrap justify-end items-center gap-1 ml-auto min-w-0 max-w-full">
                                                                  <span data-hnl-team-subitem-quantity="true" className="font-semibold text-emerald-700 whitespace-nowrap tabular-nums" title={sub.quantity === null ? 'Chưa nhập khối lượng' : undefined}>{sub.quantity === null ? '—' : formatDecimal(sub.quantity)} {sub.unit}</span>
                                                                  <span className={`px-1.5 py-0.2 rounded text-[9px] ${statusColorStr}`}>{statusTextStr}</span>
                                                                  <span className={`px-1.5 py-0.2 rounded text-[9px] ${inspectionColorStr}`}>{inspectionTextStr}</span>
                                                                </div>
                                                              </div>
                                                            );
                                                          })}
                                                        </div>
                                                      </div>
                                                    )}
                                                  </div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        </div>

                                        {/* Dates and Notes */}
                                        {(room.targetFrameDate || room.targetBoardDate || room.notes) && (
                                          <div className="text-[10px] text-slate-500 pt-2.5 mt-2.5 border-t border-dashed border-slate-200/80 space-y-1">
                                            {room.targetBoardDate && (
                                              <div className="flex justify-between">
                                                <span>📅 Hạn bắn tấm:</span>
                                                <strong className="text-slate-700">{formatDateDDMMYYYY(room.targetBoardDate)}</strong>
                                              </div>
                                            )}
                                            {room.notes && (
                                              <div className="bg-amber-50/50 text-amber-900/90 p-1.5 rounded border border-amber-100/50 text-[9.5px] italic leading-tight">
                                                💡 {room.notes}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* SUB TAB 2: MATERIAL RECONCILIATION */}
                {detailModalTab === 'materials' && (
                  <div className="space-y-3">
                    {selectedTeamMaterialReconciliation.some((line) => line.integrityWarning) && (
                      <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-800">
                        <AlertTriangle className="mr-1 inline h-4 w-4" /> Chưa xác định được định mức hoặc phân bổ vật tư theo đội. Các số chưa xác định được tạm ẩn; phiếu xuất vẫn giữ nguyên.
                      </div>
                    )}
                    <QuickSortBar
                      itemCount={selectedTeamMaterialReconciliation.length}
                      options={[
                        { key: 'name', label: 'Tên vật tư', kind: 'alpha' },
                        { key: 'issued', label: 'Đã xuất', kind: 'number' },
                        { key: 'expected', label: 'Theo định mức', kind: 'number' },
                        { key: 'variance', label: 'Chênh lệch', kind: 'number' },
                      ]}
                      activeKey={teamMaterialSortBy}
                      order={teamMaterialSortOrder}
                      onChange={(key, order) => { setTeamMaterialSortBy(key as typeof teamMaterialSortBy); setTeamMaterialSortOrder(order); }}
                      onReset={() => { setTeamMaterialSortBy('name'); setTeamMaterialSortOrder('asc'); }}
                      summary={`${selectedTeamMaterialReconciliation.length} loại vật tư`}
                    />
                    {selectedTeamMaterialReconciliation.length === 0 ? (
                      <div className="bg-white border border-dashed border-slate-300 rounded-xl p-6 text-center">
                        <PackageSearch className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                        <h4 className="text-xs font-bold text-slate-700">Chưa có dữ liệu vật tư để đối chiếu</h4>
                        <p className="text-[11px] text-slate-500 mt-1">Cần có định mức vật tư hoặc phiếu xuất kho đã gán đúng Đội thi công.</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full min-w-[820px] text-[11px]" data-hnl-team-material-table="true">
                          <thead className="bg-slate-100 text-slate-700">
                            <tr>
                              <TableRowNumberHeader tone="soft" />
                              <th className="p-2 text-left">Vật tư</th>
                              <th scope="col" className="p-2 text-center whitespace-nowrap">ĐVT</th>
                              <th className="p-2 text-right">Nhu cầu theo KL giao</th>
                              <th className="p-2 text-right">Nhu cầu theo KL thực hiện</th>
                              <th className="p-2 text-right">Đã xuất cho đội</th>
                              <th className="p-2 text-right">Chênh lệch Xuất - Nhu cầu</th>
                              <th className="p-2 text-right">Tỷ lệ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {displayedMaterials.map((line, index) => {
                              const over = line.varianceQty > 0.01;
                              const under = line.varianceQty < -0.01;
                              const issuedLabel = `${formatDecimal(line.issuedQty)}`;
                              const matchedVouchers = materialVouchers(line);
                              return (
                                <tr key={line.materialKey} className="hover:bg-slate-50">
                                  <TableRowNumberCell index={index} />
                                  <td className="p-2">
                                    <div className="font-extrabold text-slate-900">{line.materialName}</div>
                                    <div className="text-[10px] text-slate-500">{line.category}</div>
                                    {line.integrityWarning && <div role="alert" className="mt-1 text-[10px] font-semibold text-rose-700">⚠ {line.integrityWarning}</div>}
                                  </td>
                                  <td className="p-2 text-center text-slate-600">{line.unit || '—'}</td>
                                  <td className="p-2 text-right font-semibold">{line.integrityWarning ? 'Chưa xác định' : formatDecimal(line.expectedAssignedQty)}</td>
                                  <td className="p-2 text-right font-extrabold text-indigo-700">{line.integrityWarning ? 'Chưa xác định' : formatDecimal(line.expectedConstructedQty)}</td>
                                  <td className="p-2 text-right font-extrabold text-cyan-700">
                                    {matchedVouchers.length > 0 ? (
                                    <button type="button" data-hnl-team-material-history-quantity={line.materialKey}
                                      aria-label={`Xem phiếu xuất ${line.materialName} · ${issuedLabel}`}
                                      className="rounded-sm underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline-2 focus-visible:outline-indigo-600 [font-size:inherit] [font-weight:inherit] [line-height:inherit]"
                                      onClick={() => openTeamHistory('material', line.materialKey)}>{issuedLabel}</button>
                                  ) : issuedLabel}
                                  </td>
                                  <td className={`p-2 text-right font-extrabold ${over ? 'text-rose-700' : under ? 'text-amber-700' : 'text-emerald-700'}`}>
                                    {line.integrityWarning ? 'Chưa xác định' : `${line.varianceQty > 0 ? '+' : ''}${formatDecimal(line.varianceQty)}`}
                                  </td>
                                  <td className="p-2 text-right">
                                    {line.issuedVsConstructedPercent !== undefined ? `${line.issuedVsConstructedPercent}%` : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <p className="text-[10px] text-slate-500">
                      Định mức tính theo khối lượng hạng mục chính. KL thực hiện chỉ tính hạng mục chính đã hoàn thành; hạng mục nhiều đội chưa rõ phân bổ sẽ không tự chia định mức.
                    </p>
                  </div>
                )}

                {/* Read-only team equipment report, full-project scope and exact team ID. */}
                {detailModalTab === 'equipment' && (
                  <div className="space-y-3" data-hnl-team-equipment-report="project-wide">
                    <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
                      <div className="font-extrabold">Thiết bị đã cấp cho {team.name} · Toàn dự án</div>
                      <p className="mt-1 text-[11px]">{selectedTeamEquipmentIssues.length} loại thiết bị · {issuedEquipmentVoucherCount} phiếu xuất</p>
                      <p className="mt-1 text-[11px]">Số liệu theo phiếu xuất, chưa trừ thiết bị thu hồi.</p>
                    </div>
                    {selectedTeamEquipmentIssues.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-xs text-slate-600">
                        Chưa có phiếu xuất thiết bị được liên kết chính xác với đội này. Vào Kho → Xuất thiết bị và chọn Đội nhận để thống kê.
                      </div>
                    ) : (
                      <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-white md:max-w-lg" data-hnl-team-equipment-table="true">
                        <table className="w-full table-fixed text-xs text-left">
                          <colgroup><col className="w-9" /><col /><col className="w-16 md:w-20" /><col className="w-24 md:w-28" /></colgroup>
                          <thead className="bg-slate-100 text-slate-700">
                            <tr><TableRowNumberHeader tone="soft" /><th className="p-2">Thiết bị</th><th className="p-2">Đơn vị</th><th className="p-2 text-right">Tổng đã cấp</th></tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedTeamEquipmentIssues.map((line, index) => (
                              <tr key={line.equipmentKey} className="align-top hover:bg-slate-50">
                                <TableRowNumberCell index={index} middle />
                                <td className="p-2 [overflow-wrap:anywhere] font-extrabold text-slate-900">{line.equipmentName}</td>
                                <td className="p-2 [overflow-wrap:anywhere] text-slate-600">{line.unit}</td>
                                <td className="p-2 [overflow-wrap:anywhere] text-right font-extrabold text-blue-700">
                                  {roleResolved && onOpenWarehouseVoucher && line.vouchers.length > 0 ? (
                                    <button type="button" data-hnl-team-equipment-history-quantity={line.equipmentKey}
                                      aria-label={`Xem phiếu xuất ${line.equipmentName} · ${formatDecimal(line.issuedQty)}`}
                                      className="rounded-sm underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline-2 focus-visible:outline-indigo-600 [font-size:inherit] [font-weight:inherit] [line-height:inherit]"
                                      onClick={() => openTeamHistory('equipment', line.equipmentKey)}>{formatDecimal(line.issuedQty)}</button>
                                  ) : formatDecimal(line.issuedQty)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* SUB TAB 3: DEFECTS */}
                {detailModalTab === 'defects' && (
                  <div className="space-y-3">
                    <div data-hnl-team-defect-toolbar className="space-y-3 lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-2 lg:space-y-0">
                    {/* Defect Filter Pills */}
                    <div data-hnl-team-defect-filters role="group" aria-label="Lọc Defect của đội" className="flex items-center gap-1.5 bg-slate-200/60 p-1 rounded-xl text-xs md:inline-flex md:max-w-full md:flex-wrap">
                      <button type="button" aria-pressed={defectFilter === 'all'}
                        onClick={() => setDefectFilter('all')}
                        className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition text-[11px] md:flex-none md:whitespace-nowrap md:px-3 ${
                          defectFilter === 'all'
                            ? 'bg-white text-slate-800 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Tất cả ({teamDefects.length})
                      </button>
                      <button type="button" aria-pressed={defectFilter === 'open'}
                        onClick={() => setDefectFilter('open')}
                        className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition text-[11px] md:flex-none md:whitespace-nowrap md:px-3 ${
                          defectFilter === 'open'
                            ? 'bg-rose-500 text-white shadow-2xs'
                            : 'text-rose-700 hover:bg-rose-100/50'
                        }`}
                      >
                        Cần sửa ({openDefectsList.length})
                      </button>
                      <button type="button" aria-pressed={defectFilter === 'resolved'}
                        onClick={() => setDefectFilter('resolved')}
                        className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition text-[11px] md:flex-none md:whitespace-nowrap md:px-3 ${
                          defectFilter === 'resolved'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-emerald-700 hover:bg-emerald-100/50'
                        }`}
                      >
                        Đã xử lý ({resolvedDefectsList.length})
                      </button>
                    </div>

                    <div data-hnl-team-defect-sort className="flex min-w-0 justify-end px-1 empty:hidden lg:px-0">
                      <QuickSortBar
                        itemCount={teamDefects.length}
                        options={[
                          { key: 'floor', label: 'Tầng', kind: 'floor' },
                          { key: 'room', label: 'Căn / Phòng', kind: 'alpha' },
                          { key: 'status', label: 'Trạng thái', kind: 'alpha' },
                          { key: 'due', label: 'Hạn xử lý', kind: 'date' },
                        ]}
                        activeKey={teamDefectSortBy}
                        order={teamDefectSortOrder}
                        onChange={(key, order) => { setTeamDefectSortBy(key as typeof teamDefectSortBy); setTeamDefectSortOrder(order); }}
                        onReset={() => { setTeamDefectSortBy('floor'); setTeamDefectSortOrder('asc'); }}
                      />
                    </div>
                    </div>

                    {displayedDefects.length === 0 ? (
                      <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-6 text-center">
                        <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                        <h4 className="text-sm font-bold text-emerald-900">
                          {defectFilter === 'open' 
                            ? 'Không có Defect nào cần khắc phục!' 
                            : 'Không tìm thấy Defect nào theo bộ lọc'}
                        </h4>
                        <p className="text-xs text-emerald-700 mt-1">
                          Đội <strong className="text-emerald-900">{team.name}</strong> đang duy trì chất lượng thi công tốt.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
                        {displayedDefects.map((defect) => {
                          const defectRoomName = defect.roomId
                            ? roomProgressList.find((room) => room.id === defect.roomId)?.roomName
                            : '';
                          return (
                          <div 
                            key={defect.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => openDefectOnFloorPlan(defect)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                openDefectOnFloorPlan(defect);
                              }
                            }}
                            className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs hover:border-rose-300 hover:shadow-sm transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-200"
                            title="Mở Defect trên mặt bằng"
                          >
                            <div className="flex justify-between items-start gap-2 mb-1.5">
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900 text-xs">{defect.category}</span>
                                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                                    defect.severity === 'Nghiêm trọng'
                                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                                      : defect.severity === 'Trung bình'
                                      ? 'bg-amber-100 text-amber-800 border-amber-300'
                                      : 'bg-sky-100 text-sky-800 border-sky-300'
                                  }`}>
                                    {defect.severity}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500 font-medium mt-0.5 flex items-center gap-1 flex-wrap">
                                  <MapPin className="w-3 h-3 text-indigo-500" />
                                  Tầng: <strong className="text-slate-700">{defect.floorName}</strong>
                                  {defectRoomName && (
                                    <>
                                      <span className="text-slate-300">·</span>
                                      <span>Căn / Phòng: <strong className="text-slate-700">{defectRoomName}</strong></span>
                                    </>
                                  )}
                                </p>
                              </div>

                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                                defect.status === 'Mới phát hiện'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : defect.status === 'Đang sửa'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : defect.status === 'Đã khắc phục'
                                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}>
                                {defect.status}
                              </span>
                            </div>

                            <p className="text-xs text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-100 my-1.5">
                              {defect.description || 'Chưa có mô tả chi tiết'}
                            </p>

                            {defect.imageUrl && (
                              <div className="mt-2">
                                <img 
                                  src={defect.imageUrl} 
                                  alt="Ảnh defect" 
                                  className="w-full max-h-36 object-cover rounded-lg border border-slate-200"
                                />
                              </div>
                            )}

                            <div className="text-[10px] text-slate-400 mt-2 flex justify-between items-center pt-1 border-t border-slate-100">
                              <span>Phụ trách: <strong className="text-slate-600">{defect.assignedTo}</strong></span>
                              <span>Tạo: {formatDateDDMMYYYY(defect.createdAt)}</span>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* SUB TAB 4: DAILY LOGS */}
                {detailModalTab === 'logs' && (
                  <div>
                    {teamLogs.length === 0 ? (
                      <div className="bg-white border border-dashed border-slate-300 rounded-xl p-6 text-center">
                        <Clipboard className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <h4 className="text-xs font-bold text-slate-700">Chưa có nhật ký làm việc nào được ghi nhận cho đội này</h4>
                        <p className="text-[11px] text-slate-500 mt-1">
                          Khi chấm công / ghi nhận quân số hằng ngày, hãy chọn tên đội <strong className="text-indigo-600">{team.name}</strong>.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="px-1 mb-1">
                          <div className="text-xs text-slate-500 font-medium">
                            Lịch sử công nhật đã ghi nhận ({teamLogs.length} lượt / {formatDecimal(totalWorkdays)} công thợ):
                          </div>
                        </div>
                        <div data-hnl-team-history-sort className="flex justify-end px-1 lg:justify-start">
                          <QuickSortBar
                            itemCount={teamLogs.length}
                            options={[
                              { key: 'date', label: 'Ngày', kind: 'date', defaultOrder: 'desc' },
                              { key: 'floor', label: 'Tầng', kind: 'floor' },
                            ]}
                            activeKey={teamLogSortMode}
                            order={teamLogSortMode === 'date' ? teamLogDateSortOrder : teamLogFloorSortOrder}
                            onChange={(key, order) => {
                              setTeamLogSortMode(key);
                              if (key === 'date') setTeamLogDateSortOrder(order);
                              else setTeamLogFloorSortOrder(order);
                            }}
                            onToggleOrder={() => {
                              if (teamLogSortMode === 'date') setTeamLogDateSortOrder((order) => order === 'asc' ? 'desc' : 'asc');
                              else setTeamLogFloorSortOrder((order) => order === 'asc' ? 'desc' : 'asc');
                            }}
                            onReset={() => {
                              setTeamLogSortMode('date');
                              setTeamLogDateSortOrder('desc');
                              setTeamLogFloorSortOrder('asc');
                            }}
                          />
                        </div>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
                        {displayedTeamLogs.map((log) => (
                          <button type="button"
                            key={log.id}
                            data-hnl-team-log-open={log.id}
                            onClick={() => openTeamCrewLog(team, log)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-3 shadow-2xs text-left text-xs space-y-1 hover:border-indigo-400 hover:bg-indigo-50/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
                            title={`Mở nhật ký quân số gốc ngày ${formatDateDDMMYYYY(log.date)} của ${team.name}`}
                          >
                            <div className="flex justify-between items-start">
                              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                                <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                                <span>{formatDateDDMMYYYY(log.date)}</span>
                                <span className="text-[11px] font-normal text-slate-500">({getCrewLogFloorLabel(log, floorPlans)})</span>
                              </div>
                              <span className="bg-indigo-50 text-indigo-700 font-black px-2 py-0.5 rounded-md border border-indigo-100 text-[11px]">
                                {formatDecimal(log.workerCount)} thợ
                              </span>
                            </div>

                            <div className="text-slate-600 font-medium">
                              Nhiệm vụ: <span className="text-slate-800">{getCrewTaskDescription(log)}</span>
                            </div>

                            {log.notes && (
                              <div className="text-[11px] text-slate-500 italic bg-slate-50 p-1.5 rounded border border-slate-100">
                                Ghi chú: {log.notes}
                              </div>
                            )}
                            <div className="pt-1 text-right text-[10px] font-extrabold text-indigo-700">Xem nhật ký →</div>
                          </button>
                        ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Only the two task actions belong below the scrollable body. */}
              <div data-hnl-team-statistics-actions="true" style={paymentKeyboardFrame?{display:'none'}:undefined}
                className={`grid shrink-0 ${onOpenTeamRateSheet ? 'grid-cols-2' : 'grid-cols-1'} gap-2 border-t border-slate-200 bg-white p-3 sm:flex sm:items-center sm:justify-end`}>
                {onOpenTeamRateSheet && (
                  <button type="button" data-hnl-open-project-team-rates="team" onClick={onOpenTeamRateSheet}
                    className="inline-flex min-h-11 min-w-0 w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-2 text-center text-[13px] font-bold leading-tight text-white hover:bg-indigo-700 sm:w-auto sm:px-3">
                    <Banknote className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Đơn giá thi công</span>
                  </button>
                )}
                <button
                  type="button"
                  data-hnl-team-statistics-excel="true"
                  onClick={() => handleExportTeamStats(team.name)}
                  className="inline-flex min-h-11 w-full sm:w-28 items-center justify-center gap-1.5 rounded-xl px-2 text-[13px] font-bold text-white disabled:opacity-40 bg-green-600 hover:bg-green-700"
                  title="Tải báo cáo Excel thống kê chi tiết cho đội thi công này"
                  aria-label="Excel – xuất thống kê đội này"
                >
                  <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Tải Excel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showTeamTemplatePicker && <React.Suspense fallback={null}>
      <LazyCatalogTemplatePickerModal
        open={showTeamTemplatePicker}
        onClose={() => setShowTeamTemplatePicker(false)}
        currentProjectId={projectId}
        currentItems={teams.filter((team) => !team.deletedAt)}
        kind="teams"
        title="Lấy Đội thi công từ công trình/mẫu"
        onImport={async (rows) => {
          if (!canManageTeamDirectory) return;
          const existingNames = new Set(teams.map((team) => normalizeTeamDirectoryName(team.name)));
          const additions: TeamInfo[] = [];
          rows.forEach((row) => {
            const source = row.item as TeamInfo;
            const key = normalizeTeamDirectoryName(source.name);
            if (!key || existingNames.has(key)) return;
            additions.push({
              ...source,
              id: createEntityId('team-template'),
              name: String(source.name || '').trim(),
              leader: String(source.leader || '').trim(),
              defaultCount: Math.max(0, Number(source.defaultCount) || 0),
              phone: source.phone ? String(source.phone).trim() : '',
              notes: source.notes ? String(source.notes).trim() : '',
              createdAt: Date.now(),
              updatedAt: Date.now(),
              revision: 1,
              deletedAt: null,
            });
            existingNames.add(key);
          });
          if (additions.length) updateTeamsAndParent([...teams, ...additions]);
        }}
      />
      </React.Suspense>}

      {isActive && quickEditEnabled && showQuickEdit && <React.Suspense fallback={null}>
      {quickEditMode==='rates'&&canReadTeamPayment&&renderTeamRateQuick&&quickTabs ? renderTeamRateQuick({tabs:quickTabs,activeTab:'rates',onTabChange:switchDirectoryQuickTab,onClose:()=>setShowQuickEdit(false)}) : quickEditMode==='payment'&&canReadTeamPayment ? (
        quickPaymentTeam&&quickStat&&quickPaymentKey&&loadTeamPaymentRates&&!quickStat.integrityWarnings.length ? <LazyCrewTeamPaymentPreview
          key={JSON.stringify([quickPaymentKey,quickPeriod])}
          team={quickPaymentTeam} teams={teams} rooms={structureScopedRooms}
          main={quickStat.teamRoomDetails||[]} children={quickStat.teamSubItemDetails||[]}
          projectName={projectName||'Công Trình'} loadRates={loadTeamPaymentRates} refreshKey={teamRateRefreshKey}
          advanceDraft={{...quickPaymentDraft,amounts:quickPaymentDraft?.amounts??{},period:quickPeriod}}
          draftReady={paymentDraftReady} draftSaving={paymentDraftSaving} draftError={paymentDraftError}
          onAdvanceDraftChange={(draft,expected)=>isActive&&canReadTeamPayment&&quickPaymentKey&&draft.period===quickPeriod&&onTeamAdvanceDraftChange?onTeamAdvanceDraftChange(quickPaymentKey,draft,expected):Promise.resolve(false)}
          quickEdit={{tabs:quickTabs,activeTab:'payment',onTabChange:switchDirectoryQuickTab,renderScopeControls:renderPaymentScope,onClose:()=>setShowQuickEdit(false)}}/>
        : <LazyQuickEditGridModal open title="Bảng chỉnh nhanh" tabs={quickTabs} activeTab="payment" onTabChange={switchDirectoryQuickTab}
          renderScopeControls={renderPaymentScope} emptyText={quickStat?.integrityWarnings.length ? quickStat.integrityWarnings.join(" · ") : "Chọn đội để xem bảng Thanh toán."}
          rows={[]} columns={[{key:'label',label:'Hạng mục',type:'text',editable:false}]} canEdit={false} canAddRows={false} canDeleteRows={false}
          onClose={()=>setShowQuickEdit(false)} onSave={()=>false}/>
      ) : <LazyQuickEditGridModal
        tabs={quickEditMode==='teams'?quickTabs:undefined} activeTab={quickEditMode} onTabChange={switchDirectoryQuickTab}
        open={showQuickEdit}
        title={quickEditMode === 'logs' ? 'Bảng chỉnh nhanh · Nhật ký quân số' : 'Bảng chỉnh nhanh · Danh mục đội'}
        subtitle={quickEditMode === 'logs'
          ? 'Một Nhật ký có thể có nhiều dòng Tầng/Hạng mục. Quân số theo ca dùng chung theo record và chỉ ghi khi bấm Lưu.'
          : 'Đổi tên/đội trưởng/quân số định biên/điện thoại trực tiếp; teamId được giữ nguyên.'}
        columns={activeQuickColumns}
        rows={activeQuickRows}
        canEdit={quickEditMode === 'logs' ? canOperate : canManageTeamDirectory}
        canAddRows={quickEditMode === 'logs' ? canOperate : canManageTeamDirectory}
        createEmptyRow={(index) => quickEditMode === 'logs' ? ({
          __rowKey: `new-crew-${Date.now()}-${index}`,
          __new: true,
          __recordId: '',
          __floorId: '',
          date: selectedDate,
          teamName: teams[0]?.name || '',
          morning: 0,
          afternoon: 0,
          evening: 0,
          floorName: floorPlans[0]?.floorName || '',
          categoryName: activeWorkVolumeCatalog[0]?.title || '',
          subItems: '',
        }) : ({
          __rowKey: `new-team-${Date.now()}-${index}`,
          __new: true,
          __teamId: '',
          name: '',
          leader: '',
          defaultCount: 1,
          phone: '',
          notes: '',
        })}
        onClose={() => setShowQuickEdit(false)}
        syncGroupColumns={quickEditMode === 'logs' ? ['date', 'teamName', 'morning', 'afternoon', 'evening'] : []}
        onSave={quickEditMode === 'logs' ? saveQuickCrewRows : saveQuickTeamRows}
      />}
      </React.Suspense>}

      <CrewReportShareModal
        isOpen={showCrewReportShare}
        onClose={() => setShowCrewReportShare(false)}
        projects={[{
          projectId,
          projectName: projectName || 'Dự án',
          projectLocation,
          contractorName,
          records: structureScopedCrewRecords,
          teams,
          floorPlans,
          structureConfig: normalizedStructureConfig,
        }]}
        initialStartDate={getTodayString()}
        initialEndDate={getTodayString()}
        maxDate={getTodayString()}
        title="Bảng theo dõi nhân công"
      />

    </div>
  );
};
