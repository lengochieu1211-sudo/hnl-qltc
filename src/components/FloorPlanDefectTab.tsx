import { getCurrentProjectChildInventory, prepareCurrentProjectChildSources } from '../utils/projectChildCatalogInventory';
import { teamRateKey } from '../utils/projectTeamRates';
import { readProjectChildCatalogList, observeProjectChildDisplay, getProjectChildDisplayUid } from '../lib/projectChildCatalogStore';
import { createProjectChildDisplayResolver } from '../utils/projectChildDisplay';
import { linkStageToCatalog, type ProjectChildCatalogItem } from '../utils/projectChildCatalog';
import { orderRoomCategories, orderRoomChildren } from '../utils/roomCategoryOrder';
import { roomFormulaCategoryKey } from '../utils/roomQuantityAutoUpdate';
import { TableRowNumberHeader, TableRowNumberCell } from './TableRowNumber';
import { DesktopWorkspaceMetrics } from './DesktopWorkspaceMetrics';
import { buildFloorChildQuantitySummaries } from '../utils/floorChildQuantities';
import { FIREBASE_ONLY_RUNTIME } from '../config/runtimeArchitecture';
import { isOperationalFloorRecord, buildOperationalFloorCategoryCatalog, resolveOperationalFloorCategory, resolveOperationalRoomCategoryKey, resolveOperationalFloorSubCategory, sortOperationalFloorRoomOrder } from '../utils/operationalFloorCategories';
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../context/LanguageContext';
import { assertSafeExcelImportFile,readExcelFormulaByHeaders } from '../utils/excelImportUtils';
import {assertLinkedRoomChildExcelIdentity,assertRoomLinkedChildParentsUnchanged,resolveRoomLinkedChildParent,sameRoomChildExcelUnit} from '../utils/roomChildExcelIdentity';
import { ROOM_QUANTITY_SHEET,appendRoomQuantityExcelSheet,readRoomExcelQuantityRows,applyRoomExcelQuantityRows } from '../utils/roomQuantityExcel';
import { 
  MapPin, 
  Upload, 
  Download,
  AlertTriangle, 
  CheckCircle, 
  Camera, 
  Layers, 
  User,
  UserCheck, 
  Image as ImageIcon,
  Images,
  ExternalLink,
  Plus,
  PlusCircle,
  X,
  Filter,
  FileText,
  FileSpreadsheet,
  Sparkles,
  Building2,
  CheckCircle2,
  Clock,
  Lock,
  Unlock,
  Edit2,
  Edit3,
  Copy,
  Settings,
  Check,
  Pencil,
  Eye,
  EyeOff,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RotateCw,
  Move,
  MousePointer,
  Maximize2,
  Minimize2,
  Sliders,
  Trash2,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  Palette,
  ArrowUpDown,
  GripVertical
} from 'lucide-react';
import { FloorPlan, DefectItem, DefectCategory, DefectSeverity, DefectStatus, RoomProgressItem, RoomSubItem, Point2D, ChecklistItem, TeamInfo, MaterialNorm, InventoryItem, WorkVolume, AcceptanceStatus, RoomInspectionResult } from '../types';
import {
  getFloorStructureGroupName,
  getStructureGroupName,
  normalizeStructureGroupConfig,
  resolveFloorStructureGroupId,
  createStructureGroupId,
  buildFloorDuplicateNames,
  type ProjectStructureConfig,
} from '../utils/structureGroupUtils';
import { UndoRedoControls } from './UndoRedoControls';
import { FloorHighlightDirectDraw } from './FloorHighlightDirectDraw';
import { FloorMetricCalibration } from './FloorMetricCalibration';
import { ADVANCED_HIGHLIGHT_ENABLED, measureBasicRoomHighlight, measureBasicRoomQuantitySource } from '../utils/roomHighlightBasicMetric';
import { FloorHighlightCountPoints } from './FloorHighlightCountPoints';
import type { HighlightCountSaveRequest } from '../utils/highlightCountPoints';
import type { DirectHighlightCommitRequest } from '../utils/floorHighlightDirectShapes';
import { planEmptyRoomCategoryDetach, type EmptyRoomCategoryDetachRequest } from '../utils/emptyRoomCategoryDetach';
import { resolveDirectHighlightLaunchCategory } from '../utils/floorHighlightDirectShapes';
import { getRoomColorStyle, ROOM_COLOR_PALETTE } from '../utils/colorPalette';
import { buildFloorHighlightColorLegend, mainHighlightColorKey, childHighlightColorKey } from '../utils/highlightCategoryColors';
import { getRoomMapStageLabels, getRoomMapConstructionIcon, getRoomMapInspectionIcon } from '../utils/roomMapStageLabels';
import { getDefectOverdueInfo, getDefectShortCode, getDefectStatusLabel } from '../utils/defectUtils';
import { addLocalCalendarDaysToDateInput, formatDateDDMMYYYY, parseLegacyTimestamp, toLocalDateInputValue } from '../utils/dateFormatter';
import { useFormatSettings, parseExcelNumber, formatDecimal } from '../utils/numberUtils';
import { createEntityId } from '../utils/idUtils';
import { normalizeUnit, unitKey, isInheritedChildUnit, resolveEffectiveChildUnit } from '../utils/unitUtils';
import { ImageViewerModal } from './ImageViewerModal';
import { ImageEditorModal } from './ImageEditorModal';
import { RoomSidecarDemoBridge } from './RoomSidecarDemoBridge';
import { PhotoAttachmentPicker } from './PhotoAttachmentPicker';
import { PhotoAttachment, deleteEntityPhotos, getEntityPhotos, getPhotoDataUrl, isPhotoSharedCloudReady, savePhotoAttachment } from '../utils/photoStorage';
import { safeSetLocalStorageItem } from '../utils/storage';
import { getAsyncItem, removeAsyncItem } from '../utils/asyncStorage';
import { saveWorkbookFile, saveTextFile } from '../utils/fileExport';
import { describePdfError, loadPdfDocument, renderPdfDocumentPageToImage } from '../utils/pdfToImage';
import { getImageQualityProfile } from '../utils/imageQualitySettings';
import { detectPdfRoomCandidatesFromDocument, DEFAULT_PDF_ROOM_NAME_PATTERN, PdfRoomCandidate } from '../utils/pdfRoomDetection';
import type { DxfFloorPlanRenderResult, DxfRoomCandidate, DxfRoomDetectionResult, DxfQuantityTakeoffResult } from '../utils/dxfRoomDetection';
import { buildCadLayerComparison, supportedCadMetrics, exportCadLayerComparisonCsv, type CadLayerMappings, type CadQuantityMetric } from '../utils/cadLayerMapping';
import { QuickSortBar } from './QuickSortBar';
import { QuickViewBar, QuickViewSortToolbar } from './QuickViewSortToolbar';
import { useScopedViewPreferences } from '../hooks/useViewPreferences';
import { MoveOrderControls } from './MoveOrderControls';
import { DataManagementMenu } from './DataManagementMenu';
import type { QuickGridColumn, QuickGridRow } from './QuickEditGridModal';
import type { QuickGridCellAction } from './QuickEditGridModal';
import { validateQuickFloorEdits, planQuickGroupRename, quickStructureToken, type QuickGroupRenameRequest } from '../utils/quickGridStructureEdits';
import type { QuickGridCellValue } from './QuickEditGridModal';
import { resolveRoomQuantityGroup, readRoomQuantityRaw, readRoomQuantityFormula, evaluateGridRoomQuantity, roomGridMetricVariables, childGridUnit, isRoomQuantityLocked, applyRoomGridQuantities, type GridQuantityEdit } from '../utils/roomQuickQuantity';
import type { QuantityVariables } from '../utils/roomQuantityFormula';
import { assertRoomFormulaSnapshotCurrent } from '../utils/roomFormulaRetention';
import { canChangeRoomMainCategory, planRoomMainCategoryChange, resolveQuickCategoryRecord, type RoomMainCategoryChangeRequest } from '../utils/roomMainCategoryChange';
import { prepareRoomPasteFormulaFields } from '../utils/floorPlanDuplicateMetadata';
import { recalculateLinkedRoomQuantities, resolveRoomFormulaCategoryId } from '../utils/roomQuantityAutoUpdate';
import { planRoomQuantityAdjustment,geometryEditFromRoom,roomHasAcceptedQuantity,type QuantityAdjustmentRequest,type QuantityAdjustmentPlan } from '../utils/roomQuantityAdjustment';
import { QuantityAdjustmentDialog } from './QuantityAdjustmentDialog';
const LazyQuickEditGridModal = React.lazy(() => import('./QuickEditGridModal').then((m) => ({ default: m.QuickEditGridModal })));
import { UserRole, canManageFloorPlanStructure, canEditDefectData, canDeleteBusinessData } from '../utils/securityUtils';
import { appendRuntimeDiagnostic } from '../lib/runtimeDiagnostics';
import { getCurrentRealFirebaseUser } from '../lib/firebase';
import { getRememberedVerifiedAuthIdentity } from '../utils/offlineAccess';
import { resolveVerifiedIdentityLabel } from '../utils/authIdentityUtils';
import { ContactMenu } from './ContactMenu';
import { ShareEntityMenu } from './ShareEntityMenu';
import { buildDefectShareText, resolveDefectTeam } from '../utils/defectContactUtils';
import { isPointInsideRoom, reconcileDefectLinkage, resolveDefectLinkageFromSelection } from '../utils/defectLinkageUtils';
import { resolveHighlightLayerOrder, moveHighlightLayers, highlightLayerToken, hitHighlightLayer, type HighlightLayerMove } from '../utils/highlightLayerOrder';
import { MIN_ROOM_HIGHLIGHT_PERCENT, getPreciseRoomHighlightRect, getRoomHighlightBounds, mirrorRoomHighlight, resizeRoomHighlightSide, resizeRoomHighlightToBounds, rotateRoomHighlight, snapRotationDelta } from '../utils/roomHighlightGeometry';
import { snapRoomPointOrthogonal } from '../utils/roomHighlightSnap';
import { getHighlightShapeFloorPoints } from '../utils/highlightTotalGeometry';
import { CAD_GRID_STEP, applyCadDrawingGuide, getCadDrawingHotkey } from '../utils/roomHighlightCadShortcuts';
import { findRoomObjectSnap, type RoomSnapCandidate } from '../utils/roomHighlightObjectSnap';
import { placeFloorPlanDisplayPopover } from '../utils/floorPlanDisplayPopover';
import { DEFAULT_CAD_ALIGNMENT, normalizeCadAlignment, rebuildCadRoomForAlignment, remapPointBetweenCadAlignments, type CadAlignment } from '../utils/cadAlignment';

const getMappedCoordinates = (e: React.PointerEvent | React.MouseEvent | Touch, element: HTMLElement, currentRotation: number) => {
  const rect = element.getBoundingClientRect();
  const clientX = 'clientX' in e ? e.clientX : (e as Touch).clientX;
  const clientY = 'clientY' in e ? e.clientY : (e as Touch).clientY;
  
  let x = (clientX - rect.left) / rect.width;
  let y = (clientY - rect.top) / rect.height;

  let origX = x;
  let origY = y;

  if (currentRotation === 90) {
      origX = y;
      origY = 1 - x;
  } else if (currentRotation === 180) {
      origX = 1 - x;
      origY = 1 - y;
  } else if (currentRotation === 270) {
      origX = 1 - y;
      origY = x;
  }

  return {
      x: origX * 100,
      y: origY * 100
  };
};

const isPointInRoom = isPointInsideRoom;

const getCandidateTeamsForDefect = (
  pinPos: { x: number; y: number } | null,
  activeFloorRooms: RoomProgressItem[],
  allRooms: RoomProgressItem[],
  declaredTeams: TeamInfo[] = []
) => {
  let roomAtPos: RoomProgressItem | undefined = undefined;
  if (pinPos) {
    roomAtPos = activeFloorRooms.find((r) => isPointInRoom(pinPos.x, pinPos.y, r));
  }

  const teamNameById = new Map(
    declaredTeams
      .filter((team) => team.id && team.name?.trim())
      .map((team) => [team.id, team.name.trim()] as const)
  );
  const resolveAssignedTeamName = (teamId?: string, assignedTeam?: string) =>
    (teamId ? teamNameById.get(teamId) : undefined) || assignedTeam?.trim() || '';

  // The durable teamId is authoritative. Legacy room/sub-item rows may have teamId but an
  // empty or stale assignedTeam string; the Defect UI must still display the real linked team.
  const roomAtPosDefaultTeam = roomAtPos
  ? resolveAssignedTeamName(roomAtPos.teamId, roomAtPos.assignedTeam)
  : '';
const roomAtPosTeamNames = roomAtPos
  ? Array.from(new Set([
      roomAtPosDefaultTeam,
      ...(roomAtPos.subItems || []).map((s) => resolveAssignedTeamName(s.teamId, s.assignedTeam)),
    ].filter(Boolean)))
  : [];
// If there is exactly one team working in the room, it is a safe primary suggestion.
// With several room teams, show all of them and let the user choose the responsible team.
const roomAtPosTeam = roomAtPosDefaultTeam || (roomAtPosTeamNames.length === 1 ? roomAtPosTeamNames[0] : '');

  const currentFloorTeamsSet = new Set<string>();
  activeFloorRooms.forEach((r) => {
    const roomTeamName = resolveAssignedTeamName(r.teamId, r.assignedTeam);
    if (roomTeamName) currentFloorTeamsSet.add(roomTeamName);
    r.subItems?.forEach((s) => {
      const subItemTeamName = resolveAssignedTeamName(s.teamId, s.assignedTeam);
      if (subItemTeamName) currentFloorTeamsSet.add(subItemTeamName);
    });
  });
  const currentFloorTeams = Array.from(currentFloorTeamsSet);

  const allFloorTeamsSet = new Set<string>();
  allRooms.forEach((r) => {
    const roomTeamName = resolveAssignedTeamName(r.teamId, r.assignedTeam);
    if (roomTeamName) allFloorTeamsSet.add(roomTeamName);
    r.subItems?.forEach((s) => {
      const subItemTeamName = resolveAssignedTeamName(s.teamId, s.assignedTeam);
      if (subItemTeamName) allFloorTeamsSet.add(subItemTeamName);
    });
  });
  const allFloorTeams = Array.from(allFloorTeamsSet);

  const declaredTeamNames = declaredTeams.map((t) => t.name.trim()).filter(Boolean);

  const allSuggestedTeams = Array.from(
    new Set([
      ...roomAtPosTeamNames,
      ...currentFloorTeams,
      ...declaredTeamNames,
      ...allFloorTeams,
      'Đội thi công bắn tấm',
      'Đội thi công khung trần',
      'Đội sơn bả',
    ])
  );

  return {
    roomAtPos,
    roomAtPosTeamNames,
    roomAtPosTeam,
    currentFloorTeams,
    declaredTeamNames,
    allFloorTeams,
    allSuggestedTeams,
  };
};

interface TeamSelectorInputProps {
  value: string;
  onChange: (val: string) => void;
  pinPos: { x: number; y: number } | null;
  activeFloorRooms: RoomProgressItem[];
  allRooms: RoomProgressItem[];
  declaredTeams?: TeamInfo[];
  listId?: string;
}

const TeamSelectorInput: React.FC<TeamSelectorInputProps> = ({
  value,
  onChange,
  pinPos,
  activeFloorRooms,
  allRooms,
  declaredTeams = [],
}) => {
  const {
    roomAtPos,
    roomAtPosTeamNames,
    roomAtPosTeam,
    currentFloorTeams,
    declaredTeamNames,
    allSuggestedTeams,
  } = getCandidateTeamsForDefect(pinPos, activeFloorRooms, allRooms, declaredTeams);

  // Determine if the current value is one of the suggested items
  const isSuggested = allSuggestedTeams.includes(value);

  return (
    <div className="space-y-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/60">
      <label className="block text-slate-700 font-bold text-xs flex items-center gap-1">
        <span>👷</span> Người / Đội Chịu Trách Nhiệm
      </label>

      {/* 1. Styled standard select dropdown for robust popup selection on any device */}
      <div className="space-y-1">
        <label className="block text-[10px] text-indigo-700 font-bold uppercase tracking-wider">
          📋 Chọn nhanh từ danh sách:
        </label>
        <select
          value={isSuggested ? value : (value ? 'custom' : '')}
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'custom') {
              // Let user type their own in the text input below
            } else {
              onChange(val);
            }
          }}
          className="w-full border border-slate-300 bg-white rounded-xl p-2.5 font-bold text-slate-800 text-xs focus:ring-2 focus:ring-rose-500 focus:border-rose-500 shadow-sm"
        >
          <option value="">-- Chọn đội từ danh sách ở đây --</option>
          
          {roomAtPosTeamNames.length > 0 && (
  <optgroup label="📍 Đội đang làm Căn / Phòng hiện tại">
    {roomAtPosTeamNames.map((tName) => (
      <option key={tName} value={tName}>📍 {tName} ({roomAtPos?.roomName || 'Căn hiện tại'})</option>
    ))}
  </optgroup>
)}

          {currentFloorTeams.length > 0 && (
            <optgroup label="🏢 Đội thi công trên tầng này">
              {currentFloorTeams.map((tName) => (
                <option key={tName} value={tName}>🏢 {tName}</option>
              ))}
            </optgroup>
          )}

          {declaredTeamNames.length > 0 && (
            <optgroup label="📋 Đội đã khai báo (Nhân sự / Đội)">
              {declaredTeamNames.map((tName) => (
                <option key={tName} value={tName}>📋 {tName}</option>
              ))}
            </optgroup>
          )}

          <optgroup label="⚡ Đội mẫu tiêu chuẩn">
            <option value="Đội thi công bắn tấm">👷 Đội thi công bắn tấm</option>
            <option value="Đội thi công khung trần">👷 Đội thi công khung trần</option>
            <option value="Đội sơn bả">👷 Đội sơn bả</option>
          </optgroup>

          <option value="custom">✍️ Tự nhập tổ đội khác...</option>
        </select>
      </div>

      {/* 2. Manual text input for customization / visual feedback */}
      <div className="space-y-1">
        <label className="block text-[10px] text-slate-500 font-bold uppercase tracking-wider">
          ✍️ Hoặc tự nhập / sửa đổi tên đội tại đây:
        </label>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Nhập tên đội chịu trách nhiệm..."
          className="w-full border border-slate-300 bg-white rounded-xl p-2.5 font-bold text-slate-800 text-xs focus:ring-2 focus:ring-rose-500 focus:border-rose-500 shadow-xs"
          required
        />
      </div>

    </div>
  );
};


interface FloorPlanDefectTabProps {
  progressWeights?:import('../utils/workVolumeComputation').ProjectProgressWeightContext;
  weightUnavailable?:boolean;
  loadChildReportCatalog?:()=>Promise<import('../utils/projectChildCatalog').ChildCatalogBackupProject>;
  projectId?: string;
  floorPlans: FloorPlan[];
  structureConfig: ProjectStructureConfig;
  onStructureConfigChange?: (next: ProjectStructureConfig) => void;
  onQuickRenameGroup?: (request:QuickGroupRenameRequest)=>Promise<void>;
  onDeleteStructureGroup?: (groupId: string) => Promise<void>;
  defects: DefectItem[];
  roomProgressList: RoomProgressItem[];
  checklistItems?: ChecklistItem[];
  teams?: TeamInfo[];
  materialNorms?: MaterialNorm[];
  inventory?: InventoryItem[];
  workVolumes?: WorkVolume[];
  inspectorName?: string;
  userRole?: UserRole;
  roleResolved?: boolean;
  isActive?: boolean;
  quickEditEnabled?: boolean;
  onAddInventory?: (item: Omit<InventoryItem, 'id'> & { id?: string }) => void;
  onAddFloorPlan: (plan: Omit<FloorPlan, 'id'> & { id?: string }) => void;
  onUpdateFloorPlan?: (id: string, updates: Partial<FloorPlan>, expectedPreviewToken?: string) => void;
  onUpdateFloorPlanImage?: (id: string, imageUrl: string) => void | Promise<void>;
  onUpdateFloorPlanImages?: (ids: string[], imageUrl: string) => number | Promise<number>;
  onUseExistingFloorPlanAsset?: (targetFloorId: string, sourceFloorId: string) => void | Promise<void>;
  onInspectFloorPlanBulkTargets?: (ids: string[]) => Promise<{
    readyIds: string[];
    blocked: Array<{ id: string; floorName: string; reason: string }>;
    legacySafeIds: string[];
    cloudVerifiedIds: string[];
  }>;
  onRenameFloorPlan?: (id: string, newName: string) => void;
  onDeleteFloorPlan?: (id: string) => void;
  onDeleteMultipleFloorPlans?: (ids: string[]) => void;
  onDuplicateFloorPlan?: (id: string, customName?: string) => void;
  onMoveFloorPlan?: (id: string, direction: 'left' | 'right') => void;
  onAddDefect: (defect: Omit<DefectItem, 'id' | 'createdAt'> & { id?: string }) => void;
  onUpdateDefectStatus: (id: string, status: DefectStatus) => void;
  onUpdateDefect?: (defect: DefectItem) => void;
  onDeleteDefect: (id: string) => void;
  onDeleteMultipleDefects?: (ids: string[]) => void;
  onSaveRoomProgress: (room: Omit<RoomProgressItem, 'id' | 'updatedAt'> & { id?: string }) => void;
  onCommitRoomQuantityAdjustment?: (request:QuantityAdjustmentRequest)=>Promise<void>;
  onSaveDirectHighlightShapes?: (request: DirectHighlightCommitRequest) => Promise<void>;
  onDetachEmptyRoomCategory?: (request: EmptyRoomCategoryDetachRequest) => Promise<void>;
  onChangeRoomMainCategories?: (requests: RoomMainCategoryChangeRequest[]) => Promise<void>;
  onSaveHighlightCount?: (request: HighlightCountSaveRequest) => void;
  onBatchSaveRooms?: (rooms: RoomProgressItem[]) => void;
  onCommitPositionLocks?: (kind: 'room' | 'defect', entries: Array<{ id: string; expectedLocked: boolean }>, locked: boolean) => Promise<void>;
  onApplyRoomExcelImport?: (rooms: RoomProgressItem[], deleteIds: string[]) => void;
  onCreateMultipleRoomProgress?: (rooms: RoomProgressItem[]) => void;
  onDeleteRoomProgress: (id: string) => void;
  onDeleteMultipleRoomProgress?: (ids: string[]) => void;
  onReorderRoomProgressList?: (reorderedList: RoomProgressItem[]) => void;
  onReorderFloorPlans?: (reorderedList: FloorPlan[]) => void;
  onBulkMoveFloorPlansToStructureGroup?: (ids: string[], targetGroupId: string) => void;
  onActiveFloorChange?: (floorId: string) => void;
  onOpenExportPdf?: () => void;
  onExportExcel?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  contextReturnLabel?: string;
  onContextReturn?: () => void;
}

const DEFECT_CATEGORIES: DefectCategory[] = [
  'Khung trần',
  'Tấm thạch cao',
  'Vách thạch cao',
  'Hoàn thiện bả sơn',
  'Khe hở / mối nối',
  'Ty treo / phụ kiện',
  'Sai vị trí / sai cao độ',
  'Thiết bị liên quan',
  'Vệ sinh / bảo vệ thành phẩm',
  'Khác',
];

const getDefaultDefectDueDate = (reference = new Date()) =>
  addLocalCalendarDaysToDateInput(reference, 3);

type DefectSortBy = 'createdAt' | 'priority' | 'category' | 'floorName' | 'roomName' | 'severity' | 'dueDate' | 'status' | 'assignedTo';
type SortOrder = 'asc' | 'desc';

interface PendingSmartPdfImport {
  floorId: string;
  floorName: string;
  structureGroupId?: string;
  fileName: string;
  imageUrl: string;
  pageNumber: number;
  pageCount: number;
  rooms: PdfRoomCandidate[];
}

interface PendingDxfReviewCandidate extends DxfRoomCandidate {
  workCategoryId?: string;
  workCategoryName?: string;
}

interface PendingDxfRoomImport {
  floorId: string;
  floorName: string;
  structureGroupId?: string;
  createFloor?: boolean;
  fileName: string;
  unitLabel: string;
  warnings: string[];
  candidates: PendingDxfReviewCandidate[];
  quantityTakeoff?: DxfQuantityTakeoffResult;
  layerMappings: CadLayerMappings;
  cadFloorPlanDataUrl?: string;
  cadRenderedEntities?: number;
  cadSkippedEntities?: number;
  cadLayers?: string[];
  useCadFloorPlan?: boolean;
  dxfExtents?: { minX: number; minY: number; maxX: number; maxY: number };
}


const compareVietnameseText = (a: string | undefined, b: string | undefined) =>
  (a || '').localeCompare(b || '', 'vi', { numeric: true, sensitivity: 'base' });

const normalizeVietnameseSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const getSuggestedDefectCategory = (description: string): DefectCategory | null => {
  const text = normalizeVietnameseSearchText(description);
  if (!text.trim()) return null;

  if (/(vach)/.test(text)) return 'Vách thạch cao';
  if (/(xuong|khung|thanh chinh|thanh phu|cong|venh)/.test(text)) return 'Khung trần';
  if (/(tam|ban tam|thieu tam|nut|vo|vong|lech tam)/.test(text)) return 'Tấm thạch cao';
  if (/(ba|son|hoan thien|tray|do ban|be mat)/.test(text)) return 'Hoàn thiện bả sơn';
  if (/(khe|mi|moi noi|ho)/.test(text)) return 'Khe hở / mối nối';
  if (/(ty treo|lien ket|phu kien|vit)/.test(text)) return 'Ty treo / phụ kiện';
  if (/(sai vi tri|sai kich thuoc|cao do|lech vi tri)/.test(text)) return 'Sai vị trí / sai cao độ';
  if (/(den|cua tham|mieng gio|sprinkler|thiet bi)/.test(text)) return 'Thiết bị liên quan';
  if (/(ve sinh|bao ve|thanh pham|rac)/.test(text)) return 'Vệ sinh / bảo vệ thành phẩm';

  return null;
};

const getDefectSeverityWeight = (severity: DefectSeverity) => {
  if (severity === 'Nghiêm trọng') return 1;
  if (severity === 'Trung bình') return 2;
  return 3;
};

const getDefectStatusWeight = (status: DefectStatus) => {
  if (status === 'Mới phát hiện') return 1;
  if (status === 'Đang sửa') return 2;
  if (status === 'Đã khắc phục') return 3;
  return 4;
};




const getDefectPriorityWeight = (defect: DefectItem) => {
  const overdueInfo = getDefectOverdueInfo(defect);
  const isClosed = defect.status === 'Đã nghiệm thu';
  const isFixed = defect.status === 'Đã khắc phục';

  if (!isClosed && !isFixed && overdueInfo.isOverdue) return 1;
  if (!isClosed && !isFixed && defect.dueDate && overdueInfo.daysDiff === 0) return 2;
  if (!isClosed && !isFixed && defect.dueDate && overdueInfo.daysDiff < 0 && Math.abs(overdueInfo.daysDiff) <= 3) return 3;
  if (defect.status === 'Mới phát hiện') return 4;
  if (defect.status === 'Đang sửa') return 5;
  if (isFixed) return 6;
  return 7;
};

import { compressImage, compressDefectPhoto, compressFloorPlanImage, readFloorPlanAsDataUrl } from '../utils/imageCompressor';
import { confirmAsync } from '../utils/confirmAsync';
import { apiFetch, hasApiBackend } from '../utils/api';

const readFileAsDataUrl = (file: File): Promise<string> => {
  return readFloorPlanAsDataUrl(file);
};

const readDefectPhotoAsDataUrl = (file: File | Blob | string): Promise<string> => {
  return compressDefectPhoto(file);
};

interface DefectPhotoStripProps {
  projectId: string;
  defect: DefectItem;
  category: 'defect_before' | 'defect_after';
  legacyUrl?: string;
  label: string;
  emptyText: string;
  tone: 'slate' | 'emerald';
  onOpen: (images: string[], initialIndex: number) => void;
}

const DefectPhotoStrip: React.FC<DefectPhotoStripProps> = ({
  projectId,
  defect,
  category,
  legacyUrl,
  label,
  emptyText,
  tone,
  onOpen,
}) => {
  const [photos, setPhotos] = useState<PhotoAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  // Realtime photo metadata can arrive while the initial IndexedDB read is still
  // pending. Only the newest read is allowed to update this strip; otherwise an
  // older empty read can finish last and make one device show "Chưa có ảnh".
  const photoLoadSeqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const loadCount = async () => {
      if (!projectId || !defect.id) return;
      const loadSeq = ++photoLoadSeqRef.current;
      setLoading(true);
      try {
        const items = await getEntityPhotos(projectId, 'defect', defect.id, category);
        if (!cancelled && loadSeq === photoLoadSeqRef.current) setPhotos(items);
      } catch (_) {
        if (!cancelled && loadSeq === photoLoadSeqRef.current) setPhotos([]);
      } finally {
        if (!cancelled && loadSeq === photoLoadSeqRef.current) setLoading(false);
      }
    };
    const handlePhotosChanged = (event: Event) => {
      const detail = (event as CustomEvent)?.detail || {};
      if (detail.source === 'cloud' && Array.isArray(detail.entities)) {
        const relevant = detail.entities.some((item: any) =>
          item?.entityType === 'defect' &&
          item?.entityId === defect.id &&
          (!item?.category || item.category === category)
        );
        if (!relevant) return;
      } else {
        if (detail.entityType && detail.entityType !== 'defect') return;
        if (detail.entityId && detail.entityId !== defect.id) return;
        if (detail.category && detail.category !== category) return;
      }
      void loadCount();
    };
    void loadCount();
    window.addEventListener('qlct-photo-attachments-changed', handlePhotosChanged);
    return () => {
      cancelled = true;
      photoLoadSeqRef.current += 1;
      window.removeEventListener('qlct-photo-attachments-changed', handlePhotosChanged);
    };
  }, [projectId, defect.id, category, legacyUrl]);

  const legacyImages = legacyUrl ? [legacyUrl] : [];
  const totalCount = legacyImages.length + photos.length;
  const pendingCount = photos.filter((photo) => !isPhotoSharedCloudReady(photo)).length;
  const labelClass = tone === 'emerald' ? 'text-emerald-700' : 'text-slate-700';
  const chipClass = pendingCount > 0
    ? 'bg-amber-50 border-amber-200 text-amber-800'
    : tone === 'emerald'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
      : 'bg-slate-50 border-slate-200 text-slate-600';

  const openGallery = async () => {
    if (totalCount <= 0) return;
    // Open ONE defect-wide gallery, not one isolated category. This lets a defect with
    // "trước sửa" + "sau sửa" images swipe through all photos like Crew does.
    const allStored = await getEntityPhotos(projectId, 'defect', defect.id);
    const ordered: Array<{ category: 'defect_before' | 'defect_after'; url: string }> = [];
    if (defect.imageUrl) ordered.push({ category: 'defect_before', url: defect.imageUrl });
    for (const photo of allStored.filter((item) => item.category === 'defect_before')) {
      const url = await getPhotoDataUrl(photo.id, photo.cloudUrl || photo.cloudFileId || photo.localUri, false, projectId);
      if (url) ordered.push({ category: 'defect_before', url });
    }
    if (defect.afterImageUrl) ordered.push({ category: 'defect_after', url: defect.afterImageUrl });
    for (const photo of allStored.filter((item) => item.category === 'defect_after')) {
      const url = await getPhotoDataUrl(photo.id, photo.cloudUrl || photo.cloudFileId || photo.localUri, false, projectId);
      if (url) ordered.push({ category: 'defect_after', url });
    }

    const deduped: typeof ordered = [];
    const seen = new Set<string>();
    for (const item of ordered) {
      if (!item.url || seen.has(item.url)) continue;
      seen.add(item.url);
      deduped.push(item);
    }
    const initialIndex = Math.max(0, deduped.findIndex((item) => item.category === category));
    if (deduped.length > 0) onOpen(deduped.map((item) => item.url), initialIndex);
  };

  return (
    <div className="min-w-0">
      <div className={`flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide ${labelClass}`}>
        <Images className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </div>
      {totalCount === 0 ? (
        <div className={`mt-1 inline-flex items-center px-2 py-1 rounded-lg border text-[10px] font-bold ${chipClass}`}>
          {loading ? 'Đang kiểm tra ảnh...' : emptyText}
        </div>
      ) : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            void openGallery();
          }}
          className={`mt-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-extrabold hover:brightness-95 transition ${chipClass}`}
          title="Mở thư viện ảnh"
        >
          <Images className="w-3.5 h-3.5" />
          {totalCount} ảnh{pendingCount > 0 ? ` · ${pendingCount} chờ đồng bộ Cloud` : ''} · Bấm để xem
        </button>
      )}
    </div>
  );
};

const ROOM_VIEW_LABELS = { list: 'Danh sách', large: 'Thẻ đầy đủ', details: 'Chi tiết' } as const;
const DEFECT_VIEW_LABELS = { list: 'Danh sách', large: 'Thẻ ảnh', details: 'Chi tiết' } as const;
type OperationalViewMode = keyof typeof ROOM_VIEW_LABELS;
function OperationalViewRows({details,columns,label,children}:{details:boolean;columns:readonly string[];label:string;children:React.ReactNode}){
  if(!details)return <>{children}</>;
  return <div role="region" aria-label={'Cuộn '+label.toLocaleLowerCase('vi-VN')} tabIndex={0} className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-indigo-500"><table aria-label={label} className="w-full min-w-[720px] text-left text-[11px]"><thead className="bg-slate-50 text-slate-700"><tr>{columns.map(column=><th key={column} scope="col" className="px-2 py-2 whitespace-nowrap">{column}</th>)}</tr></thead>{children}</table></div>;
}

export const FloorPlanDefectTab: React.FC<FloorPlanDefectTabProps> = ({
  progressWeights,weightUnavailable=false,loadChildReportCatalog,
  projectId,
  floorPlans,
  structureConfig,
  onStructureConfigChange,
  onQuickRenameGroup,
  onDeleteStructureGroup,
  defects,
  roomProgressList,
  checklistItems = [],
  teams = [],
  materialNorms = [],
  inventory = [],
  workVolumes = [],
  inspectorName,
  userRole = 'VIEWER',
  roleResolved = false,
  isActive = true,
  quickEditEnabled = true,
  onAddInventory,
  onAddFloorPlan,
  onUpdateFloorPlan,
  onUpdateFloorPlanImage,
  onUpdateFloorPlanImages,
  onUseExistingFloorPlanAsset,
  onInspectFloorPlanBulkTargets,
  onRenameFloorPlan,
  onDeleteFloorPlan,
  onDeleteMultipleFloorPlans,
  onDuplicateFloorPlan,
  onMoveFloorPlan,
  onAddDefect,
  onUpdateDefectStatus,
  onUpdateDefect,
  onDeleteDefect,
  onDeleteMultipleDefects,
  onSaveRoomProgress,
  onCommitRoomQuantityAdjustment,
  onSaveDirectHighlightShapes,
  onDetachEmptyRoomCategory,
  onChangeRoomMainCategories,
  onSaveHighlightCount,
  onBatchSaveRooms,
  onCommitPositionLocks,
  onApplyRoomExcelImport,
  onCreateMultipleRoomProgress,
  onDeleteRoomProgress,
  onDeleteMultipleRoomProgress,
  onReorderRoomProgressList,
  onReorderFloorPlans,
  onBulkMoveFloorPlansToStructureGroup,
  onActiveFloorChange,
  onOpenExportPdf,
  onExportExcel,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  contextReturnLabel,
  onContextReturn,
}) => {
  const { t } = useLanguage();
  const currentProjectId = projectId || (typeof window !== 'undefined' ? sessionStorage.getItem('active_project_id') || localStorage.getItem('active_project_id') : '') || 'default';
  const displayUid=getProjectChildDisplayUid(currentProjectId);
  const displayScope=JSON.stringify([currentProjectId,displayUid]);
  const [displayCatalog,setDisplayCatalog]=useState<{scope:string;rows:ProjectChildCatalogItem[];source:'server'|'offline'}>();
  useEffect(()=>{
    let active=true;setDisplayCatalog(undefined);
    if(!isActive||!roleResolved||!displayUid||currentProjectId==='default')return;
    let unsubscribe:undefined|(()=>void);
    try{unsubscribe=observeProjectChildDisplay(currentProjectId,displayUid,(rows,source)=>{if(active)setDisplayCatalog({scope:displayScope,rows,source});},()=>{if(active)setDisplayCatalog(undefined);});}catch{setDisplayCatalog(undefined);}
    return ()=>{active=false;unsubscribe?.();};
  },[displayScope,isActive,roleResolved]);
  const displayParents=React.useMemo(()=>{
    const map=new Map<string,Map<string,Set<string>>>();
    for(const [parent,stages] of prepareCurrentProjectChildSources(roomProgressList,workVolumes,floorPlans).byParent)for(const {room,stage,effectiveUnit} of stages){
      const k=JSON.stringify([room.id,stage.id]);const parents=map.get(k)??new Map<string,Set<string>>();
      const units=parents.get(parent)??new Set<string>();units.add(effectiveUnit);parents.set(parent,units);map.set(k,parents);
    } return map;
  },[roomProgressList,workVolumes,floorPlans]);
  const resolveDisplay=React.useMemo(()=>createProjectChildDisplayResolver(displayCatalog?.scope===displayScope&&isActive?displayCatalog.rows:[]),[displayCatalog,displayScope,isActive]);
  const displayChild=(room:Pick<RoomProgressItem,'id'>,stage:NonNullable<RoomProgressItem['subItems']>[number])=>{
    const parents=displayParents.get(JSON.stringify([room.id,stage.id]));
    const unique=parents?.size===1?[...parents.entries()][0]:undefined;
    const unit=resolveEffectiveChildUnit(stage.volumeUnit,unique?.[1].size===1?[...unique[1]][0]:undefined);
    return resolveDisplay({...stage,volumeUnit:unit},unique?.[0]);
  };

  const normalizedUserRole: UserRole = userRole === 'ADMIN' || userRole === 'EDITOR' ? userRole : 'VIEWER';
  const roomExcelScope=JSON.stringify([currentProjectId,getCurrentRealFirebaseUser()?.uid||'',normalizedUserRole,roleResolved]);
  const roomExcelScopeRef=useRef(roomExcelScope);roomExcelScopeRef.current=roomExcelScope;
  const roomReportWeightsRef=useRef({progressWeights,weightUnavailable});roomReportWeightsRef.current={progressWeights,weightUnavailable};
  const canManageStructure = roleResolved && canManageFloorPlanStructure(normalizedUserRole);
  const canEditDefects = roleResolved && canEditDefectData(normalizedUserRole);
  const canDeleteDefects = roleResolved && canDeleteBusinessData(normalizedUserRole);
  const normalizedStructureConfig = React.useMemo(
    () => normalizeStructureGroupConfig(structureConfig),
    [structureConfig],
  );
  const [selectedStructureGroupId, setSelectedStructureGroupId] = useState<string>('all');
  const [newFloorStructureGroupId, setNewFloorStructureGroupId] = useState<string>(
    () => normalizeStructureGroupConfig(structureConfig).defaultGroupId,
  );
  const visibleFloorPlans = React.useMemo(() => {
    const scoped = !normalizedStructureConfig.enabled || selectedStructureGroupId === 'all'
      ? floorPlans
      : floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === selectedStructureGroupId);
    return scoped
      .map((floor, index) => ({ floor, index }))
      .sort((a, b) => Number(a.floor.order ?? a.index) - Number(b.floor.order ?? b.index))
      .map(({ floor }) => floor);
  }, [floorPlans, normalizedStructureConfig, selectedStructureGroupId]);

  useEffect(() => {
    const validGroupIds = new Set(normalizedStructureConfig.groups.map((group) => group.id));
    setNewFloorStructureGroupId((current) => validGroupIds.has(current) ? current : normalizedStructureConfig.defaultGroupId);
    setSelectedStructureGroupId((current) => current === 'all' || validGroupIds.has(current) ? current : 'all');
  }, [normalizedStructureConfig]);

  const getDraftKey = (base: string) => (currentProjectId === 'default' ? base : `${base}_${currentProjectId}`);
  const readLegacyLockedIds = (key: string): Set<string> => {
    try {
      const raw = localStorage.getItem(getDraftKey(key));
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
    } catch { return new Set(); }
  };
  const [selectedFloorId, setSelectedFloorId] = useState<string>(() => {
    const saved = localStorage.getItem(getDraftKey('construction_selected_floor_id'));
    if (saved && floorPlans.some((fp) => fp.id === saved)) {
      return saved;
    }
    return floorPlans[0]?.id || 'fp-1';
  });

  useEffect(() => {
    if (!normalizedStructureConfig.enabled || selectedStructureGroupId === 'all') return;
    if (visibleFloorPlans.some((floor) => floor.id === selectedFloorId)) return;
    const first = visibleFloorPlans[0];
    if (first) setSelectedFloorId(first.id);
  }, [normalizedStructureConfig.enabled, selectedStructureGroupId, visibleFloorPlans, selectedFloorId]);
  useFormatSettings();
  const [selectedDefectIds, setSelectedDefectIds] = useState<string[]>([]);
  const [showFloorProgressPanel, setShowFloorProgressPanel] = useState(false);

  // Zoom Scale State (Requirement #2: Zoom in on floor plan image)
  const [zoomScale, setZoomScale] = useState<number>(1);

  // V6.2.20: navigation/display controls are UI-only and never write Firestore.
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [showLayerPanel, setShowLayerPanel] = useState(false);
  const [visibleSubHighlightName, setVisibleSubHighlightName] = useState(''); // Local display filter only.

  const [mapLayers, setMapLayers] = useState(() => {
    try {
      const raw = localStorage.getItem(getDraftKey('construction_floorplan_layers'));
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        roomRegions: parsed.roomRegions !== false,
        subItemRegions: parsed.subItemRegions !== false,
        roomLabels: parsed.roomLabels !== false,
        defects: parsed.defects !== false,
        resolvedDefects: parsed.resolvedDefects !== false,
        totalHighlightRegions: parsed.totalHighlightRegions === true,
        mainHighlightRegions: parsed.mainHighlightRegions === true,
        countPoints: parsed.countPoints !== false,
      };
    } catch {
      return { roomRegions: true, subItemRegions: true, roomLabels: true, defects: true, resolvedDefects: true, totalHighlightRegions: false, mainHighlightRegions: false, countPoints: true };
    }
  });
  // Legacy device-only locks still protect old geometry; explicit Cloud flags override them.
  const [lockedRoomIds, setLockedRoomIds] = useState<Set<string>>(() => readLegacyLockedIds('construction_floorplan_locked_rooms'));
  const [lockedDefectIds, setLockedDefectIds] = useState<Set<string>>(() => readLegacyLockedIds('construction_floorplan_locked_defects'));
  const [positionLockBusy, setPositionLockBusy] = useState(false);
  const [viewportInfo, setViewportInfo] = useState({ scrollLeft: 0, scrollTop: 0, clientWidth: 1, clientHeight: 1, scrollWidth: 1, scrollHeight: 1 });
  const floorViewRestoringRef = useRef(false);
  const projectUiSettingsHydratingRef = useRef(false);
  const miniMapDragRef = useRef(false);
  const pendingFocusRef = useRef<{ floorId: string; x: number; y: number } | null>(null);


  // Auto-select newly added or duplicated floor by detecting the new ID
  const prevFloorPlansRef = useRef<FloorPlan[]>(floorPlans);
  const justSetStartPosRef = useRef(false);
  React.useEffect(() => {
    if (floorPlans.length > prevFloorPlansRef.current.length) {
      // Find the ID that exists in floorPlans but not in the previous list of floor plans
      const prevIds = new Set(prevFloorPlansRef.current.map((fp) => fp.id));
      const newFloor = floorPlans.find((fp) => !prevIds.has(fp.id));
      if (newFloor) {
        setSelectedFloorId(newFloor.id);
      }
    }
    prevFloorPlansRef.current = floorPlans;
  }, [floorPlans]);

  // Keep selectedFloorId in sync with valid floorPlans
  React.useEffect(() => {
    if (floorPlans.length > 0) {
      const saved = localStorage.getItem(getDraftKey('construction_selected_floor_id'));
      if (saved && floorPlans.some((fp) => fp.id === saved)) {
        if (selectedFloorId !== saved) {
          setSelectedFloorId(saved);
        }
        return;
      }
      const exists = floorPlans.some((fp) => fp.id === selectedFloorId);
      if (!exists) {
        setSelectedFloorId(floorPlans[0].id);
      }
    }
  }, [floorPlans, currentProjectId]);

  // Sync selectedFloorId to localStorage
  React.useEffect(() => {
    if (selectedFloorId) {
      localStorage.setItem(getDraftKey('construction_selected_floor_id'), selectedFloorId);
      onActiveFloorChange?.(selectedFloorId);
    }
  }, [selectedFloorId, currentProjectId, onActiveFloorChange]);

  const [viewMode, setViewMode] = useState<'all' | 'highlight' | 'defect'>(() => {
    const saved = localStorage.getItem(getDraftKey('construction_selected_view_mode'));
    if (saved === 'all' || saved === 'highlight' || saved === 'defect') {
      return saved;
    }
    return 'highlight';
  });

  React.useEffect(() => {
    localStorage.setItem(getDraftKey('construction_selected_view_mode'), viewMode);
  }, [viewMode, currentProjectId]);


  React.useEffect(() => {
    projectUiSettingsHydratingRef.current = true;
    try {
      const raw = localStorage.getItem(getDraftKey('construction_floorplan_layers'));
      const parsed = raw ? JSON.parse(raw) : {};
      setMapLayers({
        roomRegions: parsed.roomRegions !== false,
        subItemRegions: parsed.subItemRegions !== false,
        roomLabels: parsed.roomLabels !== false,
        defects: parsed.defects !== false,
        resolvedDefects: parsed.resolvedDefects !== false,
        totalHighlightRegions: parsed.totalHighlightRegions === true,
        mainHighlightRegions: parsed.mainHighlightRegions === true,
        countPoints: parsed.countPoints !== false,
      });
    } catch {
      setMapLayers({ roomRegions: true, subItemRegions: true, roomLabels: true, defects: true, resolvedDefects: true, totalHighlightRegions: false, mainHighlightRegions: false, countPoints: true });
    }
    requestAnimationFrame(() => { projectUiSettingsHydratingRef.current = false; });
  }, [currentProjectId]);

  React.useEffect(() => {
    if (projectUiSettingsHydratingRef.current) return;
    localStorage.setItem(getDraftKey('construction_floorplan_layers'), JSON.stringify(mapLayers));
  }, [mapLayers, currentProjectId]);

  // Explicit Cloud true/false wins. Old undefined rows may retain the local lock
  // as a conservative protection until the user chooses to migrate it.
  React.useEffect(() => {
    const legacy = readLegacyLockedIds('construction_floorplan_locked_rooms');
    const cloudAware = new Set(roomProgressList.filter((room) =>
      room.positionLocked === true || (room.positionLocked === undefined && legacy.has(room.id))
    ).map((room) => room.id));
    setLockedRoomIds((prev) => prev.size === cloudAware.size && Array.from(prev).every((id) => cloudAware.has(id)) ? prev : cloudAware);
  }, [roomProgressList, currentProjectId]);

  React.useEffect(() => {
    const legacy = readLegacyLockedIds('construction_floorplan_locked_defects');
    const cloudAware = new Set(defects.filter((defect) =>
      defect.positionLocked === true || (defect.positionLocked === undefined && legacy.has(defect.id))
    ).map((defect) => defect.id));
    setLockedDefectIds((prev) => prev.size === cloudAware.size && Array.from(prev).every((id) => cloudAware.has(id)) ? prev : cloudAware);
  }, [defects, currentProjectId]);

  // Cloud is the authority when positionLocked is explicitly present. Older rooms/defects
  // with no Cloud lock flag retain the previous device-local value until toggled on this device.
  // No bulk migration or silent overwrite of shared data happens during hydration.
  React.useEffect(() => {
    const legacy = readLegacyLockedIds('construction_floorplan_locked_rooms');
    const cloudAware = new Set(roomProgressList.filter((room) =>
      room.positionLocked === true || (room.positionLocked === undefined && legacy.has(room.id))
    ).map((room) => room.id));
    setLockedRoomIds((prev) => prev.size === cloudAware.size && Array.from(prev).every((id) => cloudAware.has(id)) ? prev : cloudAware);
  }, [roomProgressList, currentProjectId]);

  React.useEffect(() => {
    const legacy = readLegacyLockedIds('construction_floorplan_locked_defects');
    const cloudAware = new Set(defects.filter((defect) =>
      defect.positionLocked === true || (defect.positionLocked === undefined && legacy.has(defect.id))
    ).map((defect) => defect.id));
    setLockedDefectIds((prev) => prev.size === cloudAware.size && Array.from(prev).every((id) => cloudAware.has(id)) ? prev : cloudAware);
  }, [defects, currentProjectId]);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  // Refresh display-only Defect labels when the Vietnam business day rolls over.
  const [defectDisplayDay, setDefectDisplayDay] = useState(() => toLocalDateInputValue(new Date()));
  useEffect(() => {
    if (!isActive) return;
    const refresh = () => setDefectDisplayDay(toLocalDateInputValue(new Date()));
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isActive]);
  const defectDisplayNow = React.useMemo(() => new Date(defectDisplayDay + 'T00:00:00+07:00'), [defectDisplayDay]);
  const [defectSortBy, setDefectSortBy] = useState<DefectSortBy>('createdAt');
  const [defectSortOrder, setDefectSortOrder] = useState<SortOrder>('desc');
  const [isUploadingPlan, setIsUploadingPlan] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [editingPhotoUrl, setEditingPhotoUrl] = useState<string | null>(null);
  const [isImageEditorOpen, setIsImageEditorOpen] = useState(false);
  const [viewingImageUrl, setViewingImageUrl] = useState<string | null>(null);
  const [viewingImageSet, setViewingImageSet] = useState<{ images: string[]; initialIndex: number } | null>(null);

  // Floor Customization & Management State
  const [showManageFloorsModal, setShowManageFloorsModal] = useState(false);

  const [groupSortBy, setGroupSortBy] = useState<'none' | 'name' | 'floors'>('none');
  const [groupSortOrder, setGroupSortOrder] = useState<'asc' | 'desc'>('asc');
  const [floorSortBy, setFloorSortBy] = useState<'none' | 'name' | 'rooms' | 'defects'>('none');
  const [floorSortOrder, setFloorSortOrder] = useState<'asc' | 'desc'>('asc');
  const [editingStructureLabel, setEditingStructureLabel] = useState(false);
  const [editingStructureLabelValue, setEditingStructureLabelValue] = useState('');
  const [editingStructureGroupId, setEditingStructureGroupId] = useState<string | null>(null);
  const [editingStructureGroupName, setEditingStructureGroupName] = useState('');
  const [editingFloorId, setEditingFloorId] = useState<string | null>(null);
  const [editingFloorName, setEditingFloorName] = useState<string>('');
  const [inlineEditingFloorId, setInlineEditingFloorId] = useState<string | null>(null);
  const [inlineEditingName, setInlineEditingName] = useState<string>('');
  const [showQuickAddFloorModal, setShowQuickAddFloorModal] = useState(false);
  const [quickFloorNameInput, setQuickFloorNameInput] = useState('');
  const [showAddFloorModal, setShowAddFloorModal] = useState(false);
  const [newFloorName, setNewFloorName] = useState('');
  const [smartPdfDetectionEnabled, setSmartPdfDetectionEnabled] = useState(true);
  const [smartPdfRasterFallback, setSmartPdfRasterFallback] = useState(true);
  const [smartPdfUseColorFilter, setSmartPdfUseColorFilter] = useState(true);
  const [smartPdfTargetColor, setSmartPdfTargetColor] = useState('#FFFF00');
  const [smartPdfColorTolerance, setSmartPdfColorTolerance] = useState(35);
  const [smartPdfMinAreaPercent, setSmartPdfMinAreaPercent] = useState(0.12);
  const [smartPdfMaxAreaPercent, setSmartPdfMaxAreaPercent] = useState(35);
  const [smartPdfNamePattern, setSmartPdfNamePattern] = useState(DEFAULT_PDF_ROOM_NAME_PATTERN);
  const isSmartPdfNamePatternValid = React.useMemo(() => {
    const source = smartPdfNamePattern.trim();
    if (!source) return true;
    try {
      new RegExp(source, 'iu');
      return true;
    } catch {
      return false;
    }
  }, [smartPdfNamePattern]);
  const [smartPdfCenterSearchMarginPercent, setSmartPdfCenterSearchMarginPercent] = useState(10);
  const [smartPdfHideOriginalAnnotations, setSmartPdfHideOriginalAnnotations] = useState(true);
  const [smartPdfAllowNumericOnlyNames, setSmartPdfAllowNumericOnlyNames] = useState(false);
  const [showSmartPdfAdvanced, setShowSmartPdfAdvanced] = useState(false);
  const [pendingSmartPdfImport, setPendingSmartPdfImport] = useState<PendingSmartPdfImport | null>(null);
  const [pdfDetectedRoomSortBy, setPdfDetectedRoomSortBy] = useState<'name' | 'confidence' | 'area'>('name');
  const [pdfDetectedRoomSortOrder, setPdfDetectedRoomSortOrder] = useState<'asc' | 'desc'>('asc');
  const [isDetectingPdfRooms, setIsDetectingPdfRooms] = useState(false);

  // Custom Confirmation Dialog States (Replaces native browser confirm dialogs)
  const [duplicatingFloorTarget, setDuplicatingFloorTarget] = useState<{ id: string; name: string } | null>(null);
  const [duplicateFloorNameInput, setDuplicateFloorNameInput] = useState<string>('');
  const [deletingFloorTarget, setDeletingFloorTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingRoomTarget, setDeletingRoomTarget] = useState<{ id: string; name: string; multipleIds?: string[] } | null>(null);
  const [deletingDefectTarget, setDeletingDefectTarget] = useState<DefectItem | null>(null);
  const [confirmDeleteOrphanedModal, setConfirmDeleteOrphanedModal] = useState<boolean>(false);

  // Defect Pin state
  const [pinPos, setPinPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem(getDraftKey('construction_defect_draft_pinPos'));
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });
  const [showDefectModal, setShowDefectModal] = useState(() => {
    return localStorage.getItem(getDraftKey('construction_defect_draft_showDefectModal')) === 'true';
  });
  const [draftDefectId, setDraftDefectId] = useState<string>(() => {
    let saved = localStorage.getItem(getDraftKey('construction_defect_draft_id'));
    if (!saved) {
      saved = `defect_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      localStorage.setItem(getDraftKey('construction_defect_draft_id'), saved);
    }
    return saved;
  });
  const [activeDefectDetail, setActiveDefectDetail] = useState<DefectItem | null>(null);
  const [relocatingDefectId, setRelocatingDefectId] = useState<string | null>(null);

  // Notification/deep-link navigation must work both when Mặt bằng is being mounted
  // and when it is ALREADY open. sessionStorage covers mount/reload; a custom event
  // covers same-tab navigation, which previously did nothing because no dependency changed.
  useEffect(() => {
    const consumeNavigation = (pending: any, source: 'storage' | 'event') => {
      if (!pending) return;
      if (pending?.projectId && String(pending.projectId) !== currentProjectId) return;
      const defect = defects.find((item) =>
        item?.id === pending?.defectId
        && !item?.archivedAt
        && !(item as any)?.deleted
        && !item?.deletedAt
      );
      if (!defect) {
        try { sessionStorage.removeItem('qlct_pending_defect_navigation'); } catch (_) {}
        appendRuntimeDiagnostic({ level: 'warn', area: 'defect-navigation', projectId: currentProjectId, code: 'DEFECT_NOT_FOUND', message: `source=${source} requested=${String(pending?.defectId || '')}` });
        console.warn('[Defect navigation] Target no longer exists or is archived:', pending?.defectId);
        alert('Defect này không còn tồn tại hoặc đã được lưu trữ. Không có Defect khác được mở thay thế.');
        return;
      }
      if (!floorPlans.some((floor) => floor.id === defect.floorId)) {
        try { sessionStorage.removeItem('qlct_pending_defect_navigation'); } catch (_) {}
        appendRuntimeDiagnostic({ level: 'warn', area: 'defect-navigation', projectId: currentProjectId, code: 'FLOOR_NOT_FOUND', message: `defect=${defect.id} requestedFloor=${String(pending?.floorId || '')} actualFloor=${String(defect.floorId || '')}` });
        console.warn('[Defect navigation] Target floor no longer exists:', defect.floorId);
        alert('Không thể mở Defect vì mặt bằng/tầng liên quan không còn tồn tại. Không có Defect khác được mở thay thế.');
        return;
      }

      try { sessionStorage.removeItem('qlct_pending_defect_navigation'); } catch (_) {}
      localStorage.setItem(getDraftKey('construction_selected_floor_id'), defect.floorId);
      localStorage.setItem(getDraftKey('construction_selected_view_mode'), 'defect');
      pendingFocusRef.current = { floorId: defect.floorId, x: defect.x, y: defect.y };
      setStatusFilter('all');
      setViewMode('defect');
      setMapLayers((prev) => ({ ...prev, defects: true }));
      setSelectedDefectIds([defect.id]);
      setActiveDefectDetail(defect);
      appendRuntimeDiagnostic({
        level: 'info',
        area: 'defect-navigation',
        projectId: currentProjectId,
        code: 'OPEN_TARGET',
        message: `source=${source} defect=${defect.id} requestedFloor=${String(pending?.floorId || '')} actualFloor=${defect.floorId} selectedBefore=${selectedFloorId}`,
      });

      if (selectedFloorId !== defect.floorId) {
        setSelectedFloorId(defect.floorId);
      } else {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          focusPlanPoint(defect.x, defect.y);
          pendingFocusRef.current = null;
        }));
      }
    };

    let raw = '';
    try { raw = sessionStorage.getItem('qlct_pending_defect_navigation') || ''; } catch (_) {}
    if (raw) {
      try { consumeNavigation(JSON.parse(raw), 'storage'); }
      catch (err) {
        try { sessionStorage.removeItem('qlct_pending_defect_navigation'); } catch (_) {}
        appendRuntimeDiagnostic({ level: 'error', area: 'defect-navigation', projectId: currentProjectId, code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : String(err) });
      }
    }

    const onNavigationRequest = (event: Event) => {
      consumeNavigation((event as CustomEvent<any>).detail || null, 'event');
    };
    window.addEventListener('qlct-defect-navigation-request', onNavigationRequest as EventListener);
    return () => window.removeEventListener('qlct-defect-navigation-request', onNavigationRequest as EventListener);
  }, [defects, currentProjectId, floorPlans, selectedFloorId]);

  useEffect(() => {
    if (!canEditDefects) {
      setShowDefectModal(false);
      setIsDefectPinPlacementMode(false);
      setRelocatingDefectId(null);
      setPinPos(null);
    }
    if (!canDeleteDefects) {
      setSelectedDefectIds([]);
      setDeletingDefectTarget(null);
    }
  }, [canEditDefects, canDeleteDefects]);
  const [isDefectPinPlacementMode, setIsDefectPinPlacementMode] = useState(false);
  const [isRoomPinPlacementMode, setIsRoomPinPlacementMode] = useState(false);

  // Placement is one-shot and must not follow users into another floor, project,
  // view mode or hidden tab (PC keep-alive). Existing room/Defect edits stay intact.
  React.useEffect(() => {
    setIsRoomPinPlacementMode(false);
  }, [selectedFloorId, currentProjectId, viewMode, isActive]);

  // Choice modal when clicking blueprint in 'all' mode
  const [clickChoicePos, setClickChoicePos] = useState<{ x: number; y: number } | null>(null);

  // Defect Form State
  const [category, setCategory] = useState<DefectCategory>(() => {
    const saved = localStorage.getItem(getDraftKey('construction_defect_draft_category'));
    return (saved as DefectCategory) || DEFECT_CATEGORIES[0];
  });
  const [description, setDescription] = useState(() => {
    return localStorage.getItem(getDraftKey('construction_defect_draft_description')) || '';
  });
  const [severity, setSeverity] = useState<DefectSeverity>(() => {
    return (localStorage.getItem(getDraftKey('construction_defect_draft_severity')) as DefectSeverity) || 'Trung bình';
  });
  const [assignedTo, setAssignedTo] = useState(() => {
    return localStorage.getItem(getDraftKey('construction_defect_draft_assignedTo')) || 'Đội thi công bắn tấm';
  });
  const realDefectCreator = getCurrentRealFirebaseUser();
  const rememberedDefectCreator = getRememberedVerifiedAuthIdentity();
  const currentDefectCreatorLabel = resolveVerifiedIdentityLabel(
    realDefectCreator,
    rememberedDefectCreator,
  );
  const [dueDate, setDueDate] = useState(() => {
    const saved = localStorage.getItem(getDraftKey('construction_defect_draft_dueDate'));
    const hasOpenDraft = localStorage.getItem(getDraftKey('construction_defect_draft_showDefectModal')) === 'true';
    // Preserve a genuinely unfinished open draft across reloads, but never let a
    // closed/stale draft carry an old deadline into a brand-new Defect.
    if (hasOpenDraft && saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
    return getDefaultDefectDueDate();
  });
  const [photoUrl, setPhotoUrl] = useState(() => {
    return localStorage.getItem(getDraftKey('construction_defect_draft_photoUrl')) || '';
  });
  const [afterPhotoUrl, setAfterPhotoUrl] = useState('');
  const suggestedDefectCategory = React.useMemo(() => getSuggestedDefectCategory(description), [description]);

  // Effects to save draft fields
  React.useEffect(() => {
    if (pinPos) {
      safeSetLocalStorageItem(getDraftKey('construction_defect_draft_pinPos'), JSON.stringify(pinPos));
    } else {
      localStorage.removeItem(getDraftKey('construction_defect_draft_pinPos'));
    }
  }, [pinPos, currentProjectId]);

  React.useEffect(() => {
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_showDefectModal'), String(showDefectModal));
  }, [showDefectModal, currentProjectId]);

  React.useEffect(() => {
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_category'), category);
  }, [category, currentProjectId]);

  React.useEffect(() => {
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_description'), description);
  }, [description, currentProjectId]);

  React.useEffect(() => {
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_severity'), severity);
  }, [severity, currentProjectId]);

  React.useEffect(() => {
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_assignedTo'), assignedTo);
  }, [assignedTo, currentProjectId]);

  React.useEffect(() => {
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_dueDate'), dueDate);
  }, [dueDate, currentProjectId]);

  // Legacy photo auto-migration effect for activeDefectDetail
  React.useEffect(() => {
    if (!activeDefectDetail) return;
    const pid = currentProjectId;
    const defectId = activeDefectDetail.id;

    let hasLegacy = false;
    const updated = { ...activeDefectDetail };

    const migrate = async () => {
      if (activeDefectDetail.imageUrl) {
        hasLegacy = true;
        try {
          await savePhotoAttachment(
            {
              projectId: pid,
              entityType: 'defect',
              entityId: defectId,
              category: 'defect_before',
              fileName: 'ảnh_trước_sửa.jpg',
              mimeType: 'image/jpeg',
              fileSize: 0,
            },
            activeDefectDetail.imageUrl
          );
        } catch (_) {}
        updated.imageUrl = undefined;
      }

      if (activeDefectDetail.afterImageUrl) {
        hasLegacy = true;
        try {
          await savePhotoAttachment(
            {
              projectId: pid,
              entityType: 'defect',
              entityId: defectId,
              category: 'defect_after',
              fileName: 'ảnh_sau_sửa.jpg',
              mimeType: 'image/jpeg',
              fileSize: 0,
            },
            activeDefectDetail.afterImageUrl
          );
        } catch (_) {}
        updated.afterImageUrl = undefined;
      }

      if (hasLegacy) {
        setActiveDefectDetail(updated);
        if (onUpdateDefect) {
          onUpdateDefect(updated);
        }
      }
    };

    migrate();
  }, [activeDefectDetail?.id]);

  // V6.2.9: old releases stored the full Base64 camera image in localStorage.
  // That can consume the entire Web Storage quota and make Firestore crash while it tries
  // to write its own `firestore_mutations_*` coordination marker. Migrate the one legacy
  // draft image to IndexedDB PhotoStorage once, then remove the Base64 localStorage copy.
  React.useEffect(() => {
    const legacyKey = getDraftKey('construction_defect_draft_photoUrl');
    let cancelled = false;
    (async () => {
      // Bootstrap may already have moved this large Base64 value from localStorage to
      // ConstructionAppDB before Firebase initialized. Read through asyncStorage so the
      // unsaved draft photo is preserved instead of being discarded just to free quota.
      const migratedLegacy = await getAsyncItem<string>(legacyKey, '').catch(() => '');
      const legacy = photoUrl || localStorage.getItem(legacyKey) || migratedLegacy || '';
      if (!legacy || !legacy.startsWith('data:image/')) return;
      try {
        await savePhotoAttachment(
          {
            projectId: currentProjectId,
            entityType: 'defect',
            entityId: draftDefectId,
            category: 'defect_before',
            fileName: 'ảnh_báo_lỗi_legacy.jpg',
            mimeType: 'image/jpeg',
            fileSize: 0,
          },
          legacy
        );
        await removeAsyncItem(legacyKey).catch(() => {});
        if (!cancelled) setPhotoUrl('');
      } catch (err) {
        console.warn('Không thể chuyển ảnh draft legacy sang PhotoStorage; giữ bản IndexedDB/localStorage để thử lại:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [currentProjectId, draftDefectId]);

  const handleCancelDefectModal = async () => {
    if (draftDefectId) {
      try {
        await deleteEntityPhotos(currentProjectId, 'defect', draftDefectId);
      } catch (_) {}
    }
    const nextDraftId = `defect_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_id'), nextDraftId);
    setDraftDefectId(nextDraftId);

    setShowDefectModal(false);
    setPinPos(null);
    setDescription('');
    setPhotoUrl('');
    setAfterPhotoUrl('');
    setDueDate(getDefaultDefectDueDate());
    
    // Clear draft storage
    localStorage.removeItem(getDraftKey('construction_defect_draft_pinPos'));
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_showDefectModal'), 'false');
    localStorage.removeItem(getDraftKey('construction_defect_draft_category'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_description'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_severity'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_assignedTo'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_dueDate'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_photoUrl'));
  };

  const afterPhotoInputRef = useRef<HTMLInputElement>(null);
  const modalBeforeCameraRef = useRef<HTMLInputElement>(null);
  const modalBeforeGalleryRef = useRef<HTMLInputElement>(null);
  const modalAfterCameraRef = useRef<HTMLInputElement>(null);
  const modalAfterGalleryRef = useRef<HTMLInputElement>(null);

  // Draft Highlight Preview State (Requirement #1: Show highlight region on map BEFORE opening edit modal)
  const [pendingDraftHighlight, setPendingDraftHighlight] = useState<{
    rect?: { x: number; y: number; width: number; height: number };
    points?: Point2D[];
    isPolyline?: boolean;
  } | null>(null);

  // PDF Upload & Convert State (Requirement #3)
  const [isConvertingPdf, setIsConvertingPdf] = useState(false);
  const [floorPlanProcessingKind, setFloorPlanProcessingKind] = useState<'pdf' | 'image' | null>(null);
  const beginFloorPlanFileProcessing = (file: File) => {
    const isPdfFile = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    setFloorPlanProcessingKind(isPdfFile ? 'pdf' : 'image');
    setIsConvertingPdf(true);
  };
  const endFloorPlanFileProcessing = () => {
    setIsConvertingPdf(false);
    setFloorPlanProcessingKind(null);
  };
  const [updatingFloorPlanId, setUpdatingFloorPlanId] = useState<string | null>(null);
  const [showFloorPlanApplyScopeModal, setShowFloorPlanApplyScopeModal] = useState(false);
  const [floorPlanApplyMode, setFloorPlanApplyMode] = useState<'single' | 'multiple'>('single');
  const [floorPlanApplySelectedIds, setFloorPlanApplySelectedIds] = useState<string[]>([]);
  const [floorPlanRangeStartId, setFloorPlanRangeStartId] = useState<string>('');
  const [floorPlanRangeEndId, setFloorPlanRangeEndId] = useState<string>('');
  const updatePlanInputRef = useRef<HTMLInputElement>(null);
  const [showCadAlignmentModal, setShowCadAlignmentModal] = useState(false);
  const [cadAlignmentDraft, setCadAlignmentDraft] = useState<CadAlignment>(DEFAULT_CAD_ALIGNMENT);

  // Room Highlight Modal State
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [countLaunchStageId, setCountLaunchStageId] = useState<string | null>(null);
  const [cach2DrawLaunch, setCach2DrawLaunch] = useState<{roomId:string;category:string;target:string;token:number}|null>(null);
  const [metricCalibrationLaunch, setMetricCalibrationLaunch] = useState<{floorId:string;token:number}|null>(null);
  const [isCountDrawing, setIsCountDrawing] = useState(false);
  const [isShapeDrawing, setIsShapeDrawing] = useState(false);
  const [cach2DrawTool, setCach2DrawTool] = useState<'2point' | 'polygon' | 'freehand'>('2point');
  // Clicking the selected Cách 2 tool again requests a safe close; never switches to calibration.
  const [cach2CloseRequestToken, setCach2CloseRequestToken] = useState(0);
  // Esc must request a safe exit; never clear the selected room before draft confirmation.
  const [cach2ExitToPlanRequestToken, setCach2ExitToPlanRequestToken] = useState(0);
  const selectCach2ToolbarTool = (tool: '2point' | 'polygon' | 'freehand') => {
    if (cach2DrawTool === tool) setCach2CloseRequestToken((token) => token + 1);
    else setCach2DrawTool(tool);
  };
  const [pendingCountRoomReturn, setPendingCountRoomReturn] = useState<{roomId:string;updatedAt:number}|null>(null);
  const [selectedRoomForEdit, setSelectedRoomForEdit] = useState<RoomProgressItem | null>(null);
  const [healthCenterOrphanRepairRoomId, setHealthCenterOrphanRepairRoomId] = useState<string | null>(null);
  const [newRoomClickPos, setNewRoomClickPos] = useState<{ x: number; y: number } | undefined>(undefined);
  const [newRoomRect, setNewRoomRect] = useState<{ x: number; y: number; width: number; height: number } | undefined>(undefined);
  const [newRoomPoints, setNewRoomPoints] = useState<Point2D[] | undefined>(undefined);

  // Drawing Tools State ('freehand' | 'polygon' | '2point' | 'drag' | 'none')
  const [drawTool, setDrawTool] = useState<'freehand' | 'polygon' | '2point' | 'drag' | 'none'>('none');
  const [roomColorMode, setRoomColorMode] = useState<'palette' | 'status'>('palette');
  // Object Snap is optional and OFF by default. Preference is local to the project/device.
  const readSnapPref = (key: string) => {
    try { return localStorage.getItem(getDraftKey(key)) === 'true'; } catch { return false; }
  };
  const [objectSnapEnabled, setObjectSnapEnabled] = useState(() => readSnapPref('room_object_snap_enabled'));
  const [objectSnapMidpoints, setObjectSnapMidpoints] = useState(() => readSnapPref('room_object_snap_midpoints'));
  // PROD CAD function keys; isolated per-project drawing preferences, OFF by default.
  const [cadGridVisible, setCadGridVisible] = useState(() => readSnapPref('room_cad_grid_visible'));
  const [cadGridSnap, setCadGridSnap] = useState(() => readSnapPref('room_cad_grid_snap'));
  const [cadOrtho, setCadOrtho] = useState(() => readSnapPref('room_cad_ortho'));
  const [cadPolar, setCadPolar] = useState(() => readSnapPref('room_cad_polar'));
  const [showFullscreenDisplaySettings, setShowFullscreenDisplaySettings] = useState(false);
  const fullscreenDisplayTriggerRef = useRef<HTMLButtonElement>(null);
  const fullscreenDisplayPopoverRef = useRef<HTMLDivElement>(null);
  const fullscreenDisplayViewportRef = useRef<HTMLDivElement>(null);
  const fullscreenToolbarToolsRef = useRef<HTMLDivElement>(null);
  const [fullscreenDisplayPosition, setFullscreenDisplayPosition] = useState<ReturnType<typeof placeFloorPlanDisplayPopover> | null>(null);
  const toggleFullscreenDisplaySettings = () => {
    if (showFullscreenDisplaySettings) { setShowFullscreenDisplaySettings(false); return; }
    const trigger = fullscreenDisplayTriggerRef.current;
    const viewport = fullscreenDisplayViewportRef.current;
    if (!trigger || !viewport) return;
    setFullscreenDisplayPosition(placeFloorPlanDisplayPopover(
      trigger.getBoundingClientRect(), viewport.getBoundingClientRect(),
    ));
    setShowFullscreenDisplaySettings(true);
  };
  const updateSnapPref = (key: string, enabled: boolean, setter: (value: boolean) => void) => {
    setter(enabled);
    try { localStorage.setItem(getDraftKey(key), String(enabled)); } catch { /* display preference only */ }
  };
  // Project-scoped, device-local display preference; never changes persisted room geometry.
  const readRoomHighlightStrokePercent = () => {
    try {
      const raw = Number(localStorage.getItem(getDraftKey('construction_room_highlight_stroke_percent')));
      return Number.isFinite(raw) && raw >= 50 && raw <= 250 ? raw : 100;
    } catch { return 100; }
  };
  const [roomHighlightStrokePercent, setRoomHighlightStrokePercent] = useState(readRoomHighlightStrokePercent);
  useEffect(() => { setRoomHighlightStrokePercent(readRoomHighlightStrokePercent()); }, [currentProjectId]);
  const updateRoomHighlightStrokePercent = (value: number) => {
    const next = Math.min(250, Math.max(50, value));
    setRoomHighlightStrokePercent(next);
    try { localStorage.setItem(getDraftKey('construction_room_highlight_stroke_percent'), String(next)); } catch { /* local-only preference */ }
  };
  // Display-only, per-project/per-device label preferences; no Firestore or room schema writes.
  const readMapLabelPercent = (key: string) => {
    try {
      const stored = localStorage.getItem(getDraftKey(key));
      if (stored === null) return 100;
      const value = Number(stored);
      return Number.isFinite(value) && value >= 75 && value <= 175 ? value : 100;
    } catch { return 100; }
  };
  const [roomLabelScalePercent, setRoomLabelScalePercent] = useState(() => readMapLabelPercent('construction_room_label_scale_percent'));
  const [defectLabelScalePercent, setDefectLabelScalePercent] = useState(() => readMapLabelPercent('construction_defect_label_scale_percent'));
  useEffect(() => {
    setRoomLabelScalePercent(readMapLabelPercent('construction_room_label_scale_percent'));
    setDefectLabelScalePercent(readMapLabelPercent('construction_defect_label_scale_percent'));
  }, [currentProjectId]);
  const changeMapLabelPercent = (key: string, setValue: (value: number) => void, percent: number) => {
    const value = Math.min(175, Math.max(75, percent));
    setValue(value);
    try { localStorage.setItem(getDraftKey(key), String(value)); } catch { /* device-only setting */ }
  };
  // Drawing is mutually exclusive with selecting/editing existing rooms and Defects.
  const isRoomCreationDrawing = canManageStructure && (viewMode === 'all' || viewMode === 'highlight')
    && (drawTool === 'freehand' || drawTool === 'polygon' || drawTool === '2point');
  const [drawStartPos, setDrawStartPos] = useState<{ x: number; y: number } | null>(null);
  const [drawHoverPos, setDrawHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [objectSnapPreview, setObjectSnapPreview] = useState<RoomSnapCandidate | null>(null);

  // Interactive Drag & Resize Highlight Region State
  const [selectedRoomForDragId, setSelectedRoomForDragId] = useState<string | null>(null);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  useEffect(() => {
    if (!isRoomCreationDrawing) return;
    setSelectedRoomForDragId(null);
    setSelectedRoomIds([]);
    setSelectedDefectIds([]);
    setActiveDefectDetail(null);
    setIsDefectPinPlacementMode(false);
    setRelocatingDefectId(null);
    setTouchMenu(null);
    setClickChoicePos(null);
  }, [isRoomCreationDrawing]);
  const [selectedApartmentIds, setSelectedApartmentIds] = useState<string[]>([]);
  const [selectedFloorIdsForBulk, setSelectedFloorIdsForBulk] = useState<string[]>([]);
  const [isSelectingMultipleFloors, setIsSelectingMultipleFloors] = useState<boolean>(false);
  const [managedSelectedFloorIds, setManagedSelectedFloorIds] = useState<string[]>([]);
  const [managedTargetStructureGroupId, setManagedTargetStructureGroupId] = useState<string>('');
  const [managedDuplicateCopies, setManagedDuplicateCopies] = useState<number>(1);
  const [collapsedManagedStructureGroupIds, setCollapsedManagedStructureGroupIds] = useState<string[]>([]);

  useEffect(() => {
    // Never carry hidden bulk-delete targets across Khu/Khối filters.
    // A filter change is view-only and must not make floors from the previous scope deletable invisibly.
    setSelectedFloorIdsForBulk([]);
    setIsSelectingMultipleFloors(false);
  }, [selectedStructureGroupId]);

  useEffect(() => {
    const validGroupIds = new Set(normalizedStructureConfig.groups.map((group) => group.id));
    setCollapsedManagedStructureGroupIds((current) => current.filter((groupId) => validGroupIds.has(groupId)));
  }, [normalizedStructureConfig.groups]);
  const [copiedRoomsState, setCopiedRoomsState] = useState<RoomProgressItem[]>([]);
  const [copyNotification, setCopyNotification] = useState<string | null>(null);
  const lastPointerMapPosRef = useRef<{ x: number; y: number }>({ x: 50, y: 50 });

  // Touch Context Menu State for Mobile (Long-press)
  interface TouchContextMenuState {
    /** Toolbar Lớp opens a dedicated display-order menu; context gestures keep room actions. */
    mode?: 'layers';
    clientX: number;
    clientY: number;
    room: RoomProgressItem | null;
    rawX: number;
    rawY: number;
  }
  const [touchMenu, setTouchMenu] = useState<TouchContextMenuState | null>(null);
  
  const touchHoldTimerRef = useRef<any>(null);
  const touchStartPosRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const isLongPressActiveRef = useRef<boolean>(false);

  const handleContextMenuOnRoom = (e: React.MouseEvent, room: RoomProgressItem) => {
    if (isRoomCreationDrawing) { e.preventDefault(); return; }
    e.preventDefault();
    e.stopPropagation();
    if (!canManageStructure) {
      setTouchMenu(null);
      return;
    }
    if (!imageContainerRef.current) return;
    const { x: rawX, y: rawY } = getMappedCoordinates(e, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));
    setTouchMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      room,
      rawX: x,
      rawY: y
    });
  };

  const handleContextMenuOnBg = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isRoomCreationDrawing) return;
    if (!canManageStructure) {
      setTouchMenu(null);
      return;
    }
    if (!imageContainerRef.current) return;
    const { x: rawX, y: rawY } = getMappedCoordinates(e, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));
    setTouchMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      room: null,
      rawX: x,
      rawY: y
    });
  };

  const handleCopyRoom = async (room: RoomProgressItem) => {
    if (!canManageStructure) return;
    let selectedToCopy: RoomProgressItem[] = [room];
    if (selectedRoomIds.includes(room.id) && selectedRoomIds.length > 1) {
      selectedToCopy = roomProgressList.filter(r => selectedRoomIds.includes(r.id));
    }
    setCopiedRoomsState(selectedToCopy);
    setTouchMenu(null);
    setCopyNotification(`📋 Đã copy ${selectedToCopy.length > 1 ? `${selectedToCopy.length} căn` : `căn "${room.roomName}"`}! Bấm "Dán" để chèn vào mặt bằng.`);
    setTimeout(() => setCopyNotification(null), 3500);
  };

  const floorPlansInSavedOrder = React.useMemo(
    () => floorPlans
      .map((floor, index) => ({ floor, index }))
      .sort((a, b) => Number(a.floor.order ?? a.index) - Number(b.floor.order ?? b.index))
      .map(({ floor }) => floor),
    [floorPlans],
  );

  const managementFloorPlans = React.useMemo(() => {
    if (!normalizedStructureConfig.enabled) return floorPlansInSavedOrder;
    const grouped = normalizedStructureConfig.groups.flatMap((group) =>
      floorPlansInSavedOrder.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === group.id)
    );
    const included = new Set(grouped.map((floor) => floor.id));
    return [...grouped, ...floorPlansInSavedOrder.filter((floor) => !included.has(floor.id))];
  }, [floorPlansInSavedOrder, normalizedStructureConfig]);

  // Pure in-memory grouping: showing shared/independent drawings must never add a
  // Firestore read. Prefer the explicit immutable asset id, with storagePath as a
  // compatibility key for legacy duplicated floors created before assetId existed.
  const floorPlanAssetGroups = React.useMemo(() => {
    const groups = new Map<string, FloorPlan[]>();
    const keyFor = (plan: FloorPlan) => {
      const assetId = String(plan.imageAssetId || '').trim();
      if (assetId) return `asset:${assetId}`;
      const storagePath = String(plan.storagePath || '').trim();
      if (storagePath) return `storage:${storagePath}`;
      const cloudFileId = String(plan.cloudFileId || plan.driveFileId || '').trim();
      if (cloudFileId) return `cloud:${cloudFileId}`;
      return `floor:${plan.id}`;
    };
    floorPlans.forEach((plan) => {
      const key = keyFor(plan);
      const rows = groups.get(key) || [];
      rows.push(plan);
      groups.set(key, rows);
    });
    return { groups, keyFor };
  }, [floorPlans]);

  const getFloorPlanAssetGroupInfo = React.useCallback((plan: FloorPlan) => {
    const key = floorPlanAssetGroups.keyFor(plan);
    const rows = floorPlanAssetGroups.groups.get(key) || [plan];
    const hasCloudPointer = Boolean(
      String(plan.imageAssetId || '').trim()
      || String(plan.storagePath || '').trim()
      || String(plan.cloudFileId || plan.driveFileId || '').trim()
    );
    return {
      shared: hasCloudPointer && rows.length > 1,
      count: rows.length,
      floorNames: rows.map((row) => row.floorName),
    };
  }, [floorPlanAssetGroups]);

  const getSavedFloorsForGroup = (groupId: string) =>
    floorPlansInSavedOrder.filter((floor) =>
      !normalizedStructureConfig.enabled || resolveFloorStructureGroupId(floor, normalizedStructureConfig) === groupId
    );

  const persistFloorOrder = (nextFloors: FloorPlan[]) => {
    if (onReorderFloorPlans) {
      onReorderFloorPlans(nextFloors);
      return;
    }
  };

  const moveFloorWithinGroup = (floorId: string, direction: 'up' | 'down') => {
    const target = floorPlansInSavedOrder.find((floor) => floor.id === floorId);
    if (!target) return;
    const groupId = normalizedStructureConfig.enabled
      ? resolveFloorStructureGroupId(target, normalizedStructureConfig)
      : '__all__';
    const groupFloors = normalizedStructureConfig.enabled
      ? getSavedFloorsForGroup(groupId)
      : floorPlansInSavedOrder;
    const index = groupFloors.findIndex((floor) => floor.id === floorId);
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= groupFloors.length) return;
    const reorderedGroup = [...groupFloors];
    const [moved] = reorderedGroup.splice(index, 1);
    reorderedGroup.splice(targetIndex, 0, moved);

    if (!normalizedStructureConfig.enabled) {
      if (onReorderFloorPlans) persistFloorOrder(reorderedGroup);
      else onMoveFloorPlan?.(floorId, direction === 'up' ? 'left' : 'right');
      return;
    }

    const nextByGroup = new Map<string, FloorPlan[]>();
    normalizedStructureConfig.groups.forEach((group) => {
      nextByGroup.set(
        group.id,
        group.id === groupId ? reorderedGroup : getSavedFloorsForGroup(group.id),
      );
    });
    const flattened = normalizedStructureConfig.groups.flatMap((group) => nextByGroup.get(group.id) || []);
    const included = new Set(flattened.map((floor) => floor.id));
    const next = [...flattened, ...floorPlansInSavedOrder.filter((floor) => !included.has(floor.id))];
    if (onReorderFloorPlans) persistFloorOrder(next);
    else onMoveFloorPlan?.(floorId, direction === 'up' ? 'left' : 'right');
  };

  const moveSelectedFloorsWithinGroups = (direction: 'up' | 'down' | 'top' | 'bottom') => {
    if (!onReorderFloorPlans || managedSelectedFloorIds.length === 0) return;
    const selectedSet = new Set(managedSelectedFloorIds);
    const reorderGroup = (items: FloorPlan[]) => {
      const next = [...items];
      if (direction === 'top') {
        return [
          ...next.filter((floor) => selectedSet.has(floor.id)),
          ...next.filter((floor) => !selectedSet.has(floor.id)),
        ];
      }
      if (direction === 'bottom') {
        return [
          ...next.filter((floor) => !selectedSet.has(floor.id)),
          ...next.filter((floor) => selectedSet.has(floor.id)),
        ];
      }
      if (direction === 'up') {
        for (let index = 1; index < next.length; index += 1) {
          if (selectedSet.has(next[index].id) && !selectedSet.has(next[index - 1].id)) {
            [next[index - 1], next[index]] = [next[index], next[index - 1]];
          }
        }
        return next;
      }
      for (let index = next.length - 2; index >= 0; index -= 1) {
        if (selectedSet.has(next[index].id) && !selectedSet.has(next[index + 1].id)) {
          [next[index], next[index + 1]] = [next[index + 1], next[index]];
        }
      }
      return next;
    };

    const next = normalizedStructureConfig.enabled
      ? normalizedStructureConfig.groups.flatMap((group) => reorderGroup(getSavedFloorsForGroup(group.id)))
      : reorderGroup(floorPlansInSavedOrder);
    const included = new Set(next.map((floor) => floor.id));
    const complete = [...next, ...floorPlansInSavedOrder.filter((floor) => !included.has(floor.id))];
    persistFloorOrder(complete);
  };

  const toggleManagedStructureGroupCollapsed = (groupId: string) => {
    setCollapsedManagedStructureGroupIds((current) =>
      current.includes(groupId) ? current.filter((id) => id !== groupId) : [...current, groupId]
    );
  };

  const collapseAllManagedStructureGroups = () => {
    setCollapsedManagedStructureGroupIds(normalizedStructureConfig.groups.map((group) => group.id));
  };

  const expandAllManagedStructureGroups = () => {
    setCollapsedManagedStructureGroupIds([]);
  };

  const changeFloorStructureGroupStable = (floorId: string, nextGroupId: string) => {
    const target = floorPlansInSavedOrder.find((floor) => floor.id === floorId);
    if (!target || !normalizedStructureConfig.groups.some((group) => group.id === nextGroupId)) return;
    const currentGroupId = resolveFloorStructureGroupId(target, normalizedStructureConfig);
    if (currentGroupId === nextGroupId) return;

    if (onReorderFloorPlans) {
      const changedTarget = { ...target, structureGroupId: nextGroupId };
      const withoutTarget = floorPlansInSavedOrder.filter((floor) => floor.id !== floorId);
      const next = normalizedStructureConfig.groups.flatMap((group) => {
        const groupFloors = withoutTarget.filter((floor) =>
          resolveFloorStructureGroupId(floor, normalizedStructureConfig) === group.id
        );
        return group.id === nextGroupId ? [...groupFloors, changedTarget] : groupFloors;
      });
      const included = new Set(next.map((floor) => floor.id));
      persistFloorOrder([...next, ...withoutTarget.filter((floor) => !included.has(floor.id))]);
      return;
    }

    // Legacy callback fallback keeps IDs/links intact even when reorder callback is unavailable.
    onUpdateFloorPlan?.(floorId, { structureGroupId: nextGroupId });
  };

  const moveSelectedFloorsToStructureGroupStable = async (floorIds: string[], nextGroupId: string) => {
    if (!normalizedStructureConfig.enabled || floorIds.length === 0) return;
    const targetGroup = normalizedStructureConfig.groups.find((group) => group.id === nextGroupId);
    if (!targetGroup) return;

    const selectedSet = new Set(floorIds);
    const selectedInSavedOrder = floorPlansInSavedOrder.filter((floor) => selectedSet.has(floor.id));
    if (selectedInSavedOrder.length === 0) return;

    const confirmed = await confirmAsync(
      `Chuyển ${selectedInSavedOrder.length} tầng sang ${targetGroup.name}?\n\nChỉ thay Khu/Khối và thứ tự hiển thị của các tầng được chọn. floorId, Căn / Phòng, Defect, Quân số, Checklist, khối lượng, ảnh mặt bằng và lịch sử vẫn giữ nguyên.`,
      {
        title: 'Chuyển Khu/Khối',
        confirmLabel: `Chuyển ${selectedInSavedOrder.length} tầng`,
      },
    );
    if (!confirmed) return;

    if (onBulkMoveFloorPlansToStructureGroup) {
      onBulkMoveFloorPlansToStructureGroup(selectedInSavedOrder.map((floor) => floor.id), nextGroupId);
    } else if (onReorderFloorPlans) {
      const selectedMoved = selectedInSavedOrder.map((floor) => ({ ...floor, structureGroupId: nextGroupId }));
      const remaining = floorPlansInSavedOrder.filter((floor) => !selectedSet.has(floor.id));
      const grouped = normalizedStructureConfig.groups.flatMap((group) => {
        const groupFloors = remaining.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === group.id);
        return group.id === nextGroupId ? [...groupFloors, ...selectedMoved] : groupFloors;
      });
      const included = new Set(grouped.map((floor) => floor.id));
      persistFloorOrder([...grouped, ...remaining.filter((floor) => !included.has(floor.id))]);
    } else {
      selectedInSavedOrder.forEach((floor) => onUpdateFloorPlan?.(floor.id, { structureGroupId: nextGroupId }));
    }

    setManagedSelectedFloorIds([]);
    setManagedTargetStructureGroupId('');
  };

  const clearManagedFloorSelection = () => {
    setManagedSelectedFloorIds([]);
    setManagedTargetStructureGroupId('');
    setManagedDuplicateCopies(1);
  };

  const duplicateManagedFloors = async () => {
    const selectedSet = new Set(managedSelectedFloorIds);
    const selectedFloors = managementFloorPlans.filter((floor) => selectedSet.has(floor.id));
    if (selectedFloors.length === 0 || !onDuplicateFloorPlan) return;

    const copies = Math.max(1, Math.min(20, Math.floor(Number(managedDuplicateCopies) || 1)));
    const totalNewFloors = selectedFloors.length * copies;
    if (totalNewFloors > 50) {
      alert('Mỗi lần chỉ được tạo tối đa 50 tầng mới. Hãy giảm số tầng chọn hoặc số bản nhân.');
      return;
    }

    const confirmed = await confirmAsync(
      `Nhân bản ${selectedFloors.length} tầng × ${copies} bản = ${totalNewFloors} tầng mới?\n\nMỗi bản sao sinh floorId/Căn-Phòng/Checklist ID mới, giữ Khu/Khối và bản vẽ mẫu; tiến độ về trạng thái ban đầu và KHÔNG sao chép Defect, quân số, giao dịch kho hay lịch sử thực tế.`,
      {
        title: 'Nhân bản tầng đã chọn',
        confirmLabel: `Tạo ${totalNewFloors} tầng`,
      },
    );
    if (!confirmed) return;

    const usedNames: string[] = floorPlans.map((floor) => floor.floorName);
    selectedFloors.forEach((floor) => {
      const names = buildFloorDuplicateNames(floor.floorName, copies, usedNames);
      names.forEach((name) => {
        usedNames.push(name);
        onDuplicateFloorPlan(floor.id, name);
      });
    });
    clearManagedFloorSelection();
  };

  const deleteManagedFloors = async () => {
    const selectedSet = new Set(managedSelectedFloorIds);
    const selectedFloors = managementFloorPlans.filter((floor) => selectedSet.has(floor.id));
    if (selectedFloors.length === 0) return;
    if (selectedFloors.length >= floorPlans.length) {
      alert('Không thể xóa toàn bộ mặt bằng. Dự án cần duy trì ít nhất 1 tầng.');
      return;
    }

    const ids = selectedFloors.map((floor) => floor.id);
    const idSet = new Set(ids);
    const nameSet = new Set(selectedFloors.map((floor) => floor.floorName));
    const roomCount = roomProgressList.filter((room) => idSet.has(room.floorId) && isOperationalFloorRecord(room)).length;
    const defectCount = defects.filter((defect) => idSet.has(defect.floorId) || nameSet.has(defect.floorName)).length;
    const checklistCount = checklistItems.filter((item) => idSet.has(item.floorId || '') || nameSet.has(item.floorName)).length;

    const confirmed = await confirmAsync(
      `Xóa ${selectedFloors.length} tầng đã chọn?\n\n• ${roomCount} Căn / Phòng của các tầng này sẽ bị xóa.\n• ${defectCount} Defect và ${checklistCount} Checklist được giữ làm lịch sử nhưng bỏ liên kết khỏi tầng.\n• Khối lượng và nhật ký đội được giữ lại, chỉ tháo liên kết tới tầng đã xóa.\n• Dự án vẫn giữ ít nhất 1 tầng.`,
      {
        title: 'Xóa nhiều tầng',
        confirmLabel: `Xóa ${selectedFloors.length} tầng`,
      },
    );
    if (!confirmed) return;

    if (idSet.has(selectedFloorId)) {
      const nextFloor = floorPlans.find((floor) => !idSet.has(floor.id));
      if (nextFloor) setSelectedFloorId(nextFloor.id);
    }
    if (onDeleteMultipleFloorPlans) onDeleteMultipleFloorPlans(ids);
    else ids.forEach((id) => onDeleteFloorPlan?.(id));
    clearManagedFloorSelection();
  };

  const confirmStructureEnabledChange = async (nextEnabled: boolean) => {
    if (!onStructureConfigChange || nextEnabled === normalizedStructureConfig.enabled) return;
    const groupCount = normalizedStructureConfig.groups.length;
    const floorCount = floorPlans.length;
    const defaultGroup = normalizedStructureConfig.groups.find((group) => group.id === normalizedStructureConfig.defaultGroupId)
      || normalizedStructureConfig.groups[0];

    if (nextEnabled) {
      const confirmed = await confirmAsync(
        `Bật Khu / Khối chỉ bật lớp phân nhóm hiển thị; không đổi floorId, tên tầng, Căn / Phòng, Defect, Quân số, Checklist, khối lượng hoặc ảnh mặt bằng.\n\nDự án hiện có ${floorCount} tầng. Tầng từ dữ liệu cũ (legacy) chưa có Khu / Khối rõ ràng sẽ hiển thị trong “${defaultGroup?.name || 'Khu mặc định'}”; dữ liệu tầng không bị chuyển đổi (migration) hoặc đổi ID.`,
        { title: 'Bật Khu/Khối', confirmLabel: 'Bật Khu/Khối' },
      );
      if (!confirmed) return;
    } else {
      const confirmed = await confirmAsync(
        `Tắt Khu/Khối chỉ ẩn phân nhóm, không gộp/xóa dữ liệu. Các liên kết tầng, căn, Defect, quân số và khối lượng vẫn giữ nguyên.\n\nDự án đang có ${groupCount} Khu/Khối, ${floorCount} tầng. Sau khi tắt, danh sách tầng sẽ hiển thị chung nhưng dữ liệu phân nhóm vẫn được lưu để khi bật lại trở về đúng Khu/Khối cũ.`,
        { title: 'Tắt Khu/Khối', confirmLabel: 'Tắt và giữ nguyên dữ liệu' },
      );
      if (!confirmed) return;
    }

    onStructureConfigChange(normalizeStructureGroupConfig({ ...normalizedStructureConfig, enabled: nextEnabled }));
    setManagedSelectedFloorIds([]);
    setManagedTargetStructureGroupId('');
   
  };

  const applyGroupQuickSort = (key: 'name' | 'floors', order: 'asc' | 'desc') => {
    if (!onStructureConfigChange) return;
    const floorCount = (groupId: string) =>
      floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === groupId).length;
    const nextGroups = [...normalizedStructureConfig.groups].sort((a, b) => {
      const comparison = key === 'name'
        ? a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' })
        : floorCount(a.id) - floorCount(b.id);
      return order === 'asc' ? comparison : -comparison;
    }).map((group, index) => ({ ...group, order: index }));
    setGroupSortBy(key);
    setGroupSortOrder(order);
    onStructureConfigChange(normalizeStructureGroupConfig({ ...normalizedStructureConfig, groups: nextGroups }));
  };

  const moveStructureGroup = (groupId: string, direction: 'up' | 'down') => {
    if (!onStructureConfigChange) return;
    const groups = [...normalizedStructureConfig.groups];
    const index = groups.findIndex((group) => group.id === groupId);
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= groups.length) return;
    const [moved] = groups.splice(index, 1);
    groups.splice(targetIndex, 0, moved);
    onStructureConfigChange(normalizeStructureGroupConfig({
      ...normalizedStructureConfig,
      groups: groups.map((group, groupIndex) => ({ ...group, order: groupIndex })),
    }));
    setGroupSortBy('none');
    setGroupSortOrder('asc');
  };

  const applyFloorQuickSortWithinGroups = (key: 'name' | 'rooms' | 'defects', order: 'asc' | 'desc') => {
    const roomCount = (floorId: string) => roomProgressList.filter((room) => room.floorId === floorId && isOperationalFloorRecord(room)).length;
    const defectCount = (floorId: string) => defects.filter((defect) => defect.floorId === floorId).length;
    const sortFloors = (items: FloorPlan[]) => [...items].sort((a, b) => {
      let comparison = 0;
      if (key === 'name') comparison = a.floorName.localeCompare(b.floorName, 'vi', { numeric: true, sensitivity: 'base' });
      else if (key === 'rooms') comparison = roomCount(a.id) - roomCount(b.id);
      else comparison = defectCount(a.id) - defectCount(b.id);
      return order === 'asc' ? comparison : -comparison;
    });

    const next = normalizedStructureConfig.enabled
      ? normalizedStructureConfig.groups.flatMap((group) => sortFloors(getSavedFloorsForGroup(group.id)))
      : sortFloors(floorPlansInSavedOrder);
    const included = new Set(next.map((floor) => floor.id));
    const complete = [...next, ...floorPlansInSavedOrder.filter((floor) => !included.has(floor.id))];
    setFloorSortBy(key);
    setFloorSortOrder(order);
    persistFloorOrder(complete);
  };

  const orphanedRooms = React.useMemo(() => {
    return roomProgressList.filter((r) => !floorPlans.some((fp) => fp.id === r.floorId));
  }, [roomProgressList, floorPlans]);

  const handleDeleteAllOrphanedRooms = async () => {
    if (!canManageStructure || orphanedRooms.length === 0) return;
    setConfirmDeleteOrphanedModal(true);
  };

  const handleConfirmDeleteAllOrphaned = () => {
    if (!canManageStructure) return;
    if (onDeleteMultipleRoomProgress) {
      onDeleteMultipleRoomProgress(orphanedRooms.map(r => r.id));
    } else {
      orphanedRooms.forEach((r) => {
        if (onDeleteRoomProgress) {
          onDeleteRoomProgress(r.id);
        }
      });
    }
    setConfirmDeleteOrphanedModal(false);
  };

  const handlePasteRoom = (targetX: number, targetY: number, overwrite = false) => {
    if (!canManageStructure || copiedRoomsState.length === 0 || !activeFloor) return;
    
    // Find bounding box center of all copied rooms
    let minX = 100, minY = 100, maxX = 0, maxY = 0;
    copiedRoomsState.forEach(room => {
      if (room.points && room.points.length > 0) {
        room.points.forEach(p => {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        });
      } else {
        if (room.x < minX) minX = room.x;
        if (room.x + (room.width || 20) > maxX) maxX = room.x + (room.width || 20);
        if (room.y < minY) minY = room.y;
        if (room.y + (room.height || 15) > maxY) maxY = room.y + (room.height || 15);
      }
    });

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const dx = targetX - centerX;
    const dy = targetY - centerY;

    const newPastedIds: string[] = [];

    const pendingRooms: RoomProgressItem[] = [];
    const planPaste = () => copiedRoomsState.forEach((room) => {
      let newX = Math.min(100 - (room.width || 20), Math.max(0, room.x + dx));
      let newY = Math.min(100 - (room.height || 15), Math.max(0, room.y + dy));
      let newPoints = undefined;

      if (room.points && room.points.length > 0) {
        newPoints = room.points.map((p) => ({
          x: Math.min(100, Math.max(0, Math.round((p.x + dx) * 10) / 10)),
          y: Math.min(100, Math.max(0, Math.round((p.y + dy) * 10) / 10)),
        }));
        let newMinX = 100, newMinY = 100;
        newPoints.forEach((p) => {
          if (p.x < newMinX) newMinX = p.x;
          if (p.y < newMinY) newMinY = p.y;
        });
        newX = Math.round(newMinX * 10) / 10;
        newY = Math.round(newMinY * 10) / 10;
      } else {
        newX = Math.round(newX * 10) / 10;
        newY = Math.round(newY * 10) / 10;
      }

      // Format clean duplicate name or keep exact name if overwriting
      let newName = room.roomName;
      if (!overwrite) {
        if (newName.includes('(Bản sao')) {
          const match = newName.match(/\(Bản sao\s*(\d*)\)/);
          if (match) {
            const num = match[1] ? parseInt(match[1], 10) + 1 : 2;
            newName = newName.replace(/\(Bản sao\s*\d*\)/, `(Bản sao ${num})`);
          } else {
            newName = `${newName} (Bản sao)`;
          }
        } else {
          newName = `${newName} (Bản sao)`;
        }
      }

      // Check for an existing room of the same name on this floor to overwrite
      const existingRoom = overwrite
        ? floorRooms.find((r) => r.roomName.trim().toLowerCase() === room.roomName.trim().toLowerCase())
        : undefined;

      const generatedId = existingRoom ? existingRoom.id : createEntityId('ROOM');
      if (newPastedIds.includes(generatedId)) throw Error('Nhiều căn trùng đích dán đè. Chưa lưu căn nào.');
      newPastedIds.push(generatedId);
      const clonedStages = room.subItems?.map(subItem => ({ ...subItem, id: createEntityId('sub-custom') }));
      const formulaFields = prepareRoomPasteFormulaFields(room, clonedStages, existingRoom, activeFloor.id,
        (category, floorId) => resolveRoomFormulaCategoryId(category, workVolumes, floorId));

      const newRoom: RoomProgressItem = {
        id: generatedId,
        floorId: activeFloor.id,
        roomName: newName,
        x: newX,
        y: newY,
        width: room.width || 20,
        height: room.height || 15,
        frameStatus: room.frameStatus,
        boardStatus: room.boardStatus,
        frameInspectionStatus: room.frameInspectionStatus,
        boardInspectionStatus: room.boardInspectionStatus,
        inspectionStatus: room.inspectionStatus,
        inspectorName: room.inspectorName,
        notes: room.notes,
        assignedTeam: room.assignedTeam,
        targetFrameDate: room.targetFrameDate,
        targetBoardDate: room.targetBoardDate,
        points: newPoints,
        workCategory: room.workCategory,
        categoryVolumes: room.categoryVolumes ? { ...room.categoryVolumes } : undefined,
        subItems: clonedStages,
        ...formulaFields,
        workVolume: room.workVolume,
        volumeUnit: room.volumeUnit,
        isPolyline: room.isPolyline,
        color: room.color,
        updatedAt: Date.now()
      };
      
      pendingRooms.push(formulaFields.quantityFormulaSettings
        ? recalculateLinkedRoomQuantities(newRoom, activeFloor, workVolumes) : newRoom);
    });
    try {
      planPaste();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
      return;
    }
    // Plan every room before writing any room: a rejected formula must not leave a partial paste.
    pendingRooms.forEach(room => onSaveRoomProgress(room));

    if (newPastedIds.length > 0) {
      const lastId = newPastedIds[newPastedIds.length - 1];
      setSelectedRoomForDragId(lastId);
      setSelectedRoomIds(newPastedIds);
      setCopyNotification(
        overwrite
          ? `🎉 Đã dán đè/cập nhật thành công ${newPastedIds.length} căn!`
          : `🎉 Đã dán thành công ${newPastedIds.length} căn mới!`
      );
      setTimeout(() => setCopyNotification(null), 3500);
    }

    setTouchMenu(null);
  };

  const handleDeleteRoom = (room: RoomProgressItem) => {
    if (!canManageStructure) return;
    setDeletingRoomTarget({ id: room.id, name: room.roomName });
    setTouchMenu(null);
  };

  const handleRoomTouchStart = (e: React.TouchEvent, room: RoomProgressItem) => {
    if (isRoomCreationDrawing) return;
    e.stopPropagation();
    // When Add/Move Defect is armed, room long-press/edit behavior must never
    // compete with the pin placement click that follows this touch gesture.
    if (isDefectPinPlacementMode || relocatingDefectId) return;
    if (!canManageStructure || e.touches.length !== 1) return;
    
    const touch = e.touches[0];
    const clientX = touch.clientX;
    const clientY = touch.clientY;
    touchStartPosRef.current = { clientX, clientY };
    isLongPressActiveRef.current = false;

    if (!imageContainerRef.current) return;
    const { x: rawX, y: rawY } = getMappedCoordinates(touch, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));

    if (touchHoldTimerRef.current) clearTimeout(touchHoldTimerRef.current);
    touchHoldTimerRef.current = setTimeout(() => {
      isLongPressActiveRef.current = true;
      if (navigator.vibrate) {
        try { navigator.vibrate(50); } catch {}
      }
      setTouchMenu({
        clientX,
        clientY,
        room,
        rawX: x,
        rawY: y
      });
    }, 2000); // 2s deliberate long-press
  };

  const handleRoomTouchMove = (e: React.TouchEvent) => {
    if (!touchStartPosRef.current) return;
    const touch = e.touches[0];
    const dx = touch.clientX - touchStartPosRef.current.clientX;
    const dy = touch.clientY - touchStartPosRef.current.clientY;
    if (dx * dx + dy * dy > 144) { // >12px cancels long-press so pan/zoom wins
      if (touchHoldTimerRef.current) {
        clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
    }
  };

  const handleRoomTouchEnd = (e: React.TouchEvent) => {
    if (touchHoldTimerRef.current) {
      clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
    if (isLongPressActiveRef.current) {
      e.preventDefault();
      isLongPressActiveRef.current = false;
    }
    touchStartPosRef.current = null;
  };

  const handleBgTouchStart = (e: React.TouchEvent) => {
    // Paste Căn / Phòng by touch belongs only to Căn / Phòng mode.
    if (viewMode !== 'highlight') return;
    if (drawTool !== 'none' && drawTool !== 'drag') return;
    if (e.touches.length !== 1) return;

    const touch = e.touches[0];
    const clientX = touch.clientX;
    const clientY = touch.clientY;
    touchStartPosRef.current = { clientX, clientY };
    isLongPressActiveRef.current = false;

    if (!imageContainerRef.current) return;
    const { x: rawX, y: rawY } = getMappedCoordinates(touch, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));

    if (touchHoldTimerRef.current) clearTimeout(touchHoldTimerRef.current);
    touchHoldTimerRef.current = setTimeout(() => {
      isLongPressActiveRef.current = true;
      if (navigator.vibrate) {
        try { navigator.vibrate(50); } catch {}
      }
      setTouchMenu({
        clientX,
        clientY,
        room: null,
        rawX: x,
        rawY: y
      });
    }, 2000); // 2s deliberate long-press
  };

  const handleBgTouchMove = (e: React.TouchEvent) => {
    if (!touchStartPosRef.current) return;
    const touch = e.touches[0];
    const dx = touch.clientX - touchStartPosRef.current.clientX;
    const dy = touch.clientY - touchStartPosRef.current.clientY;
    if (dx * dx + dy * dy > 144) { // >12px cancels long-press so pan/zoom wins
      if (touchHoldTimerRef.current) {
        clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
    }
  };

  const handleBgTouchEnd = (e: React.TouchEvent) => {
    if (touchHoldTimerRef.current) {
      clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
    if (isLongPressActiveRef.current) {
      e.preventDefault();
      isLongPressActiveRef.current = false;
    }
    touchStartPosRef.current = null;
  };

  const commitDefectMapPlacement = (x: number, y: number): boolean => {
    if (!canEditDefects) return false;

    if (relocatingDefectId) {
      const defect = defects.find((item) => item.id === relocatingDefectId && !item.archivedAt && !(item as any)?.deleted && !item.deletedAt);
      if (!defect || !activeFloor || !onUpdateDefect) {
        setRelocatingDefectId(null);
        setCopyNotification('Không thể di chuyển Defect vì dữ liệu mục tiêu không còn sẵn sàng.');
        window.setTimeout(() => setCopyNotification(null), 2200);
        return true;
      }
      if (lockedDefectIds.has(defect.id)) {
        setRelocatingDefectId(null);
        setCopyNotification('🔒 Defect đang khóa vị trí. Mở khóa trước khi di chuyển ghim.');
        window.setTimeout(() => setCopyNotification(null), 2200);
        return true;
      }

      const placement = getCandidateTeamsForDefect(
        { x, y },
        floorRooms,
        roomProgressList,
        teams
      );
      const roomAtPoint = placement.roomAtPos;
      // A moved pin should follow the destination room's durable team link first.
      // This also covers legacy rooms where teamId exists but assignedTeam is blank,
      // and rooms with exactly one uniquely assigned sub-item team.
      const preferredTeam = String(placement.roomAtPosTeam || defect.assignedTo || '').trim();
      const linkage = resolveDefectLinkageFromSelection(
        { x, y },
        preferredTeam,
        floorRooms,
        teams
      );
      const updated: DefectItem = {
        ...defect,
        floorId: activeFloor.id,
        floorName: activeFloor.floorName,
        x,
        y,
        ...linkage,
      };
      onUpdateDefect(updated);
      setSelectedDefectIds([defect.id]);
      setRelocatingDefectId(null);
      setCopyNotification(`📍 Đã di chuyển ${getDefectShortCode(defect.id)}${roomAtPoint ? ` vào ${roomAtPoint.roomName}` : ''}.`);
      window.setTimeout(() => setCopyNotification(null), 2200);
      return true;
    }

    if (isDefectPinPlacementMode) {
      setIsRoomPinPlacementMode(false);
      setIsDefectPinPlacementMode(false);
      openDefectModalForPin(x, y);
      return true;
    }

    return false;
  };

  const tryHandleDefectPlacementEvent = (e: React.MouseEvent | React.PointerEvent): boolean => {
    if (!isDefectPinPlacementMode && !relocatingDefectId) return false;
    if (!imageContainerRef.current) return false;
    e.stopPropagation();
    const { x: rawX, y: rawY } = getMappedCoordinates(e, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));
    lastPointerMapPosRef.current = { x, y };
    return commitDefectMapPlacement(x, y);
  };

  const handleRoomSelectClick = (e: React.MouseEvent | React.PointerEvent, room: RoomProgressItem) => {
    if (isRoomCreationDrawing) return;
    if (tryHandleDefectPlacementEvent(e)) return;
    e.stopPropagation();
    if (touchHoldTimerRef.current) {
      clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
    setTouchMenu(null);
    setHoveredRoomId(null);
    setClickChoicePos(null);

    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      setSelectedRoomIds((prev) => {
        const exists = prev.includes(room.id);
        let updated;
        if (exists) {
          updated = prev.filter(id => id !== room.id);
        } else {
          updated = [...prev, room.id];
        }
        setSelectedRoomForDragId(updated.length > 0 ? updated[updated.length - 1] : null);
        return updated;
      });
    } else {
      setSelectedRoomIds((prev) => {
        if (prev.length === 1 && prev[0] === room.id) {
          setSelectedRoomForDragId(null);
          return [];
        }
        setSelectedRoomForDragId(room.id);
        return [room.id];
      });
    }
  };

  const [activeDragHandle, setActiveDragHandle] = useState<
    'move' | 'rotate' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e' | number | null
  >(null);
  const [rotationPreview, setRotationPreview] = useState<{ roomId: string; degrees: number } | null>(null);
  const [dragStartInfo, setDragStartInfo] = useState<{
    mouseX: number;
    mouseY: number;
    room: RoomProgressItem;
    rooms?: RoomProgressItem[];
    rotationStartAngle?: number;
    rotationAspect?: number;
  } | null>(null);



  // Freehand Drawing Live State
  const [isFreehandDrawing, setIsFreehandDrawing] = useState(false);
  const [freehandPoints, setFreehandPoints] = useState<Point2D[]>([]);
  const lastDrawingPointerTypeRef = useRef('mouse');

  // Polygon Point-by-Point Drawing State
  const [polygonPoints, setPolygonPoints] = useState<Point2D[]>([]);

  // Redraw existing room highlight using 2 points state
  const [redrawingRoomTarget, setRedrawingRoomTarget] = useState<RoomProgressItem | null>(null);

  // RC2.2.5: fail closed on role downgrade/switch. Structural state can be left armed
  // by an ADMIN session; EDITOR/VIEWER must never inherit those destructive controls.
  React.useEffect(() => {
    if (canManageStructure) return;
    setIsRoomPinPlacementMode(false);
    setDrawTool('none');
    setDrawStartPos(null);
    setDrawHoverPos(null);
    setPolygonPoints([]);
    setFreehandPoints([]);
    setPendingDraftHighlight(null);
    setRedrawingRoomTarget(null);
    setSelectedRoomForDragId(null);
    setSelectedRoomIds([]);
    setSelectedApartmentIds([]);
    setCopiedRoomsState([]);
    setClickChoicePos(null);
    setTouchMenu(null);
    setShowManageFloorsModal(false);
    setShowQuickAddFloorModal(false);
    setShowAddFloorModal(false);
    setShowFloorPlanApplyScopeModal(false);
    setFloorPlanApplyMode('single');
    setFloorPlanApplySelectedIds([]);
    setUpdatingFloorPlanId(null);
    setEditingFloorId(null);
    setInlineEditingFloorId(null);
    setDuplicatingFloorTarget(null);
    setDeletingFloorTarget(null);
    setDeletingRoomTarget(null);
    setConfirmDeleteOrphanedModal(false);
    setPendingSmartPdfImport(null);
  }, [canManageStructure]);
  const [is2PointDragging, setIs2PointDragging] = useState(false);

  const handleStartRedraw2Point = (room: RoomProgressItem, tool: 'freehand' | 'polygon' | '2point' = '2point') => {
    if (lockedRoomIds.has(room.id)) {
      setCopyNotification('🔒 Căn / Phòng đang khóa vị trí. Mở khóa trước khi vẽ lại vùng.');
      window.setTimeout(() => setCopyNotification(null), 2200);
      return;
    }
    setRedrawingRoomTarget(room);
    if (viewMode === 'defect') setViewMode('highlight');
    setDrawTool(tool);
    setDrawStartPos(null);
    setDrawHoverPos(null);
    setPolygonPoints([]);
    if (imageContainerRef.current) {
      imageContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // Use the current record rather than the snapshot captured when the editor
  // opened. A redraw changes geometry only; empty points explicitly clear the
  // former polygon in Firestore merge writes (undefined is stripped).
  const commitRedrawnRoom = (geometry: Pick<RoomProgressItem, 'x' | 'y' | 'width' | 'height' | 'points' | 'isPolyline'>) => {
    if (!redrawingRoomTarget || !canManageStructure) return;
    const current = roomProgressList.find(item => item.id === redrawingRoomTarget.id);
    if (!current || current.deletedAt != null || (current as RoomProgressItem & { deleted?: boolean }).deleted === true ||
        current.floorId !== activeFloor?.id || current.floorId !== redrawingRoomTarget.floorId ||
        current.positionLocked || lockedRoomIds.has(current.id) ||
        current.revision !== redrawingRoomTarget.revision || current.updatedAt !== redrawingRoomTarget.updatedAt) {
      setCopyNotification('Không lưu hình mới: phòng đã thay đổi, bị xóa, khóa hoặc chuyển tầng. Hãy mở lại phòng để vẽ.');
      window.setTimeout(() => setCopyNotification(null), 3500);
      return;
    }
    void commitReviewedGeometry([{ ...current, ...geometry, points: geometry.points ?? [], isPolyline: geometry.isPolyline === true }]);
  };

  // Download excel template or current room data for Room Highlights
  const downloadHighlightTemplate = async (scope: 'current' | 'all' | 'template' = 'current') => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const roomsToExport = scope === 'template' ? [] : scope === 'all' ? roomProgressList : floorRooms;
    const floorByIdForExcel = new Map<string, FloorPlan>(floorPlans.map((floor) => [floor.id, floor] as const));
    const getExcelFloor = (room: RoomProgressItem) => floorByIdForExcel.get(room.floorId);
    const getExcelGroupName = (room: RoomProgressItem) => {
      const floor = getExcelFloor(room);
      return floor ? getStructureGroupName(resolveFloorStructureGroupId(floor, normalizedStructureConfig), normalizedStructureConfig) : '';
    };
    const teamNameById = new Map(
      teams
        .filter((team) => team.id && team.name?.trim())
        .map((team) => [team.id, team.name.trim()] as const)
    );
    const resolveExcelTeamName = (teamId?: string, assignedTeam?: string) =>
      (teamId ? teamNameById.get(teamId) : undefined) || assignedTeam?.trim() || '';

    // Export durable IDs even for older room/sub-item records that only retained the
    // human-readable team/category name. This keeps a downloaded workbook round-trip
    // safe without inventing links: IDs are restored only on an exact active catalog match.
    const excelTeamIdByName = new Map<string, string>();
    teams.forEach((team) => {
      const id = String(team.id || '').trim();
      const name = String(team.name || '').trim();
      if (id && name) excelTeamIdByName.set(name.toLocaleLowerCase('vi-VN'), id);
    });
    const excelCategoryIdByName = new Map<string, string>();
    workVolumes.forEach((item) => {
      const name = String(item.title || '').trim();
      const id = String(item.workCategoryId || item.id || '').trim();
      if (id && name) excelCategoryIdByName.set(name.toLocaleLowerCase('vi-VN'), id);
    });
    const resolveExcelTeamId = (teamId?: string, assignedTeam?: string) => {
      const explicitId = String(teamId || '').trim();
      if (explicitId) return explicitId;
      const name = String(assignedTeam || '').trim();
      return name ? (excelTeamIdByName.get(name.toLocaleLowerCase('vi-VN')) || '') : '';
    };
    const resolveExcelCategoryId = (workCategoryId?: string, categoryName?: string) => {
      const explicitId = String(workCategoryId || '').trim();
      if (explicitId) return explicitId;
      const name = String(categoryName || '').trim();
      return name ? (excelCategoryIdByName.get(name.toLocaleLowerCase('vi-VN')) || '') : '';
    };

    const exportIssues: Array<{
      'Mức': 'LỖI' | 'CẢNH BÁO';
      'Căn / Phòng': string;
      'Hạng Mục / Công Đoạn': string;
      'Vấn Đề': string;
      'Đề Xuất': string;
    }> = [];

    roomsToExport.forEach((room) => {
      const roomSubItems = room.subItems || [];
      roomSubItems.forEach((subItem) => {
        const resolvedTeam = resolveExcelTeamName(subItem.teamId, subItem.assignedTeam);
        if (!resolvedTeam) {
          exportIssues.push({
            'Mức': 'CẢNH BÁO',
            'Căn / Phòng': room.roomName,
            'Hạng Mục / Công Đoạn': `${subItem.category || room.workCategory || 'Chưa phân nhóm'} / ${subItem.name}`,
            'Vấn Đề': 'Chưa gán đội thi công cho hạng mục.',
            'Đề Xuất': 'Chọn đúng đội đang thi công Căn / Phòng trước khi nghiệm thu hoặc cập nhật Excel.'
          });
        }
        if (subItem.inspectionStatus === 'Đạt nghiệm thu' && subItem.status !== 'Đã hoàn thành') {
          exportIssues.push({
            'Mức': 'LỖI',
            'Căn / Phòng': room.roomName,
            'Hạng Mục / Công Đoạn': `${subItem.category || room.workCategory || 'Chưa phân nhóm'} / ${subItem.name}`,
            'Vấn Đề': `Nghiệm thu = “Đạt nghiệm thu” nhưng Tiến độ = “${subItem.status}”.`,
            'Đề Xuất': 'Chỉ được Đạt nghiệm thu khi Tiến độ = “Đã hoàn thành”.'
          });
        }
      });

      // Legacy rooms without subItems still need the same invariant checked on
      // frame/board summary fields so older data cannot hide contradictions.
      if (roomSubItems.length === 0) {
        if (room.frameInspectionStatus === 'Đạt nghiệm thu' && room.frameStatus !== 'Đã hoàn thành') {
          exportIssues.push({
            'Mức': 'LỖI',
            'Căn / Phòng': room.roomName,
            'Hạng Mục / Công Đoạn': 'Khung xương (legacy)',
            'Vấn Đề': `Nghiệm thu Khung = “Đạt nghiệm thu” nhưng Tiến độ = “${room.frameStatus}”.`,
            'Đề Xuất': 'Hoàn thành thi công Khung trước khi Đạt nghiệm thu.'
          });
        }
        if (room.boardInspectionStatus === 'Đạt nghiệm thu' && room.boardStatus !== 'Đã hoàn thành') {
          exportIssues.push({
            'Mức': 'LỖI',
            'Căn / Phòng': room.roomName,
            'Hạng Mục / Công Đoạn': 'Tấm (legacy)',
            'Vấn Đề': `Nghiệm thu Tấm = “Đạt nghiệm thu” nhưng Tiến độ = “${room.boardStatus}”.`,
            'Đề Xuất': 'Hoàn thành thi công Tấm trước khi Đạt nghiệm thu.'
          });
        }
        if (!resolveExcelTeamName(room.teamId, room.assignedTeam)) {
          exportIssues.push({
            'Mức': 'CẢNH BÁO',
            'Căn / Phòng': room.roomName,
            'Hạng Mục / Công Đoạn': 'Căn / Phòng (legacy)',
            'Vấn Đề': 'Chưa gán đội thi công.',
            'Đề Xuất': 'Gán đội thi công trước khi cập nhật nghiệm thu.'
          });
        }
      }
    });

    const roomHeaders = [
      'STT', '__recordId', '__floorId', normalizedStructureConfig.label || 'Khu/Khối', 'Tầng', 'Tên Căn / Phòng',
      'Hạng Mục Thi Công Chính', '__workCategoryId',
      'Đội Thi Công Căn / Phòng', '__teamId',
      'Khối Lượng Căn / Phòng', 'Đơn Vị Căn / Phòng',
      'Tọa độ X (%)', 'Tọa độ Y (%)', 'Chiều Rộng W (%)', 'Chiều Cao H (%)',
      'Trạng Thái Khung Xương', 'Trạng Thái Bắn Tấm',
      'Nghiệm Thu Khung', 'Nghiệm Thu Tấm', 'Kỹ sư phụ trách', 'Ghi Chú'
    ];
    const roomData = roomsToExport.map((r, index) => ({
      'STT': index + 1,
      '__recordId': r.id || '',
      '__floorId': r.floorId || '',
      [normalizedStructureConfig.label || 'Khu/Khối']: getExcelGroupName(r),
      'Tầng': getExcelFloor(r)?.floorName || r.floorName || '',
      'Tên Căn / Phòng': r.roomName,
      'Hạng Mục Thi Công Chính': r.workCategory || '',
      '__workCategoryId': resolveExcelCategoryId(r.workCategoryId, r.workCategory),
      'Đội Thi Công Căn / Phòng': resolveExcelTeamName(r.teamId, r.assignedTeam),
      '__teamId': resolveExcelTeamId(r.teamId, r.assignedTeam),
      'Khối Lượng Căn / Phòng': r.workVolume ?? '',
      'Đơn Vị Căn / Phòng': r.volumeUnit || '',
      'Tọa độ X (%)': r.x,
      'Tọa độ Y (%)': r.y,
      'Chiều Rộng W (%)': r.width,
      'Chiều Cao H (%)': r.height,
      'Trạng Thái Khung Xương': r.frameStatus,
      'Trạng Thái Bắn Tấm': r.boardStatus,
      'Nghiệm Thu Khung': r.frameInspectionStatus,
      'Nghiệm Thu Tấm': r.boardInspectionStatus,
      'Kỹ sư phụ trách': r.inspectorName,
      'Ghi Chú': r.notes || ''
    }));
    const roomSheet = XLSX.utils.json_to_sheet(roomData, { header: roomHeaders });
    roomSheet['!cols'] = [
      { wch: 6 }, { wch: 24, hidden: true }, { wch: 24, hidden: true }, { wch: 16 }, { wch: 16 }, { wch: 26 }, { wch: 24 }, { wch: 24, hidden: true },
      { wch: 22 }, { wch: 24, hidden: true }, { wch: 18 }, { wch: 14 },
      { wch: 13 }, { wch: 13 }, { wch: 15 }, { wch: 15 },
      { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 22 }, { wch: 32 }
    ];
    roomSheet['!autofilter'] = { ref: `A1:V${Math.max(2, roomData.length + 1)}` };
    roomSheet['!rows'] = [{ hpt: 24 }];
    XLSX.utils.book_append_sheet(wb, roomSheet, 'Can_Phong');

    const subItemHeaders = [
      'STT', '__recordId', '__floorId', normalizedStructureConfig.label || 'Khu/Khối', 'Tầng', 'Tên Căn / Phòng', '__subItemId',
      'Hạng Mục Thi Công', '__workCategoryId', 'Công Đoạn / Nội Dung',
      'Trạng Thái Thi Công', 'Nghiệm Thu Hạng Mục', 'Hạn Hoàn Thành',
      'Đội Thi Công', '__teamId', 'Khối Lượng', 'Đơn Vị', 'Trọng Số Tiến Độ'
    ];
    const subItemData = roomsToExport.flatMap((room, roomIndex) =>
      (room.subItems || []).map((subItem, subIndex) => ({
        'STT': `${roomIndex + 1}.${subIndex + 1}`,
        '__recordId': room.id || '',
        '__floorId': room.floorId || '',
        [normalizedStructureConfig.label || 'Khu/Khối']: getExcelGroupName(room),
        'Tầng': getExcelFloor(room)?.floorName || room.floorName || '',
        'Tên Căn / Phòng': room.roomName,
        '__subItemId': subItem.id || '',
        'Hạng Mục Thi Công': subItem.category || room.workCategory || '',
        '__workCategoryId': subItem.childCatalogId
          ?resolveRoomLinkedChildParent(room,subItem,workVolumes)||subItem.workCategoryId||''
          :resolveExcelCategoryId(subItem.workCategoryId || room.workCategoryId,subItem.category || room.workCategory),
        'Công Đoạn / Nội Dung': subItem.name,
        'Trạng Thái Thi Công': subItem.status,
        'Nghiệm Thu Hạng Mục': subItem.inspectionStatus || 'Chưa nghiệm thu',
        'Hạn Hoàn Thành': subItem.targetDate || '',
        'Đội Thi Công': resolveExcelTeamName(subItem.teamId, subItem.assignedTeam),
        '__teamId': resolveExcelTeamId(subItem.teamId, subItem.assignedTeam),
        'Khối Lượng': subItem.workVolume ?? '',
        'Đơn Vị': subItem.volumeUnit || '',
        'Trọng Số Tiến Độ': subItem.progressWeight ?? ''
      }))
    );
    const subItemSheet = XLSX.utils.json_to_sheet(subItemData, { header: subItemHeaders });
    subItemSheet['!cols'] = [
      { wch: 8 }, { wch: 24, hidden: true }, { wch: 24, hidden: true }, { wch: 16 }, { wch: 16 }, { wch: 26 }, { wch: 24, hidden: true },
      { wch: 24 }, { wch: 24, hidden: true }, { wch: 28 }, { wch: 20 }, { wch: 22 },
      { wch: 16 }, { wch: 22 }, { wch: 24, hidden: true }, { wch: 14 }, { wch: 12 }, { wch: 18 }
    ];
    subItemSheet['!autofilter'] = { ref: `A1:R${Math.max(2, subItemData.length + 1)}` };
    subItemSheet['!rows'] = [{ hpt: 24 }];
    XLSX.utils.book_append_sheet(wb, subItemSheet, 'Hang_Muc_Thi_Cong');
    appendRoomQuantityExcelSheet(XLSX,wb,roomsToExport,workVolumes,floorPlans);
    if(roomsToExport.length){
      try {
        const {appendRoomChildReportExcelSheet}=await import('../utils/excelExport');
        const canViewChildRates=roleResolved&&normalizedUserRole==='ADMIN';
        let verifiedCatalog:import('../utils/projectChildCatalog').ChildCatalogBackupProject|undefined;
        if(canViewChildRates&&loadChildReportCatalog){
          try{verifiedCatalog=await loadChildReportCatalog();}
          catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;}
        }
        if(roomExcelScopeRef.current!==roomExcelScope||roomExcelScope!==JSON.stringify([currentProjectId,getCurrentRealFirebaseUser()?.uid||'',normalizedUserRole,roleResolved]))
          throw new DOMException('Dự án hoặc quyền truy cập đã đổi','AbortError');
        appendRoomChildReportExcelSheet(wb,roomsToExport,workVolumes,floorPlans,{projectId:currentProjectId,...roomReportWeightsRef.current,verifiedCatalog,canViewChildRates});
      }catch(error){
        if(error instanceof DOMException&&error.name==='AbortError')return;
        alert('Chưa xuất danh mục hạng mục con: '+(error instanceof Error?error.message:String(error)));
        return;
      }
    }

    const teamHeaders = ['__teamId', 'Tên Đội', 'Đội Trưởng', 'Điện Thoại', 'Ghi Chú'];
    const teamData = teams.map((team) => ({
      '__teamId': team.id || '',
      'Tên Đội': team.name || '',
      'Đội Trưởng': team.leader || '',
      'Điện Thoại': team.phone || '',
      'Ghi Chú': team.notes || ''
    }));
    const teamSheet = XLSX.utils.json_to_sheet(teamData, { header: teamHeaders });
    teamSheet['!cols'] = [
      { wch: 24, hidden: true }, { wch: 24 }, { wch: 24 }, { wch: 18 }, { wch: 32 }
    ];
    teamSheet['!autofilter'] = { ref: `A1:E${Math.max(2, teamData.length + 1)}` };
    teamSheet['!rows'] = [{ hpt: 24 }];
    XLSX.utils.book_append_sheet(wb, teamSheet, 'Danh_Muc_Doi');

    const issueHeaders = ['Mức', 'Căn / Phòng', 'Hạng Mục / Công Đoạn', 'Vấn Đề', 'Đề Xuất'];
    const issueData = exportIssues.length > 0
      ? exportIssues
      : [{
          'Mức': 'OK',
          'Căn / Phòng': '',
          'Hạng Mục / Công Đoạn': '',
          'Vấn Đề': 'Không phát hiện lỗi logic nghiệm thu hoặc hạng mục thiếu đội thi công.',
          'Đề Xuất': 'Có thể chỉnh sửa các sheet dữ liệu và Nhập Excel lại.'
        }];
    const issueSheet = XLSX.utils.json_to_sheet(issueData, { header: issueHeaders });
    issueSheet['!cols'] = [
      { wch: 12 }, { wch: 26 }, { wch: 38 }, { wch: 56 }, { wch: 56 }
    ];
    issueSheet['!autofilter'] = { ref: `A1:E${Math.max(2, issueData.length + 1)}` };
    issueSheet['!rows'] = [{ hpt: 24 }];
    XLSX.utils.book_append_sheet(wb, issueSheet, 'Kiem_Tra');

    const guideSheet = XLSX.utils.aoa_to_sheet([
      ['HNL QLTC - Mẫu Excel Nghiệm thu Căn / Phòng'],
      ['1', 'Sheet Can_Phong: chỉnh thông tin cấp Căn / Phòng của một hoặc nhiều tầng.'],
      ['2', 'Sheet Hang_Muc_Thi_Cong: mỗi dòng là một hạng mục/công đoạn của đúng Căn / Phòng; __floorId giữ liên kết tầng.'],
      ['3', 'Đổi trạng thái/đội ở hai sheet cũ; khối lượng và đơn vị của phòng đã lưu chỉnh tại Khoi_Luong_HNL. Cột khối lượng của hai sheet cũ là bản đối chiếu.'],
      ['4', 'Các cột kỹ thuật __recordId, __subItemId, __teamId, __workCategoryId được ẩn để bảng dễ đọc nhưng vẫn được giữ nguyên khi Nhập Excel lại.'],
      ['5', 'Sheet Danh_Muc_Doi chỉ để tham chiếu đội đã khai báo; nhập lại sẽ liên kết theo __teamId hoặc tên đội trùng khớp.'],
      ['6', 'Nếu dữ liệu cũ chỉ có tên đội/hạng mục, khi Xuất Excel ứng dụng sẽ tự bổ sung ID nếu tên khớp chính xác danh mục hiện hành.'],
      ['7', 'Sheet Kiem_Tra liệt kê lỗi logic nghiệm thu và các hạng mục chưa gán đội. CẢNH BÁO không chặn nhập; LỖI nghiệm thu sẽ được tự chuẩn hóa khi Nhập Excel.'],
      ['8', 'Quy tắc bắt buộc: chỉ được Đạt nghiệm thu khi Trạng Thái Thi Công = Đã hoàn thành.'],
      ['9','Khoi_Luong_HNL: giữ nguyên các ID. Nhập số hoặc công thức HNL S/L/P/KL; đơn vị chính theo danh mục, con ghi Theo chính hoặc đơn vị riêng. Nếu nhập số tay hãy xóa công thức HNL.'],
      ['10','Phòng/hạng mục mới: nhập và lưu trước bằng hai sheet cũ, sau đó xuất lại để có ID trước khi sửa công thức. Không dùng công thức Excel tham chiếu ô/hàm ngoài phép toán số.'],
      ['11','Chi tiết mục con (chỉ xem): tỷ trọng và đơn giá danh mục không nhập lại từ báo cáo. Sửa danh mục/tỷ trọng bằng Bảng chỉnh nhanh Khối lượng hoặc danh mục gốc. Trọng Số Tiến Độ cũ chỉ giữ nguyên cho công đoạn đã liên kết.']
    ]);
    guideSheet['!cols'] = [{ wch: 8 }, { wch: 100 }];
    guideSheet['!rows'] = [{ hpt: 26 }];
    XLSX.utils.book_append_sheet(wb, guideSheet, 'Huong_Dan');

    const exportErrorCount = exportIssues.filter((issue) => issue['Mức'] === 'LỖI').length;
    const exportWarningCount = exportIssues.filter((issue) => issue['Mức'] === 'CẢNH BÁO').length;
    if (exportIssues.length > 0) {
      alert(
        `⚠️ Kiểm tra trước khi xuất Excel:\n\n` +
        `• Lỗi logic nghiệm thu: ${exportErrorCount}\n` +
        `• Hạng mục/Căn chưa gán đội: ${exportWarningCount}\n\n` +
        `File vẫn được xuất. Xem sheet “Kiem_Tra” để biết chính xác Căn / Phòng và hạng mục cần xử lý.`
      );
    }

    return saveWorkbookFile(
      wb,
      scope === 'template'
        ? 'Mau_Can_Phong_Hang_Muc_HNL_QLTC.xlsx'
        : scope === 'all'
          ? `Can_Phong_Hang_Muc_Toan_Du_An_${Date.now()}.xlsx`
          : `Danh_Sach_Phong_${activeFloor ? activeFloor.floorName.replace(/\s+/g, '_') : 'MatBang'}.xlsx`
    );
  };


  // Handle uploaded excel to import Room Highlights
  const handleImportExcelHighlights = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageStructure) {
      e.currentTarget.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try { assertSafeExcelImportFile(file); } catch (error) {
      alert(`❌ ${error instanceof Error ? error.message : 'Tệp Excel không hợp lệ.'}`);
      e.currentTarget.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const XLSX = await import('xlsx');
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const normalizeSheetName = (name: string) => name.trim().toLocaleLowerCase('vi-VN').replace(/\s+/g, '_');
        const roomSheetName = workbook.SheetNames.find((name) => {
          const normalized = normalizeSheetName(name);
          return normalized === 'can_phong' || normalized === 'căn_phòng';
        }) || workbook.SheetNames[0];
        const worksheet = workbook.Sheets[roomSheetName];
        const jsonData = XLSX.utils.sheet_to_json<any>(worksheet);
        const detailSheetName = workbook.SheetNames.find((name) => {
          const normalized = normalizeSheetName(name);
          return normalized === 'hang_muc_thi_cong' || normalized === 'hạng_mục_thi_công';
        });
        const detailJsonData = detailSheetName
          ? XLSX.utils.sheet_to_json<any>(workbook.Sheets[detailSheetName])
          : [];

        const quantitySheet=workbook.Sheets[ROOM_QUANTITY_SHEET];
        const quantityRows=quantitySheet?readRoomExcelQuantityRows(XLSX,quantitySheet):[];
        const quantityByRoom=new Map<string,typeof quantityRows>();
        for(const row of quantityRows){
          const id=String(row.__recordId||'').trim();
          if(!id||!roomProgressList.some(room=>room.id===id&&!room.deletedAt))throw Error('Khoi_Luong_HNL yêu cầu ID phòng đã lưu. Hãy lưu và xuất lại trước khi nhập công thức.');
          quantityByRoom.set(id,[...(quantityByRoom.get(id)||[]),row]);
        }
        if (!jsonData || jsonData.length === 0) {
          alert('❌ Thất bại: Tệp Excel không có dữ liệu hoặc định dạng không đúng! Vui lòng tải lại tệp chuẩn.');
          return;
        }

        // Validate that we can find the room name column
        const firstRow = jsonData[0];
        const foundHeaders = Object.keys(firstRow);
        const nameMatchKey = foundHeaders.find(h => 
          ['Tên Căn / Phòng', 'Tên Căn Hộ hoặc Phòng', 'roomName', 'Tên Phòng', 'Phòng', 'Căn Hộ', 'can ho', 'room'].some(rk => h.toLowerCase().includes(rk.toLowerCase()))
        );

        if (!nameMatchKey) {
          alert(
            `⚠️ Không tìm thấy cột thông tin bắt buộc 'Tên Căn / Phòng'!\n\n` +
            `• Các cột tìm thấy trong file: [${foundHeaders.join(', ')}]\n` +
            `• Vui lòng đặt lại tiêu đề cột trong file Excel trùng với mẫu để hệ thống nhận diện đúng phòng.`
          );
          return;
        }

        const excelFloorById = new Map<string, FloorPlan>(floorPlans.map((floor) => [floor.id, floor] as const));
        const excelFloorsByName = new Map<string, FloorPlan[]>();
        floorPlans.forEach((floor) => {
          const key = floor.floorName.trim().toLocaleLowerCase('vi-VN');
          excelFloorsByName.set(key, [...(excelFloorsByName.get(key) || []), floor]);
        });
        const resolveExcelTargetFloor = (row: any): FloorPlan => {
          const rawFloorId = String(row['__floorId'] ?? row['floorId'] ?? '').trim();
          if (rawFloorId) {
            const byId = excelFloorById.get(rawFloorId);
            if (!byId) throw new Error(`Excel tham chiếu __floorId không tồn tại: ${rawFloorId}`);
            return byId;
          }
          const rawFloorName = String(row['Tầng'] ?? row['Tầng / Khu Vực'] ?? row['floorName'] ?? '').trim();
          if (rawFloorName) {
            const matches = excelFloorsByName.get(rawFloorName.toLocaleLowerCase('vi-VN')) || [];
            if (matches.length === 1) return matches[0];
            if (matches.length > 1) throw new Error(`Tên tầng “${rawFloorName}” bị trùng; hãy dùng file xuất từ HNL có __floorId.`);
            throw new Error(`Không tìm thấy tầng “${rawFloorName}” trong dự án hiện tại.`);
          }
          if (!activeFloor) throw new Error('Không xác định được tầng đích cho dòng Excel.');
          return activeFloor;
        };
        const targetFloorIds = new Set<string>(jsonData.map((row: any) => resolveExcelTargetFloor(row).id));
        const multiFloorImport = targetFloorIds.size > 1;
        const singleTargetFloor = targetFloorIds.size === 1 ? excelFloorById.get(Array.from(targetFloorIds)[0]) : undefined;

        const preflightRoomConflicts = jsonData.filter((row: any) => {
          const frameStatus = String(row['Trạng Thái Khung Xương'] ?? row['frameStatus'] ?? '').trim();
          const boardStatus = String(row['Trạng Thái Bắn Tấm'] ?? row['boardStatus'] ?? '').trim();
          const frameInspection = String(row['Nghiệm Thu Khung'] ?? row['frameInspectionStatus'] ?? '').trim();
          const boardInspection = String(row['Nghiệm Thu Tấm'] ?? row['boardInspectionStatus'] ?? '').trim();
          return (frameInspection === 'Đạt nghiệm thu' && frameStatus !== 'Đã hoàn thành') ||
            (boardInspection === 'Đạt nghiệm thu' && boardStatus !== 'Đã hoàn thành');
        }).length;
        const preflightDetailConflicts = detailJsonData.filter((row: any) => {
          const status = String(row['Trạng Thái Thi Công'] ?? row['status'] ?? '').trim();
          const inspection = String(row['Nghiệm Thu Hạng Mục'] ?? row['inspectionStatus'] ?? '').trim();
          return inspection === 'Đạt nghiệm thu' && status !== 'Đã hoàn thành';
        }).length;
        const preflightMissingTeamRows = detailJsonData.filter((row: any) => {
          const teamId = String(row['__teamId'] ?? row['teamId'] ?? '').trim();
          const teamName = String(row['Đội Thi Công'] ?? row['assignedTeam'] ?? '').trim();
          return !teamId && !teamName;
        }).length;
        const preflightConflictCount = preflightRoomConflicts + preflightDetailConflicts;

        if (preflightConflictCount > 0 || preflightMissingTeamRows > 0) {
          const proceedWithWarnings = await confirmAsync(
            `⚠️ KIỂM TRA FILE EXCEL TRƯỚC KHI NHẬP\n\n` +
            `• Trạng thái nghiệm thu không hợp lệ: ${preflightConflictCount}\n` +
            `• Dòng hạng mục chưa có đội thi công: ${preflightMissingTeamRows}\n\n` +
            `Nếu tiếp tục, ứng dụng sẽ tự đổi “Đạt nghiệm thu” → “Chưa nghiệm thu” cho các hạng mục chưa hoàn thành. ` +
            `Các dòng chưa có đội vẫn được nhập; khi cập nhật phòng cũ hệ thống giữ đội cũ nếu có.\n\n` +
            `Bấm “Đồng ý” để tiếp tục hoặc “Hủy” để quay lại chỉnh Excel.`
          );
          if (!proceedWithWarnings) {
            e.target.value = '';
            return;
          }
        }

        const currentFloorRooms = singleTargetFloor
          ? roomProgressList.filter((room) => room.floorId === singleTargetFloor.id)
          : [];

        let existingMatchCount = 0;
        let newCount = 0;
        jsonData.forEach((row: any) => {
          const rawName = row[nameMatchKey];
          if (!rawName) return;
          const nameStr = String(rawName).trim();
          if (!nameStr) return;
          const targetFloor = resolveExcelTargetFloor(row);
          const rawRecordId = String(row['__recordId'] || row['Mã Định Danh'] || row['id'] || '').trim();
          const foundById = rawRecordId ? roomProgressList.find((room) => room.id === rawRecordId) : undefined;
          if (rawRecordId && !foundById) {
            throw new Error(`Căn “${nameStr}” tham chiếu __recordId không tồn tại trong dự án hiện tại: ${rawRecordId}. Hãy để trống ID cho dòng mới.`);
          }
          if (foundById && foundById.floorId !== targetFloor.id) {
            throw new Error(`Căn “${nameStr}” có __recordId thuộc tầng khác. Hệ thống từ chối tự chuyển floorId qua Excel.`);
          }
          const found = foundById || roomProgressList.find((room) =>
            room.floorId === targetFloor.id && room.roomName.toLocaleLowerCase('vi-VN') === nameStr.toLocaleLowerCase('vi-VN')
          );
          if (found) existingMatchCount++; else newCount++;
        });

        if (existingMatchCount === 0 && newCount === 0) {
          alert('⚠️ Không tìm thấy Căn / Phòng hợp lệ nào trong tệp Excel để xử lý!');
          return;
        }

        let importMode: 'merge' | 'replace' = 'merge';
        if (multiFloorImport) {
          const confirmedMultiFloor = await confirmAsync(
            `📂 File Excel chứa ${jsonData.length} Căn / Phòng trên ${targetFloorIds.size} tầng.\n\n` +
            `• Cập nhật: ${existingMatchCount}\n• Thêm mới: ${newCount}\n\n` +
            'Import nhiều tầng luôn dùng chế độ HỢP NHẤT an toàn; không xóa các Căn / Phòng không có trong file. Tiếp tục?'
          );
          if (!confirmedMultiFloor) {
            e.target.value = '';
            return;
          }
        } else {
          const targetFloorName = singleTargetFloor?.floorName || activeFloor?.floorName || 'Mặt bằng';
          const wantMerge = await confirmAsync(
            `📂 Phát hiện ${jsonData.length} phòng trong tệp Excel (${existingMatchCount} phòng hiện có, ${newCount} phòng mới) · ${targetFloorName}.\n\n` +
            `• Bấm "Đồng ý" để CẬP NHẬT & THÊM MỚI.\n` +
            `• Bấm "Hủy" để mở tùy chọn THAY THẾ TOÀN BỘ hoặc HỦY.`
          );
          if (!wantMerge) {
            const wantReplace = await confirmAsync(
              `⚠️ Bạn có chắc chắn muốn XÓA TOÀN BỘ ${currentFloorRooms.length} căn/phòng hiện tại trên "${targetFloorName}" và THAY THẾ bằng file Excel?\n\n` +
              'Thao tác này chỉ áp dụng cho đúng một tầng đang được file tham chiếu.'
            );
            if (!wantReplace) {
              e.target.value = '';
              return;
            }
            importMode = 'replace';
          }
        }

        const excelTeamById = new Map<string, TeamInfo>(teams.filter((team) => team.id).map((team) => [team.id, team] as const));
        const excelTeamByName = new Map<string, TeamInfo>(
          teams
            .filter((team) => team.name?.trim())
            .map((team) => [team.name.trim().toLocaleLowerCase('vi-VN'), team] as const)
        );
        const resolveExcelTeamLink = (rawId: unknown, rawName: unknown, existingTeamId?: string) => {
          const id = String(rawId ?? '').trim();
          const name = String(rawName ?? '').trim();
          const byId = id ? excelTeamById.get(id) : undefined;
          if (byId) return { teamId: byId.id, assignedTeam: byId.name.trim() };
          if (id) {
            if (existingTeamId && id === existingTeamId) return { teamId: id, assignedTeam: name };
            throw new Error(`Excel tham chiếu __teamId không tồn tại trong dự án hiện tại: ${id}.`);
          }
          const byName = name ? excelTeamByName.get(name.toLocaleLowerCase('vi-VN')) : undefined;
          if (byName) return { teamId: byName.id, assignedTeam: byName.name.trim() };
          return { teamId: undefined as string | undefined, assignedTeam: name };
        };
        const excelCategoryById = new Map<string, { id: string; name: string }>();
        const excelCategoryByName = new Map<string, { id: string; name: string }>();
        workVolumes.forEach((item) => {
          const name = String(item.title || '').trim();
          if (!name) return;
          const canonicalId = String(item.workCategoryId || item.id || '').trim();
          const entry = { id: canonicalId, name };
          if (canonicalId) excelCategoryById.set(canonicalId, entry);
          if (item.id) excelCategoryById.set(String(item.id), entry);
          if (item.workCategoryId) excelCategoryById.set(String(item.workCategoryId), entry);
          excelCategoryByName.set(name.toLocaleLowerCase('vi-VN'), entry);
        });
        const resolveExcelCategory = (rawId: unknown, rawName: unknown, existingCategoryId?: string) => {
          const id = String(rawId ?? '').trim();
          const name = String(rawName ?? '').trim();
          const byId = id ? excelCategoryById.get(id) : undefined;
          if (byId) return byId;
          if (id) {
            if (existingCategoryId && id === existingCategoryId) return { id, name };
            throw new Error(`Excel tham chiếu __workCategoryId không tồn tại trong dự án hiện tại: ${id}.`);
          }
          const byName = name ? excelCategoryByName.get(name.toLocaleLowerCase('vi-VN')) : undefined;
          if (byName) return byName;
          return { id: '', name };
        };
        const hasExcelValue = (value: unknown) => value !== undefined && value !== null && String(value).trim() !== '';

        let importedCount = 0;
        let updatedCount = 0;
        let normalizedInspectionCount = 0;
        let missingTeamWarningCount = 0;
        const processedRoomIds = new Set<string>();
        const processedRoomNames = new Set<string>();
        const workbookRoomIds = new Set<string>(
          jsonData.map((row: any) => String(row['__recordId'] || row['Mã Định Danh'] || row['id'] || '').trim()).filter(Boolean)
        );
        detailJsonData.forEach((detailRow: any, detailIndex: number) => {
          const detailFloorId = String(detailRow['__floorId'] ?? detailRow['floorId'] ?? '').trim();
          if (detailFloorId && !excelFloorById.has(detailFloorId)) {
            throw new Error(`Dòng chi tiết ${detailIndex + 2}: __floorId không tồn tại trong dự án hiện tại: ${detailFloorId}.`);
          }
          const detailRoomId = String(detailRow['__recordId'] ?? detailRow['roomId'] ?? '').trim();
          if (detailRoomId && !workbookRoomIds.has(detailRoomId) && !roomProgressList.some((room) => room.id === detailRoomId)) {
            throw new Error(`Dòng chi tiết ${detailIndex + 2}: __recordId Căn / Phòng không tồn tại: ${detailRoomId}.`);
          }
        });
        const preparedRooms: RoomProgressItem[] = [];

        jsonData.forEach((row: any) => {
          const rawRecordId = String(row['__recordId'] || row['Mã Định Danh'] || row['id'] || '').trim();
          const rawName = row[nameMatchKey];
          if (!rawName) return;

          const nameStr = String(rawName).trim();
          if (!nameStr) return;
          const targetFloor = resolveExcelTargetFloor(row);
          const targetFloorRooms = roomProgressList.filter((room) => room.floorId === targetFloor.id);

          const rawX = parseExcelNumber(row['Tọa độ X (%)'] ?? row['x'] ?? 20);
          const rawY = parseExcelNumber(row['Tọa độ Y (%)'] ?? row['y'] ?? 20);
          const rawW = parseExcelNumber(row['Chiều Rộng W (%)'] ?? row['width'] ?? 30);
          const rawH = parseExcelNumber(row['Chiều Cao H (%)'] ?? row['height'] ?? 30);

          const frameSt = row['Trạng Thái Khung Xương'] || row['frameStatus'] || 'Chưa làm';
          const boardSt = row['Trạng Thái Bắn Tấm'] || row['boardStatus'] || 'Chưa làm';
          const frameInsp = row['Nghiệm Thu Khung'] || row['frameInspectionStatus'] || 'Chưa nghiệm thu';
          const boardInsp = row['Nghiệm Thu Tấm'] || row['boardInspectionStatus'] || 'Chưa nghiệm thu';
          const inspector = row['Kỹ sư phụ trách'] || row['Kỹ Sư Giám Sát'] || row['inspectorName'] || '';
          const noteText = row['Ghi Chú'] || row['notes'] || '';

          const validAcceptance = ['Chưa làm', 'Đang làm', 'Đã hoàn thành'];
          const validInspection = ['Chưa nghiệm thu', 'Đạt nghiệm thu', 'Chưa đạt (Cần sửa)'];

          const frameStatusVal = validAcceptance.includes(frameSt) ? frameSt : 'Chưa làm';
          const boardStatusVal = validAcceptance.includes(boardSt) ? boardSt : 'Chưa làm';
          let frameInspectionVal = validInspection.includes(frameInsp) ? frameInsp : 'Chưa nghiệm thu';
          let boardInspectionVal = validInspection.includes(boardInsp) ? boardInsp : 'Chưa nghiệm thu';

          if (frameInspectionVal === 'Đạt nghiệm thu' && frameStatusVal !== 'Đã hoàn thành') {
            frameInspectionVal = 'Chưa nghiệm thu';
            normalizedInspectionCount++;
          }
          if (boardInspectionVal === 'Đạt nghiệm thu' && boardStatusVal !== 'Đã hoàn thành') {
            boardInspectionVal = 'Chưa nghiệm thu';
            normalizedInspectionCount++;
          }

          let overall = 'Chưa nghiệm thu';
          if (frameInspectionVal === 'Đạt nghiệm thu' && boardInspectionVal === 'Đạt nghiệm thu') {
            overall = 'Đạt nghiệm thu';
          } else if (frameInspectionVal === 'Chưa đạt (Cần sửa)' || boardInspectionVal === 'Chưa đạt (Cần sửa)') {
            overall = 'Chưa đạt (Cần sửa)';
          }

          let existingId: string | undefined = undefined;
          let existingRoomObj: any = null;
          
          // Match by __recordId or name
          const idMatch = rawRecordId ? roomProgressList.find((room) => room.id === rawRecordId) : undefined;
          if (rawRecordId && !idMatch) {
            throw new Error(`Căn “${nameStr}” tham chiếu __recordId không tồn tại trong dự án hiện tại: ${rawRecordId}. Hãy để trống ID cho dòng mới.`);
          }
          if (idMatch && idMatch.floorId !== targetFloor.id) {
            throw new Error(`Căn “${nameStr}” có __recordId thuộc tầng khác; không được tự đổi floorId qua Excel.`);
          }
          const match = idMatch || targetFloorRooms.find((room) => room.roomName.toLocaleLowerCase('vi-VN') === nameStr.toLocaleLowerCase('vi-VN'));
          if (match) {
            existingId = match.id;
            existingRoomObj = match;
            updatedCount++;
          } else {
            importedCount++;
          }

          const targetId = existingId || createEntityId('ROOM');
          if (processedRoomIds.has(targetId)) throw new Error(`__recordId ${targetId} xuất hiện nhiều lần trong file Excel.`);
          const roomNameKey = `${targetFloor.id}::${nameStr.toLocaleLowerCase('vi-VN')}`;
          if (processedRoomNames.has(roomNameKey)) throw new Error(`Tên Căn / Phòng “${nameStr}” bị trùng trong cùng tầng của file Excel.`);
          processedRoomIds.add(targetId);
          processedRoomNames.add(roomNameKey);

          const roomTeamRaw = row['Đội Thi Công Căn / Phòng'] ?? row['assignedTeam'] ?? '';
          const roomTeamIdRaw = row['__teamId'] ?? row['teamId'] ?? '';
          const roomTeamLink = resolveExcelTeamLink(roomTeamIdRaw, roomTeamRaw, existingRoomObj?.teamId);
          const roomCategoryRaw = row['Hạng Mục Thi Công Chính'] ?? row['workCategory'] ?? '';
          const roomCategoryIdRaw = row['__workCategoryId'] ?? row['workCategoryId'] ?? '';
          const roomCategoryLink = resolveExcelCategory(roomCategoryIdRaw, roomCategoryRaw, existingRoomObj?.workCategoryId);
          const roomVolumeRaw = row['Khối Lượng Căn / Phòng'] ?? row['workVolume'];
          const legacyEdits:GridQuantityEdit[]=[];
          const legacyQuantity=(raw:unknown,actual:number|undefined,formula:string|undefined)=>{
            if(formula)return {raw:formula,dirty:true};
            if(!hasExcelValue(raw))return {raw:actual,dirty:false};
            const result=evaluateGridRoomQuantity(raw,'',{});
            if(result.valid===false)throw Error('Khối lượng Excel không hợp lệ: '+result.reason);
            return {raw:result.value,dirty:result.value!==actual};
          };
          const mainLegacy=legacyQuantity(roomVolumeRaw,existingRoomObj?.workVolume,readExcelFormulaByHeaders(worksheet,XLSX.utils,Number(row.__rowNum__),['Khối Lượng Căn / Phòng','workVolume']));
          const roomUnitRaw = String(row['Đơn Vị Căn / Phòng'] ?? row['volumeUnit'] ?? '').trim();
          if(existingRoomObj){
            const existingCategory=existingRoomObj.workCategory||'';
            const group=resolveRoomQuantityGroup(existingRoomObj,existingCategory,workVolumes);
            const existingUnit=existingRoomObj.volumeUnit||group.unit;
            if(roomUnitRaw&&unitKey(roomUnitRaw)!==unitKey(existingUnit))throw Error('Đơn vị chính lấy từ danh mục, không đổi qua Can_Phong.');
            if(mainLegacy.dirty){
              if(quantitySheet)throw Error('Sửa khối lượng tại Khoi_Luong_HNL, không sửa cột đối chiếu Can_Phong.');
              if(!existingCategory||roomCategoryLink.name&&roomCategoryLink.name!==existingCategory)throw Error('Lưu hạng mục chính trước khi sửa khối lượng Excel.');
              legacyEdits.push({category:existingCategory,raw:mainLegacy.raw,volumeDirty:true});
            }
          }else if(typeof mainLegacy.raw==='string')throw Error('Lưu phòng mới và xuất lại trước khi nhập công thức.');

          const detailRowsForRoom = detailJsonData.filter((detailRow: any) => {
            const detailRoomId = String(detailRow['__recordId'] ?? detailRow['roomId'] ?? '').trim();
            const detailRoomName = String(detailRow['Tên Căn / Phòng'] ?? detailRow['roomName'] ?? '').trim();
            const detailFloorId = String(detailRow['__floorId'] ?? detailRow['floorId'] ?? '').trim();
            if (detailFloorId && detailFloorId !== targetFloor.id) return false;
            const idMatches = Boolean(detailRoomId) && [rawRecordId, existingId, targetId].filter(Boolean).includes(detailRoomId);
            if (detailRoomId) return idMatches;
            const nameMatches = Boolean(detailRoomName)
              && detailRoomName.toLocaleLowerCase('vi-VN') === nameStr.toLocaleLowerCase('vi-VN')
              && (!detailFloorId || detailFloorId === targetFloor.id);
            return nameMatches;
          });

          const importedSubItems: RoomSubItem[] | undefined = detailRowsForRoom.length > 0
            ? detailRowsForRoom
                .map((detailRow: any): RoomSubItem | null => {
                  const rawSubItemId = String(detailRow['__subItemId'] ?? detailRow['subItemId'] ?? detailRow['id'] ?? '').trim();
                  const itemName = String(detailRow['Công Đoạn / Nội Dung'] ?? detailRow['name'] ?? '').trim();
                  if (!itemName) return null;
                  const existingSubItem = (existingRoomObj?.subItems || []).find((subItem: RoomSubItem) =>
                    (rawSubItemId && subItem.id === rawSubItemId) ||
                    (!rawSubItemId && subItem.name.trim().toLocaleLowerCase('vi-VN') === itemName.toLocaleLowerCase('vi-VN'))
                  );
                  if (rawSubItemId && !existingSubItem) {
                    throw new Error(`Hạng mục “${itemName}” tham chiếu __subItemId không tồn tại trong Căn / Phòng hiện tại: ${rawSubItemId}. Hãy để trống ID cho dòng mới.`);
                  }
                  const categoryLink = resolveExcelCategory(
                    detailRow['__workCategoryId'] ?? detailRow['workCategoryId'] ?? '',
                    detailRow['Hạng Mục Thi Công'] ?? detailRow['category'] ?? existingSubItem?.category ?? existingRoomObj?.workCategory,
                    existingSubItem?.workCategoryId
                  );
                  const teamLink = resolveExcelTeamLink(
                    detailRow['__teamId'] ?? detailRow['teamId'] ?? '',
                    detailRow['Đội Thi Công'] ?? detailRow['assignedTeam'] ?? '',
                    existingSubItem?.teamId
                  );
                  const rawStatus = String(detailRow['Trạng Thái Thi Công'] ?? detailRow['status'] ?? '').trim();
                  const rawInspection = String(detailRow['Nghiệm Thu Hạng Mục'] ?? detailRow['inspectionStatus'] ?? '').trim();
                  const rawTargetDate = String(detailRow['Hạn Hoàn Thành'] ?? detailRow['targetDate'] ?? '').trim();
                  const rawVolume = detailRow['Khối Lượng'] ?? detailRow['workVolume'];
                  const rawUnit = String(detailRow['Đơn Vị'] ?? detailRow['volumeUnit'] ?? '').trim();
                  const subLegacy=legacyQuantity(rawVolume,existingSubItem?.workVolume,detailSheetName?readExcelFormulaByHeaders(workbook.Sheets[detailSheetName],XLSX.utils,Number(detailRow.__rowNum__),['Khối Lượng','workVolume']):undefined);
                  if(existingSubItem){
                    const unitDirty=Boolean(rawUnit)&&!sameRoomChildExcelUnit(rawUnit,existingSubItem.volumeUnit);
                    if(subLegacy.dirty||unitDirty){
                      if(quantitySheet)throw Error('Sửa khối lượng/đơn vị tại Khoi_Luong_HNL, không sửa cột đối chiếu Hang_Muc_Thi_Cong.');
                      legacyEdits.push({category:existingSubItem.category||existingRoomObj.workCategory||'',stageId:existingSubItem.id,raw:subLegacy.raw,volumeDirty:subLegacy.dirty,unit:rawUnit,unitDirty});
                    }
                  }else if(typeof subLegacy.raw==='string')throw Error('Lưu hạng mục con mới và xuất lại trước khi nhập công thức.');
                  const rawWeight = detailRow['Trọng Số Tiến Độ'] ?? detailRow['progressWeight'];
                  if(existingSubItem?.childCatalogId)assertLinkedRoomChildExcelIdentity({
                    room:existingRoomObj!,stage:existingSubItem,workVolumes,requestedParentId:categoryLink.id,
                    requestedCategory:String(detailRow['Hạng Mục Thi Công']??detailRow['category']??''),
                    requestedName:itemName,rawUnit,legacyWeight:hasExcelValue(rawWeight)?parseExcelNumber(rawWeight):undefined,
                    weightProvided:hasExcelValue(rawWeight),
                  });

                  const normalizedStatus = validAcceptance.includes(rawStatus)
                    ? rawStatus as RoomSubItem['status']
                    : (existingSubItem?.status || 'Chưa làm');
                  let normalizedInspection = validInspection.includes(rawInspection)
                    ? rawInspection as RoomSubItem['inspectionStatus']
                    : (existingSubItem?.inspectionStatus || 'Chưa nghiệm thu');
                  if (normalizedInspection === 'Đạt nghiệm thu' && normalizedStatus !== 'Đã hoàn thành') {
                    normalizedInspection = 'Chưa nghiệm thu';
                    normalizedInspectionCount++;
                  }

                  const resolvedAssignedTeam = teamLink.assignedTeam || existingSubItem?.assignedTeam;
                  const resolvedTeamId = teamLink.teamId || (teamLink.assignedTeam ? undefined : existingSubItem?.teamId);
                  if (!String(resolvedAssignedTeam || '').trim() && !String(resolvedTeamId || '').trim()) {
                    missingTeamWarningCount++;
                  }

                  return {
                    ...(existingSubItem || {}),
                    id: existingSubItem?.id || rawSubItemId || createEntityId('sub-custom'),
                    name: itemName,
                    category: existingSubItem?.childCatalogId?existingSubItem.category:categoryLink.name || existingSubItem?.category,
                    workCategoryId: existingSubItem?.childCatalogId?existingSubItem.workCategoryId:categoryLink.id || (categoryLink.name ? undefined : existingSubItem?.workCategoryId),
                    status: normalizedStatus,
                    inspectionStatus: normalizedInspection,
                    targetDate: rawTargetDate || existingSubItem?.targetDate,
                    assignedTeam: resolvedAssignedTeam,
                    teamId: resolvedTeamId,
                    workVolume: existingSubItem ? existingSubItem.workVolume : typeof subLegacy.raw==='number'?subLegacy.raw:undefined,
                    volumeUnit: existingSubItem ? existingSubItem.volumeUnit : rawUnit || undefined,
                    progressWeight: existingSubItem?.childCatalogId?existingSubItem.progressWeight:hasExcelValue(rawWeight) ? parseExcelNumber(rawWeight) : existingSubItem?.progressWeight,
                  };
                })
                .filter((subItem: RoomSubItem | null): subItem is RoomSubItem => Boolean(subItem))
            : existingRoomObj?.subItems;

          const safeX = Math.min(95, Math.max(0, rawX));
          const safeY = Math.min(95, Math.max(0, rawY));
          const safeW = Math.min(100 - safeX, Math.max(5, rawW));
          const safeH = Math.min(100 - safeY, Math.max(5, rawH));

          let candidate={
            ...(existingRoomObj || {}),
            id: targetId,
            createdAt: existingRoomObj?.createdAt || Date.now(),
            floorId: targetFloor.id,
            floorName: targetFloor.floorName,
            roomName: nameStr,
            x: existingRoomObj?.x===rawX?rawX:safeX,
            y: existingRoomObj?.y===rawY?rawY:safeY,
            width: existingRoomObj?.width===rawW?rawW:safeW,
            height: existingRoomObj?.height===rawH?rawH:safeH,
            frameStatus: frameStatusVal,
            boardStatus: boardStatusVal,
            frameInspectionStatus: frameInspectionVal,
            boardInspectionStatus: boardInspectionVal,
            inspectionStatus: overall,
            inspectorName: inspector,
            notes: noteText,
            workCategory: roomCategoryLink.name || existingRoomObj?.workCategory,
            workCategoryId: roomCategoryLink.id || (roomCategoryLink.name ? undefined : existingRoomObj?.workCategoryId),
            assignedTeam: roomTeamLink.assignedTeam || existingRoomObj?.assignedTeam,
            teamId: roomTeamLink.teamId || (roomTeamLink.assignedTeam ? undefined : existingRoomObj?.teamId),
            workVolume: existingRoomObj ? existingRoomObj.workVolume : typeof mainLegacy.raw==='number'?mainLegacy.raw:undefined,
            volumeUnit: existingRoomObj ? existingRoomObj.volumeUnit : roomUnitRaw || undefined,
            subItems: importedSubItems,
          } as RoomProgressItem;
          if(existingRoomObj){
            if(existingRoomObj.workCategoryId&&candidate.workCategoryId!==existingRoomObj.workCategoryId&&existingRoomObj.quantityFormulaSettings)throw Error('Không đổi ID hạng mục đang có công thức qua Excel.');
            const ids=new Set<string>();
            for(const stage of candidate.subItems||[]){if(ids.has(stage.id))throw Error('ID hạng mục con trùng trong Excel: '+stage.id);ids.add(stage.id);}
            if(candidate.subItems)candidate.subItems=[...candidate.subItems,...(existingRoomObj.subItems||[]).filter((s:RoomSubItem)=>!ids.has(s.id))];
            for(const stage of candidate.subItems||[]){
              const old:RoomSubItem|undefined=existingRoomObj.subItems?.find((s:RoomSubItem)=>s.id===stage.id);
              if(!old)continue;
              if(existingRoomObj.quantityFormulaSettings?.['sub:'+stage.id]&&old.workCategoryId&&stage.workCategoryId!==old.workCategoryId)throw Error('Không đổi ID hạng mục con đang có công thức qua Excel.');
              if(old.inspectionStatus==='Đạt nghiệm thu'&&(stage.inspectionStatus!==old.inspectionStatus||stage.status!==old.status))throw Error('Không mở khóa nghiệm thu hạng mục con bằng Excel.');
            }
            if(candidate.subItems?.length){candidate.inspectionStatus=candidate.subItems.every(s=>s.inspectionStatus==='Đạt nghiệm thu')?'Đạt nghiệm thu':candidate.subItems.some(s=>s.inspectionStatus==='Chưa đạt (Cần sửa)')?'Chưa đạt (Cần sửa)':'Chưa nghiệm thu';}
            if(existingRoomObj.inspectionStatus==='Đạt nghiệm thu'&&candidate.inspectionStatus!==existingRoomObj.inspectionStatus)throw Error('Không mở khóa nghiệm thu phòng bằng Excel.');
            // Quantity import never unlocks an already accepted/locked stage or changes its geometry.
            const rows=quantityByRoom.get(targetId)||[];
            const locked=lockedRoomIds.has(targetId)||isRoomQuantityLocked(existingRoomObj);
            if(locked&&(candidate.x!==existingRoomObj.x||candidate.y!==existingRoomObj.y||candidate.width!==existingRoomObj.width||candidate.height!==existingRoomObj.height))throw Error('Không sửa hình học phòng đã khóa qua Excel.');
            if(locked&&legacyEdits.length)throw Error('Không sửa khối lượng phòng đã khóa qua Excel.');
            for(const edit of legacyEdits){if(edit.stageId&&isRoomQuantityLocked(existingRoomObj,existingRoomObj.subItems?.find((s:RoomSubItem)=>s.id===edit.stageId)))throw Error('Hạng mục con đã khóa.');}
            if(rows.length){
              const guarded=locked&&!existingRoomObj.positionLocked?{...existingRoomObj,positionLocked:true}:existingRoomObj;
              candidate=applyRoomExcelQuantityRows(candidate,guarded,rows,targetFloor,workVolumes);
            }else if(legacyEdits.length){
              candidate=applyRoomGridQuantities(candidate,targetFloor,workVolumes,legacyEdits);
            }
            assertRoomLinkedChildParentsUnchanged(existingRoomObj,candidate,workVolumes);
          }
          preparedRooms.push(candidate);
        });

        for(const id of quantityByRoom.keys())if(!processedRoomIds.has(id))throw Error('Khoi_Luong_HNL tham chiếu phòng không có trong Can_Phong: '+id);
        const live=quickLatestRef.current;
        if(!live.canManageStructure||live.roomProgressList!==roomProgressList||live.floorPlans!==floorPlans||live.workVolumes!==workVolumes||live.lockedRoomIds!==lockedRoomIds)throw Error('Dữ liệu/quyền đã thay đổi trong khi nhập. Xuất lại Excel trước khi thử lại.');
        const obsoleteRoomIds = importMode === 'replace' && singleTargetFloor
          ? currentFloorRooms.filter((room) => !processedRoomIds.has(room.id)).map((room) => room.id)
          : [];
        if (!onApplyRoomExcelImport) {
          throw new Error('Phiên bản ứng dụng chưa hỗ trợ ghi Excel Mặt bằng nguyên tử; hệ thống đã hủy trước khi ghi.');
        }
        onApplyRoomExcelImport(preparedRooms, obsoleteRoomIds);

        alert(
          `🎉 Nhập dữ liệu Mặt bằng từ Excel thành công!\n\n` +
          `• Đã cập nhật/chỉnh sửa: ${updatedCount} phòng/căn\n` +
          `• Đã tạo mới/thêm mới: ${importedCount} phòng/căn\n` +
          `• Phạm vi tầng: ${targetFloorIds.size}\n` +
          `• Tự sửa nghiệm thu không hợp lệ: ${normalizedInspectionCount} trường hợp\n` +
          `• Hạng mục vẫn chưa gán đội: ${missingTeamWarningCount} dòng`
        );
      } catch (err: any) {
        alert(`❌ Lỗi đọc hoặc phân tích tệp Excel:\n${err.message || err}`);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  // Minimalist Overlay Mode State (Default FALSE so only clean highlights show without cluttered text)
  const [showTextOverlay, setShowTextOverlay] = useState(false);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  
  const [isFullscreen, setIsFullscreen] = useState(false);
  useLayoutEffect(() => {
    if (!isFullscreen) return;
    const frame = requestAnimationFrame(() => {
      if (fullscreenToolbarToolsRef.current) fullscreenToolbarToolsRef.current.scrollLeft = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [isFullscreen, viewMode, selectedFloorId]);
  // Re-read the fullscreen anchor after the open-state layout changes, before paint.
  useLayoutEffect(() => {
    if (!isFullscreen || !showFullscreenDisplaySettings) return;
    const trigger = fullscreenDisplayTriggerRef.current;
    const viewport = fullscreenDisplayViewportRef.current;
    if (trigger && viewport) setFullscreenDisplayPosition(placeFloorPlanDisplayPopover(
      trigger.getBoundingClientRect(), viewport.getBoundingClientRect(),
    ));
  }, [isFullscreen, showFullscreenDisplaySettings]);
  // Dismiss normal-mode menus on outside taps or viewport changes, without touching drawings.
  useEffect(() => {
    const selector = '[data-hnl-map-measure-display-row] > details[open]';
    const dismiss = (event?: PointerEvent) => {
      document.querySelectorAll<HTMLDetailsElement>(selector).forEach(menu => {
        if (event?.target instanceof Node && menu.contains(event.target)) return;
        delete menu.dataset.hnlMapPopoverReady;
        menu.open = false;
      });
    };
    const resize = () => dismiss();
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
    };
  }, []);
  // A settings popover must not block drawing, floor switching or room action controls.
  useEffect(() => {
    if (!isFullscreen || !showFullscreenDisplaySettings) return;
    const dismissOutside = (e: PointerEvent) => {
      if (!(e.target instanceof Node)) return;
      if (fullscreenDisplayTriggerRef.current?.contains(e.target) || fullscreenDisplayPopoverRef.current?.contains(e.target)) return;
      setShowFullscreenDisplaySettings(false);
    };
    const dismissOnResize = () => setShowFullscreenDisplaySettings(false);
    document.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('resize', dismissOnResize);
    window.addEventListener('orientationchange', dismissOnResize);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('resize', dismissOnResize);
      window.removeEventListener('orientationchange', dismissOnResize);
    };
  }, [isFullscreen, showFullscreenDisplaySettings]);
  useEffect(() => { if (!isFullscreen || drawTool !== 'none') setShowFullscreenDisplaySettings(false); }, [isFullscreen, drawTool]);
  const [imgAspect, setImgAspect] = useState<number>(1.414);
  const [isMetricCalibrating, setIsMetricCalibrating] = useState(false);
  const [rotation, setRotation] = useState<number>(0);
  const parentRef = useRef<HTMLDivElement>(null);
  const [parentSize, setParentSize] = useState({ w: 0, h: 0 });

  const activeFloor = visibleFloorPlans.find((fp) => fp.id === selectedFloorId)
    || visibleFloorPlans[0]
    || (!normalizedStructureConfig.enabled || selectedStructureGroupId === 'all' ? floorPlans[0] : undefined);

  // Scope presentation to the actual visible floor and project, not the global module.
  const floorViewScope = JSON.stringify([currentProjectId, activeFloor?.id || '']);
  const [roomListView, setRoomListView] = useScopedViewPreferences<OperationalViewMode>('hnl:floor-rooms:view-mode:v3:' + floorViewScope, ROOM_VIEW_LABELS, 'list');
  const [defectListView, setDefectListView] = useScopedViewPreferences<OperationalViewMode>('hnl:floor-defects:view-mode:v3:' + floorViewScope, DEFECT_VIEW_LABELS, 'list');
  const [reuseFloorPlanSourceId, setReuseFloorPlanSourceId] = useState('');
  const [reuseFloorPlanBusy, setReuseFloorPlanBusy] = useState(false);

  const floorPlanHasReusableCloudAsset = React.useCallback((plan: FloorPlan) => {
    const imageRevision = Math.max(0, Number(plan.imageRevision || 0));
    const cloudRevision = Math.max(0, Number(plan.imageCloudRevision || 0));
    const hasPointer = Boolean(
      String(plan.storagePath || '').trim()
      || String(plan.driveFileId || '').trim()
      || String(plan.cloudFileId || '').trim()
    );
    return hasPointer && cloudRevision > 0 && cloudRevision >= imageRevision;
  }, []);

  const reusableFloorPlanSources = React.useMemo(
    () => floorPlans.filter((plan) => {
      if (!floorPlanHasReusableCloudAsset(plan)) return false;
      if (floorPlanApplyMode === 'single' && plan.id === updatingFloorPlanId) return false;
      return true;
    }),
    [floorPlans, floorPlanApplyMode, updatingFloorPlanId, floorPlanHasReusableCloudAsset],
  );

  const fullscreenFloorPlans = visibleFloorPlans.length > 0 ? visibleFloorPlans : floorPlans;
  const fullscreenFloorIndex = Math.max(0, fullscreenFloorPlans.findIndex((plan) => plan.id === activeFloor?.id));
  const switchFullscreenFloor = React.useCallback((nextIndex: number) => {
    const target = fullscreenFloorPlans[nextIndex];
    if (!target) return;
    setSelectedFloorId(target.id);
    setZoomScale(1);
    setRotation(0);
    setSelectedRoomIds([]);
    setSelectedRoomForDragId(null);
    setSelectedDefectIds([]);
  }, [fullscreenFloorPlans]);

  const applyExistingFloorPlanAsset = async (sourceFloorId: string) => {
    if (!updatingFloorPlanId || !onUseExistingFloorPlanAsset || reuseFloorPlanBusy || !sourceFloorId) return;
    const requestedTargetIds = floorPlanApplyMode === 'multiple'
      ? Array.from(new Set(floorPlanApplySelectedIds))
      : [updatingFloorPlanId];
    const effectiveTargetIds = requestedTargetIds.filter((id) => id !== sourceFloorId);
    if (effectiveTargetIds.length === 0) {
      alert('Tầng nguồn đang trùng với toàn bộ tầng đích. Hãy chọn một tầng nguồn khác.');
      return;
    }

    setReuseFloorPlanBusy(true);
    try {
      for (const targetFloorId of effectiveTargetIds) {
        await onUseExistingFloorPlanAsset(targetFloorId, sourceFloorId);
      }
      const source = floorPlans.find((plan) => plan.id === sourceFloorId);
      setReuseFloorPlanSourceId('');
      setShowFloorPlanApplyScopeModal(false);
      setFloorPlanApplyMode('single');
      setFloorPlanApplySelectedIds([]);
      setFloorPlanRangeStartId('');
      setFloorPlanRangeEndId('');
      setUpdatingFloorPlanId(null);
      alert(`✅ Đã dùng chung bản vẽ của ${source?.floorName || 'tầng nguồn'} cho ${effectiveTargetIds.length} tầng. Không tải lại dữ liệu ảnh; Defect/Căn / Phòng/tiến độ vẫn giữ riêng từng tầng.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('SOURCE_NOT_CLOUD_READY')) {
        alert('Tầng nguồn chưa có bản vẽ Cloud hoàn chỉnh. Hãy chờ đồng bộ ảnh xong rồi thử lại.');
      } else {
        alert(`Không thể dùng chung bản vẽ tầng: ${message}`);
      }
    } finally {
      setReuseFloorPlanBusy(false);
    }
  };

  const getFloorTargetState = (dateStr?: string) => {
    if (!dateStr) return { label: 'Chưa đặt hạn', className: 'bg-slate-100 text-slate-600 border-slate-200' };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(target.getTime())) return { label: 'Ngày không hợp lệ', className: 'bg-slate-100 text-slate-600 border-slate-200' };
    const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (diffDays < 0) return { label: `Quá hạn ${Math.abs(diffDays)} ngày`, className: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (diffDays === 0) return { label: 'Hạn hôm nay', className: 'bg-amber-50 text-amber-800 border-amber-200' };
    if (diffDays <= 3) return { label: `Còn ${diffDays} ngày`, className: 'bg-amber-50 text-amber-800 border-amber-200' };
    return { label: `Còn ${diffDays} ngày`, className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  const openDefectLegacyImageViewer = (defect: DefectItem, requestedUrl?: string) => {
    const images = [defect.imageUrl, defect.afterImageUrl].filter((url): url is string => Boolean(url));
    if (images.length === 0) return;
    const initialIndex = Math.max(0, requestedUrl ? images.indexOf(requestedUrl) : 0);
    setViewingImageSet({ images, initialIndex });
  };

  // Keep current-floor collections referentially stable. These arrays feed keyboard,
  // linkage-repair and filtered-list effects; recreating them on every UI render made
  // button/modal/zoom state changes retrigger expensive scans on Android.
  const activeFloorId = activeFloor?.id;
  const floorDefects = React.useMemo(
    () => defects.filter((d) => d.floorId === activeFloorId),
    [defects, activeFloorId],
  );
  // Keep the raw floor snapshot for historical Defect reconciliation. All
  // operational displays and selections use the active room projection only.
  const allFloorRooms = React.useMemo(
    () => roomProgressList.filter((r) => r.floorId === activeFloorId),
    [roomProgressList, activeFloorId],
  );
  const floorRooms = React.useMemo(
    () => allFloorRooms.filter(isOperationalFloorRecord),
    [allFloorRooms],
  );
  const floorRoomById = React.useMemo(
    () => new Map<string, RoomProgressItem>(floorRooms.map((room) => [room.id, room] as const)),
    [floorRooms],
  );
  const cadSourceRoomCount = React.useMemo(
    () => floorRooms.reduce((count, room) => count + (room.cadSource?.format === 'DXF' && room.cadSource.rawPoints?.length ? 1 : 0), 0),
    [floorRooms],
  );

  const openCadAlignment = () => {
    if (!activeFloor || cadSourceRoomCount === 0) return;
    setCadAlignmentDraft(normalizeCadAlignment(activeFloor.cadAlignment));
    setShowCadAlignmentModal(true);
  };

  const applyCadAlignment = async (nextInput: CadAlignment) => {
    if (!activeFloor || !canManageStructure || cadSourceRoomCount === 0) return;
    const previous = normalizeCadAlignment(activeFloor.cadAlignment);
    const next = normalizeCadAlignment(nextInput);
    if (floorDefects.length > 0 && !onUpdateDefect) {
      alert('Không thể căn chỉnh CAD an toàn vì tầng đang có Defect nhưng handler cập nhật Defect không khả dụng.');
      return;
    }

    const transformedRooms = floorRooms
      .filter((room) => room.cadSource?.format === 'DXF')
      .map((room) => rebuildCadRoomForAlignment(room, next));

    const confirmed = await confirmAsync(
      `Căn chỉnh ${transformedRooms.length} vùng CAD theo mặt bằng hiện tại?\n\nLeft ${next.left.toFixed(1)}% · Top ${next.top.toFixed(1)}% · Width ${next.width.toFixed(1)}% · Height ${next.height.toFixed(1)}% · Xoay ${next.rotation}°\n\nroomId, cadSource.rawPoints và lịch sử nghiệp vụ được giữ nguyên. ${floorDefects.length ? `${floorDefects.length} Defect trên tầng sẽ dịch chuyển cùng lớp CAD để tiếp tục bám đúng vị trí.` : ''}`,
      { title: 'Căn chỉnh CAD với mặt bằng', confirmLabel: 'Áp dụng căn chỉnh' },
    );
    if (!confirmed) return;

    if (transformedRooms.length > 1 && onBatchSaveRooms) onBatchSaveRooms(transformedRooms);
    else transformedRooms.forEach((room) => onSaveRoomProgress(room));

    if (onUpdateDefect) {
      floorDefects.forEach((defect) => {
        const mapped = remapPointBetweenCadAlignments({ x: defect.x, y: defect.y }, previous, next);
        onUpdateDefect({ ...defect, x: mapped.x, y: mapped.y, updatedAt: Date.now() });
      });
    }
    onUpdateFloorPlan?.(activeFloor.id, { cadAlignment: { ...next, updatedAt: Date.now() } });
    setCadAlignmentDraft(next);
    setShowCadAlignmentModal(false);
    setCopyNotification(`✅ Đã căn chỉnh ${transformedRooms.length} vùng CAD theo mặt bằng.`);
    window.setTimeout(() => setCopyNotification(null), 3200);
  };

  const [showQuickEdit, setShowQuickEdit] = useState(false);
  const [quickEditMode, setQuickEditMode] = useState<'rooms' | 'defects'>('rooms');
  const [pendingDxfImport, setPendingDxfImport] = useState<PendingDxfRoomImport | null>(null);

  const cadLayerComparisons = React.useMemo(() => pendingDxfImport?.quantityTakeoff
    ? buildCadLayerComparison(pendingDxfImport.quantityTakeoff, pendingDxfImport.layerMappings, workVolumes, roomProgressList, pendingDxfImport.floorId)
    : [], [pendingDxfImport, workVolumes, roomProgressList]);

  const quickActive = (item:{deletedAt?:unknown}) => item.deletedAt==null && (item as {deleted?:boolean}).deleted!==true;
  const quickFloorById = React.useMemo<Map<string,FloorPlan>>(
    () => showQuickEdit ? new Map<string, FloorPlan>(floorPlans.filter(quickActive).map((floor) => [floor.id, floor] as const)) : new Map<string, FloorPlan>(),
    [showQuickEdit, floorPlans],
  );
  const quickRoomById = React.useMemo<Map<string,RoomProgressItem>>(
    () => showQuickEdit ? new Map<string, RoomProgressItem>(roomProgressList.filter(room=>quickActive(room)&&quickFloorById.has(room.floorId)).map((room) => [room.id, room] as const)) : new Map<string, RoomProgressItem>(),
    [showQuickEdit, roomProgressList,quickFloorById],
  );
  const quickPrimaryRoomIdByFloor = React.useMemo(() => {
    const result = new Map<string, string>();
    if (!showQuickEdit) return result;
    quickRoomById.forEach((room) => {
      if (room.floorId && !result.has(room.floorId)) result.set(room.floorId, room.id);
    });
    return result;
  }, [showQuickEdit, quickRoomById]);
  const quickTeamByName = React.useMemo(() => showQuickEdit ? new Map<string, TeamInfo>(
    teams.filter((team) => team.name?.trim()).map((team) => [team.name.trim().toLocaleLowerCase('vi-VN'), team] as const)
  ) : new Map<string, TeamInfo>(), [showQuickEdit, teams]);

  // Index history once, not once per room or stage. Tombstones count for reassign.
  const quickHistory = React.useMemo(() => {
    const defectCounts = new Map<string,number>();
    const inventoryRooms = new Set<string>(), checklistRooms = new Set<string>(), defectRooms = new Set<string>();
    if(showQuickEdit && quickEditMode==='rooms'){
      for(const item of defects)if(item.roomId){defectRooms.add(item.roomId);if(!item.deletedAt)defectCounts.set(item.roomId,(defectCounts.get(item.roomId)||0)+1);}
      for(const item of inventory)if(item.sourceRoomId)inventoryRooms.add(item.sourceRoomId);
      for(const item of checklistItems)if(item.roomId)checklistRooms.add(item.roomId);
    }
    return {defectCounts,inventoryRooms,checklistRooms,defectRooms};
  },[showQuickEdit,quickEditMode,defects,inventory,checklistItems]);

  const floorQuickRows = React.useMemo<QuickGridRow[]>(() => {
    if (!showQuickEdit || quickEditMode!=='rooms') return [];
    const structureToken=quickStructureToken(normalizedStructureConfig);
    return Array.from<RoomProgressItem>(quickRoomById.values()).flatMap((room) => {
    const floor = quickFloorById.get(room.floorId);
    const groupId=resolveFloorStructureGroupId(floor,normalizedStructureConfig);
    const actualStages=room.subItems||[];
    const roomDefectCount = quickHistory.defectCounts.get(room.id)||0;
    const categories=[room.workCategory||'',...actualStages.map(s=>s.category||room.workCategory||''),...Object.keys(room.categoryVolumes||{})];
    const byGroup=new Map<string,ReturnType<typeof resolveRoomQuantityGroup>>();
    for(const category of categories){if(!category&&categories.some(Boolean))continue;const group=resolveRoomQuantityGroup(room,category,workVolumes);if(!byGroup.has(group.categoryKey))byGroup.set(group.categoryKey,group);}
    const vars=roomGridMetricVariables(room,floor);
    const canReassign=!!onChangeRoomMainCategories&&!lockedRoomIds.has(room.id)&&!isRoomQuantityLocked(room)&&byGroup.size===1&&canChangeRoomMainCategory(room)&&!quickHistory.defectRooms.has(room.id)&&!quickHistory.inventoryRooms.has(room.id)&&!quickHistory.checklistRooms.has(room.id);
    const rows:QuickGridRow[]=[];
    for(const group of byGroup.values()){
      const stages=actualStages.filter(s=>resolveRoomQuantityGroup(room,s.category||room.workCategory||'',workVolumes,s).categoryKey===group.categoryKey);
      for(const [index,subItem] of (stages.length?stages:[undefined]).entries()){
        const subGroup=subItem?resolveRoomQuantityGroup(room,group.category,workVolumes,subItem):group;
        const mainRaw=readRoomQuantityRaw(room,group),subRaw=subItem?readRoomQuantityRaw(room,subGroup,subItem):'';
        const subUnit=subItem?.volumeUnit||'Theo chính';
        const roomLocked=isRoomQuantityLocked(room)||lockedRoomIds.has(room.id);
        const stageLocked=roomLocked||!subItem||isRoomQuantityLocked(room,subItem);
        rows.push({
          __rowKey:[room.id,group.categoryKey,subItem?.id||''].map(encodeURIComponent).join('|'),
          __recordId:room.id,__groupKey:room.id,__groupPrimary:rows.length===0,
          __categoryGroupKey:JSON.stringify([room.id,group.categoryKey]),__categoryPrimary:index===0,
          __floorPrimary:rows.length===0&&quickPrimaryRoomIdByFloor.get(room.floorId)===room.id,
          __floorId:floor?.id||room.floorId,__structureGroupId:floor?resolveFloorStructureGroupId(floor,normalizedStructureConfig):'',__subItemId:subItem?.id||'',__catalogParentId:subGroup.workCategoryId||'',
          __revision:room.revision??null,__updatedAt:room.updatedAt,
          __floorOriginalName:floor?.floorName||'',__floorRevision:floor?.revision??null,__floorUpdatedAt:floor?.updatedAt??null,__structureToken:structureToken,
          __category:group.category,__mainWritable:group.writable&&!roomLocked,
          __subWritable:subGroup.writable&&!stageLocked,
          __canAssignCategory:!roomLocked&&byGroup.size===1&&!room.workCategory&&!Object.keys(room.categoryVolumes||{}).length&&!actualStages.length,
          __canReassignCategory:canReassign,
          __vars:vars,__mainOriginalRaw:mainRaw,__mainOriginalValue:group.value??null,
          __subOriginalRaw:subRaw,__subOriginalValue:subItem?.workVolume??null,__subOriginalUnit:subUnit,__subOriginalName:subItem?.name||'',__subOriginalCatalogId:subItem?.childCatalogId||'',
          __subEffectiveUnit:subItem?resolveEffectiveChildUnit(subItem.volumeUnit,subGroup.writable?subGroup.unit:undefined):'',
          __subFormulaConflict:!!(subItem&&readRoomQuantityFormula(room,subGroup,subItem)?.conflict),
          structureGroup:groupId,floorName:floor?.floorName||room.floorName||'',roomName:room.roomName,
          mainCategory:group.category,mainVolume:mainRaw,mainUnit:group.unit,
          subItemName:subItem?.name||'',childCatalogChoice:subItem?.childCatalogId||'',subVolume:subRaw,subUnit:subItem?subUnit:'',
          subTeamName:subItem?.assignedTeam||(subItem?.teamId?teams.find(t=>t.id===subItem.teamId)?.name:'')||room.assignedTeam||'',
          progress:subItem?.status||room.frameStatus,inspection:subItem?.inspectionStatus||room.inspectionStatus||'Chưa nghiệm thu',
          targetDate:subItem?.targetDate||room.targetBoardDate||room.targetFrameDate||'',defectCount:roomDefectCount,
        });
      }
    }
    return rows;
  });
  }, [showQuickEdit,quickEditMode,quickRoomById,quickHistory,quickFloorById,quickPrimaryRoomIdByFloor,normalizedStructureConfig,teams,workVolumes,lockedRoomIds,onChangeRoomMainCategories]);

  const resolveQuickMain=(value:QuickGridCellValue,row:QuickGridRow):number|null=>{
    if(value===row.__mainOriginalRaw)return typeof row.__mainOriginalValue==='number'?row.__mainOriginalValue:null;
    const r=evaluateGridRoomQuantity(value,String(row.mainUnit||''),row.__vars as QuantityVariables);
    return r.valid?r.value:null;
  };
  const resolveQuickSub=(value:QuickGridCellValue,row:QuickGridRow):number|null=>{
    if(value===row.__subOriginalRaw && (row.mainVolume===row.__mainOriginalRaw||!row.__subWritable||row.__subFormulaConflict||row.subUnit!==row.__subOriginalUnit))
      return typeof row.__subOriginalValue==='number'?row.__subOriginalValue:null;
    const unit=childGridUnit(row.subUnit,String(row.mainUnit||''));
    const r=evaluateGridRoomQuantity(value,unit.effective,{...(row.__vars as QuantityVariables),KL:resolveQuickMain(row.mainVolume as QuickGridCellValue,row)??undefined},String(row.mainUnit||''),true);
    return r.valid?r.value:null;
  };
  const quickLatestRef=useRef({roomProgressList,floorPlans,workVolumes,lockedRoomIds,canManageStructure,defects,teams,canEditDefects,normalizedStructureConfig});
  quickLatestRef.current={roomProgressList,floorPlans,workVolumes,lockedRoomIds,canManageStructure,defects,teams,canEditDefects,normalizedStructureConfig};

  const defectQuickRows = React.useMemo<QuickGridRow[]>(() => {
    if (!showQuickEdit || quickEditMode!=='defects') return [];
    return defects.filter(quickActive).map((defect) => {
    const floor = quickFloorById.get(defect.floorId);
    const room = defect.roomId ? quickRoomById.get(defect.roomId) : undefined;
    const groupName = floor
      ? getStructureGroupName(resolveFloorStructureGroupId(floor, normalizedStructureConfig), normalizedStructureConfig)
      : '';
    return {
      __rowKey: defect.id,
      __defectId: defect.id,
      __floorId:defect.floorId,__structureGroupId:floor?resolveFloorStructureGroupId(floor,normalizedStructureConfig):'',
      __defectSnapshot: JSON.stringify([defect.revision??null,defect.updatedAt??null]),
      structureGroup: groupName,
      floorName: floor?.floorName || defect.floorName,
      roomName: room?.roomName || defect.positionDetail || '',
      defectCode: getDefectShortCode(defect),
      description: defect.description,
      category: defect.category,
      dueDate: defect.dueDate || '',
      assignedTo: defect.assignedTo || '',
      completedAt: defect.completedAt || '',
      status: defect.status,
    };
  });
  }, [showQuickEdit, quickEditMode, defects, quickFloorById, quickRoomById, normalizedStructureConfig]);

  const quickWorkCategoryOptionsByFloor = React.useMemo(()=>{
    const result=new Map<string,string[]>();
    if(!showQuickEdit||quickEditMode!=='rooms')return result;
    const byTitle=new Map<string,WorkVolume[]>();
    for(const row of workVolumes.filter(quickActive)){
      const key=row.title.trim().toLocaleLowerCase('vi-VN');if(!key)continue;
      const same=byTitle.get(key);if(same)same.push(row);else byTitle.set(key,[row]);
    }
    for(const id of quickFloorById.keys()){
      const choices:string[]=[];
      for(const same of byTitle.values()){
        const found=resolveQuickCategoryRecord(same,id,same[0].title);if(found)choices.push(found.title);
      }
      result.set(id,choices);
    }
    return result;
  },[showQuickEdit,quickEditMode,workVolumes,quickFloorById]);
  const quickScopeFilters=React.useMemo(()=>({
    groups: normalizedStructureConfig.enabled?normalizedStructureConfig.groups.map(group=>({value:group.id,label:group.name})):[],
    floors: Array.from<FloorPlan>(quickFloorById.values()).map(floor=>({value:floor.id,label:floor.floorName,groupId:resolveFloorStructureGroupId(floor,normalizedStructureConfig)})),
  }),[normalizedStructureConfig,quickFloorById]);
  const quickTeamOptions = React.useMemo(() => showQuickEdit ? Array.from(new Set([
    ...teams.map((team) => team.name),
    ...roomProgressList.flatMap((room) => [
      room.assignedTeam || '',
      ...(room.subItems || []).map((subItem) => subItem.assignedTeam || ''),
    ]),
    ...defects.map((defect) => defect.assignedTo || ''),
  ].filter(Boolean))) : [], [showQuickEdit, teams, roomProgressList, defects]);

  const quickStructureGroupOptions = React.useMemo(
    () => showQuickEdit ? normalizedStructureConfig.groups.map((group) => ({value:group.id,label:group.name})) : [],
    [showQuickEdit, normalizedStructureConfig.groups],
  );

  const [quickChildCatalog,setQuickChildCatalog]=useState<{projectId:string;uid:string;rows:ProjectChildCatalogItem[]}>();
  const quickCatalogScopeRef=useRef({projectId:currentProjectId,canManageStructure});
  quickCatalogScopeRef.current={projectId:currentProjectId,canManageStructure};
  useEffect(()=>{
    let active=true;
    setQuickChildCatalog(undefined);
    const uid=getCurrentRealFirebaseUser()?.uid;
    if(showQuickEdit&&quickEditMode==='rooms'&&canManageStructure&&currentProjectId&&uid){
      void readProjectChildCatalogList(currentProjectId,uid)
        .then(rows=>{if(active)setQuickChildCatalog({projectId:currentProjectId,uid,rows:rows.filter(item=>!item.archived)});})
        .catch(()=>{/* Current unlinked rows and manual entries remain usable. */});
    }
    return()=>{active=false;};
  },[showQuickEdit,quickEditMode,canManageStructure,currentProjectId]);

  const quickCatalogSources=React.useMemo(()=>quickChildCatalog?prepareCurrentProjectChildSources(roomProgressList,workVolumes,floorPlans):undefined,[quickChildCatalog,roomProgressList,workVolumes,floorPlans]);
  const buildQuickChildChoices=(catalog:ProjectChildCatalogItem[],parentId:string)=>{
    const {rows}=getCurrentProjectChildInventory(parentId,catalog,roomProgressList,workVolumes,floorPlans,quickCatalogSources);
    return rows.filter(item=>!item.issue&&Boolean(item.billingKey&&item.unit));
  };
  const quickChoicesByParent=React.useMemo(()=> {
    const result=new Map<string,ReturnType<typeof buildQuickChildChoices>>();
    if(quickChildCatalog?.projectId!==currentProjectId)return result;
    for(const parent of new Set<string>(floorQuickRows.map(row=>String(row.__catalogParentId||'')).filter(Boolean)))
      result.set(parent,buildQuickChildChoices(quickChildCatalog.rows,parent));
    return result;
  },[quickChildCatalog,currentProjectId,floorQuickRows,quickCatalogSources]);
  const childChoiceValue=(item:ReturnType<typeof buildQuickChildChoices>[number])=>item.catalog?.id??item.key;
  const renderQuickRoomRow=(row:QuickGridRow,dirty:ReadonlySet<string>)=>{
    if(!quickChildCatalog||!row.__catalogParentId)return row;
    const options=quickChoicesByParent.get(String(row.__catalogParentId))??[];
    const changed=dirty.has(row.__rowKey+'::childCatalogChoice');
    const selected=options.find(item=>childChoiceValue(item)===row.childCatalogChoice);
    if(changed&&selected&&!row.__subItemId)return {...row,subItemName:selected.name,subUnit:selected.displayUnit||selected.unit};
    if(!changed&&row.__subItemId){
      const name=String(row.__subOriginalName||row.subItemName||''),rawUnit=String(row.__subOriginalUnit||'');
      const unit=String(row.__subEffectiveUnit||resolveEffectiveChildUnit(rawUnit));
      const presentation=createProjectChildDisplayResolver(quickChildCatalog.rows)({name,volumeUnit:unit,childCatalogId:String(row.__subOriginalCatalogId||'')||undefined},String(row.__catalogParentId));
      const key=teamRateKey(String(row.__catalogParentId),name,unit);
      const legacy=!row.childCatalogChoice?options.find(item=>!item.catalog&&item.billingKey===key):undefined;
      return {...row,subItemName:presentation.name,subUnit:presentation.unit||(isInheritedChildUnit(rawUnit)?'Chưa rõ ĐVT':row.subUnit||''),...(legacy?{childCatalogChoice:childChoiceValue(legacy)}:{})};
    }
    return row;
  };

  const roomQuickColumns = React.useMemo<QuickGridColumn[]>(() => showQuickEdit ? [
    {
      key: 'structureGroup',
      label: normalizedStructureConfig.label || 'Khu/Khối',
      editable: (row) => canManageStructure && normalizedStructureConfig.enabled && Boolean(row.__floorPrimary),
      type: 'select',
      options: quickStructureGroupOptions,required:true,syncGroupKey:row=>String(row.__floorId||''),syncGroupDisplayOnly:true,
      width: 145,
    },
    {
      key: 'floorName',
      label: 'Tầng',
      editable: (row) => canManageStructure && Boolean(row.__floorPrimary),
      required: true,syncGroupKey:row=>String(row.__floorId||''),syncGroupDisplayOnly:true,
      width: 125,
    },
    { key: 'roomName', label: 'Căn / Phòng', editable: (row) => canManageStructure && Boolean(row.__groupPrimary), required: true, width: 155 },
    { key: 'mainCategory', label: 'Hạng mục chính', editable: (row) => canManageStructure && Boolean(row.__canAssignCategory||row.__canReassignCategory), type: 'select', optionsForRow:row=>quickWorkCategoryOptionsByFloor.get(String(row.__floorId||''))||[], width: 230 },
    { key: 'mainVolume', label: 'Khối lượng chính', editable: row=>canManageStructure&&Boolean(row.__categoryPrimary&&row.__mainWritable), type: 'number', width: 145, allowExpression:true, resolveExpression:resolveQuickMain, syncGroupKey:row=>String(row.__categoryGroupKey||''), placeholder:'VD: S hoặc L*2.8' },
    { key: 'mainUnit', label: 'Đơn vị chính', editable:false, width:105 },
    { key: 'subItemName', label: 'Hạng mục con', editable:(row)=>canManageStructure&&!row.__catalogParentId, width: 230 },
    ...(quickChildCatalog?.projectId===currentProjectId ? [{
      key:'childCatalogChoice',label:'Chọn hạng mục con',type:'select' as const,width:190,
      editable:(row:QuickGridRow)=>canManageStructure&&Boolean(row.__subItemId?row.__subWritable&&row.progress!=='Đã hoàn thành':row.__mainWritable)&&!!row.__catalogParentId,
      optionsForRow:(row:QuickGridRow)=>{
        const options=quickChoicesByParent.get(String(row.__catalogParentId))??[];
        const actualName=String(row.__subOriginalName||row.subItemName||''),actualUnit=String(row.__subOriginalUnit||'');
        const key=teamRateKey(String(row.__catalogParentId||''),actualName,actualUnit);
        return [
          {value:'',label:row.__subItemId?'Không liên kết':'Chọn hạng mục con…'},
          ...options.filter(item=>!row.__subItemId||item.billingKey===key||childChoiceValue(item)===row.childCatalogChoice)
            .map(item=>({value:childChoiceValue(item),label:item.name+(options.some(other=>other.key!==item.key&&other.name===item.name)?' ('+(item.displayUnit||item.unit)+')':'')})),
          ...(row.childCatalogChoice&&!options.some(item=>childChoiceValue(item)===row.childCatalogChoice)
            ? [{value:String(row.childCatalogChoice),label:'Liên kết cũ cần đối chiếu'}] : []),
        ];
      },
    }] : []),
    { key: 'subVolume', label: 'Khối lượng con', editable:row=>canManageStructure&&Boolean(row.__subWritable), type:'number', width:145, allowExpression:true, resolveExpression:resolveQuickSub, placeholder:'VD: KL*2' },
    { key:'subUnit',label:'Đơn vị con',editable:row=>canManageStructure&&Boolean(row.__subWritable)&&row.progress!=='Đã hoàn thành'&&!row.__catalogParentId,width:125,suggestions:['Theo chính','m²','m','md','m³','Cái','Thanh','Bộ'],validate:(value,row)=>row.__subWritable&&String(value??'').trim().length>24?'Đơn vị tối đa 24 ký tự':null },
    { key: 'subTeamName', label: 'Đội thi công hạng mục phụ', editable: canManageStructure, type: 'select', options: quickTeamOptions, width: 190 },
    { key: 'progress', label: 'Tiến độ', editable: canManageStructure, type: 'select', options: ['Chưa làm', 'Đang làm', 'Đã hoàn thành'], width: 135 },
    {
      key: 'inspection',
      label: 'Nghiệm thu',
      editable: canManageStructure,
      type: 'select',
      options: ['Chưa nghiệm thu', 'Đạt nghiệm thu', 'Chưa đạt (Cần sửa)'],
      width: 160,
      validate: (value, row) => value === 'Đạt nghiệm thu' && row.progress !== 'Đã hoàn thành'
        ? 'Chỉ Đạt nghiệm thu khi Tiến độ = Đã hoàn thành'
        : null,
    },
    { key: 'targetDate', label: 'Hạn hoàn thành', editable: canManageStructure, type: 'date', width: 135 },
    { key: 'defectCount', label: 'Defect', editable: false, type: 'number', width: 85 },
  ] : [], [quickChildCatalog,quickChoicesByParent,currentProjectId,showQuickEdit, canManageStructure, normalizedStructureConfig.enabled, normalizedStructureConfig.label, quickStructureGroupOptions, quickWorkCategoryOptionsByFloor, quickTeamOptions]);

  const defectQuickColumns = React.useMemo<QuickGridColumn[]>(() => showQuickEdit ? [
    { key: 'structureGroup', label: normalizedStructureConfig.label || 'Khu/Khối', editable: false, width: 145 },
    { key: 'floorName', label: 'Tầng', editable: false, width: 125 },
    { key: 'roomName', label: 'Căn / Phòng', editable: false, width: 155 },
    { key: 'defectCode', label: 'Defect', editable: false, width: 100 },
    { key: 'description', label: 'Nội dung defect', editable: canEditDefects, required: true, width: 300 },
    { key: 'category', label: 'Nhóm lỗi', editable: canEditDefects, type: 'select', options: DEFECT_CATEGORIES, width: 185 },
    { key: 'dueDate', label: 'Deadline defect', editable: canEditDefects, type: 'date', width: 145 },
    { key: 'assignedTo', label: 'Đội phụ trách defect', editable: canEditDefects, type: 'select', options: quickTeamOptions, width: 190 },
    { key: 'completedAt', label: 'Ngày hoàn thành thực tế defect', editable: canEditDefects, type: 'date', width: 190 },
    { key: 'status', label: 'Trạng thái defect', editable: canEditDefects, type: 'select', options: ['Mới phát hiện', 'Đang sửa', 'Đã khắc phục', 'Đã nghiệm thu'], width: 155 },
  ] : [], [showQuickEdit, canEditDefects, normalizedStructureConfig.label, quickTeamOptions]);

  const quickStructureActions=(row:QuickGridRow,column:QuickGridColumn,drafts:QuickGridRow[]):QuickGridCellAction[]=>{
    if(quickEditMode!=='rooms'||!canManageStructure)return [];
    const floorRow=drafts.find(r=>r.__floorId===row.__floorId&&r.__floorPrimary);
    const roomRow=drafts.find(r=>r.__recordId===row.__recordId&&r.__groupPrimary);
    const actions:QuickGridCellAction[]=[];
    const addEdit=(label:string,target:QuickGridRow|undefined,columnKey:string)=>{if(target)actions.push({label,editTarget:{rowKey:target.__rowKey,columnKey}});};
    if(column.key==='structureGroup'){
      if(normalizedStructureConfig.enabled){
        const group=normalizedStructureConfig.groups.find(g=>g.id===row.__structureGroupId);
        if(group&&onQuickRenameGroup)actions.push({label:'Đổi tên Khu/Khối (lưu riêng)',rename:{value:group.name,save:async(name)=>{
          const request={groupId:group.id,name,expected:normalizedStructureConfig};
          planQuickGroupRename(quickLatestRef.current.normalizedStructureConfig,request);
          if(!quickLatestRef.current.canManageStructure)throw Error('Quyền đã thay đổi.');
          if(!await confirmAsync('Đổi tên “'+group.name+'” thành “'+name.trim()+'”? Giữ nguyên ID và toàn bộ tầng thuộc Khu/Khối. Lưu riêng lên Cloud.'))throw Error('Đã hủy đổi tên.');
          await onQuickRenameGroup(request);
        }}});
        addEdit('Chuyển cả tầng sang Khu/Khối khác',floorRow,'structureGroup');
      }
    }
    if(column.key==='floorName')addEdit('Đổi tên tầng',floorRow,'floorName');
    if(column.key==='roomName'||column.key==='floorName'){
      if(column.key==='roomName')addEdit('Đổi tên căn/phòng',roomRow,'roomName');
      actions.push({label:'Chuyển phòng sang tầng khác',disabledReason:'Chưa hỗ trợ chuyển hình học và lịch sử sang mặt bằng khác. Không thay đổi floorId.'});
    }
    if(column.key==='mainCategory'&&(row.__canAssignCategory||row.__canReassignCategory))addEdit('Đổi hạng mục chính',row,'mainCategory');
    return actions;
  };

  const saveRoomQuickRows = async (rows: QuickGridRow[], dirtyCellKeys: Set<string>) => {
    if (!canManageStructure) return;
    const dirtyRowKeys = new Set(Array.from(dirtyCellKeys).map((key) => key.split('::')[0]));
    const dirtyRows = rows.filter((row) => dirtyRowKeys.has(row.__rowKey));

    const childLinkRows=dirtyRows.filter(row=>dirtyCellKeys.has(row.__rowKey+'::childCatalogChoice'));
    let freshCatalog:ProjectChildCatalogItem[]=[];
    if(childLinkRows.length){
      if([...dirtyCellKeys].some(key=>!key.endsWith('::childCatalogChoice')))
        throw Error('Lưu riêng liên kết danh mục; không trộn với tên, ĐVT, khối lượng hoặc công thức.');
      const uid=getCurrentRealFirebaseUser()?.uid;
      if(!uid||quickChildCatalog?.uid!==uid||quickChildCatalog.projectId!==currentProjectId)
        throw Error('Không xác minh được danh mục hiện tại; mở lại bảng.');
      freshCatalog=await readProjectChildCatalogList(currentProjectId,uid);
      const live=quickLatestRef.current;
      if(quickCatalogScopeRef.current.projectId!==currentProjectId||!quickCatalogScopeRef.current.canManageStructure
         ||live.roomProgressList!==roomProgressList||live.workVolumes!==workVolumes||live.lockedRoomIds!==lockedRoomIds)
        throw Error('Dự án hoặc dữ liệu phòng đã thay đổi; mở lại bảng.');
    }

    const categoryRows=dirtyRows.filter(row=>dirtyCellKeys.has(row.__rowKey+'::mainCategory'));
    if(categoryRows.some(row=>quickRoomById.get(String(row.__recordId||''))?.workCategory)){
      if(!onChangeRoomMainCategories)throw Error('Phiên bản chưa hỗ trợ đổi hạng mục đã gán.');
      if([...dirtyCellKeys].some(key=>!key.endsWith('::mainCategory')))throw Error('Chỉ lưu đổi hạng mục chính trong lần này. Lưu các cột khác riêng.');
      const requests:RoomMainCategoryChangeRequest[]=[];
      for(const id of new Set(categoryRows.map(row=>String(row.__recordId||'')))){
        const room=quickRoomById.get(id);
        const selected=categoryRows.filter(row=>String(row.__recordId||'')===id);
        const targets=[...new Set(selected.map(row=>String(row.mainCategory||'').trim()))];
        if(!room?.workCategory||targets.length!==1||!targets[0])throw Error('Không trộn gán mới và đổi hạng mục đã có. Chọn duy nhất một hạng mục đích cho mỗi phòng.');
        if(targets[0]===room.workCategory)continue;
        if(lockedRoomIds.has(room.id)||selected.some(row=>!row.__canReassignCategory||row.__revision!==(room.revision??null)||row.__updatedAt!==room.updatedAt))
          throw Error('Phòng bị khóa, có lịch sử hoặc đã thay đổi. Mở lại bảng.');
        requests.push(planRoomMainCategoryChange(room,workVolumes,targets[0]).request);
      }
      if(!requests.length)return;
      if(requests.length>20)throw Error('Mỗi lần đổi tối đa 20 phòng để bảo đảm giao dịch an toàn.');
      const confirmed=await confirmAsync('Đổi hạng mục chính cho '+requests.length+' phòng? Giữ ID, hình học, khối lượng và công thức có cùng đơn vị; chuyển liên kết các hạng mục con. Chỉ đổi phòng chưa thi công, không có lịch sử Kho/Defect/Checklist. Dữ liệu cần online; chưa hỗ trợ Undo/Làm lại sau khi lưu Cloud.');
      if(!confirmed)return false;
      const live=quickLatestRef.current;
      if(!live.canManageStructure||live.roomProgressList!==roomProgressList||live.workVolumes!==workVolumes||live.floorPlans!==floorPlans||live.lockedRoomIds!==lockedRoomIds)throw Error('Dữ liệu hoặc quyền đã thay đổi trong khi xác nhận. Chưa đổi.');
      await onChangeRoomMainCategories(requests);
      return;
    }

    const floorEditById = new Map<string, { floorName: string; structureGroupId: string }>();
    const dirtyFloorIds=Array.from(new Set(dirtyRows.filter(row=>['floorName','structureGroup'].some(key=>dirtyCellKeys.has(row.__rowKey+'::'+key))).map(row=>String(row.__floorId||''))));
    for(const floorId of dirtyFloorIds){
      const current=quickFloorById.get(floorId);
      if(!current)throw Error('Tầng không còn hoạt động.');
      const changed=dirtyRows.filter(row=>row.__floorId===floorId&&['floorName','structureGroup'].some(key=>dirtyCellKeys.has(row.__rowKey+'::'+key)));
      if(changed.some(row=>!row.__floorPrimary||row.__floorRevision!==(current.revision??null)||row.__floorUpdatedAt!==(current.updatedAt??null)||row.__floorOriginalName!==current.floorName||row.__structureGroupId!==resolveFloorStructureGroupId(current,normalizedStructureConfig)||row.__structureToken!==quickStructureToken(normalizedStructureConfig)))throw Error('Tầng hoặc Khu/Khối đã thay đổi. Mở lại bảng.');
      const pick=(key:string,fallback:string)=>{
        const values=Array.from(new Set(changed.filter(row=>dirtyCellKeys.has(row.__rowKey+'::'+key)).map(row=>String(row[key]??'').trim())));
        if(values.length>1)throw Error('Một tầng có nhiều giá trị khác nhau.');
        return values[0]??fallback;
      };
      const nextName=pick('floorName',current.floorName);
      const currentGroup=resolveFloorStructureGroupId(current,normalizedStructureConfig);
      const nextGroup=normalizedStructureConfig.enabled?pick('structureGroup',currentGroup):currentGroup;
      if(nextName!==current.floorName&&!onRenameFloorPlan)throw Error('Chưa hỗ trợ đổi tên tầng.');
      if(nextGroup!==currentGroup&&!onUpdateFloorPlan)throw Error('Chưa hỗ trợ chuyển Khu/Khối.');
      if(nextName!==current.floorName||nextGroup!==currentGroup)floorEditById.set(floorId,{floorName:nextName,structureGroupId:nextGroup});
    }
    validateQuickFloorEdits(floorPlans,normalizedStructureConfig,floorEditById);
    const dirtyRoomRowKeys=new Set([...dirtyCellKeys].filter(key=>!key.endsWith('::floorName')&&!key.endsWith('::structureGroup')).map(key=>key.split('::')[0]));
    const dirtyRoomIds=Array.from(new Set(dirtyRows.filter(row=>dirtyRoomRowKeys.has(row.__rowKey)).map(row=>String(row.__recordId||'')).filter(Boolean)));
    const changedRooms: RoomProgressItem[] = [];

    dirtyRoomIds.forEach((roomId) => {
      const existing = roomProgressList.find((room) => room.id === roomId);
      if (!existing || !quickActive(existing) || !quickFloorById.has(existing.floorId)) throw Error('Phòng hoặc tầng không còn hoạt động. Mở lại bảng.');
      const allRows = rows.filter((row) => String(row.__recordId || '') === roomId);
      const changedForRoom = dirtyRows.filter((row) => String(row.__recordId || '') === roomId);
      if(changedForRoom.some(row=>row.__updatedAt!==existing.updatedAt||row.__revision!==(existing.revision??null)))throw Error('Dữ liệu phòng đã thay đổi. Mở lại bảng trước khi lưu.');
      const next: RoomProgressItem = { ...existing, subItems: existing.subItems ? existing.subItems.map((item) => ({ ...item })) : [] };
      const plannedFloorEdit = floorEditById.get(existing.floorId);
      if (plannedFloorEdit) next.floorName = plannedFloorEdit.floorName;

      const pickShared = (key: string, fallback: unknown) => {
        const changed = changedForRoom.filter((row) => dirtyCellKeys.has(`${row.__rowKey}::${key}`));
        const values = Array.from(new Set(changed.map((row) => String(row[key] ?? ''))));
        if (values.length > 1) throw new Error(`Căn ${existing.roomName}: cột ${key} có nhiều giá trị khác nhau giữa các dòng hạng mục phụ.`);
        return changed.length ? changed[changed.length - 1][key] : fallback;
      };

      if(changedForRoom.some(row=>dirtyCellKeys.has(row.__rowKey+'::roomName')))next.roomName = String(pickShared('roomName', existing.roomName) || '').trim();
      const mainCategory = String(pickShared('mainCategory', existing.workCategory || '') || '').trim();
      const categoryDirty = changedForRoom.some((row) => dirtyCellKeys.has(`${row.__rowKey}::mainCategory`));
      const mainCategoryRecord = categoryDirty&&mainCategory ? resolveQuickCategoryRecord(workVolumes,existing.floorId,mainCategory) : undefined;
      if (categoryDirty && mainCategory && !mainCategoryRecord) {
        throw new Error(`Hạng mục “${mainCategory}” không xác định duy nhất ID tại tầng này. Hãy kiểm tra danh mục trước khi đổi.`);
      }
      if (categoryDirty) {
        next.workCategory = mainCategory || undefined;
        next.workCategoryId = mainCategoryRecord ? (mainCategoryRecord.workCategoryId || mainCategoryRecord.id) : undefined;
      }
      const quantityEdits:GridQuantityEdit[]=[];
      const seenMain=new Map<string,unknown>();
      const hasQuantityChange=changedForRoom.some(row=>['mainVolume','subVolume','subUnit'].some(key=>dirtyCellKeys.has(row.__rowKey+'::'+key)));
      if(hasQuantityChange&&categoryDirty)throw Error('Lưu hạng mục chính trước khi nhập khối lượng.');
      if(hasQuantityChange){
        if(lockedRoomIds.has(existing.id)||isRoomQuantityLocked(existing))throw Error('Phòng đã khóa hoặc đã nghiệm thu.');
        if(changedForRoom.some(row=>row.__updatedAt!==existing.updatedAt||row.__revision!==(existing.revision??null)))throw Error('Dữ liệu đã thay đổi. Mở lại bảng trước khi sửa khối lượng.');
      }
      for(const row of changedForRoom){
        const category=String(row.__category||'');
        const mainDirty=dirtyCellKeys.has(row.__rowKey+'::mainVolume');
        const subDirty=dirtyCellKeys.has(row.__rowKey+'::subVolume');
        const unitDirty=dirtyCellKeys.has(row.__rowKey+'::subUnit');
        if(mainDirty){
          const key=String(row.__categoryGroupKey||'');
          if(seenMain.has(key)&&seenMain.get(key)!==row.mainVolume)throw Error('Các dòng cùng hạng mục chính có công thức khác nhau.');
          if(!seenMain.has(key)){seenMain.set(key,row.mainVolume);quantityEdits.push({category,raw:row.mainVolume,volumeDirty:true});}
        }
        if(subDirty||unitDirty){
          const stageId=String(row.__subItemId||'');
          if(!stageId)throw Error('Cần lưu hạng mục con trước khi nhập khối lượng.');
          quantityEdits.push({category,stageId,raw:row.subVolume,unit:row.subUnit,volumeDirty:subDirty,unitDirty});
        }
      }
      if(quantityEdits.length){
        Object.assign(next,applyRoomGridQuantities(next,quickFloorById.get(existing.floorId),workVolumes,quantityEdits));
      }

      let childSelectionChanged=false,addedFromChoice=false;
      allRows.forEach((row) => {
        const subId = String(row.__subItemId || '').trim();
        const rowDirty = Array.from(dirtyCellKeys).some((key) => key.startsWith(`${row.__rowKey}::`));
        if (!rowDirty) return;
        let sub = subId ? next.subItems?.find((item) => item.id === subId) : undefined;
        const name = String(row.subItemName || '').trim();
        if (!sub && subId)throw Error('Hạng mục con đã thay đổi. Mở lại bảng.');
        const choiceDirty=dirtyCellKeys.has(row.__rowKey+'::childCatalogChoice');
        const selectedId=choiceDirty?String(row.childCatalogChoice||''):'';
        const choiceParent=choiceDirty?resolveRoomQuantityGroup(existing,String(row.__category||''),workVolumes,sub).workCategoryId:undefined;
        if(choiceDirty&&(!choiceParent||choiceParent!==row.__catalogParentId||
          lockedRoomIds.has(existing.id)||isRoomQuantityLocked(existing,sub)||sub?.status==='Đã hoàn thành'||!(sub?row.__subWritable:row.__mainWritable)))
          throw Error('Phòng hoặc hạng mục bị khóa, đã nghiệm thu hoặc đổi mã chính.');
        const choice=selectedId&&choiceParent?buildQuickChildChoices(freshCatalog,choiceParent).find(item=>childChoiceValue(item)===selectedId):undefined;
        if(selectedId&&!choice)throw Error('Không còn mục con và ĐVT đã chọn; mở lại bảng.');
        if(!sub&&choice){
          const category=String(row.__category||mainCategory);
          if((existing.subItems||[]).some(stage=>resolveRoomQuantityGroup(existing,stage.category||existing.workCategory||'',workVolumes,stage).workCategoryId===choiceParent))
            throw Error('Hạng mục chính đã có một dòng con. Mở Nghiệm thu căn để thêm dòng mới.');
          sub={id:createEntityId('sub-custom'),name:choice.catalog?.originName||choice.name,volumeUnit:choice.unit,
            category,workCategoryId:choiceParent,status:'Chưa làm',inspectionStatus:'Chưa nghiệm thu',...(choice.catalog?{childCatalogId:choice.catalog.id}:{})};
          next.subItems=[...(next.subItems||[]),sub];
          childSelectionChanged=true;addedFromChoice=true;
          return;
        }
        if (!sub && (!name || !dirtyCellKeys.has(row.__rowKey+'::subItemName'))) return;
        if (!sub) {
          const category=categoryDirty?mainCategory:String(row.__category||mainCategory);
          const group=resolveRoomQuantityGroup(next,category,workVolumes);
          if(category&&!group.writable)throw Error(group.reason);
          sub = {
            id: createEntityId('sub-custom'),
            name,
            category: category || undefined,
            workCategoryId: group.workCategoryId,
            status: 'Chưa làm',
            inspectionStatus: 'Chưa nghiệm thu',
          };
          next.subItems = [...(next.subItems || []), sub];
        }
        if(choiceDirty){
          const choiceGroup=resolveRoomQuantityGroup(next,sub.category||next.workCategory||'',workVolumes,sub);
          const parentUnit=choiceGroup.writable&&choiceGroup.workCategoryId===choiceParent?choiceGroup.unit:undefined;
          if(choice?.catalog){
            const linked=linkStageToCatalog(sub,choiceParent!,choice.catalog,true,parentUnit);
            if(sub.childCatalogId!==linked.childCatalogId){sub.childCatalogId=linked.childCatalogId;sub.workCategoryId=choiceParent;childSelectionChanged=true;}
          }else if(choice){
            // A legacy option only describes the same existing stage; selecting it is not a rename or detach.
            if(sub.childCatalogId||teamRateKey(choiceParent,sub.name,resolveEffectiveChildUnit(sub.volumeUnit,parentUnit))!==choice.billingKey)
              throw Error('Tên/ĐVT của dòng đã lưu khác. Không tự đổi khối lượng hay liên kết.');
          }else if(sub.childCatalogId){delete sub.childCatalogId;childSelectionChanged=true;}
        }
        if(sub.childCatalogId&&(dirtyCellKeys.has(row.__rowKey+'::subItemName')||dirtyCellKeys.has(row.__rowKey+'::subUnit')))
          throw Error('Bỏ liên kết danh mục và lưu riêng trước khi đổi tên hoặc ĐVT con.');
        if(dirtyCellKeys.has(row.__rowKey+'::subItemName'))sub.name = name || sub.name;
        const teamName = String(row.subTeamName || '').trim();
        const team = quickTeamByName.get(teamName.toLocaleLowerCase('vi-VN'));
        if (dirtyCellKeys.has(`${row.__rowKey}::subTeamName`)) {
          const teamMatches = teams.filter((item) => item.name.trim().toLocaleLowerCase('vi-VN') === teamName.toLocaleLowerCase('vi-VN'));
          if (teamName && teamMatches.length > 1) throw new Error(`Đội “${teamName}” trùng tên, không thể đổi teamId tự động.`);
          sub.assignedTeam = team?.name || teamName || undefined;
          sub.teamId = teamMatches[0]?.id;
        }
        if(dirtyCellKeys.has(row.__rowKey+'::progress'))sub.status = String(row.progress || sub.status || 'Chưa làm') as AcceptanceStatus;
        if(dirtyCellKeys.has(row.__rowKey+'::inspection'))sub.inspectionStatus = String(row.inspection || sub.inspectionStatus || 'Chưa nghiệm thu') as RoomInspectionResult;
        if (sub.inspectionStatus === 'Đạt nghiệm thu' && sub.status !== 'Đã hoàn thành') {
          throw new Error(`Căn ${next.roomName} / ${sub.name}: không thể Đạt nghiệm thu khi chưa hoàn thành.`);
        }
        if(dirtyCellKeys.has(row.__rowKey+'::targetDate'))sub.targetDate = String(row.targetDate || '').trim() || undefined;
      });

      if(childLinkRows.length&&!childSelectionChanged)return;
      const operational = next.subItems || [];
      if(addedFromChoice||changedForRoom.some(row=>['progress','inspection','subItemName'].some(key=>dirtyCellKeys.has(row.__rowKey+'::'+key))))next.inspectionStatus = operational.length > 0
        ? operational.every((item) => item.inspectionStatus === 'Đạt nghiệm thu')
          ? 'Đạt nghiệm thu'
          : operational.some((item) => item.inspectionStatus === 'Chưa đạt (Cần sửa)')
            ? 'Chưa đạt (Cần sửa)'
            : 'Chưa nghiệm thu'
        : next.inspectionStatus;
      next.updatedAt = Date.now();
      changedRooms.push(next);
    });

    const floorChangeCount = floorEditById.size;
    if(!floorChangeCount&&!changedRooms.length)return;
    const changingUnits=dirtyRows.some(row=>dirtyCellKeys.has(row.__rowKey+'::subUnit'));
    const confirmed = await confirmAsync(`Lưu thay đổi cho ${changedRooms.length} Căn / Phòng${floorChangeCount ? ` và ${floorChangeCount} Tầng/Khu-Khối` : ''}? floorId, ID Căn, highlight, Defect và lịch sử được giữ nguyên.${changingUnits?' Đổi đơn vị không tự quy đổi khối lượng; công thức cũ chuyển nhập tay nếu không nhập công thức mới.':''}`);
    if (!confirmed) return false;
    if(childLinkRows.some(row=>!!row.childCatalogChoice)){
      const uid=getCurrentRealFirebaseUser()?.uid;
      if(!uid||uid!==quickChildCatalog?.uid)throw Error('Phiên đăng nhập đã thay đổi.');
      const verified=await readProjectChildCatalogList(currentProjectId,uid);
      for(const row of childLinkRows){
        if(!row.childCatalogChoice)continue;
        const parent=String(row.__catalogParentId||'');
        const old=buildQuickChildChoices(freshCatalog,parent).find(item=>childChoiceValue(item)===row.childCatalogChoice);
        const next=buildQuickChildChoices(verified,parent).find(item=>childChoiceValue(item)===row.childCatalogChoice);
        if(!old||!next||old.billingKey!==next.billingKey||old.catalog?.revision!==next.catalog?.revision)
          throw Error('Danh mục vừa đổi. Mở lại bảng trước khi lưu.');
      }
    }
    if(childLinkRows.length&&quickCatalogScopeRef.current.projectId!==currentProjectId)throw Error('Dự án đã thay đổi.');
    const live=quickLatestRef.current;
    if(!live.canManageStructure||live.roomProgressList!==roomProgressList||live.floorPlans!==floorPlans||live.workVolumes!==workVolumes||live.lockedRoomIds!==lockedRoomIds||quickStructureToken(live.normalizedStructureConfig)!==quickStructureToken(normalizedStructureConfig))throw Error('Dữ liệu/quyền đã thay đổi trong lúc xác nhận. Mở lại bảng và kiểm tra.');

    if (changedRooms.length){if (onBatchSaveRooms) onBatchSaveRooms(changedRooms);
    else changedRooms.forEach((room) => onSaveRoomProgress(room));}

    for (const [floorId, edit] of floorEditById) {
      const floor = floorPlans.find((item) => item.id === floorId);
      if (!floor) continue;
      const currentGroupId = resolveFloorStructureGroupId(floor, normalizedStructureConfig);
      if (normalizedStructureConfig.enabled && edit.structureGroupId && edit.structureGroupId !== currentGroupId) {
        if (!onUpdateFloorPlan) throw new Error('Phiên bản ứng dụng chưa hỗ trợ đổi Khu/Khối của tầng.');
        onUpdateFloorPlan(floorId, { structureGroupId: edit.structureGroupId });
      }
      if (edit.floorName !== floor.floorName) {
        if (!onRenameFloorPlan) throw new Error('Phiên bản ứng dụng chưa hỗ trợ đổi tên tầng an toàn.');
        onRenameFloorPlan(floorId, edit.floorName);
      }
    }
  };

  const saveDefectQuickRows = async (rows: QuickGridRow[], dirtyCellKeys: Set<string>) => {
    if (!canEditDefects) return;
    if (!onUpdateDefect) throw new Error('Phiên bản ứng dụng chưa hỗ trợ cập nhật Defect hàng loạt.');
    const dirtyRowKeys = new Set(Array.from(dirtyCellKeys).map((key) => key.split('::')[0]));
    const changedRows = rows.filter((row) => dirtyRowKeys.has(row.__rowKey));
    const nextDefects = changedRows.map((row) => {
      const existing = defects.find((defect) => defect.id === String(row.__defectId || row.__rowKey));
      if (!existing || existing.deletedAt || row.__defectSnapshot!==JSON.stringify([existing.revision??null,existing.updatedAt??null])) throw new Error('Defect đã thay đổi hoặc không còn tồn tại. Mở lại bảng.');
      const isDirty = (key: string) => dirtyCellKeys.has(`${row.__rowKey}::${key}`);
      const assignedTo = isDirty('assignedTo') ? String(row.assignedTo || '').trim() : existing.assignedTo;
      const matches = isDirty('assignedTo') && assignedTo
        ? teams.filter((item) => item.name.trim().toLocaleLowerCase('vi-VN') === assignedTo.toLocaleLowerCase('vi-VN')) : [];
      if (matches.length > 1) throw new Error(`Đội “${assignedTo}” trùng tên. Không thể đổi teamId bằng tên không rõ.`);
      const nextStatus = isDirty('status') ? String(row.status || existing.status) as DefectStatus : existing.status;
      return {
        ...existing,
        ...(isDirty('description') ? { description: String(row.description || '').trim() } : {}),
        ...(isDirty('category') ? { category: String(row.category || existing.category) as DefectCategory } : {}),
        ...(isDirty('dueDate') ? { dueDate: String(row.dueDate || '').trim() || undefined } : {}),
        ...(isDirty('assignedTo') ? { assignedTo, teamId: matches[0]?.id } : {}),
        completedAt: isDirty('completedAt') ? String(row.completedAt || '').trim() || undefined
          : isDirty('status') && (nextStatus === 'Mới phát hiện' || nextStatus === 'Đang sửa') ? undefined : existing.completedAt,
        status: nextStatus,
        updatedAt: Date.now(),
      } as DefectItem;
    });
    const confirmed = await confirmAsync(`Lưu ${nextDefects.length} Defect đã chỉnh trong bảng? Ảnh trước/sau sửa và defectId được giữ nguyên.`);
    if (!confirmed) return false;
    const live=quickLatestRef.current;
    if(!live.canEditDefects||live.defects!==defects||live.teams!==teams)throw Error('Defect hoặc quyền đã thay đổi khi xác nhận. Mở lại bảng.');
    nextDefects.forEach((defect) => onUpdateDefect(defect));
  };

  const mapFloorDefects = floorDefects.filter((d) => mapLayers.resolvedDefects || !(d.status === 'Đã nghiệm thu' || d.status === 'Đã khắc phục'));

  // Generate a collision-safe default name for quick room creation.
  const getNextAvailableQuickRoomName = () => {
    const existingNames = new Set(
      floorRooms.map((room) => String(room.roomName || '').trim().toLocaleLowerCase('vi-VN'))
    );
    let index = 1;
    while (existingNames.has(`căn / phòng ${index}`.toLocaleLowerCase('vi-VN'))) index += 1;
    return `Căn / Phòng ${index}`;
  };
  const normalizeDxfCatalogName = (value: unknown) =>
    String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');

  const prepareDxfRoomImport = async (
    file: File,
    target: { floorId: string; floorName: string; structureGroupId?: string; createFloor?: boolean }
  ) => {
    if (!canManageStructure) return;
    if (!/\.dxf$/i.test(file.name)) throw new Error('Chỉ chấp nhận tệp AutoCAD DXF (.dxf).');
    if (file.size <= 0 || file.size > 20 * 1024 * 1024) {
      throw new Error('DXF rỗng hoặc vượt giới hạn 20 MB. Hãy tách bản vẽ theo tầng trước khi nhập.');
    }

    const text = await file.text();
    // DXF parsing/rendering is a specialist path. Keep its ~700-line parser out of the
    // normal Floor Plan navigation chunk and load it only after the user selects a DXF.
    const { detectRoomsFromDxf, renderDxfFloorPlanSvgDataUrl, analyzeDxfQuantities } = await import('../utils/dxfRoomDetection');
    // Read-only quantity preview. The existing room import remains separately gated.
    const quantityTakeoff = analyzeDxfQuantities(text);
    let result: DxfRoomDetectionResult | null = null;
    try {
      result = detectRoomsFromDxf(text);
    } catch (error) {
      // DXFs with only LINE/ARC/BLOCK still deserve an exportable survey.
      // Do not swallow corruption or other unknown parser failures.
      if (!(error instanceof Error) || !error.message.startsWith('Không tìm thấy HATCH boundary hoặc LWPOLYLINE kín')) throw error;
    }
    let cadRender: DxfFloorPlanRenderResult | null = null;
    try {
      cadRender = renderDxfFloorPlanSvgDataUrl(text);
    } catch (error) {
      console.warn('DXF CAD background render warning:', error);
    }
    const currentFloorRooms = roomProgressList.filter((room) => room.floorId === target.floorId);
    const existingNames = new Set(currentFloorRooms.map((room) => normalizeDxfCatalogName(room.roomName)));
    const catalogByExactName = new Map<string, WorkVolume[]>();
    workVolumes.forEach((work) => {
      const key = normalizeDxfCatalogName(work.title);
      if (!key) return;
      catalogByExactName.set(key, [...(catalogByExactName.get(key) || []), work]);
    });

    const candidates: PendingDxfReviewCandidate[] = (result?.candidates || []).map((candidate) => {
      const exactMatches = catalogByExactName.get(normalizeDxfCatalogName(candidate.layer)) || [];
      const mappedWork = exactMatches.length === 1 ? exactMatches[0] : undefined;
      const nameConflict = existingNames.has(normalizeDxfCatalogName(candidate.roomName));
      return {
        ...candidate,
        selected: candidate.hasDetectedName && !nameConflict,
        workCategoryId: mappedWork ? (mappedWork.workCategoryId || mappedWork.id) : undefined,
        workCategoryName: mappedWork?.title,
      };
    });

    // Only preselect a category on an unambiguous exact layer-name match, with
    // a compatible work unit. Mapping is volatile preview state, never Cloud data.
    const layerMappings: CadLayerMappings = {};
    for (const layer of quantityTakeoff.layers) {
      const matches = catalogByExactName.get(normalizeDxfCatalogName(layer.layer)) || [];
      if (matches.length !== 1) continue;
      const work = matches[0];
      const options = supportedCadMetrics(work.unit);
      if (!options.length) continue;
      layerMappings[layer.layer] = { workCategoryId: work.workCategoryId || work.id, metric: options[0] };
    }

    setPendingDxfImport({
      layerMappings,
      floorId: target.floorId,
      floorName: target.floorName,
      structureGroupId: target.structureGroupId,
      createFloor: Boolean(target.createFloor),
      fileName: file.name,
      unitLabel: quantityTakeoff.unitLabel,
      quantityTakeoff,
      cadFloorPlanDataUrl: cadRender?.dataUrl,
      cadRenderedEntities: cadRender?.renderedEntities,
      cadSkippedEntities: cadRender?.skippedEntities,
      cadLayers: cadRender?.layers,
      useCadFloorPlan: Boolean(cadRender?.dataUrl) && !(floorPlans.find((item) => item.id === target.floorId)?.imageUrl),
      dxfExtents: result?.extents || cadRender?.extents,
      warnings: [
        ...(result?.warnings || []),
        ...quantityTakeoff.warnings,
        ...(!result ? ['DXF không có vùng phòng kín phù hợp: có thể xem/xuất thống kê layer nhưng không tạo Căn/Phòng.'] : []),
        ...(cadRender?.skippedEntities ? [`Mặt bằng CAD đã bỏ qua ${cadRender.skippedEntities} entity chưa hỗ trợ hoặc vượt giới hạn render an toàn.`] : []),
        ...(candidates.some((candidate) => !candidate.hasDetectedName)
          ? ['Có vùng chưa tìm thấy TEXT/MTEXT bên trong. Các dòng này mặc định chưa chọn; hãy đặt tên rồi chọn nếu đúng Căn / Phòng.']
          : []),
        ...(candidates.some((candidate) => existingNames.has(normalizeDxfCatalogName(candidate.roomName)))
          ? ['Có tên Căn / Phòng đã tồn tại trên tầng. Các dòng trùng tên mặc định chưa chọn để tránh ghi đè highlight hiện có.']
          : []),
      ],
      candidates,
    });
  };

  const downloadPendingDxfTakeoff = async () => {
    const current = pendingDxfImport;
    if (!current?.quantityTakeoff?.layers.length) return;
    const { exportDxfQuantitiesCsv } = await import('../utils/dxfRoomDetection');
    const fileBase = current.fileName.replace(/\.dxf$/i, '').replace(/[\\/:*?"<>|]/g, '_');
    try {
      await saveTextFile(exportDxfQuantitiesCsv(current.quantityTakeoff), `${fileBase}-CAD-KL-THEO-LAYER.csv`, 'text/csv;charset=utf-8');
    } catch (error) {
      alert(`Không thể xuất CSV bóc tách CAD: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const updatePendingDxfLayerMapping = (layer: string, workCategoryId: string, metric?: CadQuantityMetric) => {
    setPendingDxfImport((current) => {
      if (!current) return current;
      const next = { ...current.layerMappings };
      if (!workCategoryId) delete next[layer];
      else {
        const work = workVolumes.find((item) => (item.workCategoryId || item.id) === workCategoryId);
        next[layer] = { workCategoryId, metric: metric || supportedCadMetrics(work?.unit || '')[0] || 'area' };
      }
      return { ...current, layerMappings: next };
    });
  };

  const downloadCadLayerComparison = async () => {
    if (!pendingDxfImport || cadLayerComparisons.length === 0) return;
    const fileBase = pendingDxfImport.fileName.replace(/\.dxf$/i, '').replace(/[\\/:*?"<>|]/g, '_');
    try {
      await saveTextFile(exportCadLayerComparisonCsv(cadLayerComparisons), `${fileBase}-CAD-DOI-CHIEU-HANG-MUC.csv`, 'text/csv;charset=utf-8');
    } catch (error) {
      alert(`Không thể xuất CSV đối chiếu: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const updatePendingDxfCandidate = (candidateId: string, updates: Partial<PendingDxfReviewCandidate>) => {
    setPendingDxfImport((current) => current ? {
      ...current,
      candidates: current.candidates.map((candidate) => candidate.id === candidateId ? { ...candidate, ...updates } : candidate),
    } : current);
  };

  const applyPendingDxfRooms = async () => {
    if (!pendingDxfImport || !canManageStructure) return;
    const existingFloor = floorPlans.find((item) => item.id === pendingDxfImport.floorId);
    const floor: FloorPlan | null = existingFloor || (pendingDxfImport.createFloor ? {
      id: pendingDxfImport.floorId,
      floorName: pendingDxfImport.floorName,
      structureGroupId: pendingDxfImport.structureGroupId,
      imageUrl: pendingDxfImport.useCadFloorPlan ? (pendingDxfImport.cadFloorPlanDataUrl || '') : '',
      uploadedAt: toLocalDateInputValue(new Date()),
    } : null);
    if (!floor) {
      alert('Tầng đích không còn tồn tại. Hãy chọn lại DXF.');
      setPendingDxfImport(null);
      return;
    }
    const selected = pendingDxfImport.candidates.filter((candidate) => candidate.selected);
    if (!selected.length) {
      alert('Chưa chọn Căn / Phòng DXF nào để tạo.');
      return;
    }

    const existingNames = new Set(
      roomProgressList
        .filter((room) => room.floorId === floor.id)
        .map((room) => normalizeDxfCatalogName(room.roomName))
    );
    const selectedNames = new Set<string>();
    for (const candidate of selected) {
      const name = candidate.roomName.trim();
      const key = normalizeDxfCatalogName(name);
      if (!name) {
        alert('Có dòng DXF chưa có tên Căn / Phòng.');
        return;
      }
      if (existingNames.has(key)) {
        alert(`Căn / Phòng “${name}” đã tồn tại trên ${floor.floorName}. Hệ thống không ghi đè highlight qua DXF.`);
        return;
      }
      if (selectedNames.has(key)) {
        alert(`Tên “${name}” bị trùng trong các dòng DXF đang chọn.`);
        return;
      }
      selectedNames.add(key);
    }

    const now = Date.now();
    const newRooms: RoomProgressItem[] = selected.map((candidate, index) => {
      const work = candidate.workCategoryId
        ? workVolumes.find((item) => (item.workCategoryId || item.id) === candidate.workCategoryId || item.id === candidate.workCategoryId)
        : undefined;
      const mappedArea = work && unitKey(work.unit) === 'm²' && Number.isFinite(candidate.areaM2) ? Number(candidate.areaM2) : undefined;
      return {
        id: createEntityId('ROOM'),
        floorId: floor.id,
        floorName: floor.floorName,
        roomName: candidate.roomName.trim(),
        workCategory: work?.title,
        workCategoryId: work ? (work.workCategoryId || work.id) : undefined,
        categoryVolumes: work && mappedArea !== undefined ? { [work.title]: mappedArea } : undefined,
        categoryVolumeUnits: work && mappedArea !== undefined ? { [work.title]: 'm²' } : undefined,
        workVolume: mappedArea,
        volumeUnit: mappedArea !== undefined ? 'm²' : undefined,
        x: Math.min(100, Math.max(0, candidate.x)),
        y: Math.min(100, Math.max(0, candidate.y)),
        width: Math.min(100, Math.max(0.1, candidate.width)),
        height: Math.min(100, Math.max(0.1, candidate.height)),
        points: candidate.points.map((point) => ({
          x: Math.min(100, Math.max(0, point.x)),
          y: Math.min(100, Math.max(0, point.y)),
        })),
        // DXF room candidates are closed HATCH/LWPOLYLINE boundaries. Keep them as
        // polygon semantics so rendering + Defect hit-testing use the actual geometry.
        isPolyline: false,
        frameStatus: 'Chưa làm',
        boardStatus: 'Chưa làm',
        frameInspectionStatus: 'Chưa nghiệm thu',
        boardInspectionStatus: 'Chưa nghiệm thu',
        inspectionStatus: 'Chưa nghiệm thu',
        inspectorName: inspectorName || undefined,
        notes: `Nhận diện từ DXF · ${candidate.source} · Layer: ${candidate.layer || '(không tên)'}${candidate.areaM2 !== undefined ? ` · Diện tích: ${formatDecimal(candidate.areaM2)} m²` : ''}`,
        cadSource: {
          format: 'DXF',
          rawPoints: candidate.rawPoints,
          extents: pendingDxfImport.dxfExtents,
          layer: candidate.layer || '',
          source: candidate.source,
        },
        createdAt: now + index,
        updatedAt: now + index,
      };
    });

    const confirmed = await confirmAsync(
      `${pendingDxfImport.createFloor ? 'Tạo tầng và ' : 'Tạo '}${newRooms.length} Căn / Phòng từ DXF trên “${floor.floorName}”?\n\n` +
      '• HATCH/Polyline → polygon highlight\n' +
      (pendingDxfImport.useCadFloorPlan ? '• CAD DXF → mặt bằng nền cùng hệ tọa độ highlight\n' : '') +
      '• TEXT/MTEXT → tên Căn / Phòng\n' +
      '• Nếu gán hạng mục m² và DXF có đơn vị hợp lệ, diện tích sẽ được lưu vào phòng mới (không chỉ xem trước)\n' +
      '• Bảng đối chiếu layer phía trên KHÔNG ghi khối lượng vào dự án\n' +
      '• Không ghi đè Căn / Phòng đã tồn tại'
    );
    if (!confirmed) return;

    if (pendingDxfImport.createFloor && !existingFloor) onAddFloorPlan(floor);
    if (!pendingDxfImport.createFloor && pendingDxfImport.useCadFloorPlan && pendingDxfImport.cadFloorPlanDataUrl && existingFloor && !existingFloor.imageUrl && onUpdateFloorPlanImage) {
      try {
        await onUpdateFloorPlanImage(existingFloor.id, pendingDxfImport.cadFloorPlanDataUrl);
      } catch (error) {
        alert(error instanceof Error ? error.message : 'Không thể lưu ảnh mặt bằng an toàn. Hãy thử lại.');
        return;
      }
    }
    if (onCreateMultipleRoomProgress) onCreateMultipleRoomProgress(newRooms);
    else newRooms.forEach((room) => onSaveRoomProgress(room));
    setSelectedFloorId(floor.id);
    setPendingDxfImport(null);
    setNewFloorName('');
    alert(`✅ Đã ${pendingDxfImport.createFloor ? 'tạo tầng và ' : 'tạo '}${newRooms.length} Căn / Phòng từ DXF trên ${floor.floorName}.`);
  };

  const createPendingDxfFloorOnly = () => {
    if (!pendingDxfImport?.createFloor || !canManageStructure) return;
    if (!floorPlans.some((item) => item.id === pendingDxfImport.floorId)) {
      onAddFloorPlan({
        id: pendingDxfImport.floorId,
        floorName: pendingDxfImport.floorName,
        structureGroupId: pendingDxfImport.structureGroupId,
        imageUrl: pendingDxfImport.useCadFloorPlan ? (pendingDxfImport.cadFloorPlanDataUrl || '') : '',
        uploadedAt: toLocalDateInputValue(new Date()),
      });
    }
    setSelectedFloorId(pendingDxfImport.floorId);
    setPendingDxfImport(null);
    setNewFloorName('');
    alert(`✅ Đã tạo tầng “${pendingDxfImport.floorName}”. Không tạo Căn / Phòng tự động.`);
  };


  const [draggingRoomsPreview, setDraggingRoomsPreview] = useState<Record<string, RoomProgressItem> | null>(null);
  const draggingRoomsPreviewRef = useRef<Record<string, RoomProgressItem> | null>(null);

  const [geometryReview,setGeometryReview]=useState<{plan:QuantityAdjustmentPlan;projectId:string}|null>(null);
  const geometryReviewRef=useRef<typeof geometryReview>(null);
  const [geometryReviewBusy,setGeometryReviewBusy]=useState(false);
  const [geometryReviewError,setGeometryReviewError]=useState('');
  const clearGeometryReview=()=>{geometryReviewRef.current=null;setGeometryReview(null);setGeometryReviewError('');};
  useEffect(()=>{if(geometryReviewRef.current&&(!canManageStructure||geometryReviewRef.current.projectId!==currentProjectId||geometryReviewRef.current.plan.input.floorId!==activeFloor?.id))clearGeometryReview()},[canManageStructure,currentProjectId,activeFloor?.id]);
  const commitReviewedGeometry=async(candidates:RoomProgressItem[])=>{
    if(!canManageStructure||!activeFloor||!candidates.length||geometryReviewRef.current)return;
    try{
      if(candidates.some(r=>lockedRoomIds.has(r.id)))throw Error('Có Highlight đang khóa vị trí.');
      const initial={kind:'geometry' as const,floorId:activeFloor.id,edits:candidates.map(geometryEditFromRoom),acceptedRoomIds:[]};
      const pending=planRoomQuantityAdjustment(initial,activeFloor,roomProgressList,workVolumes);
      if(!pending.changedRooms.size)return;
      if(!onCommitRoomQuantityAdjustment){
        if(pending.acceptedGeometryIds.length)throw Error('Chưa hỗ trợ xác nhận điều chỉnh nghiệm thu trên phiên bản này.');
        if(onBatchSaveRooms&&candidates.length>1)onBatchSaveRooms(candidates);else candidates.forEach(onSaveRoomProgress);
        return;
      }
      if(pending.acceptedGeometryIds.length){
        const plan=planRoomQuantityAdjustment({...initial,acceptedRoomIds:pending.acceptedGeometryIds},activeFloor,roomProgressList,workVolumes);
        const review={plan,projectId:currentProjectId};
        geometryReviewRef.current=review;setGeometryReview(review);setGeometryReviewError('');return;
      }
      await onCommitRoomQuantityAdjustment({...initial,token:pending.token,projectId:currentProjectId});
      notifyDefectsOutsideTransformedRooms(candidates);
    }catch(err){setCopyNotification(err instanceof Error?err.message:String(err));window.setTimeout(()=>setCopyNotification(null),4200);}
  };
  const confirmGeometryReview=async()=>{
    if(!geometryReviewRef.current||!onCommitRoomQuantityAdjustment||geometryReviewBusy)return;
    const {plan,projectId}=geometryReviewRef.current;
    setGeometryReviewBusy(true);setGeometryReviewError('');
    try{
      await onCommitRoomQuantityAdjustment({...plan.input,token:plan.token,projectId});
      notifyDefectsOutsideTransformedRooms([...plan.changedRooms.values()]);
      clearGeometryReview();
    }catch(err){setGeometryReviewError(err instanceof Error?err.message:String(err));}
    finally{setGeometryReviewBusy(false)}
  };
  const displayedFloorRooms = React.useMemo(() => {
    if(geometryReview)return floorRooms.map(r=>geometryReview.plan.changedRooms.get(r.id)||r);
    if (!draggingRoomsPreview) return floorRooms;
    return floorRooms.map((r) => draggingRoomsPreview[r.id] || r);
  }, [floorRooms, draggingRoomsPreview, geometryReview]);

  // Visual order only: business room list, color assignment and Defect linkage stay unchanged.
  const layerFloorRooms = React.useMemo(() => floorRooms.filter(room => room.deletedAt == null), [floorRooms]);
  const layerDisplayRooms = React.useMemo(() => resolveHighlightLayerOrder(
    displayedFloorRooms.filter(room => room.deletedAt == null), activeFloor?.highlightLayerOrder
  ), [displayedFloorRooms, activeFloor?.highlightLayerOrder]);
  const roomColorIndices = React.useMemo(() => new Map(displayedFloorRooms.map((room, i) => [room.id, i])), [displayedFloorRooms]);
  const menuLayerRoom = touchMenu?.room && layerFloorRooms.find(room => room.id === touchMenu.room?.id);
  const changeHighlightLayer = (move: HighlightLayerMove) => {
    if (!canManageStructure || !activeFloor || !onUpdateFloorPlan || !menuLayerRoom ||
        isRoomCreationDrawing || isShapeDrawing || isDefectPinPlacementMode || relocatingDefectId) return;
    const order = resolveHighlightLayerOrder(layerFloorRooms, activeFloor.highlightLayerOrder).map(room => room.id);
    const ids = selectedRoomIds.includes(menuLayerRoom.id) ? selectedRoomIds : [menuLayerRoom.id];
    const next = moveHighlightLayers(order, ids, move);
    if (JSON.stringify(next) !== JSON.stringify(order)) {
      onUpdateFloorPlan(activeFloor.id, {highlightLayerOrder: next}, highlightLayerToken(activeFloor, layerFloorRooms));
    }
    setTouchMenu(null);
  };

  // Read-only, deterministic floor-wide colors for both main and child stages.
  const highlightColorLegend = React.useMemo(() => buildFloorHighlightColorLegend(floorRooms), [floorRooms]);
  const [showHighlightColorLegend, setShowHighlightColorLegend] = useState(false);
  const legendDisplayNames=new Map<string,Set<string>>();
  for(const room of floorRooms)for(const stage of room.subItems??[]){
    const key=childHighlightColorKey(stage.category||room.workCategory||'',stage.name?.trim()||stage.id);
    const names=legendDisplayNames.get(key)??new Set<string>();names.add(displayChild(room,stage).name||stage.name);legendDisplayNames.set(key,names);
  }
  const visibleHighlightColorRows = highlightColorLegend.entries.filter((entry) =>
    ADVANCED_HIGHLIGHT_ENABLED && entry.hasGeometry && (entry.kind === 'main' ? mapLayers.mainHighlightRegions : mapLayers.subItemRegions)).map(entry=>{
    const names=legendDisplayNames.get(entry.key);return entry.kind==='child'&&names?.size===1?{...entry,name:[...names][0]}:entry;
  });

  const getSavedRoomSnap = (point: Point2D, rect: DOMRect, pointerType?: string): RoomSnapCandidate | null => {
    if (!objectSnapEnabled || !isRoomCreationDrawing) return null;
    // 90/270deg map rotations exchange the physical screen axes of map coordinates.
    const rotated = rotation === 90 || rotation === 270;
    return findRoomObjectSnap(point, displayedFloorRooms,
      { width: rotated ? rect.height : rect.width, height: rotated ? rect.width : rect.height },
      { tolerancePx: pointerType === 'touch' ? 20 : 12, midpoints: objectSnapMidpoints });
  };

  const getCadDrawPoint = (point: Point2D, anchor: Point2D | null, rect: DOMRect, mode: 'polygon' | 'endpoint') =>
    applyCadDrawingGuide(point, mode === 'polygon' ? anchor : null,
      { width: rotation === 90 || rotation === 270 ? rect.height : rect.width,
        height: rotation === 90 || rotation === 270 ? rect.width : rect.height },
      { gridSnap: cadGridSnap, ortho: mode === 'polygon' && cadOrtho,
        polar: mode === 'polygon' && cadPolar });

  const [roomSortBy, setRoomSortBy] = useState<'name' | 'createdAt' | 'updatedAt' | 'manual'>('manual');
  const [roomSortOrder, setRoomSortOrder] = useState<'asc' | 'desc'>('asc');

  // Căn / Phòng collapse state is UI-only. With many rooms, default to collapsed
  // to reduce scrolling and avoid rendering every sub-item until it is needed.
  const [roomExpansionByFloor, setRoomExpansionByFloor] = useState<Record<string, string[]>>({});
  const [collapsedRoomCategoryKeys, setCollapsedRoomCategoryKeys] = useState<Set<string>>(new Set());

  const activeFloorExpansionKey = activeFloor?.id || '';
  const hasSavedRoomExpansion = activeFloorExpansionKey
    ? Object.prototype.hasOwnProperty.call(roomExpansionByFloor, activeFloorExpansionKey)
    : false;
  const expandedRoomIds = React.useMemo(() => {
    if (!activeFloorExpansionKey) return new Set<string>();
    if (hasSavedRoomExpansion) {
      return new Set(roomExpansionByFloor[activeFloorExpansionKey] || []);
    }
    // Up to 5 rooms: open by default. More than 5: compact by default.
    return new Set(floorRooms.length <= 5 ? floorRooms.map((room) => room.id) : []);
  }, [activeFloorExpansionKey, floorRooms, hasSavedRoomExpansion, roomExpansionByFloor]);

  const setExpandedRoomsForActiveFloor = (ids: string[]) => {
    if (!activeFloorExpansionKey) return;
    setRoomExpansionByFloor((prev) => ({ ...prev, [activeFloorExpansionKey]: ids }));
  };

  const toggleRoomExpanded = (roomId: string) => {
    const next = new Set<string>(expandedRoomIds);
    if (next.has(roomId)) next.delete(roomId);
    else next.add(roomId);
    setExpandedRoomsForActiveFloor(Array.from(next));
  };

  const collapseAllRooms = () => {
    setExpandedRoomsForActiveFloor([]);
    setCollapsedRoomCategoryKeys(new Set());
  };

  const expandAllRooms = () => {
    setExpandedRoomsForActiveFloor(floorRooms.map((room) => room.id));
    setCollapsedRoomCategoryKeys(new Set());
  };

  const toggleRoomCategoryCollapsed = (roomId: string, categoryName: string) => {
    const key = `${roomId}::${categoryName}`;
    setCollapsedRoomCategoryKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const sortedFloorRooms = React.useMemo(() => {
    if (roomSortBy === 'manual') return sortOperationalFloorRoomOrder(displayedFloorRooms);

    const getCreatedAt = (room: RoomProgressItem) => {
      if (room.createdAt && Number.isFinite(room.createdAt)) return room.createdAt;
      // Legacy migration fallback only: recover old timestamp-shaped IDs without
      // treating updatedAt as the creation date.
      const match = room.id.match(/(?:ROOM-|room_)(\d{13})/i);
      if (match) {
        const ts = Number(match[1]);
        if (Number.isFinite(ts) && ts > 0) return ts;
      }
      return 0;
    };

    return [...displayedFloorRooms].sort((a, b) => {
      let comparison = 0;
      if (roomSortBy === 'name') {
        comparison = a.roomName.localeCompare(b.roomName, 'vi', { numeric: true, sensitivity: 'base' });
      } else if (roomSortBy === 'createdAt') {
        comparison = getCreatedAt(a) - getCreatedAt(b);
      } else if (roomSortBy === 'updatedAt') {
        comparison = (a.updatedAt || 0) - (b.updatedAt || 0);
      }
      return roomSortOrder === 'asc' ? comparison : -comparison;
    });
  }, [displayedFloorRooms, roomSortBy, roomSortOrder]);

  const selectedRoomObject = displayedFloorRooms.find((r) => r.id === selectedRoomForDragId || selectedRoomIds.includes(r.id));
  // Avoid reopening the Room form with a stale subItems snapshot immediately
  // after submitting count points. Await the new room snapshot before navigation.
  useEffect(() => {
    if (!pendingCountRoomReturn) return;
    const updated = roomProgressList.find(r => r.id === pendingCountRoomReturn.roomId);
    if (!updated || updated.updatedAt === pendingCountRoomReturn.updatedAt) return;
    setSelectedRoomForEdit(updated);
    setIsRoomModalOpen(true);
    setPendingCountRoomReturn(null);
  }, [pendingCountRoomReturn, roomProgressList]);

  const selectedDefectForFocus = floorDefects.find((d) => selectedDefectIds.includes(d.id)) || null;
  const selectedRoomIdsForAction = selectedRoomIds.length > 0
    ? selectedRoomIds
    : selectedRoomObject ? [selectedRoomObject.id] : [];
  const selectedRoomsAreLocked = selectedRoomIdsForAction.length > 0 && selectedRoomIdsForAction.every((id) => lockedRoomIds.has(id));

  const notifyDefectsOutsideTransformedRooms = (rooms: RoomProgressItem[]) => {
    if (rooms.length === 0) return;
    const transformedById = new Map(rooms.map((room) => [room.id, room]));
    const outsideCount = floorDefects.filter((defect) => {
      if (!defect.roomId) return false;
      const transformed = transformedById.get(defect.roomId);
      return Boolean(transformed && !isPointInsideRoom(defect.x, defect.y, transformed));
    }).length;
    if (outsideCount <= 0) return;
    setCopyNotification(`⚠️ ${outsideCount} Defect đang nằm ngoài vùng highlight sau biến đổi. Ghim Defect và roomId được giữ nguyên.`);
    window.setTimeout(() => setCopyNotification(null), 4200);
  };

  const applySelectedRoomTransform = (kind: 'rotate90' | 'rotate180' | 'mirror-horizontal' | 'mirror-vertical') => {
    if (!canManageStructure || selectedRoomIdsForAction.length === 0) return;
    if (selectedRoomIdsForAction.some((id) => lockedRoomIds.has(id))) {
      setCopyNotification('🔒 Có Căn / Phòng đang khóa vị trí. Mở khóa trước khi xoay hoặc đối xứng.');
      window.setTimeout(() => setCopyNotification(null), 2400);
      return;
    }
    const selectedSet = new Set(selectedRoomIdsForAction);
    const aspect = Math.max(0.01, Number(imgAspect) || 1);
    const transformed = floorRooms
      .filter((room) => selectedSet.has(room.id))
      .map((room) => {
        if (kind === 'rotate90') return rotateRoomHighlight(room, 90, aspect);
        if (kind === 'rotate180') return rotateRoomHighlight(room, 180, aspect);
        if (kind === 'mirror-horizontal') return mirrorRoomHighlight(room, 'horizontal');
        return mirrorRoomHighlight(room, 'vertical');
      });
    if (transformed.length === 0) return;
    void commitReviewedGeometry(transformed);
  };

  const toggleSelectedRoomLock = async () => {
    if (!canManageStructure || positionLockBusy || selectedRoomIdsForAction.length === 0) return;
    const entries = roomProgressList.filter((room) => selectedRoomIdsForAction.includes(room.id))
      .map((room) => ({ id: room.id, expectedLocked: room.positionLocked === true }));
    if (entries.length !== selectedRoomIdsForAction.length) return;
    const hasLegacyOnlyLock = entries.some((entry) =>
      lockedRoomIds.has(entry.id)
      && roomProgressList.find((room) => room.id === entry.id)?.positionLocked === undefined
    );
    // An explicit user confirmation migrates a legacy per-device lock.
    // Cancel preserves the original local lock; no silent Cloud writes.
    if (hasLegacyOnlyLock && !window.confirm('Phòng đang có khóa cũ chỉ lưu trên thiết bị này. Nhấn OK để đồng bộ trạng thái ĐANG KHÓA lên Cloud; Hủy để giữ nguyên khóa cũ.')) return;
    const locked = hasLegacyOnlyLock || !entries.every((entry) => lockedRoomIds.has(entry.id));
    if (!onCommitPositionLocks) {
      setCopyNotification('Chưa kết nối được chức năng khóa vị trí Cloud.');
      return;
    }
    setPositionLockBusy(true);
    try {
      await onCommitPositionLocks('room', entries, locked);
      setLockedRoomIds((prev) => {
        const next = new Set(prev);
        entries.forEach((entry) => locked ? next.add(entry.id) : next.delete(entry.id));
        return next;
      });
      // Successful Firestore commit is reflected by the Khóa / Mở khóa button state.
      // Avoid overlaying the map tools with a redundant success toast.
    } catch (error) {
      setCopyNotification('Chưa lưu được khóa phòng: ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setPositionLockBusy(false);
    }
  };

  const toggleDefectLock = async (defectId: string) => {
    if (!canEditDefects || positionLockBusy) return;
    const source = defects.find((item) => item.id === defectId);
    if (!source) return;
    const legacyOnlyLock = lockedDefectIds.has(defectId) && source.positionLocked === undefined;
    if (legacyOnlyLock && !window.confirm('Defect đang có khóa cũ chỉ lưu trên thiết bị này. Nhấn OK để đồng bộ trạng thái ĐANG KHÓA lên Cloud; Hủy để giữ nguyên khóa cũ.')) return;
    const locked = legacyOnlyLock || !lockedDefectIds.has(defectId);
    if (!onCommitPositionLocks) {
      setCopyNotification('Chưa kết nối được chức năng khóa Defect Cloud.');
      return;
    }
    setPositionLockBusy(true);
    try {
      await onCommitPositionLocks('defect', [{ id: defectId, expectedLocked: source.positionLocked === true }], locked);
      setActiveDefectDetail((prev) => prev?.id === defectId ? { ...prev, positionLocked: locked } : prev);
      setLockedDefectIds((prev) => {
        const next = new Set(prev);
        if (locked) next.add(defectId); else next.delete(defectId);
        return next;
      });
      setCopyNotification('Đã lưu khóa vị trí Defect lên Firestore.');
    } catch (error) {
      setCopyNotification('Chưa lưu được khóa Defect: ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setPositionLockBusy(false);
    }
  };

  const focusCurrentSelection = () => {
    const selectedRoomsForFocus = displayedFloorRooms.filter((room) => selectedRoomIds.includes(room.id) || room.id === selectedRoomForDragId);
    if (selectedRoomsForFocus.length > 0) {
      const centers = selectedRoomsForFocus.map((room) => {
        if (room.points && room.points.length > 0) {
          return {
            x: room.points.reduce((sum, pt) => sum + pt.x, 0) / room.points.length,
            y: room.points.reduce((sum, pt) => sum + pt.y, 0) / room.points.length,
          };
        }
        return { x: room.x + (room.width || 0) / 2, y: room.y + (room.height || 0) / 2 };
      });
      focusPlanPoint(
        centers.reduce((sum, point) => sum + point.x, 0) / centers.length,
        centers.reduce((sum, point) => sum + point.y, 0) / centers.length
      );
      return;
    }
    if (selectedDefectForFocus) focusPlanPoint(selectedDefectForFocus.x, selectedDefectForFocus.y);
  };

  const getFloorViewStateKey = (floorId: string) => `qlct_floor_view_${currentProjectId}_${floorId}`;

  useEffect(() => {
    setRotation(0);
    floorViewRestoringRef.current = true;
    let savedZoom = 1;
    let savedLeft = 0;
    let savedTop = 0;
    try {
      const raw = sessionStorage.getItem(getFloorViewStateKey(selectedFloorId));
      if (raw) {
        const saved = JSON.parse(raw);
        const currentWidth = Math.max(0, parentRef.current?.clientWidth || 0);
        const currentHeight = Math.max(0, parentRef.current?.clientHeight || 0);
        const savedWidth = Math.max(0, Number(saved.viewportWidth) || 0);
        const savedHeight = Math.max(0, Number(saved.viewportHeight) || 0);
        const widthRatio = savedWidth > 0 && currentWidth > 0 ? currentWidth / savedWidth : 0;
        const heightRatio = savedHeight > 0 && currentHeight > 0 ? currentHeight / savedHeight : 0;
        const compatibleViewport = widthRatio >= 0.8 && widthRatio <= 1.25 && heightRatio >= 0.8 && heightRatio <= 1.25;
        if (compatibleViewport) {
          savedZoom = Math.min(20, Math.max(1, Number(saved.zoom) || 1));
          savedLeft = Math.max(0, Number(saved.scrollLeft) || 0);
          savedTop = Math.max(0, Number(saved.scrollTop) || 0);
        }
      }
    } catch {}
    setZoomScale(savedZoom);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const parent = parentRef.current;
      if (parent) {
        parent.scrollLeft = savedLeft;
        parent.scrollTop = savedTop;
        setViewportInfo({
          scrollLeft: parent.scrollLeft,
          scrollTop: parent.scrollTop,
          clientWidth: Math.max(1, parent.clientWidth),
          clientHeight: Math.max(1, parent.clientHeight),
          scrollWidth: Math.max(1, parent.scrollWidth),
          scrollHeight: Math.max(1, parent.scrollHeight),
        });
      }
      floorViewRestoringRef.current = false;
    }));
  }, [selectedFloorId, currentProjectId]);

  useEffect(() => {
    if (!isActive) return;
    const pending = pendingFocusRef.current;
    if (!pending || pending.floorId !== selectedFloorId) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      focusPlanPoint(pending.x, pending.y);
      pendingFocusRef.current = null;
    }));
  }, [isActive, selectedFloorId]);

  useEffect(() => {
    if (!isActive) return;
    // Always use the real image ratio once it is available. Resetting to 1.414 at
    // 100% and switching to the real ratio only after zooming changes both scale
    // and geometry on the first wheel step, which makes the drawing jump.
    const imgEl = imageContainerRef.current?.querySelector('img');
    if (imgEl && imgEl.naturalWidth && imgEl.naturalHeight) {
      setImgAspect(imgEl.naturalWidth / imgEl.naturalHeight);
    }
  }, [isActive, activeFloor?.imageUrl, selectedFloorId, isFullscreen]);

  useEffect(() => {
    if (!isActive) return;
    const el = parentRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (let entry of entries) {
        setParentSize({ w: entry.contentRect.width, h: entry.contentRect.height });
      }
    });
    obs.observe(el);
    setParentSize({ w: el.clientWidth, h: el.clientHeight });
    return () => obs.disconnect();
  }, [isActive, isFullscreen, selectedFloorId, activeFloor]);


  useEffect(() => {
    if (!isActive) return;
    const el = parentRef.current;
    if (!el || !selectedFloorId) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = {
          scrollLeft: el.scrollLeft,
          scrollTop: el.scrollTop,
          clientWidth: Math.max(1, el.clientWidth),
          clientHeight: Math.max(1, el.clientHeight),
          scrollWidth: Math.max(1, el.scrollWidth),
          scrollHeight: Math.max(1, el.scrollHeight),
        };
        setViewportInfo(next);
        if (!floorViewRestoringRef.current) {
          try {
            sessionStorage.setItem(getFloorViewStateKey(selectedFloorId), JSON.stringify({
              zoom: zoomScaleRef.current,
              scrollLeft: next.scrollLeft,
              scrollTop: next.scrollTop,
              viewportWidth: next.clientWidth,
              viewportHeight: next.clientHeight,
            }));
          } catch {}
        }
      });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [isActive, selectedFloorId, currentProjectId, isFullscreen]);

  const activePointersRef = useRef<Set<number>>(new Set());
  // Floor-plan navigation: touch one-finger pan; desktop middle-mouse or Space+left pan.
  const panStateRef = useRef<{ active: boolean; pointerId: number | null; startX: number; startY: number; scrollLeft: number; scrollTop: number; moved: boolean }>({ active: false, pointerId: null, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0, moved: false });
  const suppressNextCanvasClickRef = useRef(false);
  const pendingZoomAnchorRef = useRef<{ clientX: number; clientY: number; rx: number; ry: number } | null>(null);
  const roomInteractionClickResetTimerRef = useRef<number | null>(null);
  const spacePanHeldRef = useRef(false);
  // Distinguish a deliberate tap/click from a drag so polygon/room/defect creation
  // never fires after the user was navigating the plan.
  const canvasPressRef = useRef<{ pointerId: number | null; startX: number; startY: number; moved: boolean }>({
    pointerId: null, startX: 0, startY: 0, moved: false,
  });

  const photoInputRef = useRef<HTMLInputElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const layerMenuRooms = (() => {
    if (!touchMenu || !mapLayers.roomRegions || (viewMode !== 'highlight' && viewMode !== 'all')) return [];
    const rect = imageContainerRef.current?.getBoundingClientRect();
    const rotated = rotation === 90 || rotation === 270;
    const width = rect ? (rotated ? rect.height : rect.width) : 1000;
    const height = rect ? (rotated ? rect.width : rect.height) : 1000;
    return [...layerDisplayRooms].reverse().filter(room => room.id === menuLayerRoom?.id ||
      hitHighlightLayer(room, touchMenu.rawX, touchMenu.rawY, width, height));
  })();


  // Keyboard shortcuts: Ctrl+C (copy selected room), Ctrl+V (paste copied room), Delete / Backspace (delete selected room with confirmation)
  // Native touch handlers for pinch-to-zoom + cursor-anchored desktop wheel zoom.
  const zoomScaleRef = useRef(zoomScale);
  useLayoutEffect(() => {
    zoomScaleRef.current = zoomScale;
    if (!isActive) return;

    // Keep the map point under the mouse / pinch midpoint fixed during the exact
    // layout commit that changes the zoom. This avoids stacked requestAnimationFrame
    // corrections when wheel events arrive faster than React can paint.
    const anchor = pendingZoomAnchorRef.current;
    if (!anchor) return;
    pendingZoomAnchorRef.current = null;

    const parent = parentRef.current;
    const image = imageContainerRef.current;
    if (!parent || !image) return;
    const nextRect = image.getBoundingClientRect();
    if (nextRect.width <= 0 || nextRect.height <= 0) return;

    const anchoredClientX = nextRect.left + anchor.rx * nextRect.width;
    const anchoredClientY = nextRect.top + anchor.ry * nextRect.height;
    parent.scrollLeft += anchoredClientX - anchor.clientX;
    parent.scrollTop += anchoredClientY - anchor.clientY;
  }, [isActive, zoomScale, rotation]);


  useEffect(() => {
    if (!isActive || floorViewRestoringRef.current || !selectedFloorId) return;
    const parent = parentRef.current;
    if (!parent) return;
    try {
      sessionStorage.setItem(getFloorViewStateKey(selectedFloorId), JSON.stringify({
        zoom: zoomScale,
        scrollLeft: parent.scrollLeft,
        scrollTop: parent.scrollTop,
        viewportWidth: Math.max(1, parent.clientWidth),
        viewportHeight: Math.max(1, parent.clientHeight),
      }));
    } catch {}
    requestAnimationFrame(() => {
      const current = parentRef.current;
      if (!current) return;
      setViewportInfo({
        scrollLeft: current.scrollLeft,
        scrollTop: current.scrollTop,
        clientWidth: Math.max(1, current.clientWidth),
        clientHeight: Math.max(1, current.clientHeight),
        scrollWidth: Math.max(1, current.scrollWidth),
        scrollHeight: Math.max(1, current.scrollHeight),
      });
    });
  }, [isActive, zoomScale, selectedFloorId, currentProjectId]);

  const toDisplayedPercent = (x: number, y: number) => {
    if (rotation === 90) return { x: 100 - y, y: x };
    if (rotation === 180) return { x: 100 - x, y: 100 - y };
    if (rotation === 270) return { x: y, y: 100 - x };
    return { x, y };
  };

  const focusPlanPoint = (x: number, y: number, ensureZoom = true) => {
    const run = () => {
      const parent = parentRef.current;
      const image = imageContainerRef.current;
      if (!parent || !image) return;
      const parentRect = parent.getBoundingClientRect();
      const imageRect = image.getBoundingClientRect();
      const displayed = toDisplayedPercent(x, y);
      const contentX = parent.scrollLeft + (imageRect.left - parentRect.left) + (displayed.x / 100) * imageRect.width;
      const contentY = parent.scrollTop + (imageRect.top - parentRect.top) + (displayed.y / 100) * imageRect.height;
      parent.scrollTo({
        left: Math.max(0, contentX - parent.clientWidth / 2),
        top: Math.max(0, contentY - parent.clientHeight / 2),
        behavior: 'smooth',
      });
    };
    if (ensureZoom && zoomScaleRef.current < 1.6) {
      zoomScaleRef.current = 2;
      setZoomScale(2);
      requestAnimationFrame(() => requestAnimationFrame(run));
    } else {
      run();
    }
  };

  useEffect(() => {
    const consumeHealthCenterRoom = (request: any, source: 'storage' | 'event') => {
      if (!request || request.entityType !== 'room') return false;
      if (request.projectId && request.projectId !== currentProjectId) return false;
      const roomId = String(request.entityId || request.roomId || '').trim();
      if (!roomId) return false;
      const room = roomProgressList.find((item) => item.id === roomId);
      if (!room) return false;
      const floorId = room.floorId || String(request.floorId || '').trim();
      setViewMode('highlight');
      if (floorId && floorId !== selectedFloorId) setSelectedFloorId(floorId);
      setSelectedRoomForEdit(room);
      setHealthCenterOrphanRepairRoomId(request.ruleId === 'ROOM_ORPHAN_WORK_CATEGORY_REFERENCE' ? room.id : null);
      setNewRoomClickPos(undefined);
      setNewRoomRect(undefined);
      setNewRoomPoints(undefined);
      setIsRoomModalOpen(true);
      try { sessionStorage.removeItem('qlct_diagnostic_navigation_request'); } catch (_) {}
      appendRuntimeDiagnostic({ level: 'info', area: 'health-center-navigation', projectId: currentProjectId, code: 'HEALTH_CENTER_ROOM_OPEN', message: `source=${source} room=${room.id} floor=${floorId}` });
      requestAnimationFrame(() => requestAnimationFrame(() => focusPlanPoint(room.x + room.width / 2, room.y + room.height / 2, false)));
      return true;
    };
    try {
      const raw = sessionStorage.getItem('qlct_diagnostic_navigation_request');
      if (raw) consumeHealthCenterRoom(JSON.parse(raw), 'storage');
    } catch (_) {}
    const onOpenEntity = (event: Event) => consumeHealthCenterRoom((event as CustomEvent<any>).detail, 'event');
    window.addEventListener('qlct-diagnostic-open-entity', onOpenEntity as EventListener);
    return () => window.removeEventListener('qlct-diagnostic-open-entity', onOpenEntity as EventListener);
  }, [currentProjectId, roomProgressList, selectedFloorId]);

  const fitFloorPlan = () => {
    zoomScaleRef.current = 1;
    setZoomScale(1);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      parentRef.current?.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
    }));
  };

  const centerMiniMapAt = (clientX: number, clientY: number, element: HTMLElement) => {
    const parent = parentRef.current;
    if (!parent) return;
    const rect = element.getBoundingClientRect();
    const rx = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const ry = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    parent.scrollLeft = Math.max(0, rx * parent.scrollWidth - parent.clientWidth / 2);
    parent.scrollTop = Math.max(0, ry * parent.scrollHeight - parent.clientHeight / 2);
  };

  useEffect(() => {
    if (!isActive) return;
    // Bind once on the scroll viewport. Binding both viewport + image caused the same
    // wheel/touch event to be handled twice because the event bubbles.
    const gestureEl = parentRef.current || imageContainerRef.current;
    if (!gestureEl) return;

    let initialDist = 0;
    let initialZoom = 1;

    const applyAnchoredZoom = (requestedScale: number, clientX: number, clientY: number) => {
      const image = imageContainerRef.current;
      if (!parentRef.current || !image) return;

      const oldScale = zoomScaleRef.current;
      const nextScale = Math.min(20, Math.max(1, Number(requestedScale.toFixed(2))));
      if (!Number.isFinite(nextScale) || Math.abs(nextScale - oldScale) < 0.001) return;

      const oldRect = image.getBoundingClientRect();
      if (oldRect.width <= 0 || oldRect.height <= 0) return;
      pendingZoomAnchorRef.current = {
        clientX,
        clientY,
        rx: Math.min(1, Math.max(0, (clientX - oldRect.left) / oldRect.width)),
        ry: Math.min(1, Math.max(0, (clientY - oldRect.top) / oldRect.height)),
      };

      zoomScaleRef.current = nextScale;
      setZoomScale(nextScale);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (touchHoldTimerRef.current) {
          clearTimeout(touchHoldTimerRef.current);
          touchHoldTimerRef.current = null;
        }
        panStateRef.current.active = false;
        canvasPressRef.current.moved = true;
        suppressNextCanvasClickRef.current = true;
        initialDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        initialZoom = zoomScaleRef.current;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && initialDist > 0) {
        if (e.cancelable) e.preventDefault();
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (dist > 0) {
          const centerX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
          const centerY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
          applyAnchoredZoom(initialZoom * (dist / initialDist), centerX, centerY);
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        initialDist = 0;
        window.setTimeout(() => { suppressNextCanvasClickRef.current = false; }, 80);
      }
    };

    const onWheel = (e: WheelEvent) => {
      // PC: wheel zooms toward the cursor instead of zooming around the viewport origin.
      // Keep the existing 1x..20x limits unchanged for large floor plans.
      if (e.cancelable) e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      applyAnchoredZoom(zoomScaleRef.current * factor, e.clientX, e.clientY);
    };

    gestureEl.addEventListener('touchstart', onTouchStart, { passive: false });
    gestureEl.addEventListener('touchmove', onTouchMove, { passive: false });
    gestureEl.addEventListener('touchend', onTouchEnd);
    gestureEl.addEventListener('touchcancel', onTouchEnd);
    gestureEl.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      gestureEl.removeEventListener('touchstart', onTouchStart);
      gestureEl.removeEventListener('touchmove', onTouchMove);
      gestureEl.removeEventListener('touchend', onTouchEnd);
      gestureEl.removeEventListener('touchcancel', onTouchEnd);
      gestureEl.removeEventListener('wheel', onWheel);
    };
  }, [isActive, selectedFloorId, isFullscreen]);


  useEffect(() => {
    if (!isActive) {
      spacePanHeldRef.current = false;
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if(geometryReviewRef.current)return;
      if (e.key === 'Escape' && isFullscreen && showFullscreenDisplaySettings) {
        e.preventDefault();
        e.stopPropagation();
        setShowFullscreenDisplaySettings(false);
        return;
      }
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable ||
          target.closest('[role="dialog"], [aria-modal="true"]')) return;

      // Escape while drawing Cách 2 is routed to the child confirmation gate;
      // do not clear selection here (that unmounts the editor and loses drafts).
      if (e.key === 'Escape' && isShapeDrawing) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) setCach2ExitToPlanRequestToken((token) => token + 1);
        return;
      }

      // CAD function keys are scoped to the active plan only, not forms/modals.
      // F3: OSNAP, F7: GRID, F8: ORTHO, F9: grid SNAP, F10: POLAR.
      const cadKey = getCadDrawingHotkey(e);
      if (cadKey && (viewMode === 'all' || viewMode === 'highlight')) {
        if (cadKey === 'F7' || canManageStructure) {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat) return; // A long key press must toggle only once.
          if (cadKey === 'F3') {
            updateSnapPref('room_object_snap_enabled', !objectSnapEnabled, setObjectSnapEnabled);
            setObjectSnapPreview(null);
          } else if (cadKey === 'F7') updateSnapPref('room_cad_grid_visible', !cadGridVisible, setCadGridVisible);
          else if (cadKey === 'F9') updateSnapPref('room_cad_grid_snap', !cadGridSnap, setCadGridSnap);
          else if (cadKey === 'F8') {
            updateSnapPref('room_cad_ortho', !cadOrtho, setCadOrtho);
            updateSnapPref('room_cad_polar', false, setCadPolar);
          } else if (cadKey === 'F10') {
            updateSnapPref('room_cad_polar', !cadPolar, setCadPolar);
            updateSnapPref('room_cad_ortho', false, setCadOrtho);
          }
        }
        return;
      }

      if (isFullscreen && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        e.stopPropagation();
        const nextIndex = e.key === 'ArrowLeft' ? fullscreenFloorIndex - 1 : fullscreenFloorIndex + 1;
        switchFullscreenFloor(nextIndex);
        return;
      }

      // Structural keyboard shortcuts are ADMIN-only. Navigation/escape remain available.
      if (!canManageStructure) {
        if (e.code === 'Space') spacePanHeldRef.current = true;
        if (e.key === 'Escape') {
          setDrawTool('none');
          setIsRoomPinPlacementMode(false);
          setIsDefectPinPlacementMode(false);
          setRelocatingDefectId(null);
          setSelectedRoomIds([]);
          setSelectedRoomForDragId(null);
        }
        return;
      }

      // Ctrl+A / Cmd+A: Select all rooms on current floor
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const allRoomIds = floorRooms.map(r => r.id);
        setSelectedRoomIds(allRoomIds);
        if (allRoomIds.length > 0) {
          setSelectedRoomForDragId(allRoomIds[allRoomIds.length - 1]);
        }
      }

      // Ctrl+C / Cmd+C: Copy selected rooms
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        const roomsToCopy = floorRooms.filter(r => selectedRoomIds.includes(r.id) || r.id === selectedRoomForDragId);
        if (roomsToCopy.length > 0) {
          handleCopyRoom(roomsToCopy[0]);
        }
      }

      // Ctrl+V / Cmd+V: Paste copied rooms
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (copiedRoomsState.length > 0 && activeFloor) {
          e.preventDefault();
          const px = lastPointerMapPosRef.current ? lastPointerMapPosRef.current.x : 50;
          const py = lastPointerMapPosRef.current ? lastPointerMapPosRef.current.y : 50;
          handlePasteRoom(px, py);
        }
      }

      // Arrow keys: nudge selected room(s). Shift = larger step. Keep text inputs untouched above.
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        const roomsToNudge = floorRooms.filter(r => selectedRoomIds.includes(r.id) || r.id === selectedRoomForDragId);
        if (roomsToNudge.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          if (roomsToNudge.some((room) => lockedRoomIds.has(room.id))) {
            setCopyNotification('🔒 Có Căn / Phòng đang khóa vị trí. Mở khóa trước khi di chuyển.');
            window.setTimeout(() => setCopyNotification(null), 1800);
            return;
          }
          const step = e.shiftKey ? 1 : 0.2;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const moved = roomsToNudge.map(room => {
            const width = room.width || 0;
            const height = room.height || 0;
            const nx = Math.min(100 - width, Math.max(0, Math.round((room.x + dx) * 10) / 10));
            const ny = Math.min(100 - height, Math.max(0, Math.round((room.y + dy) * 10) / 10));
            const pdx = nx - room.x, pdy = ny - room.y;
            return { ...room, x: nx, y: ny, points: room.points?.map(pt => ({ x: Math.min(100, Math.max(0, Math.round((pt.x + pdx) * 10) / 10)), y: Math.min(100, Math.max(0, Math.round((pt.y + pdy) * 10) / 10)) })) };
          });
          void commitReviewedGeometry(moved);
        }
      }

      if (e.code === 'Space') spacePanHeldRef.current = true;

      // Escape: Cancel/exit drawing/placement commands first; never close the whole floor-plan screen.
      if (e.key === 'Escape') {
        setDrawTool('none');
        setRedrawingRoomTarget(null);
        setIs2PointDragging(false);
        setIsFreehandDrawing(false);
        setDrawStartPos(null);
        setDrawHoverPos(null);
        setFreehandPoints([]);
        setPolygonPoints([]);
        setPendingDraftHighlight(null);
        setPinPos(null);
        setClickChoicePos(null);
        setIsRoomPinPlacementMode(false);
        setIsDefectPinPlacementMode(false);
        setRelocatingDefectId(null);
        setSelectedRoomIds([]);
        setSelectedRoomForDragId(null);
      }

      // Delete / Backspace: Delete selected rooms with confirmation
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const roomsToDelete = floorRooms.filter(r => selectedRoomIds.includes(r.id) || r.id === selectedRoomForDragId);
        if (roomsToDelete.length > 0 && onDeleteRoomProgress) {
          const names = roomsToDelete.map(r => `"${r.roomName}"`).join(', ');
          setDeletingRoomTarget({
            id: roomsToDelete[0].id,
            name: `${roomsToDelete.length > 1 ? `${roomsToDelete.length} căn (${names})` : names}`,
            multipleIds: roomsToDelete.map(r => r.id)
          });
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') spacePanHeldRef.current = false; };
    // Capture phase keeps floor-plan shortcuts working even when a focused map
    // control stops keyboard bubbling. Editable text targets are excluded above.
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => { window.removeEventListener('keydown', handleKeyDown, true); window.removeEventListener('keyup', handleKeyUp, true); };
  }, [isActive, isFullscreen, fullscreenFloorIndex, switchFullscreenFloor, selectedRoomForDragId, selectedRoomIds, floorRooms, copiedRoomsState, activeFloor, onSaveRoomProgress, onDeleteRoomProgress, lockedRoomIds, canManageStructure, viewMode, currentProjectId, objectSnapEnabled, cadGridVisible, cadGridSnap, cadOrtho, cadPolar, showFullscreenDisplaySettings, isShapeDrawing]);

  // Repair legacy/stale links once source data is available. Durable roomId stays
  // authoritative while its room still exists: editing/rotating a highlight must never
  // silently move a historical Defect to another room. Missing/deleted room links still
  // fall back to pin geometry, while a valid teamId is preserved/refreshed after renames.
  React.useEffect(() => {
    if (!isActive || !canEditDefects || !onUpdateDefect || floorDefects.length === 0) return;
    floorDefects.forEach((defect) => {
      const repaired = reconcileDefectLinkage(defect, allFloorRooms, teams, { preserveValidRoomId: true });
      if (repaired !== defect) onUpdateDefect(repaired);
    });
  }, [isActive, canEditDefects, floorDefects, allFloorRooms, teams, onUpdateDefect]);

  const filteredDefects = React.useMemo(() => {
    const getRoomLabel = (defect: DefectItem) =>
      floorRoomById.get(defect.roomId || '')?.roomName || defect.positionDetail || defect.axisGrid || '';

    const compareDueDate = (a: DefectItem, b: DefectItem) => {
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    };

    const list = floorDefects.filter((d) => {
      if (statusFilter === 'all') return true;
      return d.status === statusFilter;
    });

    return [...list].sort((a, b) => {
      let comparison = 0;

      if (defectSortBy === 'createdAt') {
        comparison = parseLegacyTimestamp(a.createdAt, 0) - parseLegacyTimestamp(b.createdAt, 0);
      } else if (defectSortBy === 'priority') {
        comparison = getDefectPriorityWeight(a) - getDefectPriorityWeight(b);
        if (comparison === 0) comparison = getDefectSeverityWeight(a.severity) - getDefectSeverityWeight(b.severity);
        if (comparison === 0) comparison = compareDueDate(a, b);
        if (comparison === 0) comparison = parseLegacyTimestamp(a.createdAt, 0) - parseLegacyTimestamp(b.createdAt, 0);
      } else if (defectSortBy === 'category') {
        comparison = compareVietnameseText(a.category, b.category);
      } else if (defectSortBy === 'floorName') {
        comparison = compareVietnameseText(a.floorName, b.floorName);
      } else if (defectSortBy === 'roomName') {
        comparison = compareVietnameseText(getRoomLabel(a), getRoomLabel(b));
      } else if (defectSortBy === 'severity') {
        comparison = getDefectSeverityWeight(a.severity) - getDefectSeverityWeight(b.severity);
      } else if (defectSortBy === 'dueDate') {
        comparison = compareDueDate(a, b);
      } else if (defectSortBy === 'status') {
        comparison = getDefectStatusWeight(a.status) - getDefectStatusWeight(b.status);
      } else if (defectSortBy === 'assignedTo') {
        comparison = compareVietnameseText(a.assignedTo, b.assignedTo);
      }

      return defectSortOrder === 'asc' ? comparison : -comparison;
    });
  }, [floorDefects, floorRoomById, statusFilter, defectSortBy, defectSortOrder]);

  // Helper handlers for floor plan customization (rename, duplicate, delete, quick add)
  const isFloorNameTaken = (name: string, exceptFloorId?: string) => {
    const normalized = String(name || '').trim().toLocaleLowerCase('vi-VN');
    if (!normalized) return false;
    return floorPlans.some((floor) =>
      floor.id !== exceptFloorId && floor.floorName.trim().toLocaleLowerCase('vi-VN') === normalized
    );
  };

  const commitInlineFloorRename = (floorId: string) => {
    const trimmed = inlineEditingName.trim();
    const currentName = floorPlans.find((floor) => floor.id === floorId)?.floorName || '';
    if (!trimmed) {
      setInlineEditingName(currentName);
      setInlineEditingFloorId(null);
      return;
    }
    if (isFloorNameTaken(trimmed, floorId)) {
      alert(`Tên tầng “${trimmed}” đã tồn tại. Vui lòng dùng tên khác để tránh liên kết dữ liệu nhầm tầng.`);
      setInlineEditingName(currentName);
      setInlineEditingFloorId(null);
      return;
    }
    if (onRenameFloorPlan) onRenameFloorPlan(floorId, trimmed);
    setInlineEditingFloorId(null);
  };

  const handleRenameFloor = (floorId: string, currentName: string) => {
    setInlineEditingFloorId(floorId);
    setInlineEditingName(currentName);
  };

  const handleDuplicateFloor = (floorId: string, floorName: string) => {
    setDuplicatingFloorTarget({ id: floorId, name: floorName });
    setDuplicateFloorNameInput(`${floorName} (Bản sao)`);
  };

  const handleConfirmDuplicateFloor = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!duplicatingFloorTarget) return;
    const finalName = duplicateFloorNameInput.trim() || `${duplicatingFloorTarget.name} (Bản sao)`;
    if (isFloorNameTaken(finalName)) {
      alert(`Tên tầng “${finalName}” đã tồn tại. Vui lòng đổi tên bản sao trước khi tạo.`);
      return;
    }

    const sourcePlan = floorPlans.find((floor) => floor.id === duplicatingFloorTarget.id);
    const sourceGroupId = normalizedStructureConfig.enabled && sourcePlan
      ? resolveFloorStructureGroupId(sourcePlan, normalizedStructureConfig)
      : '';

    // A duplicate created from the all-groups management sheet can otherwise be
    // auto-selected and then immediately hidden by the currently active group filter.
    // Align the filter with the source group first so the newly created name remains
    // visible and the user never perceives the clone as jumping/disappearing.
    if (sourceGroupId && selectedStructureGroupId !== 'all' && selectedStructureGroupId !== sourceGroupId) {
      setSelectedStructureGroupId(sourceGroupId);
    }

    if (onDuplicateFloorPlan) {
      onDuplicateFloorPlan(duplicatingFloorTarget.id, finalName);
    }
    setDuplicatingFloorTarget(null);
  };

  const handleDeleteFloor = (floorId: string, floorName: string) => {
    if (floorPlans.length <= 1) {
      alert('Không thể xóa mặt bằng duy nhất! Dự án cần duy trì ít nhất 1 mặt bằng.');
      return;
    }
    setDeletingFloorTarget({ id: floorId, name: floorName });
  };

  const handleConfirmDeleteFloor = async () => {
    if (!deletingFloorTarget) return;
    const { id } = deletingFloorTarget;
    if (selectedFloorId === id) {
      const remaining = floorPlans.filter((fp) => fp.id !== id);
      if (remaining.length > 0) {
        setSelectedFloorId(remaining[0].id);
      }
    }
    if (onDeleteFloorPlan) {
      onDeleteFloorPlan(id);
    }
    setDeletingFloorTarget(null);
  };

  const handleConfirmDeleteRoom = () => {
    if (!deletingRoomTarget) return;
    if (deletingRoomTarget.multipleIds && deletingRoomTarget.multipleIds.length > 0) {
      if (onDeleteMultipleRoomProgress) {
        onDeleteMultipleRoomProgress(deletingRoomTarget.multipleIds);
      } else if (onDeleteRoomProgress) {
        deletingRoomTarget.multipleIds.forEach(id => onDeleteRoomProgress(id));
      }
    } else if (onDeleteRoomProgress) {
      onDeleteRoomProgress(deletingRoomTarget.id);
    }
    setDeletingRoomTarget(null);
    setSelectedRoomForDragId(null);
    setSelectedRoomIds([]);
  };

  const handleQuickAddFloorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const floorName = quickFloorNameInput.trim();
    if (!floorName) return;
    if (isFloorNameTaken(floorName)) {
      alert(`Tên tầng “${floorName}” đã tồn tại. Vui lòng dùng tên khác.`);
      return;
    }

    onAddFloorPlan({
      floorName,
      structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined,
      imageUrl: '',
      uploadedAt: toLocalDateInputValue(new Date()),
    });

    setQuickFloorNameInput('');
    setShowQuickAddFloorModal(false);
    alert(`Đã tạo thêm mặt bằng tầng "${floorName}" thành công!`);
  };

  // Calculate Progress Summary for the current floor rooms
  const roomSummary = React.useMemo(() => {
    const total = floorRooms.length;
    const frameDone = floorRooms.filter((r) => r.frameStatus === 'Đã hoàn thành').length;
    const boardDone = floorRooms.filter((r) => r.boardStatus === 'Đã hoàn thành').length;
    const frameInspectPassed = floorRooms.filter((r) => r.frameInspectionStatus === 'Đạt nghiệm thu').length;
    const boardInspectPassed = floorRooms.filter((r) => r.boardInspectionStatus === 'Đạt nghiệm thu').length;
    const inspectedPassed = floorRooms.filter((r) => r.inspectionStatus === 'Đạt nghiệm thu').length;

    const framePercent = total > 0 ? Math.round((frameDone / total) * 100) : 0;
    const boardPercent = total > 0 ? Math.round((boardDone / total) * 100) : 0;
    const frameInspectPercent = total > 0 ? Math.round((frameInspectPassed / total) * 100) : 0;
    const boardInspectPercent = total > 0 ? Math.round((boardInspectPassed / total) * 100) : 0;
    const inspectPercent = total > 0 ? Math.round((inspectedPassed / total) * 100) : 0;

    return { 
      total, 
      frameDone, 
      boardDone, 
      frameInspectPassed, 
      boardInspectPassed, 
      inspectedPassed, 
      framePercent, 
      boardPercent, 
      frameInspectPercent, 
      boardInspectPercent, 
      inspectPercent 
    };
  }, [floorRooms]);

  // Operational category catalog. WorkVolume is the project source of truth for
  // active categories. Historical room metadata is intentionally preserved for audit/
  // recovery, but deleted categories must not reappear in the Mặt bằng dashboard.
  const operationalWorkCategoryCatalog = React.useMemo(() =>
    buildOperationalFloorCategoryCatalog(workVolumes, activeFloorId, activeFloor?.floorName, !FIREBASE_ONLY_RUNTIME),
    [workVolumes, activeFloorId, activeFloor?.floorName],
  );
  const resolveOperationalCategoryName = React.useCallback((rawName?: string | null, rawId?: string | null): string | null =>
    resolveOperationalFloorCategory(operationalWorkCategoryCatalog, rawName, rawId),
    [operationalWorkCategoryCatalog],
  );
  const resolveOperationalCategoryKey = React.useCallback((room: RoomProgressItem, key: string): string | null =>
    resolveOperationalRoomCategoryKey(operationalWorkCategoryCatalog, room, key),
    [operationalWorkCategoryCatalog],
  );
  const resolveOperationalSubCategory = React.useCallback((room: RoomProgressItem, sub: RoomSubItem): string | null =>
    resolveOperationalFloorSubCategory(operationalWorkCategoryCatalog, room, sub),
    [operationalWorkCategoryCatalog],
  );
  const getOperationalRoomSubItems = React.useCallback((room: RoomProgressItem): RoomSubItem[] =>
    (room.subItems || []).filter((sub) => Boolean(resolveOperationalSubCategory(room, sub))),
    [resolveOperationalSubCategory],
  );

  // Dynamic summary by active work categories configured in Khối lượng. Deleted
  // categories can remain in old room records for history but are excluded here.
  const [detachingEmptyCategory, setDetachingEmptyCategory] = React.useState(false);
  const emptyDetachBusyRef = React.useRef(false);
  const detachEmptyCategory = async (request: EmptyRoomCategoryDetachRequest, roomName: string) => {
    if (!canManageStructure || !onDetachEmptyRoomCategory || emptyDetachBusyRef.current) return;
    emptyDetachBusyRef.current = true;
    setDetachingEmptyCategory(true);
    try {
      if (!await confirmAsync('Gỡ hạng mục “' + request.category + '” khỏi “' + roomName + '”? Nhóm có KL = 0, không có công đoạn. Không xóa phòng, danh mục Khối lượng hoặc lịch sử của hạng mục khác.')) return;
      await onDetachEmptyRoomCategory(request);
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    } finally {
      emptyDetachBusyRef.current = false;
      setDetachingEmptyCategory(false);
    }
  };

  const emptyCategoryLinks = React.useMemo(() => {
    return floorRooms.flatMap(room => {
      const candidates = new Set<string>();
      Object.keys(room.categoryVolumes || {}).forEach(key => {
        const name = resolveOperationalCategoryKey(room, key);
        if (name) candidates.add(name);
      });
      return [...candidates].flatMap(name => {
        const plan = planEmptyRoomCategoryDetach(room, workVolumes, name);
        return plan ? [{room, request: plan.request}] : [];
      });
    });
  }, [floorRooms, workVolumes, resolveOperationalCategoryKey]);
  const emptyCategoryLinkKeys = React.useMemo(() => new Set(emptyCategoryLinks.map(({room, request}) => JSON.stringify([room.id, request.category]))), [emptyCategoryLinks]);
  const isEmptyCategoryLink = React.useCallback((room: RoomProgressItem, name: string) => emptyCategoryLinkKeys.has(JSON.stringify([room.id, name])), [emptyCategoryLinkKeys]);

  const floorChildQuantitySummaries = React.useMemo(() =>
    buildFloorChildQuantitySummaries(floorRooms, workVolumes, !FIREBASE_ONLY_RUNTIME, operationalWorkCategoryCatalog,
      displayCatalog?.scope===displayScope&&isActive?displayCatalog.rows:undefined),
    [floorRooms, workVolumes, operationalWorkCategoryCatalog,displayCatalog,displayScope,isActive],
  );

  const floorCategorySummary = React.useMemo(() => {
    type CategoryStat = {
      name: string;
      roomCount: number;
      workDoneCount: number;
      inspectedCount: number;
      totalSteps: number;
      doneSteps: number;
      inspectedSteps: number;
      volumeByUnit: Record<string, number>;
    };
    const map = new Map<string, CategoryStat>();

    floorRooms.forEach((room) => {
      const categoryNames = new Set<string>();
      Object.keys(room.categoryVolumes || {}).forEach((rawKey) => {
        const resolved = resolveOperationalCategoryKey(room, rawKey);
        if (resolved && !isEmptyCategoryLink(room, resolved)) categoryNames.add(resolved);
      });
      (room.subItems || []).forEach((sub) => {
        const resolved = resolveOperationalSubCategory(room, sub);
        if (resolved) categoryNames.add(resolved);
      });
      const primaryResolved = resolveOperationalCategoryName(room.workCategory, room.workCategoryId);
      if (primaryResolved) categoryNames.add(primaryResolved);

      categoryNames.forEach((categoryName) => {
        if (!map.has(categoryName)) {
          map.set(categoryName, {
            name: categoryName,
            roomCount: 0,
            workDoneCount: 0,
            inspectedCount: 0,
            totalSteps: 0,
            doneSteps: 0,
            inspectedSteps: 0,
            volumeByUnit: {},
          });
        }
        const stat = map.get(categoryName)!;
        stat.roomCount += 1;

        let categoryVolume = 0;
        let categoryVolumeUnit = room.volumeUnit || 'm²';
        Object.entries(room.categoryVolumes || {}).forEach(([rawKey, rawValue]) => {
          if (resolveOperationalCategoryKey(room, rawKey) !== categoryName) return;
          // Same legacy category can exist under both ID and title. Use the largest
          // value instead of double-counting the same room quantity.
          categoryVolume = Math.max(categoryVolume, Number(rawValue) || 0);
          categoryVolumeUnit = room.categoryVolumeUnits?.[rawKey] || categoryVolumeUnit;
        });
        if (categoryVolume <= 0 && primaryResolved === categoryName) categoryVolume = Number(room.workVolume || 0);
        if (categoryVolume > 0) {
          const unit = normalizeUnit(categoryVolumeUnit || 'm²') || 'm²';
          const uKey = unitKey(unit) || unit;
          stat.volumeByUnit[uKey] = (stat.volumeByUnit[uKey] || 0) + categoryVolume;
        }

        const categorySubs = (room.subItems || []).filter((sub) =>
          resolveOperationalSubCategory(room, sub) === categoryName
        );
        if (categorySubs.length > 0) {
          stat.totalSteps += categorySubs.length;
          stat.doneSteps += categorySubs.filter((sub) => sub.status === 'Đã hoàn thành').length;
          stat.inspectedSteps += categorySubs.filter((sub) => sub.status === 'Đã hoàn thành' && sub.inspectionStatus === 'Đạt nghiệm thu').length;
          if (categorySubs.every((sub) => sub.status === 'Đã hoàn thành')) stat.workDoneCount += 1;
          if (categorySubs.every((sub) => sub.status === 'Đã hoàn thành' && sub.inspectionStatus === 'Đạt nghiệm thu')) stat.inspectedCount += 1;
        } else {
          const legacyDone = room.inspectionStatus === 'Đạt nghiệm thu' ||
            (room.frameStatus === 'Đã hoàn thành' && room.boardStatus === 'Đã hoàn thành');
          if (legacyDone) stat.workDoneCount += 1;
          if (room.inspectionStatus === 'Đạt nghiệm thu') stat.inspectedCount += 1;
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }));
  }, [floorRooms, resolveOperationalCategoryName, resolveOperationalCategoryKey, resolveOperationalSubCategory, isEmptyCategoryLink]);

  const choosePdfPageNumber = (pageCount: number): number | null => {
    if (pageCount <= 1) return 1;
    const raw = window.prompt(`PDF có ${pageCount} trang. Nhập số trang muốn dùng làm mặt bằng (1-${pageCount}):`, '1');
    if (raw === null) return null;
    const pageNumber = Math.trunc(Number(raw));
    if (!Number.isFinite(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
      alert(`Số trang không hợp lệ. Vui lòng chọn từ 1 đến ${pageCount}.`);
      return null;
    }
    return pageNumber;
  };

  const renderFloorPlanFile = async (file: File): Promise<string | null> => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      // Load the PDF exactly once. The old flow opened it once for page-count and again
      // for rendering, doubling PDF.js decode/worker memory on Android WebView.
      const pdf = await loadPdfDocument(file);
      try {
        const pageNumber = choosePdfPageNumber(Math.max(1, Number(pdf?.numPages || 1)));
        if (pageNumber === null) return null;
        const profile = getImageQualityProfile('floorPlan');
        return await renderPdfDocumentPageToImage(pdf, { pageNumber, maxDimension: profile.maxDimension, quality: profile.quality });
      } finally {
        try { await pdf.destroy?.(); } catch {}
      }
    }
    if (!(file.type || '').startsWith('image/') && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
      throw new Error('Chỉ hỗ trợ PDF, JPG, PNG hoặc WebP.');
    }
    return compressFloorPlanImage(file);
  };

  const orderedFloorPlansForApply = React.useMemo(() =>
    [...floorPlans].sort((a, b) => {
      const ai = floorPlans.findIndex((item) => item.id === a.id);
      const bi = floorPlans.findIndex((item) => item.id === b.id);
      return Number(a.order ?? ai) - Number(b.order ?? bi);
    }), [floorPlans]);

  const getSuggestedNewFloorStructureGroupId = React.useCallback(() => {
    if (!normalizedStructureConfig.enabled) return normalizedStructureConfig.defaultGroupId;
    if (selectedStructureGroupId !== 'all' && normalizedStructureConfig.groups.some((group) => group.id === selectedStructureGroupId)) {
      return selectedStructureGroupId;
    }
    const selectedPlan = floorPlans.find((plan) => plan.id === selectedFloorId);
    return selectedPlan
      ? resolveFloorStructureGroupId(selectedPlan, normalizedStructureConfig)
      : normalizedStructureConfig.defaultGroupId;
  }, [floorPlans, normalizedStructureConfig, selectedFloorId, selectedStructureGroupId]);

  const getFloorPlanScopeLabel = React.useCallback((plan: FloorPlan) =>
    normalizedStructureConfig.enabled
      ? `${getFloorStructureGroupName(plan, normalizedStructureConfig)} → ${plan.floorName}`
      : plan.floorName,
  [normalizedStructureConfig]);

  const resetFloorPlanApplyScope = () => {
    setShowFloorPlanApplyScopeModal(false);
    setFloorPlanApplyMode('single');
    setFloorPlanApplySelectedIds([]);
    setFloorPlanRangeStartId('');
    setFloorPlanRangeEndId('');
    setReuseFloorPlanSourceId('');
    setUpdatingFloorPlanId(null);
  };

  const openFloorPlanApplyScope = (floorPlanId: string) => {
    if (!canManageStructure) return;
    setUpdatingFloorPlanId(floorPlanId);
    setFloorPlanApplyMode('single');
    setFloorPlanApplySelectedIds([floorPlanId]);
    setFloorPlanRangeStartId(floorPlanId);
    setFloorPlanRangeEndId(floorPlanId);
    setShowFloorPlanApplyScopeModal(true);
  };

  const openFloorPlanApplyScopeForManagedSelection = (floorIds: string[]) => {
    if (!canManageStructure) return;
    const requested = new Set(floorIds);
    const orderedIds = orderedFloorPlansForApply.filter((plan) => requested.has(plan.id)).map((plan) => plan.id);
    if (orderedIds.length === 0) return;
    const firstId = orderedIds[0];
    setUpdatingFloorPlanId(firstId);
    setFloorPlanApplyMode(orderedIds.length > 1 ? 'multiple' : 'single');
    setFloorPlanApplySelectedIds(orderedIds);
    setFloorPlanRangeStartId(firstId);
    setFloorPlanRangeEndId(orderedIds[orderedIds.length - 1]);
    setShowManageFloorsModal(false);
    setShowFloorPlanApplyScopeModal(true);
  };

  const selectFloorPlanRange = () => {
    const startIndex = orderedFloorPlansForApply.findIndex((plan) => plan.id === floorPlanRangeStartId);
    const endIndex = orderedFloorPlansForApply.findIndex((plan) => plan.id === floorPlanRangeEndId);
    if (startIndex < 0 || endIndex < 0) return;
    const from = Math.min(startIndex, endIndex);
    const to = Math.max(startIndex, endIndex);
    setFloorPlanApplySelectedIds(orderedFloorPlansForApply.slice(from, to + 1).map((plan) => plan.id));
  };

  // Handle PDF/Image upload from legacy quick input.
  const handlePdfFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      beginFloorPlanFileProcessing(file);
      const planUrl = await renderFloorPlanFile(file);
      if (!planUrl) return;

      const floorNameClean = file.name.replace(/\.[^/.]+$/, '');
      if (isFloorNameTaken(floorNameClean)) {
        alert(`Tên tầng “${floorNameClean}” đã tồn tại. Vui lòng đổi tên tệp hoặc dùng chức năng cập nhật bản vẽ của tầng hiện có.`);
        return;
      }
      const newFloorId = createEntityId('fp-pdf');

      // Create Floor Plan
      onAddFloorPlan({
        id: newFloorId,
        floorName: `Mặt bằng PDF - ${floorNameClean}`,
        structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined,
        imageUrl: planUrl,
        uploadedAt: toLocalDateInputValue(new Date()),
      });

      // Do not create demo Căn / Phòng or fake progress from an uploaded drawing.
      setSelectedFloorId(newFloorId);
      alert(`Đã nạp mặt bằng "${file.name}" thành công. Bản vẽ mới không tự tạo dữ liệu Căn / Phòng mẫu.`);
    } catch (err) {
      console.error('PDF upload error:', err);
      alert(describePdfError(err));
    } finally {
      endFloorPlanFileProcessing();
    }
  };

  // Handle PDF/Image file upload to update one or many existing floor-plan drawings.
  const handleUpdatePlanFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageStructure) { if (e.target) e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file || !updatingFloorPlanId) return;

    const targetIds = floorPlanApplyMode === 'multiple'
      ? Array.from(new Set(floorPlanApplySelectedIds))
      : [updatingFloorPlanId];
    if (floorPlanApplyMode === 'multiple' && targetIds.length < 2) {
      alert('Chế độ Nhiều tầng cần chọn ít nhất 2 tầng.');
      if (updatePlanInputRef.current) updatePlanInputRef.current.value = '';
      return;
    }

    try {
      let effectiveTargetIds = targetIds;
      let skippedPendingNames: string[] = [];
      let legacySafeCount = 0;

      if (targetIds.length > 1 && onInspectFloorPlanBulkTargets) {
        const preflight = await onInspectFloorPlanBulkTargets(targetIds);
        legacySafeCount = preflight.legacySafeIds.length;
        if (preflight.blocked.length > 0) {
          skippedPendingNames = preflight.blocked.map((row) => row.floorName);
          if (preflight.readyIds.length === 0) {
            alert(`Không có tầng nào sẵn sàng để áp dụng. ${preflight.blocked.length} tầng đang có bản vẽ chờ đồng bộ:\n- ${skippedPendingNames.slice(0, 8).join('\n- ')}${skippedPendingNames.length > 8 ? `\n… và ${skippedPendingNames.length - 8} tầng khác` : ''}\n\nHãy đồng bộ các tầng này xong rồi thử lại.`);
            return;
          }

          const confirmed = await confirmAsync(
            `Có ${preflight.blocked.length}/${targetIds.length} tầng đang có bản vẽ chờ đồng bộ thật nên phải giữ nguyên:\n\n• ${skippedPendingNames.slice(0, 8).join('\n• ')}${skippedPendingNames.length > 8 ? `\n• … và ${skippedPendingNames.length - 8} tầng khác` : ''}\n\nCó thể áp dụng bản vẽ mới cho ${preflight.readyIds.length} tầng đã sẵn sàng và bỏ qua các tầng trên. Defect, Căn / Phòng, vùng tô sáng (highlight), tiến độ và checklist không bị sao chép/chỉnh sửa.`,
            {
              title: 'Một số tầng đang chờ đồng bộ',
              confirmLabel: `Áp dụng cho ${preflight.readyIds.length} tầng`,
            },
          );
          if (!confirmed) return;
          effectiveTargetIds = preflight.readyIds;
        }
      }

      beginFloorPlanFileProcessing(file);
      const planUrl = await renderFloorPlanFile(file);
      if (!planUrl) return;

      if (effectiveTargetIds.length > 1) {
        if (!onUpdateFloorPlanImages) throw new Error('FLOOR_PLAN_BULK_HANDLER_UNAVAILABLE');
        const applied = await onUpdateFloorPlanImages(effectiveTargetIds, planUrl);
        const suffix = skippedPendingNames.length > 0
          ? ` Bỏ qua ${skippedPendingNames.length} tầng đang đồng bộ.`
          : legacySafeCount > 0
            ? ` Đã nhận diện an toàn ${legacySafeCount} tầng từ dữ liệu cũ (legacy).`
            : '';
        alert(`🎉 Đã áp dụng 1 bản vẽ chung cho ${applied} tầng.${suffix} Defect, Căn / Phòng và tiến độ từng tầng vẫn giữ riêng.`);
      } else if (effectiveTargetIds.length === 1 && onUpdateFloorPlanImage) {
        try {
          await onUpdateFloorPlanImage(effectiveTargetIds[0], planUrl);
        } catch (error) {
          alert(error instanceof Error ? error.message : 'Không thể lưu ảnh mặt bằng an toàn. Hãy thử lại.');
          return;
        }
        const suffix = skippedPendingNames.length > 0 ? ` Bỏ qua ${skippedPendingNames.length} tầng đang đồng bộ.` : '';
        alert(`Đã lưu ảnh thay bản vẽ trên thiết bị. Chưa xác nhận đồng bộ lên máy chủ.${suffix}`);
      }
      resetFloorPlanApplyScope();
    } catch (err) {
      console.error('Update floor plan drawing error:', err);
      appendRuntimeDiagnostic({
        level: 'warn',
        area: 'floor-plan-import',
        projectId: currentProjectId,
        code: 'FLOOR_PLAN_FILE_READ_FAILED',
        message: `${file.name}: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`.slice(0, 700),
      });
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('FLOOR_PLAN_BULK_REQUIRES_ONLINE')) {
        alert('Áp dụng cùng một bản vẽ cho nhiều tầng cần có mạng để tạo 1 tệp bản vẽ dùng chung an toàn. Hãy kết nối mạng rồi thử lại.');
      } else if (message.includes('FLOOR_PLAN_BULK_TARGET_PENDING')) {
        const pendingNames = message.split(':').slice(1).join(':').split('|').map((name) => name.trim()).filter(Boolean);
        alert(`Có tầng đang chờ tải bản vẽ lên đám mây Cloud/R2${pendingNames.length ? `: ${pendingNames.join(', ')}` : ''}. Hãy chờ đồng bộ xong rồi thử lại; hệ thống không ghi đè phiên bản (revision) đang chờ.`);
      } else if (message.includes('FLOOR_PLAN_ADMIN_REQUIRED') || message.includes('FLOOR_PLAN_ROLE_VERIFICATION_UNAVAILABLE')) {
        alert('Không xác minh được quyền ADMIN (Quản trị) để thay mặt bằng. Hãy kiểm tra kết nối/quyền dự án rồi thử lại.');
      } else {
        alert(describePdfError(err));
      }
    } finally {
      endFloorPlanFileProcessing();
      if (updatePlanInputRef.current) updatePlanInputRef.current.value = '';
    }
  };

  // Start dragging a room highlight (move position or resize handle)
  const handleStartDrag = (
    e: React.PointerEvent,
    room: RoomProgressItem,
    handle: 'move' | 'rotate' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e' | number
  ) => {
    if (isRoomCreationDrawing || geometryReviewRef.current) return;
    // Defect placement has the highest interaction priority on the drawing.
    // Even if a room was selected before entering Add/Move Defect mode, tapping
    // one of its move/resize handles must place the Defect instead of dragging it.
    if (tryHandleDefectPlacementEvent(e)) return;
    if (!canManageStructure) return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    const selectedIdsForDrag = selectedRoomIds.includes(room.id) && handle === 'move' ? selectedRoomIds : [room.id];
    if (selectedIdsForDrag.some((id) => lockedRoomIds.has(id))) {
      setCopyNotification('🔒 Căn / Phòng đang khóa vị trí. Mở khóa trước khi di chuyển hoặc chỉnh kích thước.');
      window.setTimeout(() => setCopyNotification(null), 2200);
      return;
    }
    if (!imageContainerRef.current) return;

    // Moving/resizing a room must never fall through to the canvas click handler.
    // Highlight mode treats a blank click as Add Room, so a compatibility click
    // emitted after pointer-up would otherwise create an extra room. Arm this only
    // after the drag is actually allowed, otherwise a locked-room click could leave
    // the canvas click suppression stuck on indefinitely.
    suppressNextCanvasClickRef.current = true;
    if (roomInteractionClickResetTimerRef.current !== null) {
      window.clearTimeout(roomInteractionClickResetTimerRef.current);
      roomInteractionClickResetTimerRef.current = null;
    }
    const rect = imageContainerRef.current.getBoundingClientRect();
    const { x: mouseX, y: mouseY } = getMappedCoordinates(e, imageContainerRef.current, rotation);

    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    const isSelected = selectedRoomIds.includes(room.id);
    let roomsToDrag = [room];
    if (isSelected && handle === 'move') {
      roomsToDrag = floorRooms.filter(r => selectedRoomIds.includes(r.id));
    }
    
    // If we click the move icon but the room isn't in selectedRoomIds, maybe select it?
    if (!isSelected) {
      setSelectedRoomIds([room.id]);
    }

    setSelectedRoomForDragId(room.id);
    setActiveDragHandle(handle);
    setDraggingRoomsPreview(null);
    draggingRoomsPreviewRef.current = null;
    const geometryBounds = getRoomHighlightBounds(room);
    const rotationAspect = Math.max(0.01, Number(imgAspect) || (rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1));
    const rotationStartAngle = handle === 'rotate'
      ? Math.atan2(mouseY - geometryBounds.cy, (mouseX - geometryBounds.cx) * rotationAspect) * 180 / Math.PI
      : undefined;
    if (handle === 'rotate') setRotationPreview({ roomId: room.id, degrees: 0 });
    setDragStartInfo({ 
      mouseX, 
      mouseY, 
      room: JSON.parse(JSON.stringify(room)),
      rooms: JSON.parse(JSON.stringify(roomsToDrag)),
      rotationStartAngle,
      rotationAspect,
    });
  };

  // Pointer Down on Floor Plan (Freehand start or Polygon or 2-Point)
  const handlePointerDownImage = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.add(e.pointerId);
    lastDrawingPointerTypeRef.current = e.pointerType;
    if (!canManageStructure && drawTool !== 'none') setDrawTool('none');

    // Navigation wins over creation. Mobile: one-finger background drag pans.
    // Desktop: middle mouse drag or Space + left mouse drag pans.
    const canTouchPan = activeDragHandle === null && drawTool !== 'freehand' && drawTool !== '2point' && drawTool !== 'drag';
    const wantsDesktopPan = e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && spacePanHeldRef.current));
    // A stationary touch still produces the normal click/tap action; movement becomes pan.
    // This lets users navigate even while Polygon / Add Room / Add Defect mode is armed.
    const wantsTouchPan = e.pointerType === 'touch' && canTouchPan;
    if ((wantsDesktopPan || wantsTouchPan) && parentRef.current) {
      panStateRef.current = { active: true, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, scrollLeft: parentRef.current.scrollLeft, scrollTop: parentRef.current.scrollTop, moved: false };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      if (wantsDesktopPan) e.preventDefault();
      return;
    }
    
    if (e.button === 0 || e.pointerType === 'touch') {
      canvasPressRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
    }

    if (activePointersRef.current.size > 1) {
      // It's a multi-touch/pinch, so cancel any drawing we just started
      setIsFreehandDrawing(false);
      setFreehandPoints([]);
      if (is2PointDragging) setIs2PointDragging(false);
      return;
    }

    if (activeDragHandle !== null) return;
    if (!imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const { x: rawX, y: rawY } = getMappedCoordinates(e, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));

    const snapStart = getSavedRoomSnap({ x, y }, rect, e.pointerType);
    const startPoint = snapStart?.point ?? getCadDrawPoint({ x, y }, null, rect, 'endpoint');
    setObjectSnapPreview(snapStart);
    if (drawTool === 'freehand') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      setIsFreehandDrawing(true);
      setFreehandPoints([startPoint]);
    } else if (drawTool === '2point') {
      if (drawStartPos === null) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        setIs2PointDragging(true);
        setDrawStartPos(startPoint);
        setDrawHoverPos(startPoint);
        justSetStartPosRef.current = true;
      }
    }
  };

  // Pointer Move on Floor Plan (Freehand tracking, Drag-and-Resize, or Hover)
  const handlePointerMoveImage = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current;
    if (pan.active && pan.pointerId === e.pointerId && parentRef.current) {
      const dx = e.clientX - pan.startX, dy = e.clientY - pan.startY;
      if (dx * dx + dy * dy > 144) {
        pan.moved = true;
        suppressNextCanvasClickRef.current = true;
        if (touchHoldTimerRef.current) { clearTimeout(touchHoldTimerRef.current); touchHoldTimerRef.current = null; }
      }
      parentRef.current.scrollLeft = pan.scrollLeft - dx;
      parentRef.current.scrollTop = pan.scrollTop - dy;
      return;
    }
    const press = canvasPressRef.current;
    if (press.pointerId === e.pointerId && !press.moved) {
      const pressDx = e.clientX - press.startX;
      const pressDy = e.clientY - press.startY;
      if (pressDx * pressDx + pressDy * pressDy > 64) { // >8px = navigation/drag, not a click
        press.moved = true;
        suppressNextCanvasClickRef.current = true;
      }
    }

    if (activePointersRef.current.size > 1) return; // Ignore move if multi-touch

    if (!imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const { x: rawX, y: rawY } = getMappedCoordinates(e, imageContainerRef.current, rotation);
    const x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    const y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));

    lastPointerMapPosRef.current = { x, y };
    // Optional OSNAP uses saved room vertices/midpoints as visual candidates only.
    const candidate = getSavedRoomSnap({ x, y }, rect, e.pointerType);
    setObjectSnapPreview(candidate);
    // During polygon drawing, preview the exact point that will be committed on click.
    // Pull beyond the pixel capture radius to draw a diagonal; no modifier key needed.
    const currentDrawHover = candidate?.point || (drawTool === 'polygon' && polygonPoints.length > 0
      ? snapRoomPointOrthogonal({ x, y }, [polygonPoints[polygonPoints.length - 1]],
          { width: rect.width, height: rect.height }, {})
      : { x, y });
    setDrawHoverPos(currentDrawHover);

    // Handle Active Drag-and-Resize on Highlight Region
    if (activeDragHandle !== null && dragStartInfo) {
      const dx = x - dragStartInfo.mouseX;
      const dy = y - dragStartInfo.mouseY;
      const initRoom = dragStartInfo.room;

      let newX = initRoom.x;
      let newY = initRoom.y;
      let newW = initRoom.width || 20;
      let newH = initRoom.height || 15;
      let newPoints = initRoom.points ? [...initRoom.points] : undefined;

      if (activeDragHandle === 'rotate') {
        const bounds = getRoomHighlightBounds(initRoom);
        const aspect = Math.max(0.01, Number(dragStartInfo.rotationAspect) || Number(imgAspect) || 1);
        const startAngle = Number(dragStartInfo.rotationStartAngle || 0);
        const currentAngle = Math.atan2(y - bounds.cy, (x - bounds.cx) * aspect) * 180 / Math.PI;
        const rawDelta = currentAngle - startAngle;
        const rotationDelta = snapRotationDelta(rawDelta, 5);
        const rotatedRoom = rotateRoomHighlight(initRoom, rotationDelta, aspect);
        const previewMap: Record<string, RoomProgressItem> = { [initRoom.id]: rotatedRoom };
        setRotationPreview({ roomId: initRoom.id, degrees: rotationDelta });
        setDraggingRoomsPreview(previewMap);
        draggingRoomsPreviewRef.current = previewMap;
        return;
      } else if (activeDragHandle === 'move' && dragStartInfo.rooms && dragStartInfo.rooms.length > 0) {
        const previewMap: Record<string, RoomProgressItem> = {};
        dragStartInfo.rooms.forEach(roomToMove => {
          const roomW = roomToMove.width || 20;
          const roomH = roomToMove.height || 15;
          let newX = Math.min(100 - roomW, Math.max(0, Math.round((roomToMove.x + dx) * 10) / 10));
          let newY = Math.min(100 - roomH, Math.max(0, Math.round((roomToMove.y + dy) * 10) / 10));
          let newPoints = roomToMove.points ? [...roomToMove.points] : undefined;

          if (newPoints && roomToMove.points) {
            const pdx = newX - roomToMove.x;
            const pdy = newY - roomToMove.y;
            newPoints = roomToMove.points.map((p) => ({
              x: Math.min(100, Math.max(0, Math.round((p.x + pdx) * 10) / 10)),
              y: Math.min(100, Math.max(0, Math.round((p.y + pdy) * 10) / 10)),
            }));
          }

          previewMap[roomToMove.id] = {
            ...roomToMove,
            x: newX,
            y: newY,
            width: roomW,
            height: roomH,
            points: newPoints,
          };
        });
        setDraggingRoomsPreview(previewMap);
        draggingRoomsPreviewRef.current = previewMap;
        return;
      } else if (typeof activeDragHandle === 'number' && newPoints) {
        // Drag individual polygon point
        const neighbours = [
          newPoints[(activeDragHandle + newPoints.length - 1) % newPoints.length],
          newPoints[(activeDragHandle + 1) % newPoints.length],
        ].filter(Boolean);
        newPoints[activeDragHandle] = snapRoomPointOrthogonal(
          { x, y }, neighbours, { width: rect.width, height: rect.height }, {},
        );

        // Recalculate bounding box
        let minX = 100, minY = 100, maxX = 0, maxY = 0;
        newPoints.forEach((p) => {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        });
        newX = Math.round(minX * 10) / 10;
        newY = Math.round(minY * 10) / 10;
        newW = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.round((maxX - minX) * 10) / 10);
        newH = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.round((maxY - minY) * 10) / 10);
      } else {
        // Handle corner and side resize
        if (activeDragHandle === 'nw') {
          const calcX = Math.min(initRoom.x + initRoom.width - MIN_ROOM_HIGHLIGHT_PERCENT, Math.max(0, initRoom.x + dx));
          const calcY = Math.min(initRoom.y + initRoom.height - MIN_ROOM_HIGHLIGHT_PERCENT, Math.max(0, initRoom.y + dy));
          newW = Math.round((initRoom.x + initRoom.width - calcX) * 10) / 10;
          newH = Math.round((initRoom.y + initRoom.height - calcY) * 10) / 10;
          newX = Math.round(calcX * 10) / 10;
          newY = Math.round(calcY * 10) / 10;
        } else if (activeDragHandle === 'ne') {
          const calcY = Math.min(initRoom.y + initRoom.height - MIN_ROOM_HIGHLIGHT_PERCENT, Math.max(0, initRoom.y + dy));
          newW = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.min(100 - initRoom.x, Math.round((initRoom.width + dx) * 10) / 10));
          newH = Math.round((initRoom.y + initRoom.height - calcY) * 10) / 10;
          newY = Math.round(calcY * 10) / 10;
        } else if (activeDragHandle === 'sw') {
          const calcX = Math.min(initRoom.x + initRoom.width - MIN_ROOM_HIGHLIGHT_PERCENT, Math.max(0, initRoom.x + dx));
          newW = Math.round((initRoom.x + initRoom.width - calcX) * 10) / 10;
          newH = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.min(100 - initRoom.y, Math.round((initRoom.height + dy) * 10) / 10));
          newX = Math.round(calcX * 10) / 10;
        } else if (activeDragHandle === 'se') {
          newW = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.min(100 - initRoom.x, Math.round((initRoom.width + dx) * 10) / 10));
          newH = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.min(100 - initRoom.y, Math.round((initRoom.height + dy) * 10) / 10));
        } else if (activeDragHandle === 'n') {
          const calcY = Math.min(initRoom.y + initRoom.height - MIN_ROOM_HIGHLIGHT_PERCENT, Math.max(0, initRoom.y + dy));
          newH = Math.round((initRoom.y + initRoom.height - calcY) * 10) / 10;
          newY = Math.round(calcY * 10) / 10;
        } else if (activeDragHandle === 's') {
          newH = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.min(100 - initRoom.y, Math.round((initRoom.height + dy) * 10) / 10));
        } else if (activeDragHandle === 'w') {
          const calcX = Math.min(initRoom.x + initRoom.width - MIN_ROOM_HIGHLIGHT_PERCENT, Math.max(0, initRoom.x + dx));
          newW = Math.round((initRoom.x + initRoom.width - calcX) * 10) / 10;
          newX = Math.round(calcX * 10) / 10;
        } else if (activeDragHandle === 'e') {
          newW = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, Math.min(100 - initRoom.x, Math.round((initRoom.width + dx) * 10) / 10));
        }

        // For polygons (including rectangles converted by arbitrary rotation), resize
        // the actual vertices together with the bounding box instead of moving an
        // invisible box while leaving the visible highlight behind.
        if (newPoints && initRoom.points && initRoom.points.length >= 2) {
          const desiredBounds = { x: newX, y: newY, width: newW, height: newH };
          const resized = typeof activeDragHandle === 'string' && ['n', 's', 'e', 'w'].includes(activeDragHandle)
            ? resizeRoomHighlightSide(initRoom, activeDragHandle as 'n' | 's' | 'e' | 'w', desiredBounds)
            : resizeRoomHighlightToBounds(initRoom, desiredBounds);
          newX = resized.x;
          newY = resized.y;
          newW = resized.width;
          newH = resized.height;
          newPoints = resized.points;
        }
      }

      const previewMap: Record<string, RoomProgressItem> = {
        [initRoom.id]: {
          ...initRoom,
          x: newX,
          y: newY,
          width: newW,
          height: newH,
          points: newPoints,
        }
      };
      setDraggingRoomsPreview(previewMap);
      draggingRoomsPreviewRef.current = previewMap;
      return;
    }

    if (isFreehandDrawing) {
      setFreehandPoints((prev) => {
        if (prev.length === 0) return [{ x, y }];
        const last = prev[prev.length - 1];
        const dx = x - last.x;
        const dy = y - last.y;
        // Preserve points of a tiny freehand region at high zoom.
        if (dx * dx + dy * dy >= MIN_ROOM_HIGHLIGHT_PERCENT * MIN_ROOM_HIGHLIGHT_PERCENT) {
          return [...prev, { x, y }];
        }
        return prev;
      });
    }
  };

  // Pointer Up on Floor Plan (Complete Freehand drawing or 2-Point drag or finish active drag)
  const handlePointerUpImage = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (canvasPressRef.current.pointerId === e.pointerId) {
      canvasPressRef.current.pointerId = null;
    }

    if (panStateRef.current.active && panStateRef.current.pointerId === e.pointerId) {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
      const moved = panStateRef.current.moved;
      panStateRef.current = { active: false, pointerId: null, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0, moved: false };
      if (moved) window.setTimeout(() => { suppressNextCanvasClickRef.current = false; }, 0);
      return;
    }

    if (activeDragHandle !== null) {
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}

      const previewToCommit = draggingRoomsPreviewRef.current;
      if (previewToCommit) {
        const modifiedRooms = Object.values(previewToCommit) as RoomProgressItem[];
        if (modifiedRooms.length > 0) {
          void commitReviewedGeometry(modifiedRooms);
        }
      }

      setRotationPreview(null);
      setActiveDragHandle(null);
      setDragStartInfo(null);
      setDraggingRoomsPreview(null);
      draggingRoomsPreviewRef.current = null;
      roomInteractionClickResetTimerRef.current = window.setTimeout(() => {
        suppressNextCanvasClickRef.current = false;
        roomInteractionClickResetTimerRef.current = null;
      }, 250);
      return;
    }

    if (is2PointDragging && drawStartPos) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      setIs2PointDragging(false);

      const x1 = drawStartPos.x;
      const y1 = drawStartPos.y;
      const x2 = drawHoverPos ? drawHoverPos.x : x1;
      const y2 = drawHoverPos ? drawHoverPos.y : y1;

      const smallRect = getPreciseRoomHighlightRect({ x: x1, y: y1 }, { x: x2, y: y2 });
      // An untouched tap starts the click-two-points interaction. A genuine
      // pointer drag may create even a 0.1%-sized region at high zoom.
      const pointerPixels = Math.hypot(e.clientX - canvasPressRef.current.startX, e.clientY - canvasPressRef.current.startY);
      if (smallRect && pointerPixels >= 5) {
        const { x: finalX, y: finalY, width: finalW, height: finalH } = smallRect;

        if (redrawingRoomTarget) {
          commitRedrawnRoom({
            x: finalX,
            y: finalY,
            width: finalW,
            height: finalH,
            points: [],
            isPolyline: false,
          });
          setRedrawingRoomTarget(null);
          setDrawTool('none');
          setDrawStartPos(null);
          setDrawHoverPos(null);
        } else {
          setPendingDraftHighlight({
            rect: { x: finalX, y: finalY, width: finalW, height: finalH },
          });
          setDrawStartPos(null);
          setDrawHoverPos(null);
        }
      }
      return;
    }

    if (isFreehandDrawing) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      setIsFreehandDrawing(false);
      const releaseRect = imageContainerRef.current?.getBoundingClientRect();
      const releaseCoords = imageContainerRef.current
        ? getMappedCoordinates(e, imageContainerRef.current, rotation) : null;
      const releaseSnap = releaseCoords && releaseRect
        ? getSavedRoomSnap(releaseCoords, releaseRect, e.pointerType) : null;
      setObjectSnapPreview(null);
      const finishedPoints = [...freehandPoints];
      if (releaseCoords && releaseRect && finishedPoints.length >= 2)
        finishedPoints[finishedPoints.length - 1] = releaseSnap?.point ?? getCadDrawPoint(releaseCoords, null, releaseRect, 'endpoint');
      if (finishedPoints.length >= 3) {
        let minX = 100, minY = 100, maxX = 0, maxY = 0;
        finishedPoints.forEach((p) => {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        });
        const w = Math.round((maxX - minX) * 10) / 10;
        const h = Math.round((maxY - minY) * 10) / 10;
        // A line/tap has no drawable area; never create a ghost rectangle.
        if (w < MIN_ROOM_HIGHLIGHT_PERCENT || h < MIN_ROOM_HIGHLIGHT_PERCENT) {
          setCopyNotification('Vùng vẽ chưa có đủ chiều rộng và chiều cao. Hãy vẽ lại sau khi phóng to.');
          setFreehandPoints([]);
          return;
        }

        if (redrawingRoomTarget) {
          commitRedrawnRoom({
            x: minX,
            y: minY,
            width: w,
            height: h,
            points: finishedPoints,
            isPolyline: false,
          });
          setRedrawingRoomTarget(null);
          setDrawTool('none');
        } else {
          // Preview highlight on map FIRST before opening modal
          setPendingDraftHighlight({
            rect: { x: minX, y: minY, width: w, height: h },
            points: finishedPoints,
          });
        }
      }
      setFreehandPoints([]);
    }
  };

  // A browser pointercancel (scroll, app switch, pinch) must NOT save a partial room.
  // Match the working PROD touch lifecycle without changing PR375 OSNAP or geometry.
  const handleCancelledDrawPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (canvasPressRef.current.pointerId === e.pointerId) canvasPressRef.current.pointerId = null;
    if (panStateRef.current.pointerId === e.pointerId) {
      panStateRef.current.active = false;
      panStateRef.current.pointerId = null;
    }
    if(activeDragHandle!==null){setActiveDragHandle(null);setDragStartInfo(null);setRotationPreview(null);setDraggingRoomsPreview(null);draggingRoomsPreviewRef.current=null;}
    setIsFreehandDrawing(false);
    setFreehandPoints([]);
    if (is2PointDragging) {
      setDrawStartPos(null);
      setDrawHoverPos(null);
    }
    setIs2PointDragging(false);
    setObjectSnapPreview(null);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
  };

  // Finish Polygon / Line Drawing (2 or more points) and show preview highlight BEFORE modal
  const handleCompletePolygon = (asPolylineMode?: boolean) => {
    if (!canManageStructure || polygonPoints.length < 2) return;
    let finalPoints = [...polygonPoints];
    let isPolyline = !!asPolylineMode;

    if (polygonPoints.length === 2 && !asPolylineMode) {
      const p1 = polygonPoints[0];
      const p2 = polygonPoints[1];
      const rect = getPreciseRoomHighlightRect(p1, p2);
      if (!rect) {
        setCopyNotification('Chọn 2 điểm khác nhau theo cả chiều ngang và chiều dọc để tạo vùng.');
        return;
      }
      const { x: minX, y: minY, width: w, height: h } = rect;
      finalPoints = [
        { x: minX, y: minY },
        { x: minX + w, y: minY },
        { x: minX + w, y: minY + h },
        { x: minX, y: minY + h },
      ];
      isPolyline = false;
    }

    let minX = 100, minY = 100, maxX = 0, maxY = 0;
    finalPoints.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
    const actualW = Math.round((maxX - minX) * 10) / 10;
    const actualH = Math.round((maxY - minY) * 10) / 10;
    if (!isPolyline && (actualW < MIN_ROOM_HIGHLIGHT_PERCENT || actualH < MIN_ROOM_HIGHLIGHT_PERCENT)) {
      setCopyNotification('Vùng đa giác cần có đủ chiều rộng và chiều cao, hãy chọn thêm điểm.');
      return;
    }
    const w = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, actualW);
    const h = Math.max(MIN_ROOM_HIGHLIGHT_PERCENT, actualH);

    if (redrawingRoomTarget) {
      commitRedrawnRoom({
        x: minX,
        y: minY,
        width: w,
        height: h,
        points: finalPoints,
        isPolyline,
      });
      setRedrawingRoomTarget(null);
      setDrawTool('none');
    } else {
      // Preview highlight on map FIRST before opening modal
      setPendingDraftHighlight({
        rect: { x: minX, y: minY, width: w, height: h },
        points: finalPoints,
        isPolyline,
      });
    }

    setPolygonPoints([]);
  };

  const openDefectModalForPin = (x: number, y: number) => {
    if (!canEditDefects) return;
    // A new Defect is a new deadline cycle. Recompute from the device's local
    // calendar instead of reusing an old React/localStorage draft value.
    setDueDate(getDefaultDefectDueDate());
    setPinPos({ x, y });
    const { roomAtPosTeam, currentFloorTeams, declaredTeamNames } = getCandidateTeamsForDefect(
      { x, y },
      floorRooms,
      roomProgressList,
      teams
    );
    if (roomAtPosTeam) {
      setAssignedTo(roomAtPosTeam);
    } else if (currentFloorTeams.length > 0) {
      setAssignedTo(currentFloorTeams[0]);
    } else if (declaredTeamNames.length > 0) {
      setAssignedTo(declaredTeamNames[0]);
    } else {
      setAssignedTo('Đội thi công');
    }
    setShowDefectModal(true);
  };

  // Handle tap on plan image based on current active viewMode & drawTool
  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextCanvasClickRef.current) { suppressNextCanvasClickRef.current = false; return; }
    if (!imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const { x: rawX, y: rawY } = getMappedCoordinates(e, imageContainerRef.current, rotation);
    let x = Math.min(100, Math.max(0, Math.round(rawX * 10) / 10));
    let y = Math.min(100, Math.max(0, Math.round(rawY * 10) / 10));

    if (isRoomCreationDrawing && drawTool !== 'polygon') {
      const snap = getSavedRoomSnap({ x, y }, rect, 'mouse');
      if (snap) { x = snap.point.x; y = snap.point.y; }
    }
    lastPointerMapPosRef.current = { x, y };

    // RC2.2.5: EDITOR may place defects but must never enter any floor/room structural
    // creation flow, including stale draw/pin state left over from an ADMIN session.
    if (!canManageStructure) {
      setIsRoomPinPlacementMode(false);
      setDrawTool('none');
      setDrawStartPos(null);
      setDrawHoverPos(null);
      setPolygonPoints([]);
      setPendingDraftHighlight(null);
      setSelectedRoomForDragId(null);
      setSelectedRoomIds([]);
      setClickChoicePos(null);
      setTouchMenu(null);
      setHoveredRoomId(null);
      if (canEditDefects && (isDefectPinPlacementMode || relocatingDefectId)) {
        commitDefectMapPlacement(x, y);
      }
      return;
    }

    // Explicit room placement: never invent a default coordinate.
    if (isRoomPinPlacementMode) {
      setIsRoomPinPlacementMode(false);
      setIsDefectPinPlacementMode(false);
      setSelectedRoomForEdit(null);
      setNewRoomClickPos({ x, y });
      setNewRoomRect({ x: Math.max(0, x - 8), y: Math.max(0, y - 6), width: 16, height: 12 });
      setNewRoomPoints(undefined);
      setIsRoomModalOpen(true);
      return;
    }

    // Defect pin placement is explicit: press "+ Defect" first, then tap the exact location.
    // This prevents accidental defect creation while panning/inspecting the drawing.
    if (isDefectPinPlacementMode || relocatingDefectId) {
      commitDefectMapPlacement(x, y);
      return;
    }

    // In Defect-only mode, a normal tap is inspection/navigation only.
    if (viewMode === 'defect') {
      return;
    }

    // Polygon Point-by-Point Mode (2 or more points)
    if (drawTool === 'polygon') {
      // Use the same snap as hover so the saved corner matches the visual preview.
      const snapped = getSavedRoomSnap({ x, y }, rect, 'mouse')?.point || snapRoomPointOrthogonal(
        { x, y }, polygonPoints.length ? [polygonPoints[polygonPoints.length - 1]] : [],
        { width: rect.width, height: rect.height }, {},
      );
      setPolygonPoints((prev) => [...prev, snapped]);
      setDrawHoverPos(snapped);
      return;
    }

    // If Point 1 of 2-point draw is active, click 2 completes the rectangle & updates room or shows PREVIEW
    if (drawStartPos && drawTool === '2point') {
      if (justSetStartPosRef.current) {
        justSetStartPosRef.current = false;
        return;
      }

      const x1 = drawStartPos.x;
      const y1 = drawStartPos.y;
      const objectSnapPoint = getSavedRoomSnap({ x, y }, rect, lastDrawingPointerTypeRef.current)?.point
        ?? getCadDrawPoint({ x, y }, null, rect, 'endpoint');
      const x2 = objectSnapPoint.x;
      const y2 = objectSnapPoint.y;

      const smallRect = getPreciseRoomHighlightRect({ x: x1, y: y1 }, { x: x2, y: y2 });
      if (!smallRect) {
        setCopyNotification('Hai điểm cần khác nhau theo cả chiều ngang và chiều dọc.');
        return;
      }
      const { x: finalX, y: finalY, width: finalW, height: finalH } = smallRect;

      if (redrawingRoomTarget) {
        commitRedrawnRoom({
          x: finalX,
          y: finalY,
          width: finalW,
          height: finalH,
          points: [],
          isPolyline: false,
        });
        setRedrawingRoomTarget(null);
        setDrawTool('none');
        setDrawStartPos(null);
        setDrawHoverPos(null);
      } else {
        // Preview highlight on map FIRST before opening modal
        setPendingDraftHighlight({
          rect: { x: finalX, y: finalY, width: finalW, height: finalH },
        });
        setDrawStartPos(null);
        setDrawHoverPos(null);
      }
      return;
    }

    if (drawTool === '2point') {
      const snap = getSavedRoomSnap({ x, y }, rect, lastDrawingPointerTypeRef.current)?.point
        ?? getCadDrawPoint({ x, y }, null, rect, 'endpoint');
      setDrawStartPos(snap);
      setDrawHoverPos(snap);
      return;
    }

    if (drawTool === 'freehand') {
      // Freehand drawing is handled by drag pointer events
      return;
    }

    if (drawTool === 'none') {
      // A normal tap on empty plan space is always inspection/navigation, including
      // Mặt bằng thi công. Only the explicit "Tạo căn mới" placement tool above
      // may open the creation form; accidental taps after pan/zoom must not.
      setClickChoicePos(null);
      setSelectedRoomForDragId(null);
      setSelectedRoomIds([]);
      setTouchMenu(null);
      setHoveredRoomId(null);
      return;
    }
  };

  // Quick action to cycle Frame Status
  const handleCycleFrame = (e: React.MouseEvent, room: RoomProgressItem) => {
    e.stopPropagation();
    const nextStatus = room.frameStatus === 'Chưa làm' ? 'Đang làm' : room.frameStatus === 'Đang làm' ? 'Đã hoàn thành' : 'Chưa làm';
    onSaveRoomProgress({
      ...room,
      frameStatus: nextStatus,
    });
  };

  // Quick action to cycle Board Status
  const handleCycleBoard = (e: React.MouseEvent, room: RoomProgressItem) => {
    e.stopPropagation();
    const nextStatus = room.boardStatus === 'Chưa làm' ? 'Đang làm' : room.boardStatus === 'Đang làm' ? 'Đã hoàn thành' : 'Chưa làm';
    onSaveRoomProgress({
      ...room,
      boardStatus: nextStatus,
    });
  };

  // Quick action to cycle Frame Inspection Status
  const handleCycleFrameInspection = (e: React.MouseEvent, room: RoomProgressItem) => {
    e.stopPropagation();
    const current = room.frameInspectionStatus || 'Chưa nghiệm thu';
    const nextStatus = current === 'Chưa nghiệm thu' ? 'Đạt nghiệm thu' : current === 'Đạt nghiệm thu' ? 'Chưa đạt (Cần sửa)' : 'Chưa nghiệm thu';
    
    // Auto sync overall inspection
    const boardInsp = room.boardInspectionStatus || 'Chưa nghiệm thu';
    let overall = room.inspectionStatus;
    if (nextStatus === 'Đạt nghiệm thu' && boardInsp === 'Đạt nghiệm thu') {
      overall = 'Đạt nghiệm thu';
    } else if (nextStatus === 'Chưa đạt (Cần sửa)' || boardInsp === 'Chưa đạt (Cần sửa)') {
      overall = 'Chưa đạt (Cần sửa)';
    }

    onSaveRoomProgress({
      ...room,
      frameInspectionStatus: nextStatus,
      inspectionStatus: overall,
    });
  };

  // Quick action to cycle Board Inspection Status
  const handleCycleBoardInspection = (e: React.MouseEvent, room: RoomProgressItem) => {
    e.stopPropagation();
    const current = room.boardInspectionStatus || 'Chưa nghiệm thu';
    const nextStatus = current === 'Chưa nghiệm thu' ? 'Đạt nghiệm thu' : current === 'Đạt nghiệm thu' ? 'Chưa đạt (Cần sửa)' : 'Chưa nghiệm thu';
    
    // Auto sync overall inspection
    const frameInsp = room.frameInspectionStatus || 'Chưa nghiệm thu';
    let overall = room.inspectionStatus;
    if (frameInsp === 'Đạt nghiệm thu' && nextStatus === 'Đạt nghiệm thu') {
      overall = 'Đạt nghiệm thu';
    } else if (frameInsp === 'Chưa đạt (Cần sửa)' || nextStatus === 'Chưa đạt (Cần sửa)') {
      overall = 'Chưa đạt (Cần sửa)';
    }

    onSaveRoomProgress({
      ...room,
      boardInspectionStatus: nextStatus,
      inspectionStatus: overall,
    });
  };

  // Quick action to cycle Overall Inspection Status
  const handleCycleInspection = (e: React.MouseEvent, room: RoomProgressItem) => {
    e.stopPropagation();
    const nextStatus = room.inspectionStatus === 'Chưa nghiệm thu' ? 'Đạt nghiệm thu' : room.inspectionStatus === 'Đạt nghiệm thu' ? 'Chưa đạt (Cần sửa)' : 'Chưa nghiệm thu';
    onSaveRoomProgress({
      ...room,
      inspectionStatus: nextStatus,
    });
  };

  const choosePdfPageNumberFromCount = (pageCount: number): number | null => {
    if (pageCount <= 1) return 1;
    const raw = window.prompt(`PDF có ${pageCount} trang. Nhập số trang muốn dùng làm mặt bằng (1-${pageCount}):`, '1');
    if (raw === null) return null;
    const pageNumber = Math.trunc(Number(raw));
    if (!Number.isFinite(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
      alert(`Số trang không hợp lệ. Vui lòng chọn từ 1 đến ${pageCount}.`);
      return null;
    }
    return pageNumber;
  };

  const updatePendingPdfRoom = (id: string, updates: Partial<PdfRoomCandidate>) => {
    setPendingSmartPdfImport((prev) => prev ? {
      ...prev,
      rooms: prev.rooms.map((room) => room.id === id ? { ...room, ...updates } : room),
    } : prev);
  };

  const commitPendingSmartPdfImport = (createDetectedRooms: boolean) => {
    const pending = pendingSmartPdfImport;
    if (!pending) return;

    const selectedRooms = createDetectedRooms ? pending.rooms.filter((room) => room.selected) : [];
    if (createDetectedRooms) {
      const unnamed = selectedRooms.filter((room) => !room.roomName.trim());
      if (unnamed.length > 0) {
        alert(`Còn ${unnamed.length} vùng đã chọn chưa có tên. Hãy nhập tên Căn / Phòng hoặc bỏ chọn vùng đó trước khi tạo.`);
        return;
      }
      const normalizedNames = selectedRooms.map((room) => room.roomName.trim().toLocaleLowerCase('vi'));
      const duplicatedNames = Array.from(new Set(normalizedNames.filter((name, index) => normalizedNames.indexOf(name) !== index)));
      if (duplicatedNames.length > 0) {
        alert(`Có tên Căn / Phòng bị trùng: ${duplicatedNames.join(', ')}. Hãy sửa tên trước khi tạo để tránh nhầm dữ liệu.`);
        return;
      }
    }

    onAddFloorPlan({
      id: pending.floorId,
      floorName: pending.floorName,
      structureGroupId: pending.structureGroupId,
      imageUrl: pending.imageUrl,
      uploadedAt: toLocalDateInputValue(new Date()),
    });

    const now = Date.now();
    const detectedRoomRecords: RoomProgressItem[] = selectedRooms.map((candidate) => ({
      id: createEntityId('ROOM'),
      floorId: pending.floorId,
      floorName: pending.floorName,
      roomName: candidate.roomName.trim(),
      x: candidate.x,
      y: candidate.y,
      width: candidate.width,
      height: candidate.height,
      points: candidate.points,
      isPolyline: false,
      frameStatus: 'Chưa làm',
      boardStatus: 'Chưa làm',
      frameInspectionStatus: 'Chưa nghiệm thu',
      boardInspectionStatus: 'Chưa nghiệm thu',
      inspectionStatus: 'Chưa nghiệm thu',
      color: candidate.color,
      createdAt: now,
      updatedAt: now,
    }));

    if (detectedRoomRecords.length > 0 && onCreateMultipleRoomProgress) {
      onCreateMultipleRoomProgress(detectedRoomRecords);
    } else {
      detectedRoomRecords.forEach(({ updatedAt: _updatedAt, ...room }) => onSaveRoomProgress(room));
    }

    setSelectedFloorId(pending.floorId);
    setPendingSmartPdfImport(null);
    setNewFloorName('');
    alert(createDetectedRooms
      ? `Đã tạo mặt bằng "${pending.floorName}" và ${selectedRooms.length} Căn / Phòng từ vùng highlight PDF.`
      : `Đã tạo mặt bằng "${pending.floorName}". Không tạo Căn / Phòng tự động.`);
  };

  // Upload a new floor-plan PDF or image. PDF can optionally detect highlighted room regions + text labels.
  const handlePlanFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !newFloorName.trim()) return;
    try {
      setIsUploadingPlan(true);
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isDxf = /\.dxf$/i.test(file.name);
      const savedFloorName = newFloorName.trim();
      if (isFloorNameTaken(savedFloorName)) {
        alert(`Tên tầng “${savedFloorName}” đã tồn tại. Vui lòng dùng tên khác trước khi tải bản vẽ.`);
        return;
      }
      const newFloorId = createEntityId(isDxf ? 'fp-dxf' : 'fp');

      if (isDxf) {
        await prepareDxfRoomImport(file, {
          floorId: newFloorId,
          floorName: savedFloorName,
          structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined,
          createFloor: true,
        });
        setShowAddFloorModal(false);
        return;
      }

      if (isPdf) {
        if (smartPdfDetectionEnabled && !isSmartPdfNamePatternValid) {
          alert('Quy tắc kỹ thuật tên Căn / Phòng không hợp lệ. Hãy sửa hoặc bấm “Khôi phục mặc định”.');
          return;
        }
        const pdf = await loadPdfDocument(file);
        try {
          const pageCount = Math.max(1, Number(pdf.numPages || 1));
          const pageNumber = choosePdfPageNumberFromCount(pageCount);
          if (pageNumber === null) return;
          const profile = getImageQualityProfile('floorPlan');
          const planUrl = await renderPdfDocumentPageToImage(pdf, {
            pageNumber,
            maxDimension: profile.maxDimension,
            quality: profile.quality,
            // When Smart PDF is enabled, the annotation geometry is used to create
            // app-native highlights. Hiding annotations in the background prevents
            // the original PDF highlight from being painted a second time.
            hideAnnotations: smartPdfDetectionEnabled && smartPdfHideOriginalAnnotations,
          });

          if (smartPdfDetectionEnabled) {
            setIsDetectingPdfRooms(true);
            try {
              const detectedRooms = await detectPdfRoomCandidatesFromDocument(pdf, {
                pageNumber,
                minAreaPercent: smartPdfMinAreaPercent,
                maxAreaPercent: smartPdfMaxAreaPercent,
                useColorFilter: smartPdfUseColorFilter,
                targetColor: smartPdfTargetColor,
                colorTolerance: smartPdfColorTolerance,
                includeRasterFallback: smartPdfRasterFallback,
                namePattern: smartPdfNamePattern,
                centerSearchMarginPercent: smartPdfCenterSearchMarginPercent,
                allowNumericOnlyNames: smartPdfAllowNumericOnlyNames,
                allowedAnnotationSubtypes: ['square', 'polygon', 'highlight'],
              });
              setPendingSmartPdfImport({
                floorId: newFloorId,
                floorName: savedFloorName,
                structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined,
                fileName: file.name,
                imageUrl: planUrl,
                pageNumber,
                pageCount,
                rooms: detectedRooms,
              });
              setShowAddFloorModal(false);
              return;
            } catch (detectErr) {
              console.warn('Smart PDF room detection failed; keeping normal PDF upload:', detectErr);
              // Detection is an optional accelerator. A valid PDF must still be usable
              // even when an unusual annotation/text layer cannot be analyzed.
              onAddFloorPlan({ id: newFloorId, floorName: savedFloorName, structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined, imageUrl: planUrl, uploadedAt: toLocalDateInputValue(new Date()) });
              setSelectedFloorId(newFloorId);
              setShowAddFloorModal(false);
              setNewFloorName('');
              alert(`Đã tải mặt bằng "${savedFloorName}" thành công.\n\nKhông thể tự nhận diện Căn / Phòng từ PDF này; bạn vẫn có thể tạo Căn / Phòng thủ công.`);
              return;
            } finally {
              setIsDetectingPdfRooms(false);
            }
          }

          onAddFloorPlan({ id: newFloorId, floorName: savedFloorName, structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined, imageUrl: planUrl, uploadedAt: toLocalDateInputValue(new Date()) });
          setSelectedFloorId(newFloorId);
          setShowAddFloorModal(false);
          setNewFloorName('');
          alert(`Đã tải mặt bằng "${savedFloorName}" thành công.`);
          return;
        } finally {
          try { await pdf.destroy?.(); } catch {}
        }
      }

      const planUrl = await renderFloorPlanFile(file);
      if (!planUrl) return;
      onAddFloorPlan({ id: newFloorId, floorName: savedFloorName, structureGroupId: normalizedStructureConfig.enabled ? newFloorStructureGroupId : undefined, imageUrl: planUrl, uploadedAt: toLocalDateInputValue(new Date()) });
      setSelectedFloorId(newFloorId);
      setShowAddFloorModal(false);
      setNewFloorName('');
      alert(`Đã tải mặt bằng "${savedFloorName}" thành công.`);
    } catch (err: any) {
      console.error('Floor plan upload error:', err);
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isDxf = /\.dxf$/i.test(file.name);
      alert(isDxf
        ? `❌ Không thể nhận diện DXF:\n${err instanceof Error ? err.message : String(err)}`
        : isPdf
          ? describePdfError(err)
          : (err?.message || 'Không thể đọc tệp mặt bằng.'));
    } finally {
      setIsDetectingPdfRooms(false);
      setIsUploadingPlan(false);
      e.target.value = '';
    }
  };

  // Select Defect Photo
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEditDefects) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingPhoto(true);
      const url = await readDefectPhotoAsDataUrl(file);
      if (!url) {
        alert('Không thể đọc ảnh');
        return;
      }
      setPhotoUrl(url);
      setEditingPhotoUrl(url);
    } catch (err) {
      console.error(err);
      alert('Không thể đọc ảnh');
    } finally {
      setIsUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleSaveEditedPhoto = async (editedFile: File) => {
    if (!canEditDefects) return;
    setIsImageEditorOpen(false);
    setEditingPhotoUrl(null);
    try {
      setIsUploadingPhoto(true);
      // ImageEditorModal already encodes the annotated image at the configured Defect
      // quality. Re-use that exact file here instead of running compressDefectPhoto a
      // second time, which previously added latency and cumulative JPEG blur.
      let photoResultUrl = await readFileAsDataUrl(editedFile);

      if (hasApiBackend()) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);

        const formData = new FormData();
        formData.append('file', editedFile);
        formData.append('fileName', `Defect_Photo_Edited_${Date.now()}.jpg`);

        const res = await apiFetch('/api/drive/upload-image', {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const data = await res.json();
        if (data.url) photoResultUrl = data.url;
      }

      setPhotoUrl(photoResultUrl);
    } catch (err) {
      console.error('Failed to handle photo:', err);
      alert('Không thể tải ảnh');
    } finally {
      setIsUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleAfterPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, forModal: boolean = false) => {
    if (!canEditDefects) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingPhoto(true);
      let photoResultUrl = await readDefectPhotoAsDataUrl(file);

      if (hasApiBackend()) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);

        const formData = new FormData();
        formData.append('file', file);
        formData.append('fileName', `Defect_After_Photo_${Date.now()}.jpg`);

        const res = await apiFetch('/api/drive/upload-image', {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const data = await res.json();
        if (data.url) photoResultUrl = data.url;
      }

      if (forModal && activeDefectDetail) {
        const updated = { ...activeDefectDetail, afterImageUrl: photoResultUrl };
        setActiveDefectDetail(updated);
        if (onUpdateDefect) {
          onUpdateDefect(updated);
        } else {
          onUpdateDefectStatus(updated.id, updated.status);
        }
      } else {
        setAfterPhotoUrl(photoResultUrl);
      }
    } catch (err) {
      console.error('Failed to handle after photo:', err);
      alert('Không thể tải ảnh sau sửa');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleModalBeforePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEditDefects) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file || !activeDefectDetail) return;

    try {
      setIsUploadingPhoto(true);
      let photoResultUrl = await readDefectPhotoAsDataUrl(file);

      if (hasApiBackend()) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);

        const formData = new FormData();
        formData.append('file', file);
        formData.append('fileName', `Defect_Before_Photo_${Date.now()}.jpg`);

        const res = await apiFetch('/api/drive/upload-image', {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const data = await res.json();
        if (data.url) photoResultUrl = data.url;
      }

      const updated = { ...activeDefectDetail, imageUrl: photoResultUrl };
      setActiveDefectDetail(updated);
      if (onUpdateDefect) {
        onUpdateDefect(updated);
      }
    } catch (err) {
      console.error('Failed to handle before photo:', err);
      alert('Không thể tải ảnh trước sửa');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleClearModalBeforePhoto = () => {
    if (!canEditDefects) return;
    if (!activeDefectDetail) return;
    const updated = { ...activeDefectDetail, imageUrl: undefined };
    setActiveDefectDetail(updated);
    if (onUpdateDefect) {
      onUpdateDefect(updated);
    }
  };

  const handleClearModalAfterPhoto = () => {
    if (!canEditDefects) return;
    if (!activeDefectDetail) return;
    const updated = { ...activeDefectDetail, afterImageUrl: undefined };
    setActiveDefectDetail(updated);
    if (onUpdateDefect) {
      onUpdateDefect(updated);
    } else {
      onUpdateDefectStatus(updated.id, updated.status);
    }
  };

  const handleCreateDefect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDefects) return;
    if (!pinPos || !activeFloor) return;

    const linkage = resolveDefectLinkageFromSelection(
      { x: pinPos.x, y: pinPos.y },
      assignedTo,
      floorRooms,
      teams
    );

    onAddDefect({
      id: draftDefectId,
      floorId: activeFloor.id,
      floorName: activeFloor.floorName,
      roomId: linkage.roomId,
      teamId: linkage.teamId,
      category,
      x: pinPos.x,
      y: pinPos.y,
      description: description.trim() || `Lỗi ${category} tại vị trí (${pinPos.x}%, ${pinPos.y}%)`,
      severity,
      assignedTo: linkage.assignedTo,
      createdBy: currentDefectCreatorLabel,
      dueDate: dueDate || undefined,
      imageUrl: photoUrl || undefined,
      afterImageUrl: afterPhotoUrl || undefined,
      status: 'Mới phát hiện',
    });

    const nextDraftId = `defect_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_id'), nextDraftId);
    setDraftDefectId(nextDraftId);

    setShowDefectModal(false);
    setPinPos(null);
    setDescription('');
    setPhotoUrl('');
    setAfterPhotoUrl('');
    setDueDate(getDefaultDefectDueDate());

    // Clear draft storage
    localStorage.removeItem(getDraftKey('construction_defect_draft_pinPos'));
    safeSetLocalStorageItem(getDraftKey('construction_defect_draft_showDefectModal'), 'false');
    localStorage.removeItem(getDraftKey('construction_defect_draft_category'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_description'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_severity'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_assignedTo'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_dueDate'));
    localStorage.removeItem(getDraftKey('construction_defect_draft_photoUrl'));

    alert('Đã định vị và lưu Defect thành công!');
  };

  const isRotated = rotation === 90 || rotation === 270;
  const availW = isRotated ? parentSize.h : parentSize.w;
  const availH = isRotated ? parentSize.w : parentSize.h;
  
  // High-reliability dimension calculations:
  // If parent size is not yet measured (0), use the default layout height (400px) and scale width using imgAspect to completely avoid distortion.
  let targetW = 400;
  let targetH = 400;
  
  if (imgAspect) {
    if (availW > 10 && availH > 10) {
      if (availW / availH > imgAspect) {
        targetH = availH;
        targetW = availH * imgAspect;
      } else {
        targetW = availW;
        targetH = availW / imgAspect;
      }
    } else {
      targetH = 400;
      targetW = 400 * imgAspect;
    }
  } else {
    targetW = availW || 400;
    targetH = availH || 400;
  }

  targetW *= zoomScale;
  targetH *= zoomScale;

  const containerW = isRotated ? targetH : targetW;
  const containerH = isRotated ? targetW : targetH;

  let transformStr = '';
  if (rotation === 90) {
     transformStr = `translate(${containerW}px, 0) rotate(90deg)`;
  } else if (rotation === 180) {
     transformStr = `translate(${containerW}px, ${containerH}px) rotate(180deg)`;
  } else if (rotation === 270) {
     transformStr = `translate(0, ${containerH}px) rotate(270deg)`;
  }

  // One compact control surface shared by normal, fullscreen and read-only map toolbars.
  // Collapsed by default: do not add three permanent sliders to the drawing toolbar.
  const renderMapDisplayControls = (dark = false) => (
      <div className={`flex flex-col gap-2 border-t p-2.5 min-w-[210px] max-w-[290px] ${dark ? 'border-slate-600' : 'border-slate-200'}`}>
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={() => setRoomColorMode(roomColorMode === 'palette' ? 'status' : 'palette')}
            className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold ${roomColorMode === 'palette' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-800 border border-slate-300'} ${dark && roomColorMode !== 'palette' ? 'ring-1 ring-slate-500' : ''}`}
            title="Chọn màu vùng highlight theo căn/phòng hoặc trạng thái">
            {roomColorMode === 'palette' ? '🎨 Mỗi phòng một màu' : '🎨 Màu theo trạng thái'}
          </button>
          <button type="button" onClick={() => setShowTextOverlay(!showTextOverlay)}
            className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold ${showTextOverlay ? 'bg-indigo-600 text-white' : dark ? 'bg-slate-700 text-slate-100 border border-slate-600' : 'bg-slate-200 text-slate-800 border border-slate-300'}`}>
            {showTextOverlay ? 'Tên phòng gọn' : 'Tên phòng đầy đủ'}
          </button>
        </div>
        <label className="flex items-center gap-2 text-[11px] font-semibold">
          <span className="w-24 shrink-0">Nét highlight</span>
          <input aria-label="Độ dày nét highlight" type="range" min={50} max={250} step={25}
            value={roomHighlightStrokePercent} onChange={(event) => updateRoomHighlightStrokePercent(Number(event.target.value))}
            className="min-w-0 flex-1 accent-indigo-500" />
          <span className="w-9 text-right tabular-nums">{roomHighlightStrokePercent}%</span>
        </label>
        <label className="flex items-center gap-2 text-[11px] font-semibold">
          <span className="w-24 shrink-0">Chữ căn/phòng</span>
          <input aria-label="Cỡ chữ Căn Phòng" type="range" min={75} max={175} step={25}
            value={roomLabelScalePercent} onChange={(event) => changeMapLabelPercent('construction_room_label_scale_percent', setRoomLabelScalePercent, Number(event.target.value))}
            className="min-w-0 flex-1 accent-indigo-500" />
          <span className="w-9 text-right tabular-nums">{roomLabelScalePercent}%</span>
        </label>
        <label className="flex items-center gap-2 text-[11px] font-semibold">
          <span className="w-24 shrink-0">Chữ Defect</span>
          <input aria-label="Cỡ chữ Defect" type="range" min={75} max={175} step={25}
            value={defectLabelScalePercent} onChange={(event) => changeMapLabelPercent('construction_defect_label_scale_percent', setDefectLabelScalePercent, Number(event.target.value))}
            className="min-w-0 flex-1 accent-indigo-500" />
          <span className="w-9 text-right tabular-nums">{defectLabelScalePercent}%</span>
        </label>
        <div className="flex flex-col gap-1 border-t border-current/15 pt-2">
          <label className="flex items-center justify-between gap-2 text-[11px] font-semibold">
            <span>Bắt điểm phòng (OSNAP)</span>
            <input type="checkbox" aria-label="Bật bắt điểm vùng Highlight" checked={objectSnapEnabled}
              onChange={(e) => updateSnapPref('room_object_snap_enabled', e.target.checked, setObjectSnapEnabled)} className="accent-indigo-500" />
          </label>
          {objectSnapEnabled && (
            <label className="flex items-center justify-between gap-2 text-[11px] font-semibold">
              <span>Bắt điểm giữa cạnh</span>
              <input type="checkbox" aria-label="Bắt điểm giữa cạnh" checked={objectSnapMidpoints}
                onChange={(e) => updateSnapPref('room_object_snap_midpoints', e.target.checked, setObjectSnapMidpoints)} className="accent-indigo-500" />
            </label>
          )}
        </div>
        <button type="button" onClick={() => {
          updateRoomHighlightStrokePercent(100);
          changeMapLabelPercent('construction_room_label_scale_percent', setRoomLabelScalePercent, 100);
          changeMapLabelPercent('construction_defect_label_scale_percent', setDefectLabelScalePercent, 100);
        }} className={`self-end rounded-lg px-2 py-1 text-[10px] font-bold ${dark ? 'bg-slate-700' : 'bg-slate-100'}`}>Mặc định 100%</button>
      </div>
  );
  // Popovers are nested in a compact, wrapping toolbar. Clamp their anchored
  // offset to the *visible viewport*, not to the trigger's row position.
  // Keep position: absolute so opening a menu never resizes/reflows the map.
  const alignMapToolbarPopover = (trigger: HTMLDetailsElement) => {
    const panel = trigger.querySelector<HTMLElement>('[data-hnl-map-display-popover="true"], [data-hnl-map-calibration-popover="true"]');
    if (!panel) return;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const panelWidth = panel.getBoundingClientRect().width;
    const margin = 12;
    const minLeft = margin - rect.left;
    const maxLeft = viewportWidth - margin - panelWidth - rect.left;
    const desiredLeft = rect.width - panelWidth; // Prefer right-aligned, but never clip the left edge.
    trigger.style.setProperty('--hnl-map-popover-left', `${Math.round(Math.min(maxLeft, Math.max(minLeft, desiredLeft)))}px`);
    trigger.dataset.hnlMapPopoverReady = 'true';
  };
  // Native toggle is deferred. Open and measure in the same click, before paint.
  const toggleMapToolbarPopover = (event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const trigger = event.currentTarget.closest<HTMLDetailsElement>('details');
    if (!trigger) return;
    delete trigger.dataset.hnlMapPopoverReady;
    if (trigger.open) { trigger.open = false; return; }
    trigger.parentElement?.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(other => {
      if (other !== trigger) { delete other.dataset.hnlMapPopoverReady; other.open = false; }
    });
    trigger.open = true;
    alignMapToolbarPopover(trigger);
  };
  const renderMapDisplaySettings = (dark = false) => (
    <details data-hnl-map-display-inline="anchored-popover" onToggle={event => {
      if (event.currentTarget.open) {
        document.querySelector<HTMLDetailsElement>('[data-hnl-map-calibration-inline="anchored-popover"]')?.removeAttribute('open');
        alignMapToolbarPopover(event.currentTarget);
      } else delete event.currentTarget.dataset.hnlMapPopoverReady;
    }} className={`group/map-menu relative w-auto min-w-0 shrink-0 rounded-xl border transition-all open:bg-indigo-600 open:text-white open:font-black open:shadow-sm open:ring-2 open:ring-indigo-300 open:border-indigo-600 ${dark ? 'border-slate-600 bg-slate-800 text-slate-100' : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-100 shadow-2xs'}`}>
      <summary onClick={toggleMapToolbarPopover} className="text-xs font-bold group-open/map-menu:font-black px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shrink-0 cursor-pointer whitespace-nowrap list-none" aria-label="Mở tùy chỉnh hiển thị mặt bằng">
        <span aria-hidden="true" className="text-sm leading-none shrink-0">⚙️</span><span>Hiển thị</span><ChevronDown className="hnl-disclosure-chevron h-3.5 w-3.5 group-open/map-menu:rotate-180" aria-hidden="true" />
      </summary>
      <div data-hnl-map-display-popover="true" className={`hnl-mobile-map-display-panel absolute left-0 right-auto top-full z-[95] mt-1 w-[min(18rem,calc(100vw-2rem))] max-h-[min(70dvh,36rem)] overflow-y-auto overscroll-contain rounded-xl border shadow-xl ${dark ? 'border-slate-600 bg-slate-800 text-slate-100' : 'border-slate-200 bg-white text-slate-700'}`}>
        {renderMapDisplayControls(dark)}
      </div>
    </details>
  );

  return (
    <div data-hnl-workspace-module="floorplan" className="p-4 space-y-4 pb-24 w-full max-w-6xl mx-auto">
      <DesktopWorkspaceMetrics eyebrow="THI CÔNG · MẶT BẰNG"
        title="Điều hành mặt bằng theo tầng" description="Thao tác bản vẽ và Defect vẫn dùng bộ điều khiển hiện tại, không thay đổi tọa độ hoặc ID."
        metrics={[
          { label: 'Tầng trong dự án', value: floorPlans.length, detail: 'Giữ nguyên dữ liệu gốc' },
          { label: 'Tầng đang hiển thị', value: visibleFloorPlans.length, detail: 'Theo bộ lọc Khu/Khối' },
          { label: 'Tầng đang chọn', value: activeFloor?.floorName || '—', detail: 'Đang xem mặt bằng' },
        ]} />
      {/* Title Header */}
      <div data-hnl-pc-region="commands" className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 whitespace-nowrap">
          <Building2 className="w-5 h-5 shrink-0 text-indigo-600" />
          {t('floorplan_title')}
        </h2>

        <div className="grid gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1">
            <div className="text-xs font-medium text-slate-500 min-w-0">
              Đang xem:{' '}
              <span className="font-extrabold text-indigo-600">
                {activeFloor
                  ? normalizedStructureConfig.enabled
                    ? `${getFloorStructureGroupName(activeFloor, normalizedStructureConfig)} → ${activeFloor.floorName}`
                    : `${activeFloor.floorName}`
                  : 'Chưa có tầng'}
              </span>
            </div>

            {normalizedStructureConfig.enabled && (
              <div className="flex min-w-0 items-center gap-1.5 text-xs text-slate-600">
                <span className="font-bold whitespace-nowrap">{normalizedStructureConfig.label}:</span>
                {normalizedStructureConfig.groups.length > 1 ? (
                  <select
                    data-hnl-floor-structure-select="true"
                    value={selectedStructureGroupId}
                    onChange={(event) => setSelectedStructureGroupId(event.target.value)}
                    className="min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 sm:w-auto sm:max-w-[220px]"
                    title={`Lọc tầng theo ${normalizedStructureConfig.label}`}
                    aria-label={`Lọc tầng theo ${normalizedStructureConfig.label}`}
                  >
                    <option value="all">Tất cả {normalizedStructureConfig.label}</option>
                    {normalizedStructureConfig.groups.map((group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </select>
                ) : (
                  <span className="min-w-0 truncate font-extrabold text-slate-800">
                    {normalizedStructureConfig.groups[0]?.name || getFloorStructureGroupName(activeFloor, normalizedStructureConfig)}
                  </span>
                )}
              </div>
            )}

            <div className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
              {visibleFloorPlans.length}/{floorPlans.length} tầng
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:grid-flow-col sm:auto-cols-max sm:grid-cols-none sm:items-center">
            {canManageStructure && (
              <button
                type="button"
                onClick={() => setShowManageFloorsModal(true)}
                data-hnl-pc-v35-trigger="manage-structure"
                className="flex h-10 min-w-0 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-bold text-indigo-700 shadow-xs transition-all hover:bg-indigo-100 active:scale-[0.99] sm:h-9 sm:w-auto sm:px-3 sm:text-xs"
                title="Quản lý Khu/Khối, đổi tên, sắp xếp và quản lý tầng"
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Khu/Tầng</span>
                <span className="hidden sm:inline">Quản lý Khu/Khối &amp; Tầng</span>
              </button>
            )}
            <div className={canManageStructure ? 'min-w-0' : 'col-span-2 justify-self-end'}>
              <DataManagementMenu
                fillMobile
                triggerLabel="Quản lý dữ liệu"
                onQuickEdit={quickEditEnabled ? (() => { setQuickEditMode('rooms'); setShowQuickEdit(true); }) : undefined}
                onExportEdit={() => downloadHighlightTemplate('all')}
                onImportFile={canManageStructure ? handleImportExcelHighlights : undefined}
                onDownloadTemplate={() => downloadHighlightTemplate('template')}
                exportLabel="Xuất Căn / Hạng mục để chỉnh sửa"
                importLabel="Nhập Excel đã chỉnh sửa"
                templateLabel="Tải mẫu Căn / Hạng mục"
              />
            </div>
          </div>

          <input
            type="file"
            ref={updatePlanInputRef}
            accept=".pdf,image/*"
            className="hidden"
            onChange={handleUpdatePlanFileChange}
          />
        </div>
      </div>

      {/* Operational floor target dates belong with the floor plan, not system Configuration. */}
      {activeFloor && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <button aria-expanded={showFloorProgressPanel}
            type="button"
            onClick={() => setShowFloorProgressPanel((value) => !value)}
            className="w-full p-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                <Clock className="w-4 h-4 text-indigo-600" /> Kế hoạch tiến độ tầng
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                {activeFloor.floorName} · Khung: {activeFloor.targetFrameDate ? formatDateDDMMYYYY(activeFloor.targetFrameDate) : 'chưa đặt'} · Tấm: {activeFloor.targetBoardDate ? formatDateDDMMYYYY(activeFloor.targetBoardDate) : 'chưa đặt'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className={`hidden sm:inline-flex px-2 py-1 rounded-lg border text-[9px] font-bold ${getFloorTargetState(activeFloor.targetFrameDate).className}`}>
                Khung · {getFloorTargetState(activeFloor.targetFrameDate).label}
              </span>
              <span className={`hidden sm:inline-flex px-2 py-1 rounded-lg border text-[9px] font-bold ${getFloorTargetState(activeFloor.targetBoardDate).className}`}>
                Tấm · {getFloorTargetState(activeFloor.targetBoardDate).label}
              </span>
              <ChevronDown data-open={showFloorProgressPanel} className="hnl-disclosure-chevron w-4 h-4 text-slate-500" aria-hidden="true" />
            </div>
          </button>

          {showFloorProgressPanel && (
            <div className="border-t border-slate-100 p-3 space-y-3 bg-slate-50/60">
              <div className="md:hidden rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="font-extrabold text-xs text-slate-800">{activeFloor.floorName}</div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'targetFrameDate' as const, label: 'Xong Khung', value: activeFloor.targetFrameDate },
                    { key: 'targetBoardDate' as const, label: 'Xong Tấm', value: activeFloor.targetBoardDate },
                  ].map((field) => {
                    const state = getFloorTargetState(field.value);
                    return (
                      <label key={field.key} className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-600">{field.label}</span>
                        <input
                          type="date"
                          value={field.value || ''}
                          disabled={!canManageStructure}
                          onChange={(event) => onUpdateFloorPlan?.(activeFloor.id, { [field.key]: event.target.value })}
                          className="w-full border border-slate-200 bg-white rounded-lg px-2 py-1.5 text-[11px] font-bold disabled:bg-slate-100 disabled:text-slate-500"
                        />
                        <span className={`inline-flex px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${state.className}`}>{state.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-[10px] border-separate border-spacing-y-1" data-hnl-floor-progress-table="true">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr><TableRowNumberHeader tone="floor" /><th className="text-left px-2">Tầng</th><th className="text-left px-2">Xong Khung</th><th className="text-left px-2">Xong Tấm</th></tr>
                  </thead>
                  <tbody>
                    {visibleFloorPlans.map((floor, index) => {
                      const frameState = getFloorTargetState(floor.targetFrameDate);
                      const boardState = getFloorTargetState(floor.targetBoardDate);
                      return (
                        <tr key={floor.id} className={floor.id === activeFloor.id ? 'bg-indigo-50' : 'bg-white'}>
                          <TableRowNumberCell index={index} selected={floor.id === activeFloor.id} />
                          <td className="px-2 py-2 rounded-l-xl font-extrabold text-slate-800">{floor.floorName}</td>
                          <td className="px-2 py-2">
                            <div className="flex items-center gap-2">
                              <input type="date" value={floor.targetFrameDate || ''} disabled={!canManageStructure} onChange={(event) => onUpdateFloorPlan?.(floor.id, { targetFrameDate: event.target.value })} className="border border-slate-200 rounded-lg px-2 py-1 text-[10px] disabled:bg-slate-100" />
                              <span className={`px-1.5 py-0.5 rounded-md border font-bold ${frameState.className}`}>{frameState.label}</span>
                            </div>
                          </td>
                          <td className="px-2 py-2 rounded-r-xl">
                            <div className="flex items-center gap-2">
                              <input type="date" value={floor.targetBoardDate || ''} disabled={!canManageStructure} onChange={(event) => onUpdateFloorPlan?.(floor.id, { targetBoardDate: event.target.value })} className="border border-slate-200 rounded-lg px-2 py-1 text-[10px] disabled:bg-slate-100" />
                              <span className={`px-1.5 py-0.5 rounded-md border font-bold ${boardState.className}`}>{boardState.label}</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {!canManageStructure && (
                <p className="text-[10px] text-slate-500">Ngày mục tiêu là kế hoạch dùng chung của dự án. Kỹ sư/Viewer được xem cảnh báo; chỉ ADMIN được đổi ngày.</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Orphaned Hidden Rooms Warning & Action */}
      {orphanedRooms.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 text-rose-900 p-3.5 rounded-2xl space-y-2.5 shadow-sm">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5 animate-pulse" />
            <div className="text-xs space-y-0.5">
              <span className="font-extrabold block text-rose-800">Phát hiện {orphanedRooms.length} mặt bằng phòng ẩn!</span>
              <p className="text-rose-700 leading-relaxed font-medium">
                Các phòng này bị mất liên kết (không thuộc về bất kỳ tầng hiện tại nào) do thay đổi tầng hoặc dữ liệu cũ.
              </p>
            </div>
          </div>
          {canManageStructure && (
            <button
              type="button"
              onClick={handleDeleteAllOrphanedRooms}
              className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl text-[11px] shadow-sm transition-all active:scale-95 flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> XÓA SẠCH {orphanedRooms.length} PHÒNG ẨN NGAY
            </button>
          )}
        </div>
      )}

      {/* PDF Loading Banner */}
      {isConvertingPdf && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-2xl flex items-center gap-3 animate-pulse shadow-sm">
          <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
          <div className="text-xs">
            <span className="font-bold block">
              {floorPlanProcessingKind === 'pdf' ? '🔄 Đang render PDF thành ảnh mặt bằng...' : '🖼️ Đang tối ưu ảnh mặt bằng...'}
            </span>
            <span className="text-[11px] text-amber-700">
              {floorPlanProcessingKind === 'pdf'
                ? 'Đang chuyển trang PDF đã chọn thành ảnh mặt bằng; không tự tạo Căn / Phòng hoặc dữ liệu mẫu.'
                : 'Đang nén và chuẩn bị ảnh JPG/PNG/WebP để lưu mặt bằng; không có bước chuyển PDF.'}
            </span>
          </div>
        </div>
      )}

      {/* Floor Plan Selector Chips & Quick Customization Toolbar */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="01" aria-label="Khu / Khối & tầng">
        <span className="hnl-pc-v3-section-index">01</span>
        <div className="hnl-pc-v3-section-copy"><strong>Khu / Khối & tầng</strong><small>Chọn bản vẽ, điều khiển vùng căn và vị trí Defect.</small></div>
      </div>

      <div className="bg-slate-100/90 p-2.5 rounded-2xl border border-slate-200/80 space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-extrabold text-slate-600 px-1 border-b border-slate-200/50 pb-1.5">
          <span className="flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-indigo-600" /> DANH SÁCH TẦNG DỰ ÁN:
          </span>
          <div className="flex items-center gap-2">
            {!isSelectingMultipleFloors ? (
              <button
                type="button"
                onClick={() => setIsSelectingMultipleFloors(true)}
                className="text-indigo-600 hover:text-indigo-800 transition font-bold"
              >
                Chọn nhiều để xóa
              </button>
            ) : (
              <div className="flex items-center gap-2.5 flex-wrap">
                <label className="flex items-center gap-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={visibleFloorPlans.length > 0 && visibleFloorPlans.every(fp => selectedFloorIdsForBulk.includes(fp.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedFloorIdsForBulk(visibleFloorPlans.map(fp => fp.id));
                      } else {
                        setSelectedFloorIdsForBulk([]);
                      }
                    }}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>Chọn tất cả</span>
                </label>

                {selectedFloorIdsForBulk.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (floorPlans.length - selectedFloorIdsForBulk.length < 1) {
                        alert('Không thể xóa toàn bộ mặt bằng! Dự án cần duy trì ít nhất 1 mặt bằng tầng.');
                        return;
                      }
                      if (await confirmAsync(`Bạn có chắc muốn xóa ${selectedFloorIdsForBulk.length} tầng đã chọn? Tất cả phòng và defect thuộc các tầng này sẽ bị xóa.`)) {
                        if (onDeleteMultipleFloorPlans) {
                          onDeleteMultipleFloorPlans(selectedFloorIdsForBulk);
                        } else if (onDeleteFloorPlan) {
                          selectedFloorIdsForBulk.forEach(id => onDeleteFloorPlan(id));
                        }
                        setSelectedFloorIdsForBulk([]);
                        setIsSelectingMultipleFloors(false);
                      }
                    }}
                    className="text-rose-600 hover:text-rose-800 transition font-extrabold"
                  >
                    Xóa đã chọn ({selectedFloorIdsForBulk.length})
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    setIsSelectingMultipleFloors(false);
                    setSelectedFloorIdsForBulk([]);
                  }}
                  className="text-slate-400 hover:text-slate-600 transition font-bold"
                >
                  Hủy
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 text-xs no-scrollbar">
          {visibleFloorPlans.map((fp) => {
            const isSelected = selectedFloorId === fp.id || (!selectedFloorId && fp.id === activeFloor?.id);
            const defectCount = defects.filter((d) => d.floorId === fp.id && d.status !== 'Đã nghiệm thu').length;
            const roomCount = roomProgressList.filter((r) => r.floorId === fp.id && isOperationalFloorRecord(r)).length;
            const isEditingInline = inlineEditingFloorId === fp.id;
            const fpGroupId = normalizedStructureConfig.enabled ? resolveFloorStructureGroupId(fp, normalizedStructureConfig) : '__all__';
            const siblingFloors = normalizedStructureConfig.enabled ? getSavedFloorsForGroup(fpGroupId) : floorPlansInSavedOrder;
            const siblingIndex = siblingFloors.findIndex((floor) => floor.id === fp.id);

            return (
              <div
                key={fp.id}
                data-hnl-floor-view-switch={fp.id}
                onClick={async () => {
                  if (isSelectingMultipleFloors) {
                    setSelectedFloorIdsForBulk(prev => {
                      if (prev.includes(fp.id)) {
                        return prev.filter(id => id !== fp.id);
                      } else {
                        return [...prev, fp.id];
                      }
                    });
                  } else {
                    setSelectedFloorId(fp.id);
                  }
                }}
                className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 shrink-0 cursor-pointer group select-none ${
                  isSelected
                    ? 'bg-indigo-600 text-white shadow-md ring-2 ring-indigo-300'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {isSelectingMultipleFloors ? (
                  <input
                    type="checkbox"
                    checked={selectedFloorIdsForBulk.includes(fp.id)}
                    onChange={(e) => {
                      e.stopPropagation();
                      setSelectedFloorIdsForBulk(prev => {
                        if (e.target.checked) {
                          return [...prev, fp.id];
                        } else {
                          return prev.filter(id => id !== fp.id);
                        }
                      });
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer mr-0.5 shrink-0"
                  />
                ) : (
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                )}

                {/* Direct Inline Edit or Name Display */}
                {isEditingInline ? (
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      value={inlineEditingName}
                      onChange={(e) => setInlineEditingName(e.target.value)}
                      onBlur={() => {
                        commitInlineFloorRename(fp.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitInlineFloorRename(fp.id);
                        } else if (e.key === 'Escape') {
                          setInlineEditingFloorId(null);
                        }
                      }}
                      className="bg-white text-slate-900 border border-indigo-400 rounded px-1.5 py-0.5 text-xs font-extrabold w-28 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        commitInlineFloorRename(fp.id);
                      }}
                      className="bg-emerald-500 hover:bg-emerald-600 text-white p-0.5 rounded"
                      title="Lưu tên mới"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <span
                    onDoubleClick={(e) => {
                            if (isRoomCreationDrawing) return;
                      if (!canManageStructure) return;
                      e.stopPropagation();
                      setInlineEditingFloorId(fp.id);
                      setInlineEditingName(fp.floorName);
                    }}
                    className="font-extrabold tracking-wide"
                    title="Nhấp đôi để sửa tên tầng trực tiếp"
                  >
                    {normalizedStructureConfig.enabled
                      ? `${getFloorStructureGroupName(fp, normalizedStructureConfig)} → ${fp.floorName}`
                      : fp.floorName}
                  </span>
                )}

                <span
                  data-hnl-active-floor-room-count={fp.id}
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isSelected ? 'bg-indigo-700 text-indigo-100 font-extrabold' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {roomCount} căn
                </span>

                {defectCount > 0 && (
                  <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" title={`${defectCount} Defect`} />
                )}

                {/* Direct Action Quick Buttons on Tab */}
                {canManageStructure && !isEditingInline && (
                  <div className="hidden sm:flex items-center gap-0.5 ml-1 opacity-80 group-hover:opacity-100 transition-opacity">
                    {/* Pencil Edit Icon */}
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        setInlineEditingFloorId(fp.id);
                        setInlineEditingName(fp.floorName);
                      }}
                      className={`p-1 rounded hover:bg-black/10 transition-colors ${isSelected ? 'text-indigo-100' : 'text-indigo-700 hover:text-indigo-800'}`}
                      title="Sửa tên tầng trực tiếp"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>

                    {/* Copy / Duplicate Icon */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicateFloor(fp.id, fp.floorName);
                      }}
                      className={`p-1 rounded hover:bg-black/10 transition-colors ${isSelected ? 'text-indigo-100' : 'text-slate-400 hover:text-indigo-600'}`}
                      title="Nhân bản tầng này ngay lập tức"
                    >
                      <Copy className="w-3 h-3" />
                    </button>

                    {/* Delete Floor Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteFloor(fp.id, fp.floorName);
                      }}
                      className={`p-1 rounded hover:bg-rose-500/20 transition-colors ${isSelected ? 'text-rose-200 hover:text-white' : 'text-rose-600 hover:text-rose-700'}`}
                      title="Xóa tầng này"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>

                    {/* Move Left Button */}
                    {siblingIndex > 0 && floorSortBy === 'none' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          moveFloorWithinGroup(fp.id, 'up');
                        }}
                        className={`p-0.5 rounded hover:bg-black/10 transition-colors ${isSelected ? 'text-indigo-100' : 'text-slate-400 hover:text-slate-700'}`}
                        title="Di chuyển tầng sang trái"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Move Right Button */}
                    {siblingIndex >= 0 && siblingIndex < siblingFloors.length - 1 && floorSortBy === 'none' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          moveFloorWithinGroup(fp.id, 'down');
                        }}
                        className={`p-0.5 rounded hover:bg-black/10 transition-colors ${isSelected ? 'text-indigo-100' : 'text-slate-400 hover:text-slate-700'}`}
                        title="Di chuyển tầng sang phải"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>


      </div>

      {/* Keep the same mobile/classic order; modern PC places the mode group
          on the right of section 02 without duplicating button handlers. */}
      <div data-hnl-pc-v35-section-row="floor-drawing" className="flex flex-col gap-4">
      {/* View mode: the same three names are used everywhere in the app.
          Press the active button again to return to Mặt bằng tổng hợp. */}
      <div data-hnl-pc-v35-view-modes="floorplan" className="bg-slate-200/90 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5 text-xs font-bold shadow-inner">
        <button
          type="button"
          onClick={() => {
            setViewMode((currentMode) => currentMode === 'highlight' ? 'all' : 'highlight');
            setIsDefectPinPlacementMode(false);
            setDrawTool('none');
            setDrawStartPos(null);
            setDrawHoverPos(null);
            setPolygonPoints([]);
            setPendingDraftHighlight(null);
            setSelectedRoomForDragId(null);
          }}
          className={`py-2.5 px-2 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
            viewMode === 'highlight'
              ? 'bg-indigo-600 text-white shadow-md font-black ring-2 ring-indigo-300 scale-[1.01]'
              : 'bg-white/80 text-slate-700 hover:bg-white hover:text-indigo-600'
          }`}
          title={viewMode === 'highlight' ? 'Nhấn lại để về Mặt bằng tổng hợp' : 'Chỉ hiển thị vùng Căn / Phòng thi công'}
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span className="truncate">Mặt bằng thi công ({floorRooms.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode((currentMode) => currentMode === 'defect' ? 'all' : 'defect');
            setIsDefectPinPlacementMode(false);
            setDrawTool('none');
            setDrawStartPos(null);
            setDrawHoverPos(null);
            setPolygonPoints([]);
            setPendingDraftHighlight(null);
            setSelectedRoomForDragId(null);
          }}
          className={`py-2.5 px-2 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
            viewMode === 'defect'
              ? 'bg-rose-600 text-white shadow-md font-black ring-2 ring-rose-300 scale-[1.01]'
              : 'bg-white/80 text-slate-700 hover:bg-white hover:text-rose-600'
          }`}
          title={viewMode === 'defect' ? 'Nhấn lại để về Mặt bằng tổng hợp' : 'Chỉ hiển thị vị trí Defect'}
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span className="truncate">Mặt bằng Defect ({floorDefects.length})</span>
        </button>
      </div>

      {/* Interactive Blueprint Canvas Viewer Card */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="02" aria-label="Không gian bản vẽ">
        <span className="hnl-pc-v3-section-index">02</span>
        <div className="hnl-pc-v3-section-copy"><strong>Không gian bản vẽ</strong><small>Công cụ vẽ, di chuyển và xử lý vùng Highlight / Defect.</small></div>
      </div>
      </div>{/* End floor drawing section header + view controls */}

      {activeFloor && (
        <div data-hnl-pc-v3-inner="floor-drawing" className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm space-y-2.5">
          {/* Header Row: Title & Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700 w-full pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 text-slate-900 font-extrabold text-sm">
                {viewMode === 'all'
                  ? '✨ Mặt bằng tổng hợp'
                  : viewMode === 'highlight'
                  ? '🏗️ Mặt bằng thi công'
                  : '📌 Mặt bằng Defect'}{' '}
                · <span className="text-indigo-700">
                  {normalizedStructureConfig.enabled
                    ? `${getFloorStructureGroupName(activeFloor, normalizedStructureConfig)} → ${activeFloor.floorName}`
                    : `${activeFloor.floorName}`}
                </span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center">
              {canManageStructure && <button
                type="button"
                onClick={async () => {
                  openFloorPlanApplyScope(activeFloor.id);
                }}
                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95"
                title="Cập nhật tệp ảnh hoặc PDF bản vẽ mới cho tầng đang xem"
              >
                <Upload className="w-3.5 h-3.5 text-slate-600" />
                <span>Cập nhật bản vẽ</span>
              </button>}

              {canManageStructure && cadSourceRoomCount > 0 && (
                <button
                  type="button"
                  onClick={openCadAlignment}
                  className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95"
                  title="Căn toàn bộ highlight nguồn DXF với ảnh/PDF mặt bằng hiện tại mà không đổi roomId"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Căn chỉnh CAD</span>
                </button>
              )}

              {canManageStructure && (viewMode === 'highlight' || viewMode === 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setIsDefectPinPlacementMode(false);
                    setDrawTool('none');
                    setSelectedRoomForEdit(null);
                    setNewRoomClickPos(null);
                    setNewRoomRect(null);
                    setNewRoomPoints(undefined);
                    setIsRoomPinPlacementMode((active) => !active);
                  }}
                  className={`text-xs font-bold px-3 py-2 sm:py-1.5 rounded-xl flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all min-w-0 ${
                    isRoomPinPlacementMode
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white ring-2 ring-indigo-200'
                      : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isRoomPinPlacementMode ? 'Hủy đặt căn' : 'Tạo căn mới'}</span>
                </button>
              )}

              {canEditDefects && (viewMode === 'defect' || viewMode === 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setIsRoomPinPlacementMode(false);
                    setRelocatingDefectId(null);
                    setDrawTool('none');
                    setPinPos(null);
                    setSelectedRoomIds([]);
                    setSelectedRoomForDragId(null);
                    setTouchMenu(null);
                    setIsDefectPinPlacementMode((active) => !active);
                  }}
                  className={`text-xs font-bold px-3 py-2 sm:py-1.5 rounded-xl flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all min-w-0 ${
                    isDefectPinPlacementMode
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 ring-2 ring-amber-200'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                  title="Bấm nút rồi chạm đúng vị trí cần đặt Defect trên mặt bằng"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{isDefectPinPlacementMode ? 'Chạm vị trí Defect…' : 'Thêm Defect'}</span>
                </button>
              )}
            </div>
          </div>

          {relocatingDefectId && (() => {
            const movingDefect = defects.find((item) => item.id === relocatingDefectId);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
                <span>📍 Đang di chuyển {movingDefect ? getDefectShortCode(movingDefect.id) : 'Defect'} · chạm đúng vị trí mới trên mặt bằng/Highlight Căn.</span>
                <button
                  type="button"
                  onClick={() => setRelocatingDefectId(null)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-black text-amber-800 hover:bg-amber-100"
                >
                  Hủy di chuyển
                </button>
              </div>
            );
          })()}

          {/* Dedicated Drawing & View Controls Toolbar */}
          {(viewMode === 'highlight' || viewMode === 'all' || viewMode === 'defect') && (
            <details data-hnl-map-tools-collapsible="true" open={isShapeDrawing ? true : undefined} className="group/map-tools bg-slate-50/90 rounded-xl border border-slate-200/80">
              <summary onClick={(event) => { if (isShapeDrawing) event.preventDefault(); }} className="cursor-pointer select-none px-3 py-2 text-[11px] font-bold text-slate-700 flex items-center justify-between">
                <span>{canManageStructure && (viewMode === 'highlight' || viewMode === 'all') ? (isShapeDrawing ? 'Đo vẽ khối lượng' : 'Công cụ vẽ vùng Căn / Phòng') : 'Công cụ hiển thị mặt bằng'}</span>
                <ChevronDown className="hnl-disclosure-chevron h-4 w-4 text-slate-500 group-open/map-tools:rotate-180" aria-hidden="true" />
              </summary>
              <div className="p-2 border-t border-slate-200/80 flex flex-wrap items-center justify-start gap-2">
              {/* Group 1: 3 Drawing Tools */}
              {canManageStructure && (viewMode === 'highlight' || viewMode === 'all') && (
              <div className="flex flex-wrap items-center gap-1.5">

                {/* Tool 1: Freehand Drawing */}
                <button
                  type="button"
                  onClick={async () => {
                    setMetricCalibrationLaunch(null); // Changing drawing tools must not replay a stale calibration launch.
                    if (isShapeDrawing) { selectCach2ToolbarTool('freehand'); return; }
                    setIsRoomPinPlacementMode(false); setIsDefectPinPlacementMode(false);
                    setDrawTool(drawTool === 'freehand' ? 'none' : 'freehand');
                    setDrawStartPos(null);
                    setDrawHoverPos(null);
                    setPolygonPoints([]);
                  }}
                  aria-pressed={isShapeDrawing ? cach2DrawTool === 'freehand' : drawTool === 'freehand'}
                  className={`text-xs font-bold px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shrink-0 cursor-pointer whitespace-nowrap ${
                    (isShapeDrawing ? cach2DrawTool === 'freehand' : drawTool === 'freehand')
                      ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200/90 shadow-2xs'
                  }`}
                  title="Nhấn giữ & kéo chuột/ngón tay để vẽ tự do trên mặt bằng"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>Vẽ tự do</span>
                </button>

                {/* Tool 2: Line / Polygon Point-by-Point (2 or more points) */}
                <button
                  type="button"
                  onClick={async () => {
                    setMetricCalibrationLaunch(null); // Changing drawing tools must not replay a stale calibration launch.
                    if (isShapeDrawing) { selectCach2ToolbarTool('polygon'); return; }
                    setIsRoomPinPlacementMode(false); setIsDefectPinPlacementMode(false);
                    setDrawTool(drawTool === 'polygon' ? 'none' : 'polygon');
                    setDrawStartPos(null);
                    setDrawHoverPos(null);
                    setPolygonPoints([]);
                  }}
                  aria-pressed={isShapeDrawing ? cach2DrawTool === 'polygon' : drawTool === 'polygon'}
                  className={`text-xs font-bold px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shrink-0 cursor-pointer whitespace-nowrap ${
                    (isShapeDrawing ? cach2DrawTool === 'polygon' : drawTool === 'polygon')
                      ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200/90 shadow-2xs'
                  }`}
                  title="Chấm 2 hoặc nhiều điểm để vẽ đường thẳng / đa giác, rồi bấm [Xác nhận]"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Vẽ đa giác</span>
                </button>

                {/* Tool 3: 2-Point Rectangle */}
                <button
                  type="button"
                  onClick={async () => {
                    setMetricCalibrationLaunch(null); // Changing drawing tools must not replay a stale calibration launch.
                    if (isShapeDrawing) { selectCach2ToolbarTool('2point'); return; }
                    setIsRoomPinPlacementMode(false); setIsDefectPinPlacementMode(false);
                    setDrawTool(drawTool === '2point' ? 'none' : '2point');
                    setDrawStartPos(null);
                    setDrawHoverPos(null);
                    setPolygonPoints([]);
                  }}
                  aria-pressed={isShapeDrawing ? cach2DrawTool === '2point' : drawTool === '2point'}
                  className={`text-xs font-bold px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shrink-0 cursor-pointer whitespace-nowrap ${
                    (isShapeDrawing ? cach2DrawTool === '2point' : drawTool === '2point')
                      ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200/90 shadow-2xs'
                  }`}
                  title="Bấm 2 điểm đối góc để tạo khung hình chữ nhật"
                >
                  <span className="text-sm leading-none shrink-0">📦</span>
                  <span>Vẽ chữ nhật</span>
                </button>
              </div>
              )}
              <div data-hnl-map-measure-display-row="true"
                className="flex flex-wrap items-center gap-1.5">
              {canManageStructure && (viewMode === 'highlight' || viewMode === 'all') && (
                <details data-hnl-map-calibration-inline="anchored-popover"
                  onToggle={event => {
                    if (event.currentTarget.open) {
                      document.querySelector<HTMLDetailsElement>('[data-hnl-map-display-inline="anchored-popover"]')?.removeAttribute('open');
                      alignMapToolbarPopover(event.currentTarget);
                    } else delete event.currentTarget.dataset.hnlMapPopoverReady;
                  }}
                  className="group/map-menu relative w-auto min-w-0 shrink-0 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-100 shadow-2xs transition-all open:bg-indigo-600 open:text-white open:font-black open:border-indigo-600 open:shadow-sm open:ring-2 open:ring-indigo-300">
                  <summary data-hnl-cach2-calibrate-toolbar="true" role="button" title="Chọn 2 điểm chuẩn để đo tỷ lệ" aria-label="Mở đo tỷ lệ mặt bằng"
                    aria-disabled={!activeFloor || isCountDrawing || isShapeDrawing || isRoomCreationDrawing || drawTool !== 'none' || isDefectPinPlacementMode}
                    onClick={event => {
                      if (!activeFloor || isCountDrawing || isShapeDrawing || isRoomCreationDrawing || drawTool !== 'none' || isDefectPinPlacementMode) { event.preventDefault(); return; }
                      toggleMapToolbarPopover(event);
                    }}
                    className="text-xs font-bold group-open/map-menu:font-black px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shrink-0 cursor-pointer whitespace-nowrap list-none aria-disabled:opacity-40">
                    <span className="text-sm leading-none shrink-0">📏</span><span>Đo tỷ lệ</span><ChevronDown className="hnl-disclosure-chevron h-3.5 w-3.5 group-open/map-menu:rotate-180" aria-hidden="true" />
                  </summary>
                  <div data-hnl-map-calibration-popover="true" className="absolute left-0 right-auto top-full z-[95] mt-1 w-[min(18rem,calc(100vw-2rem))] max-h-[min(70dvh,36rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-3 text-slate-700 shadow-xl space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-black">
                      <span>📏 Đo tỷ lệ · {activeFloor?.floorName || 'Chưa chọn tầng'}</span>
                      <button type="button" data-hnl-map-calibration-popover-close="true" aria-label="Đóng tùy chọn Đo tỷ lệ"
                        onClick={event => { event.stopPropagation(); event.currentTarget.closest('details')?.removeAttribute('open'); }}
                        className="rounded-lg bg-slate-100 px-2 py-1 font-bold text-slate-700 hover:bg-slate-200">✕</button>
                    </div>
                    <p className="text-[11px] text-slate-600">Dùng chiều dài thực tế giữa 2 điểm trên ảnh mặt bằng để hiệu chuẩn. Xem trước KL liên kết trước khi xác nhận.</p>
                    <button type="button" data-hnl-map-calibration-start="true"
                      disabled={!activeFloor || !onUpdateFloorPlan || isCountDrawing || isShapeDrawing || isRoomCreationDrawing || drawTool !== 'none' || isDefectPinPlacementMode}
                      onClick={event => {
                        event.currentTarget.closest('details')?.removeAttribute('open');
                        if (activeFloor) setMetricCalibrationLaunch({floorId:activeFloor.id,token:Date.now()});
                      }}
                      className="min-h-11 w-full rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-2 font-bold text-xs text-white disabled:opacity-40">
                      Chọn 2 điểm và nhập chiều dài (m)
                    </button>
                  </div>
                </details>
              )}
              {renderMapDisplaySettings(false)}
              </div>
              </div>
            </details>
          )}

          {/* Active Drawing Tool Info Banner */}
          {redrawingRoomTarget ? (
            <div className="bg-amber-500 text-slate-950 p-2.5 rounded-2xl text-xs font-black flex flex-col gap-2 border-2 border-amber-400 shadow-md animate-in slide-in-from-top-1">
              <div className="flex items-center justify-between gap-3 w-full">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-slate-950 shrink-0 animate-spin" />
                  <span>
                    <strong>Đang vẽ lại vùng cho căn "{redrawingRoomTarget.roomName}":</strong>{' '}
                    {drawTool === 'freehand' && 'Nhấn giữ và rê chuột/ngón tay trên mặt bằng để vẽ tự do. Nhả tay để lưu!'}
                    {drawTool === 'polygon' && `Chấm từng góc đa giác mới (Đã chấm ${polygonPoints.length} góc). Hãy bấm nút Chốt bên dưới để lưu!`}
                    {drawTool === '2point' && 'Click 2 điểm góc đối diện (hoặc kéo thả) trên mặt bằng để vẽ khung hình chữ nhật!'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setRedrawingRoomTarget(null);
                    setDrawTool('none');
                    setDrawStartPos(null);
                    setDrawHoverPos(null);
                    setPolygonPoints([]);
                  }}
                  className="bg-slate-950 text-white text-[10px] font-bold px-2.5 py-1 rounded-xl hover:bg-slate-900 shrink-0 cursor-pointer"
                >
                  ✕ Hủy Vẽ Lại
                </button>
              </div>

              {drawTool === 'polygon' && polygonPoints.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 w-full bg-amber-600/30 p-1.5 rounded-xl border border-amber-600/40">
                  {polygonPoints.length === 2 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCompletePolygon(true)}
                        className="bg-indigo-950 text-indigo-200 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer"
                      >
                        📏 Đường
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCompletePolygon(false)}
                        className="bg-emerald-950 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-emerald-900 transition-colors shadow-xs cursor-pointer"
                      >
                        ▭ Chữ nhật
                      </button>
                    </>
                  )}
                  {polygonPoints.length >= 3 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCompletePolygon(true)}
                        className="bg-indigo-950 text-indigo-200 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer"
                      >
                        〰️ Gấp khúc
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCompletePolygon(false)}
                        className="bg-emerald-950 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-emerald-900 transition-colors shadow-xs cursor-pointer"
                      >
                        🔷 Đa giác
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setPolygonPoints((prev) => prev.slice(0, -1))}
                    className="bg-slate-900/80 text-white text-[10px] font-bold px-2 py-1 rounded-lg hover:bg-slate-900 cursor-pointer"
                  >
                    ↺ Điểm cuối
                  </button>
                  <button
                    type="button"
                    onClick={() => setPolygonPoints([])}
                    className="bg-slate-950 text-white text-[10px] font-bold px-2 py-1 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    ✕ Xóa hết
                  </button>
                </div>
              )}
            </div>
          ) : drawTool === 'drag' ? (
            <div className="bg-amber-50 text-slate-950 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between border border-amber-300 shadow-xs animate-in slide-in-from-top-1">
              <div className="flex items-center gap-2">
                <Move className="w-4 h-4 text-amber-600 shrink-0 animate-bounce" />
                <span>
                  <strong>Chế Độ Kéo & Chỉnh Vùng Highlight:</strong> Nhấn giữ nút di chuyển ở giữa hoặc kéo các điểm góc ↖️↗️↙️↘️ để co giãn kích thước trực tiếp trên hình!
                </span>
              </div>
              {selectedRoomForDragId && (
                <button
                  type="button"
                  onClick={() => setSelectedRoomForDragId(null)}
                  className="bg-slate-900 text-amber-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-slate-800 transition-colors shrink-0"
                >
                  ✕ Bỏ chọn
                </button>
              )}
            </div>
          ) : drawTool === 'freehand' ? (
            <div className="bg-amber-50 text-slate-900 px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-between border border-amber-200 shadow-2xs animate-in slide-in-from-top-1">
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  <strong>Kéo Vẽ tự do:</strong> Nhấn giữ & rê chuột/tay khoanh vùng bất kỳ. Nhả tay ra để chốt!
                </span>
              </div>
              {!showTextOverlay && (
                <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-200 shrink-0">
                  ✨ Chế độ Highlight Tinh Gọn
                </span>
              )}
            </div>
          ) : drawTool === 'polygon' ? (
            <div className="bg-amber-500 text-slate-950 p-2 sm:px-3 sm:py-2 rounded-xl text-xs font-bold flex flex-col items-start sm:flex-row sm:items-center justify-between gap-2 border border-amber-400 shadow-sm animate-in slide-in-from-top-1">
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-slate-950 shrink-0" />
                <span className="leading-tight">
                  <strong>Đa giác:</strong> {polygonPoints.length} điểm · Click để thêm
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                {polygonPoints.length === 2 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCompletePolygon(true)}
                      className="bg-indigo-950 text-indigo-200 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer"
                    >
                      📏 Đường
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCompletePolygon(false)}
                      className="bg-emerald-950 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-emerald-900 transition-colors shadow-xs cursor-pointer"
                    >
                      ▭ Chữ nhật
                    </button>
                  </>
                )}
                {polygonPoints.length >= 3 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCompletePolygon(true)}
                      className="bg-indigo-950 text-indigo-200 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer"
                    >
                      〰️ Gấp khúc
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCompletePolygon(false)}
                      className="bg-emerald-950 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-emerald-900 transition-colors shadow-xs cursor-pointer"
                    >
                      🔷 Đa giác
                    </button>
                  </>
                )}
                {polygonPoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPolygonPoints((prev) => prev.slice(0, -1))}
                    className="bg-slate-900/80 text-white text-[10px] font-bold px-2 py-1 rounded-lg hover:bg-slate-900"
                  >
                    ↺ Điểm cuối
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPolygonPoints([])}
                  className="bg-slate-950 text-white text-[10px] font-bold px-2 py-1 rounded-lg hover:bg-slate-800"
                >
                  ✕ Xóa hết
                </button>
              </div>
            </div>
          ) : drawStartPos ? (
            <div className="bg-amber-500 text-slate-950 px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between border border-amber-400 shadow-sm animate-in slide-in-from-top-1">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 bg-slate-950 rounded-full animate-ping shrink-0" />
                <span>
                  <strong>Đã chọn Điểm 1</strong>. Nhấp <strong>Điểm 2 (Góc đối diện)</strong> để chốt!
                </span>
              </div>
              <button
                onClick={async () => {
                  setDrawStartPos(null);
                  setDrawHoverPos(null);
                }}
                className="bg-slate-950 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg hover:bg-slate-800 transition-colors ml-2 shrink-0"
              >
                ✕ Hủy
              </button>
            </div>
          ) : drawTool === '2point' ? (
            <div className="bg-indigo-50 text-indigo-900 px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-2 border border-indigo-100">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>
                <strong>Chế độ Vẽ 2 Điểm:</strong> Click <strong>Góc 1</strong> ➔ Click <strong>Góc 2</strong> để tạo khung chữ nhật!
              </span>
            </div>
          ) : null}

          {/* Pending Draft Highlight Confirmation Banner */}
          {canManageStructure && pendingDraftHighlight && (
            <div className="bg-amber-500 text-slate-950 p-3 rounded-2xl shadow-lg border-2 border-amber-300 flex flex-col sm:flex-row items-center justify-between gap-2.5 animate-in zoom-in-95">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-slate-950 shrink-0 animate-spin" />
                <div>
                  <span className="font-black text-xs block">Đã khoanh xong vùng Highlight!</span>
                  <span className="text-[11px] text-slate-950 font-bold">
                    Vùng màu vàng nhấp nháy trên bản vẽ. Bạn kiểm tra lại vị trí nhé!
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    setNewRoomRect(pendingDraftHighlight.rect);
                    setNewRoomPoints(pendingDraftHighlight.points);
                    setSelectedRoomForEdit({
                      id: '',
                      floorId: activeFloor.id,
                      roomName: getNextAvailableQuickRoomName(),
                      frameStatus: 'Chưa làm',
                      boardStatus: 'Chưa làm',
                      inspectionStatus: 'Chưa nghiệm thu',
                      x: pendingDraftHighlight.rect?.x ?? 20,
                      y: pendingDraftHighlight.rect?.y ?? 20,
                      width: pendingDraftHighlight.rect?.width ?? 20,
                      height: pendingDraftHighlight.rect?.height ?? 15,
                      points: pendingDraftHighlight.points,
                      isPolyline: pendingDraftHighlight.isPolyline,
                      updatedAt: Date.now(),
                    });
                    setIsRoomModalOpen(true);
                  }}
                  className="bg-slate-950 hover:bg-slate-900 text-amber-300 text-xs font-black px-3 py-1.5 rounded-xl shadow transition-all active:scale-95 flex items-center justify-center gap-1 cursor-pointer flex-1 min-w-[160px] sm:flex-none"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Bắt đầu cấu hình
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const roomCount = floorRooms.length + 1;
                    onSaveRoomProgress({
                      floorId: activeFloor.id,
                      roomName: getNextAvailableQuickRoomName(),
                      frameStatus: 'Chưa làm',
                      boardStatus: 'Chưa làm',
                      inspectionStatus: 'Chưa nghiệm thu',
                      x: pendingDraftHighlight.rect?.x ?? 20,
                      y: pendingDraftHighlight.rect?.y ?? 20,
                      width: pendingDraftHighlight.rect?.width ?? 20,
                      height: pendingDraftHighlight.rect?.height ?? 15,
                      points: pendingDraftHighlight.points,
                      isPolyline: pendingDraftHighlight.isPolyline,
                    });
                    setPendingDraftHighlight(null);
                  }}
                  className="bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold px-2.5 py-1.5 rounded-xl shadow transition-all active:scale-95 cursor-pointer flex-1 min-w-[105px] sm:flex-none"
                >
                  ⚡ Lưu Nhanh
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDraftHighlight(null)}
                  className="bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold px-2.5 py-1.5 rounded-xl"
                >
                  ✕ Vẽ Lại
                </button>
              </div>
            </div>
          )}

          {/* Confine all map pin/label z-layers to this canvas so they cannot paint
              above the global mobile navigation (z-40). Fullscreen retains z-100.
              Do NOT lift navigation globally: unrelated dialogs still use z-50. */}
          {/* Blueprint Image Outer Container with Controls */}
          <div ref={fullscreenDisplayViewportRef} data-hnl-pc-plan-viewport="true" className={`${isFullscreen ? 'fixed inset-0 z-[100] bg-slate-950 rounded-none h-[100dvh] w-[100dvw] flex flex-col' : 'relative w-full h-[52dvh] min-h-[320px] max-h-[520px] sm:h-[400px] bg-slate-900 rounded-2xl'} overflow-hidden isolate border border-slate-300 select-none group shadow-inner`}>
            {/* Fullscreen Pinned Drawing Toolbar & Active Banners */}
            {isFullscreen && (
              <div
                data-hnl-ios-fullscreen-toolbar="true"
                className="hnl-ios-safe-fullscreen-toolbar shrink-0 z-[70] pointer-events-auto flex flex-col gap-1.5 p-2 bg-slate-950/95 border-b border-slate-800 shadow-lg"
                style={{
                  paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
                  paddingLeft: 'max(0.5rem, env(safe-area-inset-left))',
                  paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
                }}
              >
                {/* Fullscreen Top Control Bar */}
                <div ref={fullscreenToolbarToolsRef} data-hnl-ios-fullscreen-scrolltools="true" className="flex min-w-0 items-center justify-between gap-2 bg-slate-900/95 backdrop-blur-md px-3 py-1.5 rounded-2xl border border-slate-700 shadow-2xl text-white overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain">
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => switchFullscreenFloor(fullscreenFloorIndex - 1)}
                        disabled={fullscreenFloorIndex <= 0}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                        title="Tầng trước · Alt + ←"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <select
                        value={activeFloor?.id || ''}
                        onChange={(event) => {
                          const nextIndex = fullscreenFloorPlans.findIndex((plan) => plan.id === event.target.value);
                          if (nextIndex >= 0) switchFullscreenFloor(nextIndex);
                        }}
                        className="h-9 max-w-[150px] rounded-lg border border-slate-700 bg-slate-800 px-2 text-[11px] font-bold text-white"
                        title="Chọn nhanh tầng trong chế độ toàn màn hình"
                      >
                        {fullscreenFloorPlans.map((plan) => (
                          <option key={plan.id} value={plan.id}>{plan.floorName}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => switchFullscreenFloor(fullscreenFloorIndex + 1)}
                        disabled={fullscreenFloorIndex < 0 || fullscreenFloorIndex >= fullscreenFloorPlans.length - 1}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                        title="Tầng sau · Alt + →"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    {canManageStructure && (viewMode === 'highlight' || viewMode === 'all') && (
                      <div className="flex items-center gap-1.5 shrink-0 py-0.5">
                        {/* Tool 1: Freehand Drawing */}
                        <button
                          type="button"
                          onClick={async () => {
                            setMetricCalibrationLaunch(null); // Changing drawing tools must not replay a stale calibration launch.
                    if (isShapeDrawing) { selectCach2ToolbarTool('freehand'); return; }
                            setDrawTool(drawTool === 'freehand' ? 'none' : 'freehand');
                            setDrawStartPos(null);
                            setDrawHoverPos(null);
                            setPolygonPoints([]);
                          }}
                          data-hnl-fullscreen-highlight-tool="freehand"
                          aria-pressed={isShapeDrawing ? cach2DrawTool === 'freehand' : drawTool === 'freehand'}
                          className={`min-h-9 text-[11px] font-extrabold px-2.5 py-1 rounded-xl flex items-center gap-1 transition-all shrink-0 ${
                            (isShapeDrawing ? cach2DrawTool === 'freehand' : drawTool === 'freehand')
                              ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300'
                              : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
                          }`}
                          title="Nhấn giữ & kéo chuột/ngón tay để vẽ tự do"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Vẽ tự do</span>
                        </button>

                        {/* Tool 2: Polygon / Line (2+ Points) */}
                        <button
                          type="button"
                          onClick={async () => {
                            setMetricCalibrationLaunch(null); // Changing drawing tools must not replay a stale calibration launch.
                    if (isShapeDrawing) { selectCach2ToolbarTool('polygon'); return; }
                            setDrawTool(drawTool === 'polygon' ? 'none' : 'polygon');
                            setDrawStartPos(null);
                            setDrawHoverPos(null);
                            setPolygonPoints([]);
                          }}
                          data-hnl-fullscreen-highlight-tool="polygon"
                          aria-pressed={isShapeDrawing ? cach2DrawTool === 'polygon' : drawTool === 'polygon'}
                          className={`min-h-9 text-[11px] font-extrabold px-2.5 py-1 rounded-xl flex items-center gap-1 transition-all shrink-0 cursor-pointer ${
                            (isShapeDrawing ? cach2DrawTool === 'polygon' : drawTool === 'polygon')
                              ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300'
                              : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
                          }`}
                          title="Chấm ít nhất 2 điểm để vẽ đường hoặc đa giác, sau đó xác nhận"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Vẽ đa giác</span>
                        </button>

                        {/* Tool 3: 2-Point Rectangle */}
                        <button
                          type="button"
                          onClick={async () => {
                            setMetricCalibrationLaunch(null); // Changing drawing tools must not replay a stale calibration launch.
                    if (isShapeDrawing) { selectCach2ToolbarTool('2point'); return; }
                            setDrawTool(drawTool === '2point' ? 'none' : '2point');
                            setDrawStartPos(null);
                            setDrawHoverPos(null);
                            setPolygonPoints([]);
                          }}
                          data-hnl-fullscreen-highlight-tool="2point"
                          aria-pressed={isShapeDrawing ? cach2DrawTool === '2point' : drawTool === '2point'}
                          className={`min-h-9 text-[11px] font-extrabold px-2.5 py-1 rounded-xl flex items-center gap-1 transition-all shrink-0 cursor-pointer ${
                            (isShapeDrawing ? cach2DrawTool === '2point' : drawTool === '2point')
                              ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300'
                              : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
                          }`}
                          title="Bấm 2 điểm tạo khung chữ nhật"
                        >
                          <span className="text-sm leading-none shrink-0">📦</span>
                          <span>Vẽ chữ nhật</span>
                        </button>
                        <button type="button" data-hnl-metric-calibrate-fullscreen="true"
                          disabled={!activeFloor || isCountDrawing || isShapeDrawing || isRoomCreationDrawing || drawTool !== 'none' || isDefectPinPlacementMode}
                          aria-pressed={isMetricCalibrating}
                          onClick={() => activeFloor && setMetricCalibrationLaunch({floorId:activeFloor.id,token:Date.now()})}
                          title="Chọn 2 điểm chuẩn để đo tỷ lệ"
                          className={`min-h-9 rounded-xl border px-2.5 text-[11px] font-bold transition-all shrink-0 disabled:opacity-40 ${
                            isMetricCalibrating
                              ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300 border-indigo-600'
                              : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border-slate-700'
                          }`}>
                          📏 Đo tỷ lệ
                        </button>

                        <button type="button" ref={fullscreenDisplayTriggerRef} aria-expanded={showFullscreenDisplaySettings}
                          aria-controls="hnl-fullscreen-display-popover"
                          aria-label="Mở tùy chỉnh hiển thị mặt bằng"
                          onClick={toggleFullscreenDisplaySettings}
                          className={`min-h-9 rounded-xl border border-slate-600 px-3 text-[11px] font-bold shrink-0 ${showFullscreenDisplaySettings ? 'bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300 border-indigo-600' : 'bg-slate-800 text-slate-100'}`}>
                          <span className="inline-flex items-center gap-1">⚙️ Hiển thị <ChevronDown data-open={showFullscreenDisplaySettings} className="hnl-disclosure-chevron h-3.5 w-3.5" aria-hidden="true" /></span>
                        </button>

                        {/* Room creation and Cách 2 edit are mutually exclusive. */}
                        <button
                          type="button"
                          disabled={isShapeDrawing}
                          title={isShapeDrawing ? 'Tắt Đo vẽ khối lượng trước khi tạo Căn / Phòng' : 'Tạo Căn / Phòng'}
                          onClick={() => {
                            setIsDefectPinPlacementMode(false);
                            setDrawTool('none');
                            setSelectedRoomForEdit(null);
                            setNewRoomClickPos(null);
                            setNewRoomRect(null);
                            setNewRoomPoints(undefined);
                            setIsRoomPinPlacementMode((active) => !active);
                          }}
                          className={`min-h-9 text-[11px] font-bold px-2.5 py-1 rounded-xl flex items-center gap-1 shadow-xs shrink-0 disabled:opacity-40 ${
                            isRoomPinPlacementMode
                              ? 'bg-indigo-600 hover:bg-indigo-700 text-white ring-2 ring-indigo-300'
                              : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isRoomPinPlacementMode ? 'Hủy đặt căn' : 'Tạo căn mới'}</span>
                        </button>
                      </div>
                    )}

                    {canEditDefects && (viewMode === 'defect' || viewMode === 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsRoomPinPlacementMode(false);
                          setRelocatingDefectId(null);
                          setDrawTool('none');
                          setPinPos(null);
                          setSelectedRoomIds([]);
                          setSelectedRoomForDragId(null);
                          setTouchMenu(null);
                          setIsDefectPinPlacementMode((active) => !active);
                        }}
                        className={`min-h-9 text-[11px] font-black px-2.5 py-1 rounded-xl flex items-center gap-1 shadow-xs shrink-0 ${
                          isDefectPinPlacementMode
                            ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                            : 'bg-rose-600 hover:bg-rose-500 text-white'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{isDefectPinPlacementMode ? 'Chạm vị trí Defect…' : 'Thêm Defect'}</span>
                      </button>
                    )}
                  </div>

                  <div data-hnl-ios-fullscreen-exit="true" className="flex items-center gap-2 shrink-0">
                    <UndoRedoControls
                      onUndo={onUndo}
                      onRedo={onRedo}
                      canUndo={canUndo}
                      canRedo={canRedo}
                      variant="dark"
                      showLabel={false}
                      className="[&>button]:min-h-9 [&>button]:min-w-9"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setRotation(0);
                        setIsFullscreen(false);
                      }}
                      className="min-h-9 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold text-xs px-2.5 py-1 rounded-xl flex items-center gap-1 shadow-md shrink-0 ml-1"
                      title="Thu nhỏ màn hình"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Thu Nhỏ</span>
                    </button>
                  </div>
                </div>

                {/* Floating settings never increase the mobile fullscreen toolbar height. */}
                {showFullscreenDisplaySettings && (
                  <div id="hnl-fullscreen-display-popover" ref={fullscreenDisplayPopoverRef}
                    data-hnl-fullscreen-display-popover="true"
                    style={fullscreenDisplayPosition || undefined}
                    className="absolute z-[90] overflow-y-auto overscroll-contain rounded-xl border border-slate-600 bg-slate-800 text-slate-100 shadow-2xl"
                  >
                    <div className="flex items-center justify-between px-2.5 pt-2 text-xs font-bold">
                      <span>⚙️ Hiển thị</span>
                      <button type="button" onClick={() => setShowFullscreenDisplaySettings(false)} aria-label="Đóng tùy chỉnh hiển thị" className="px-2 py-1 rounded-lg bg-slate-700">✕</button>
                    </div>
                    {renderMapDisplayControls(true)}
                  </div>
                )}

                {/* Floating Active Drawing Action Banner in Fullscreen */}
                {canManageStructure && drawTool === 'polygon' && !redrawingRoomTarget && (
                  <div className="bg-amber-500 text-slate-950 px-2 py-1.5 rounded-xl text-[11px] font-bold flex flex-row flex-wrap items-center justify-between gap-1.5 border border-amber-300 shadow-lg animate-in slide-in-from-top-2 w-full">
                    <div className="flex items-center gap-1.5 w-full sm:w-auto">
                      <Sparkles className="w-4 h-4 text-slate-950 shrink-0" />
                      <span>
                        <strong>Đa giác:</strong> {polygonPoints.length} điểm · Click để thêm
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:ml-auto">
                      {polygonPoints.length === 2 && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCompletePolygon(true)}
                            className="bg-indigo-950 hover:bg-indigo-900 text-indigo-200 text-xs font-black px-3 py-1.5 rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-1 cursor-pointer"
                          >
                            📏 Đường
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCompletePolygon(false)}
                            className="bg-emerald-950 hover:bg-emerald-900 text-emerald-300 text-xs font-black px-3 py-1.5 rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-1 cursor-pointer"
                          >
                            ▭ Chữ nhật
                          </button>
                        </>
                      )}
                      {polygonPoints.length >= 3 && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCompletePolygon(true)}
                            className="bg-indigo-950 hover:bg-indigo-900 text-indigo-200 text-xs font-black px-3 py-1.5 rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-1 cursor-pointer"
                          >
                            〰️ Gấp khúc
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCompletePolygon(false)}
                            className="bg-emerald-950 hover:bg-emerald-900 text-emerald-300 text-xs font-black px-3 py-1.5 rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-1 cursor-pointer"
                          >
                            🔷 Đa giác
                          </button>
                        </>
                      )}
                      {polygonPoints.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setPolygonPoints((prev) => prev.slice(0, -1))}
                          className="bg-slate-900 text-white text-[11px] font-bold px-2 py-1 rounded-xl hover:bg-slate-800"
                        >
                          ↺ Điểm cuối
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setPolygonPoints([]);
                          setDrawTool('none');
                        }}
                        className="bg-slate-950 text-white text-[11px] font-bold px-2 py-1 rounded-xl hover:bg-slate-800"
                      >
                        ✕ Hủy
                      </button>
                    </div>
                  </div>
                )}

                {canManageStructure && pendingDraftHighlight && (
                  <div className="bg-amber-500 text-slate-950 p-2 rounded-2xl shadow-2xl border-2 border-amber-300 flex flex-wrap items-center justify-between gap-2 animate-in zoom-in-95">
                    <div className="flex items-center gap-1.5 w-full sm:w-auto">
                      <Sparkles className="w-4 h-4 text-slate-950 shrink-0 animate-spin" />
                      <span className="font-black text-xs">Đã khoanh xong! Kiểm tra vùng vàng nhấp nháy trên bản vẽ.</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:ml-auto justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          setNewRoomRect(pendingDraftHighlight.rect);
                          setNewRoomPoints(pendingDraftHighlight.points);
                          setSelectedRoomForEdit({
                            id: '',
                            floorId: activeFloor.id,
                            roomName: getNextAvailableQuickRoomName(),
                            frameStatus: 'Chưa làm',
                            boardStatus: 'Chưa làm',
                            inspectionStatus: 'Chưa nghiệm thu',
                            x: pendingDraftHighlight.rect?.x ?? 20,
                            y: pendingDraftHighlight.rect?.y ?? 20,
                            width: pendingDraftHighlight.rect?.width ?? 20,
                            height: pendingDraftHighlight.rect?.height ?? 15,
                            points: pendingDraftHighlight.points,
                            isPolyline: pendingDraftHighlight.isPolyline,
                            updatedAt: Date.now(),
                          });
                          setIsRoomModalOpen(true);
                        }}
                        className="bg-slate-950 hover:bg-slate-900 text-amber-300 text-xs font-black px-3 py-1.5 rounded-xl shadow transition-all active:scale-95 flex items-center justify-center gap-1 cursor-pointer flex-1 min-w-[160px] sm:flex-none"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        Bắt đầu cấu hình
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const roomCount = floorRooms.length + 1;
                          onSaveRoomProgress({
                            floorId: activeFloor.id,
                            floorName: activeFloor.floorName,
                            roomName: getNextAvailableQuickRoomName(),
                            frameStatus: 'Chưa làm',
                            boardStatus: 'Chưa làm',
                            inspectionStatus: 'Chưa nghiệm thu',
                            x: pendingDraftHighlight.rect?.x ?? 20,
                            y: pendingDraftHighlight.rect?.y ?? 20,
                            width: pendingDraftHighlight.rect?.width ?? 20,
                            height: pendingDraftHighlight.rect?.height ?? 15,
                            points: pendingDraftHighlight.points,
                            isPolyline: pendingDraftHighlight.isPolyline,
                          });
                          setPendingDraftHighlight(null);
                        }}
                        className="bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold px-2.5 py-1.5 rounded-xl shadow transition-all active:scale-95 cursor-pointer flex-1 min-w-[105px] sm:flex-none"
                      >
                        ⚡ Lưu Nhanh
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDraftHighlight(null)}
                        className="bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold px-2.5 py-1.5 rounded-xl"
                      >
                        ✕ Vẽ Lại
                      </button>
                    </div>
                  </div>
                )}

                {drawTool === 'freehand' && !redrawingRoomTarget && (
                  <div className="bg-amber-500 text-slate-950 p-2 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 border border-amber-300 shadow-xl">
                    <div className="flex items-center gap-1.5 w-full sm:w-auto">
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      <span><strong>Kéo vẽ tự do:</strong> Nhấn giữ & rê chuột/ngón tay khoanh vùng bất kỳ. Nhả tay để chốt!</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDrawTool('none')}
                      className="bg-slate-950 text-white text-[11px] font-bold px-2 py-1 rounded-xl"
                    >
                      ✕ Tắt vẽ
                    </button>
                  </div>
                )}

                {drawStartPos && !redrawingRoomTarget && (
                  <div className="bg-amber-500 text-slate-950 p-2 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 border border-amber-300 shadow-xl">
                    <div className="flex items-center gap-1.5 w-full sm:w-auto">
                      <div className="w-2.5 h-2.5 bg-slate-950 rounded-full animate-ping shrink-0" />
                      <span>🎯 <strong>Đã chọn Điểm 1.</strong> Click <strong>Điểm 2 (Góc đối diện)</strong> để chốt!</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setDrawStartPos(null);
                        setDrawHoverPos(null);
                      }}
                      className="bg-slate-950 text-white text-[11px] font-bold px-2 py-1 rounded-xl"
                    >
                      ✕ Hủy
                    </button>
                  </div>
                )}

                 {redrawingRoomTarget && (
                  <div className="bg-amber-500 text-slate-950 p-2 rounded-2xl text-xs font-bold flex flex-col gap-2 border border-amber-300 shadow-xl w-full">
                    <div className="flex items-center justify-between gap-2 w-full">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 shrink-0 animate-spin" />
                        <span>
                          <strong>Đang vẽ lại vùng cho căn "{redrawingRoomTarget.roomName}":</strong>{' '}
                          {drawTool === 'freehand' && 'Nhấn giữ & rê ngón tay/chuột để vẽ tự do. Nhả tay để lưu!'}
                          {drawTool === 'polygon' && `Chấm từng điểm góc đa giác mới (Đã chấm ${polygonPoints.length} góc). Rà gần cạnh ngang/dọc để bắt điểm; kéo xa tự nhả. Bấm nút Chốt để lưu!`}
                          {drawTool === '2point' && 'Bấm 2 điểm đối góc trên mặt bằng để vẽ khung hình chữ nhật!'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setRedrawingRoomTarget(null);
                          setDrawTool('none');
                          setDrawStartPos(null);
                          setDrawHoverPos(null);
                          setPolygonPoints([]);
                        }}
                        className="bg-slate-950 text-white text-[11px] font-bold px-2 py-1 rounded-xl cursor-pointer"
                      >
                        ✕ Hủy
                      </button>
                    </div>

                    {drawTool === 'polygon' && polygonPoints.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 w-full bg-amber-600/30 p-1.5 rounded-xl border border-amber-600/40">
                        {polygonPoints.length === 2 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCompletePolygon(true)}
                              className="bg-indigo-950 text-indigo-200 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer"
                            >
                              📏 Đường
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCompletePolygon(false)}
                              className="bg-emerald-950 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-emerald-900 transition-colors shadow-xs cursor-pointer"
                            >
                              ▭ Chữ nhật
                            </button>
                          </>
                        )}
                        {polygonPoints.length >= 3 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCompletePolygon(true)}
                              className="bg-indigo-950 text-indigo-200 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer"
                            >
                              〰️ Chốt Gấp Khúc ({polygonPoints.length} điểm)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCompletePolygon(false)}
                              className="bg-emerald-950 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-lg hover:bg-emerald-900 transition-colors shadow-xs cursor-pointer"
                            >
                              🔷 Đa giác
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setPolygonPoints((prev) => prev.slice(0, -1))}
                          className="bg-slate-900 text-white text-[11px] font-bold px-2 py-1 rounded-xl hover:bg-slate-800 cursor-pointer"
                        >
                          ↺ Xóa góc
                        </button>
                        <button
                          type="button"
                          onClick={() => setPolygonPoints([])}
                          className="bg-slate-950 text-white text-[11px] font-bold px-2 py-1 rounded-xl hover:bg-slate-850 cursor-pointer"
                        >
                          ✕ Xóa hết
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Quick Floating Room Operations Bar (Top Left) */}
            {canManageStructure && !isShapeDrawing && !isRoomCreationDrawing && !(isFullscreen && showFullscreenDisplaySettings) && (selectedRoomObject || copiedRoomsState.length > 0) && (
              <div className={`${isFullscreen ? 'relative mx-2 mb-1 max-w-[calc(100%-16px)] self-start' : 'absolute top-2 left-2 max-w-[calc(100%-16px)]'} z-40 pointer-events-auto flex items-center gap-1.5 bg-slate-900/95 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-slate-700 shadow-2xl text-white animate-in fade-in slide-in-from-top-2 overflow-x-auto no-scrollbar shrink`}>
                {selectedRoomObject ? (
                  <>
                    <div className="text-[11px] font-black text-amber-300 pr-1.5 border-r border-slate-700 max-w-[120px] sm:max-w-[160px] truncate flex items-center gap-1 shrink-0">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0"></span>
                      <span className="truncate">{selectedRoomObject.roomName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyRoom(selectedRoomObject)}
                      className="flex items-center gap-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-extrabold px-2 py-1 rounded-lg transition-colors border border-amber-500/40 shadow-xs shrink-0"
                      title="Sao chép căn này"
                    >
                      <Copy className="w-3.5 h-3.5 text-amber-400" />
                      <span>Sao chép</span>
                    </button>

                    {copiedRoomsState.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          let px = selectedRoomObject.x + (selectedRoomObject.width || 20) / 2;
                          let py = selectedRoomObject.y + (selectedRoomObject.height || 15) / 2;
                          if (selectedRoomObject.points && selectedRoomObject.points.length > 0) {
                            px = selectedRoomObject.points.reduce((s, p) => s + p.x, 0) / selectedRoomObject.points.length;
                            py = selectedRoomObject.points.reduce((s, p) => s + p.y, 0) / selectedRoomObject.points.length;
                          }
                          handlePasteRoom(px + 6, py + 6);
                        }}
                        className="flex items-center gap-1 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg transition-colors border border-indigo-400 shadow-xs shrink-0"
                        title="Dán căn đã copy"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Dán</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={focusCurrentSelection}
                      className="flex items-center gap-1 bg-indigo-900/70 hover:bg-indigo-800 text-indigo-100 text-[11px] font-extrabold px-2 py-1 rounded-lg transition-colors border border-indigo-600 shadow-xs shrink-0"
                      title="Đưa Căn / Phòng đang chọn vào giữa màn hình"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Focus</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleSelectedRoomLock}
                      className={`flex items-center gap-1 text-[11px] font-extrabold px-2 py-1 rounded-lg transition-colors border shadow-xs shrink-0 ${selectedRoomsAreLocked ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-600'}`}
                      title={selectedRoomsAreLocked ? 'Mở khóa vị trí Căn / Phòng đang chọn' : 'Khóa vị trí để tránh kéo/resize nhầm'}
                    >
                      {selectedRoomsAreLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      <span>{selectedRoomsAreLocked ? 'Mở khóa' : 'Khóa'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setSelectedRoomForEdit(selectedRoomObject);
                        setIsRoomModalOpen(true);
                      }}
                      className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-extrabold px-2 py-1 rounded-lg transition-colors border border-slate-600 shadow-xs shrink-0"
                      title="Sửa thông tin chi tiết căn"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Sửa</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteRoom(selectedRoomObject)}
                      className="flex items-center gap-1 bg-rose-900/60 hover:bg-rose-800 text-rose-200 text-[11px] font-extrabold px-2 py-1 rounded-lg transition-colors border border-rose-700 shadow-xs shrink-0"
                      title="Xóa căn này"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                      <span className="hidden sm:inline">Xóa</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setSelectedRoomForDragId(null);
                        setSelectedRoomIds([]);
                      }}
                      className="text-slate-400 hover:text-white px-1.5 py-1 rounded-lg text-xs font-bold transition-colors ml-0.5 shrink-0"
                      title="Bỏ chọn căn"
                    >
                      ✕
                    </button>
                  </>
                ) : copiedRoomsState.length > 0 ? (
                  <>
                    <div className="text-[11px] font-black text-amber-300 pr-1.5 border-r border-slate-700 flex items-center gap-1 shrink-0">
                      <Copy className="w-3.5 h-3.5 text-amber-400" />
                      <span>Đã copy ({copiedRoomsState.length})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePasteRoom(50, 50)}
                      className="flex items-center gap-1 bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg transition-colors border border-indigo-400 shadow-xs shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Dán tại đây</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCopiedRoomsState([])}
                      className="text-slate-400 hover:text-white px-1.5 py-1 text-xs font-bold shrink-0"
                      title="Hủy sao chép"
                    >
                      ✕
                    </button>
                  </>
                ) : null}
              </div>
            )}

            {/* Cách 2: floor-source-bound metric calibration, optional; old quantities unchanged. */}
            {activeFloor && onUpdateFloorPlan && !isCountDrawing && !isShapeDrawing &&
              !isDefectPinPlacementMode && !isRoomCreationDrawing && drawTool === 'none' && (viewMode === 'all' || viewMode === 'highlight') && (
              <FloorMetricCalibration
                key={`${currentProjectId}:${activeFloor.id}`} floor={activeFloor}
                imageContainer={imageContainerRef.current} rotation={rotation} zoomScale={zoomScale} launch={metricCalibrationLaunch} rooms={floorRooms}
                workVolumes={workVolumes}
                childDisplayCatalog={displayCatalog?.scope===displayScope?displayCatalog.rows:[]}
                isFullscreen={isFullscreen}
                canSave={canManageStructure}
                onLaunchHandled={(token) => setMetricCalibrationLaunch((launch) => launch?.token === token ? null : launch)}
                onActiveChange={(active) => {
                  setIsMetricCalibrating(active);
                  if (!active) setMetricCalibrationLaunch(null);
                }}
                onSave={(floorId, calibration, expectedPreviewToken)=>onUpdateFloorPlan(floorId,{highlightMetricCalibration:calibration},expectedPreviewToken)}
                onCommitAdjustment={onCommitRoomQuantityAdjustment?request=>onCommitRoomQuantityAdjustment({...request,projectId:currentProjectId}):undefined}
                objectSnapEnabled={objectSnapEnabled} objectSnapMidpoints={objectSnapMidpoints}
                cadGridSnap={cadGridSnap} cadOrtho={cadOrtho} cadPolar={cadPolar}
              />)}

            {/* DEV Cách 2: main/sub regions only in new drawing UI; preserve legacy total records. */}
            {ADVANCED_HIGHLIGHT_ENABLED && canManageStructure && onSaveDirectHighlightShapes && selectedRoomObject && !isRoomModalOpen && !isRoomCreationDrawing && drawTool === 'none' &&
              !isDefectPinPlacementMode && !relocatingDefectId && !isMetricCalibrating && (viewMode === 'all' || viewMode === 'highlight') && (
              <FloorHighlightDirectDraw
                key={`${currentProjectId}:${activeFloor?.id || ''}:${selectedRoomObject.id}`}
                room={selectedRoomObject}
                workVolumes={workVolumes}
                imageContainer={imageContainerRef.current}
                rotation={rotation}
                floor={activeFloor}
                isLocked={lockedRoomIds.has(selectedRoomObject.id)}
                objectSnapEnabled={objectSnapEnabled}
                objectSnapMidpoints={objectSnapMidpoints}
                cadGridSnap={cadGridSnap}
                cadOrtho={cadOrtho}
                cadPolar={cadPolar}
                disabled={isCountDrawing}
                isFullscreen={isFullscreen}
                launch={cach2DrawLaunch}
                selectedTool={cach2DrawTool}
                closeRequestToken={cach2CloseRequestToken}
                exitToPlanRequestToken={cach2ExitToPlanRequestToken}
                onExitToPlan={() => {
                  setCach2DrawLaunch(null);
                  setMetricCalibrationLaunch(null);
                  setSelectedRoomIds([]);
                  setSelectedRoomForDragId(null);
                  setDrawTool('none');
                }}
                onOpenChange={(active) => {
                  setIsShapeDrawing(active);
                  setMetricCalibrationLaunch(null);
                  if (active) setDrawTool('none');
                  else { setCach2DrawLaunch(null); setCach2DrawTool('2point'); }
                }}
                onSaveShapes={onSaveDirectHighlightShapes}
                highlightColors={highlightColorLegend.colors}
                onShowLayer={(layer) => setMapLayers((prev) => ({ ...prev, [layer]: true }))}
              />
            )}

            {/* Optional ĐVT Cái stage markers; independent of area highlights and Defect pins. */}
            {ADVANCED_HIGHLIGHT_ENABLED && canManageStructure && onSaveHighlightCount && selectedRoomObject && !isRoomModalOpen && !isRoomCreationDrawing && drawTool === 'none' &&
              !isDefectPinPlacementMode && !relocatingDefectId && !isMetricCalibrating && (viewMode === 'all' || viewMode === 'highlight') && (
              <FloorHighlightCountPoints
                room={selectedRoomObject}
                imageContainer={imageContainerRef.current}
                rotation={rotation}
                locked={lockedRoomIds.has(selectedRoomObject.id)}
                launchStageId={countLaunchStageId}
                onActiveChange={(active)=>{setIsCountDrawing(active);if(!active)setCountLaunchStageId(null);}}
                onReturnToRoom={(afterSave) => {
                  if (afterSave) {
                    setPendingCountRoomReturn({roomId:selectedRoomObject.id,updatedAt:selectedRoomObject.updatedAt});
                  } else {
                    setSelectedRoomForEdit(roomProgressList.find(r=>r.id===selectedRoomObject.id)||selectedRoomObject);
                    setIsRoomModalOpen(true);
                  }
                }}
                otherDrawingActive={isShapeDrawing}
                objectSnapEnabled={objectSnapEnabled}
                objectSnapMidpoints={objectSnapMidpoints}
                cadGridSnap={cadGridSnap}
                cadOrtho={cadOrtho}
                cadPolar={cadPolar}
                onSave={(request)=>{onSaveHighlightCount(request);setMapLayers(prev=>({...prev,countPoints:true}));}}
              />
            )}

            {/* Copy / Paste Feedback Toast Banner */}
            {copyNotification && (
              <div className="absolute top-12 left-1/2 -translate-x-1/2 z-[60] bg-slate-950/95 text-amber-300 text-xs font-black px-3 py-1.5 rounded-xl border border-amber-400/80 shadow-2xl animate-in fade-in zoom-in-95 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                <span>{copyNotification}</span>
              </div>
            )}

            {/* Legend is anchored to the map viewport, not the zoomed SVG. */}
            {(viewMode === 'all' || viewMode === 'highlight') && visibleHighlightColorRows.length > 0 && showHighlightColorLegend && (
              <div data-hnl-highlight-color-legend="true" className="absolute bottom-14 right-3 z-[55] pointer-events-auto w-[min(280px,calc(100%-24px))] max-w-[calc(100%-24px)] rounded-xl border border-slate-600 bg-slate-950/95 text-white shadow-xl text-[11px]">
                <button type="button" aria-expanded={showHighlightColorLegend}
                  onClick={() => setShowHighlightColorLegend((value) => !value)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 font-extrabold text-left">
                  <span className="truncate">🎨 Màu Highlight ({visibleHighlightColorRows.length})</span>
                  <ChevronDown data-open={showHighlightColorLegend} className="hnl-disclosure-chevron h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {showHighlightColorLegend && (
                  <div className="max-h-[32dvh] overflow-y-auto overscroll-contain border-t border-slate-700 p-2 space-y-1.5">
                    <div className="text-[10px] text-slate-300">Nét liền: hạng mục chính · Nét đứt: hạng mục con</div>
                    {visibleHighlightColorRows.map((entry) => {
                      const parentName = workVolumes.find((work) => work.id === entry.category)?.title || entry.category;
                      return <div key={entry.key} className="flex items-start gap-2 rounded-md px-1 py-1 bg-slate-800/60" title={entry.kind === 'main' ? parentName : `${entry.name} · ${parentName}`}>
                        <span aria-hidden="true" className="w-4 h-4 shrink-0 mt-px rounded-sm border-2"
                          style={{backgroundColor:entry.color,borderColor:entry.kind === 'main' ? entry.color : '#ffffff', borderStyle:entry.kind === 'main' ? 'solid' : 'dashed'}} />
                        <span className="min-w-0 leading-snug break-words">
                          <span className="font-bold">{entry.kind === 'main' ? parentName : entry.name}</span>
                          {entry.kind === 'child' && <span className="block text-[10px] text-slate-300">Con của: {parentName}</span>}
                        </span>
                      </div>;
                    })}
                    <div className="text-[10px] text-amber-200">Màu vàng khi đang vẽ là vùng nháp, chưa lưu.</div>
                  </div>
                )}
              </div>
            )}

            {/* Compact Navigation Bar: zoom + fit + focus + minimap + layers */}
            <div style={isFullscreen ? {
              bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
              right: 'max(0.75rem, env(safe-area-inset-right))',
              maxWidth: 'calc(100% - 1.5rem - env(safe-area-inset-left) - env(safe-area-inset-right))',
            } : undefined} data-hnl-ios-fullscreen-bottom="true" className="absolute bottom-3 right-3 z-50 pointer-events-auto flex items-center gap-1 bg-slate-950/92 backdrop-blur-md px-2 py-1.5 rounded-xl border border-slate-700 shadow-2xl text-white text-[11px] max-w-[calc(100%-24px)] overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setZoomScale((prev) => Math.max(1, +(prev - 0.25).toFixed(2)))}
                className="p-1 hover:bg-slate-800 rounded-lg transition-colors text-slate-200 shrink-0"
                title="Thu nhỏ bản vẽ"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-extrabold px-1 text-amber-300 text-xs min-w-[42px] text-center shrink-0">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomScale((prev) => Math.min(20, +(prev + 0.5).toFixed(2)))}
                className="p-1 hover:bg-slate-800 rounded-lg transition-colors text-slate-200 shrink-0"
                title="Phóng to bản vẽ"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitFloorPlan}
                className="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg text-[10px] font-black text-slate-200 shrink-0"
                title="Đưa toàn bộ bản vẽ vừa màn hình"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={focusCurrentSelection}
                disabled={!selectedRoomObject && !selectedDefectForFocus}
                className="px-2 py-1 bg-indigo-700 hover:bg-indigo-600 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg text-[10px] font-black shrink-0"
                title="Đưa Căn/Defect đang chọn vào giữa màn hình"
              >
                🎯 Focus
              </button>
              <button
                type="button"
                onClick={() => setShowMiniMap((prev) => !prev)}
                className={`px-2 py-1 rounded-lg text-[10px] font-black shrink-0 ${showMiniMap ? 'bg-emerald-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}
                title="Bật/tắt bản đồ nhỏ định hướng"
              >
                🗺 Mini
              </button>
              {(viewMode === 'all' || viewMode === 'highlight') && visibleHighlightColorRows.length > 0 && (
                <button type="button" data-hnl-highlight-color-legend-trigger="true"
                  aria-label="Mở chú giải màu Highlight" aria-expanded={showHighlightColorLegend}
                  onClick={() => { setShowLayerPanel(false); setShowHighlightColorLegend((open) => !open); }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-black shrink-0 ${showHighlightColorLegend ? 'bg-indigo-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}
                  title="Màu các hạng mục Highlight">
                  🎨 Màu
                </button>
              )}
              <button
                type="button"
                onClick={() => { setShowHighlightColorLegend(false); setShowLayerPanel((prev) => !prev); }}
                className={`px-2 py-1 rounded-lg text-[10px] font-black shrink-0 ${showLayerPanel ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}
                title="Ẩn/hiện nhanh các lớp trên mặt bằng"
              >
                Lớp
              </button>
              {isFullscreen && (
                <button
                  type="button"
                  onClick={() => setRotation(r => (r + 90) % 360)}
                  className="p-1 hover:bg-slate-800 rounded-lg transition-colors text-slate-200 shrink-0"
                  title="Xoay mặt bằng 90 độ"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="w-px h-4 bg-slate-700 mx-0.5 shrink-0"></div>
              <button
                type="button"
                onClick={() => {
                  if (isFullscreen) setRotation(0);
                  setIsFullscreen(!isFullscreen);
                }}
                className="p-1 hover:bg-slate-800 rounded-lg transition-colors text-slate-200 shrink-0"
                title={isFullscreen ? 'Thu nhỏ màn hình' : 'Toàn màn hình'}
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-amber-400" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showLayerPanel && (
              <div className="absolute bottom-14 right-3 z-50 w-[230px] max-w-[calc(100%-24px)] bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-2xl p-2.5 text-[11px] text-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-black flex items-center gap-1"><Layers className="w-3.5 h-3.5 text-indigo-600" /> Lớp hiển thị</span>
                  <button type="button" onClick={() => setShowLayerPanel(false)} className="text-slate-400 hover:text-slate-700 font-black">✕</button>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {([
                    ['roomRegions', 'Vùng Căn / Phòng'],
                    ['subItemRegions', 'Highlight hạng mục con'],
                    ['mainHighlightRegions', 'Highlight hạng mục chính'],
                    ['countPoints', 'Dấu đếm hạng mục con (Cái)'],
                    ['totalHighlightRegions', 'Highlight vùng tổng (ẩn mặc định)'],
                    ['roomLabels', 'Tên Căn / Phòng'],
                    ['defects', 'Marker Defect'],
                    ['resolvedDefects', 'Defect đã hoàn thành'],
                  ] as const).filter(([key]) => ADVANCED_HIGHLIGHT_ENABLED || !['subItemRegions', 'mainHighlightRegions', 'countPoints', 'totalHighlightRegions'].includes(key)).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100 cursor-pointer">
                      <span className="font-bold">{label}</span>
                      <input
                        type="checkbox"
                        checked={mapLayers[key]}
                        onChange={(e) => setMapLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                        className="accent-indigo-600"
                      />
                    </label>
                  ))}
                </div>
                {ADVANCED_HIGHLIGHT_ENABLED && mapLayers.subItemRegions && (
                  <label className="mt-2 block text-[10.5px] font-bold text-slate-700">
                    Hiển thị hạng mục phụ
                    <select aria-label="Lọc lớp highlight theo hạng mục phụ" value={visibleSubHighlightName}
                      onChange={event => setVisibleSubHighlightName(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-[11px] text-slate-800">
                      <option value="">Tất cả vùng phụ</option>
                      {Array.from(new Set<string>(floorRooms.flatMap(room => (room.subItems || [])
                        .filter(sub => (sub.highlightRegions || []).length > 0 || (sub.highlightShapes || []).length > 0).map(sub => String(sub.name || ''))))).sort((a,b) => a.localeCompare(b, 'vi')).map(name => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                    </select>
                  </label>
                )}
                <p className="mt-2 text-[9px] leading-snug text-slate-500">Chỉ thay đổi hiển thị trên máy này, không xóa dữ liệu và không ghi Firebase.</p>
              </div>
            )}

            {showMiniMap && zoomScale > 1.15 && activeFloor?.imageUrl && (
              <div className="absolute bottom-3 left-3 z-45 pointer-events-auto w-[150px] sm:w-[190px] bg-slate-950/92 rounded-xl border border-slate-600 shadow-2xl p-1.5 select-none">
                <div className="flex items-center justify-between text-[9px] text-slate-200 font-black mb-1 px-0.5">
                  <span>🗺 {activeFloor.floorName}</span>
                  <button type="button" onClick={() => setShowMiniMap(false)} className="text-slate-400 hover:text-white">✕</button>
                </div>
                <div
                  className="relative w-full aspect-[1.45/1] overflow-hidden bg-slate-800 rounded-lg cursor-crosshair touch-none"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    miniMapDragRef.current = true;
                    centerMiniMapAt(e.clientX, e.clientY, e.currentTarget);
                  }}
                  onPointerMove={(e) => {
                    if (miniMapDragRef.current) centerMiniMapAt(e.clientX, e.clientY, e.currentTarget);
                  }}
                  onPointerUp={(e) => {
                    miniMapDragRef.current = false;
                    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch {}
                  }}
                  onPointerCancel={() => { miniMapDragRef.current = false; }}
                >
                  <img
                    src={activeFloor.imageUrl}
                    alt="Mini-map"
                    className="absolute inset-0 w-full h-full object-contain opacity-75 pointer-events-none"
                    style={{ transform: `rotate(${rotation}deg)` }}
                  />
                  <div
                    className="absolute border-2 border-amber-400 bg-amber-300/20 rounded-sm pointer-events-none shadow"
                    style={{
                      left: `${Math.min(100, Math.max(0, (viewportInfo.scrollLeft / Math.max(1, viewportInfo.scrollWidth)) * 100))}%`,
                      top: `${Math.min(100, Math.max(0, (viewportInfo.scrollTop / Math.max(1, viewportInfo.scrollHeight)) * 100))}%`,
                      width: `${Math.min(100, Math.max(6, (viewportInfo.clientWidth / Math.max(1, viewportInfo.scrollWidth)) * 100))}%`,
                      height: `${Math.min(100, Math.max(6, (viewportInfo.clientHeight / Math.max(1, viewportInfo.scrollHeight)) * 100))}%`,
                    }}
                  />
                </div>
                <p className="text-[8px] text-slate-400 mt-1 px-0.5">Chạm/kéo để nhảy nhanh đến khu vực khác.</p>
              </div>
            )}

            {/* Scrollable / Zoomable Inner Area */}
            <div ref={parentRef} className={`w-full overflow-auto flex items-start justify-start ${isFullscreen ? 'flex-1' : 'h-full'}`}>
              <div
                style={{
                   width: containerW,
                   height: containerH,
                }}
                className="relative shrink-0 m-auto"
              >
                  <div
                    ref={imageContainerRef}
                    data-hnl-redraw-canvas="true"
                    onPointerDown={handlePointerDownImage}
                    onPointerMove={handlePointerMoveImage}
                    onPointerUp={handlePointerUpImage}
                    onPointerCancel={handleCancelledDrawPointer}
                    onClick={handleImageClick}
                    onTouchStart={handleBgTouchStart}
                    onTouchMove={handleBgTouchMove}
                    onTouchEnd={handleBgTouchEnd}
                    onContextMenu={handleContextMenuOnBg}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: targetW,
                      height: targetH,
                      transform: transformStr,
                      transformOrigin: '0 0',
                      touchAction: (isRoomCreationDrawing && (drawTool === 'freehand' || drawTool === '2point')) || selectedRoomForDragId !== null || activeDragHandle !== null || drawTool === 'drag' ? 'none' : 'pan-x pan-y',
                    }}
                    className="relative cursor-crosshair select-none"
                  >
                    {activeFloor?.imageUrl ? (
                      <img
                        src={activeFloor.imageUrl}
                        alt={activeFloor.floorName}
                        onLoad={(e) => {
                          const w = e.currentTarget.naturalWidth;
                          const h = e.currentTarget.naturalHeight;
                          if (w > 0 && h > 0) setImgAspect(w / h);
                        }}
                        referrerPolicy="no-referrer"
                        crossOrigin="anonymous"
                        className="w-full h-full object-fill pointer-events-none opacity-90"
                      />
                    ) : (
                      <div className="w-full h-[400px] flex items-center justify-center bg-slate-100 text-slate-400 font-bold text-sm">
                        Chưa có ảnh bản vẽ mặt bằng
                      </div>
                    )}

                {/* F7 CAD GRID: visual-only backdrop, never intercepts clicks, never writes room data. */}
                {cadGridVisible && (viewMode === 'all' || viewMode === 'highlight') && (
                  <svg data-hnl-cad-grid="true" className="absolute inset-0 h-full w-full pointer-events-none z-[5]"
                    viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    {Array.from({ length: 100 / CAD_GRID_STEP - 1 }, (_, index) => (index + 1) * CAD_GRID_STEP).map((point) => (
                      <g key={point} stroke="rgba(34,211,238,0.42)" strokeWidth={0.12} vectorEffect="non-scaling-stroke">
                        <line x1={point} y1={0} x2={point} y2={100} />
                        <line x1={0} y1={point} x2={100} y2={point} />
                      </g>
                    ))}
                  </svg>
                )}

                {/* SVG OVERLAY FOR HIGHLIGHT SHAPES & LIVE DRAWINGS */}
                {mapLayers.roomRegions && (viewMode === 'all' || viewMode === 'highlight') && (() => {
                  const strokeScale = (roomHighlightStrokePercent / 100) / Math.max(1, zoomScale);
                  const savedRoomStrokeScale = roomHighlightStrokePercent / 100;
                  return (
                  <svg className="absolute inset-0 w-full h-full pointer-events-none z-10" viewBox="0 0 100 100" preserveAspectRatio="none">
                    {/* Live Draft Highlight Pending Pulsing Shape */}
                    {pendingDraftHighlight && (
                      <g>
                        {pendingDraftHighlight.points ? (
                          pendingDraftHighlight.isPolyline ? (
                            <polyline
                              points={pendingDraftHighlight.points.map((p) => `${p.x},${p.y}`).join(' ')}
                              fill="none"
                              stroke="#f59e0b"
                              strokeWidth={1.5 * savedRoomStrokeScale}
                              vectorEffect="non-scaling-stroke"
                              strokeDasharray="3 2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="animate-pulse"
                            />
                          ) : (
                            <polygon
                              points={pendingDraftHighlight.points.map((p) => `${p.x},${p.y}`).join(' ')}
                              fill="rgba(245, 158, 11, 0.45)"
                              stroke="#f59e0b"
                              strokeWidth={1.5 * savedRoomStrokeScale}
                              vectorEffect="non-scaling-stroke"
                              strokeDasharray="3 2"
                              className="animate-pulse"
                            />
                          )
                        ) : pendingDraftHighlight.rect ? (
                          <rect
                            x={pendingDraftHighlight.rect.x}
                            y={pendingDraftHighlight.rect.y}
                            width={pendingDraftHighlight.rect.width}
                            height={pendingDraftHighlight.rect.height}
                            fill="rgba(245, 158, 11, 0.45)"
                            stroke="#f59e0b"
                            strokeWidth={1.5 * savedRoomStrokeScale}
                            vectorEffect="non-scaling-stroke"
                            strokeDasharray="3 2"
                            className="animate-pulse"
                          />
                        ) : null}
                      </g>
                    )}

                    {/* Live 2-Point Drawing Rectangle Preview */}
                    {drawStartPos && drawHoverPos && drawTool === '2point' && (
                      <rect
                        x={Math.min(drawStartPos.x, drawHoverPos.x)}
                        y={Math.min(drawStartPos.y, drawHoverPos.y)}
                        width={Math.abs(drawHoverPos.x - drawStartPos.x)}
                        height={Math.abs(drawHoverPos.y - drawStartPos.y)}
                        fill="rgba(99, 102, 241, 0.35)"
                        stroke="#2563eb"
                        strokeWidth={1.5 * savedRoomStrokeScale}
                        vectorEffect="non-scaling-stroke"
                        strokeDasharray="3 2"
                      />
                    )}

                    {/* Live Freehand Drawing Line Preview */}
                    {isFreehandDrawing && freehandPoints.length > 0 && (
                  <polyline
                    points={freehandPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={1.5 * savedRoomStrokeScale}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray="3 2"
                  />
                )}

                {/* Live Polygon Point-by-Point Drawing Preview */}
                {polygonPoints.length > 0 && (
                  <g>
                    {drawHoverPos && (() => {
                      const previous = polygonPoints[polygonPoints.length - 1];
                      const raw = lastPointerMapPosRef.current;
                      const vertical = drawHoverPos.x === previous.x && raw.x !== previous.x;
                      const horizontal = drawHoverPos.y === previous.y && raw.y !== previous.y;
                      if (!vertical && !horizontal) return null;
                      return (
                        <g data-hnl-orthogonal-snap-guide="polygon" pointerEvents="none">
                          {vertical && <line x1={previous.x} y1={previous.y} x2={drawHoverPos.x} y2={drawHoverPos.y} stroke="#22d3ee" strokeWidth={0.65 * strokeScale} strokeDasharray="1.3,0.9" />}
                          {horizontal && <line x1={previous.x} y1={previous.y} x2={drawHoverPos.x} y2={drawHoverPos.y} stroke="#22d3ee" strokeWidth={0.65 * strokeScale} strokeDasharray="1.3,0.9" />}
                          <circle cx={drawHoverPos.x} cy={drawHoverPos.y} r={1.25 * strokeScale} fill="none" stroke="#22d3ee" strokeWidth={0.7 * strokeScale} />
                        </g>
                      );
                    })()}
                    <polyline
                      points={
                        drawHoverPos && (drawHoverPos.x !== polygonPoints[polygonPoints.length - 1].x || drawHoverPos.y !== polygonPoints[polygonPoints.length - 1].y)
                          ? [...polygonPoints, drawHoverPos].map((p) => `${p.x},${p.y}`).join(' ')
                          : polygonPoints.map((p) => `${p.x},${p.y}`).join(' ')
                      }
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.5 * savedRoomStrokeScale}
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray="3 2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {polygonPoints.map((p, idx) => (
                      <circle key={idx} cx={p.x} cy={p.y} r={1 * strokeScale} fill="#f59e0b" stroke="#000" strokeWidth={0.3 * strokeScale} />
                    ))}
                  </g>
                )}

                {/* Saved room strokes use screen-pixel widths: the 0-100 viewBox is stretched
                    independently by the plan aspect ratio. non-scaling-stroke keeps vertical
                    and horizontal outlines equally thick while preserving stored coordinates,
                    hit targets, drag/resize mapping, zoom and the Defect overlay. */}
                {/* Render All Saved Room Highlights */}
                {layerDisplayRooms.map((room) => {
                  const { fill: fillColor, stroke: strokeColor } = getRoomColorStyle(room, roomColorIndices.get(room.id) ?? 0, roomColorMode);
                  const isSelectedForDrag = selectedRoomForDragId === room.id || selectedRoomIds.includes(room.id);

                  if (room.isPolyline && room.points && room.points.length >= 2) {
                    return (
                      <g key={room.id} data-hnl-highlight-layer-room={room.id} className="pointer-events-auto cursor-pointer">
                        {/* Glow outer stroke */}
                        <polyline
                          points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={4 * savedRoomStrokeScale}
                          vectorEffect="non-scaling-stroke"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity="0.28"
                        />
                        {/* Crisp foreground stroke */}
                        <polyline
                          points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          stroke={isSelectedForDrag ? '#f59e0b' : strokeColor}
                          strokeWidth={(isShapeDrawing ? 1.15 : isSelectedForDrag ? 2.6 : 2) * savedRoomStrokeScale}
                          vectorEffect="non-scaling-stroke"
                          strokeDasharray={isSelectedForDrag ? '2,1' : undefined}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          onMouseEnter={() => setHoveredRoomId(room.id)}
                          onMouseLeave={() => setHoveredRoomId(null)}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRoomSelectClick(e, room);
                          }}
                          onDoubleClick={(e) => {
                            if (isRoomCreationDrawing) return;
                            e.stopPropagation();
                            setSelectedRoomForEdit(room);
                            setIsRoomModalOpen(true);
                          }}
                          onTouchStart={(e) => handleRoomTouchStart(e, room)}
                          onTouchMove={handleRoomTouchMove}
                          onTouchEnd={handleRoomTouchEnd}
                          onContextMenu={(e) => handleContextMenuOnRoom(e, room)}
                        />
                      </g>
                    );
                  }

                  const isFreehand = room.points && room.points.length >= 3;

                  return isFreehand ? (
                    <polygon
                      key={room.id}
                      data-hnl-highlight-layer-room={room.id}
                      points={room.points!.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill={fillColor}
                      stroke={isSelectedForDrag ? '#f59e0b' : strokeColor}
                      strokeWidth={(isShapeDrawing ? 1.15 : isSelectedForDrag ? 2.6 : 2) * savedRoomStrokeScale}
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray={isSelectedForDrag ? '2,1' : undefined}
                      className="pointer-events-auto cursor-pointer transition-all hover:fill-opacity-75"
                      onMouseEnter={() => setHoveredRoomId(room.id)}
                      onMouseLeave={() => setHoveredRoomId(null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRoomSelectClick(e, room);
                      }}
                      onDoubleClick={(e) => {
                        if (isRoomCreationDrawing) return;
                        e.stopPropagation();
                        setSelectedRoomForEdit(room);
                        setIsRoomModalOpen(true);
                      }}
                      onTouchStart={(e) => handleRoomTouchStart(e, room)}
                      onTouchMove={handleRoomTouchMove}
                      onTouchEnd={handleRoomTouchEnd}
                      onContextMenu={(e) => handleContextMenuOnRoom(e, room)}
                    />
                  ) : (
                    <rect
                      key={room.id}
                      data-hnl-highlight-layer-room={room.id}
                      x={room.x}
                      y={room.y}
                      width={room.width}
                      height={room.height}
                      fill={fillColor}
                      stroke={isSelectedForDrag ? '#f59e0b' : strokeColor}
                      strokeWidth={(isShapeDrawing ? 1.15 : isSelectedForDrag ? 2.6 : 2) * savedRoomStrokeScale}
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray={isSelectedForDrag ? '2,1' : undefined}
                      className="pointer-events-auto cursor-pointer transition-all hover:fill-opacity-75"
                      onMouseEnter={() => setHoveredRoomId(room.id)}
                      onMouseLeave={() => setHoveredRoomId(null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRoomSelectClick(e, room);
                      }}
                      onDoubleClick={(e) => {
                        if (isRoomCreationDrawing) return;
                        e.stopPropagation();
                        setSelectedRoomForEdit(room);
                        setIsRoomModalOpen(true);
                      }}
                      onTouchStart={(e) => handleRoomTouchStart(e, room)}
                      onTouchMove={handleRoomTouchMove}
                      onTouchEnd={handleRoomTouchEnd}
                      onContextMenu={(e) => handleContextMenuOnRoom(e, room)}
                    />
                  );
                })}
                {/* Independent optional total/main regions are presentation-only and hidden by
                    default; never intercept room / CAD geometry tools or Defect markers. */}
                {ADVANCED_HIGHLIGHT_ENABLED && (mapLayers.totalHighlightRegions || mapLayers.mainHighlightRegions) && displayedFloorRooms.map(room => {
                  if (room.isPolyline || room.width <= 0 || room.height <= 0) return null;
                  const cats = Array.from(new Set([
                    ...Object.keys(room.categoryHighlightTotalShapes || {}),
                    ...Object.keys(room.categoryHighlightShapes || {}),
                    ...Object.keys(room.categoryHighlightRegions || {}),
                  ]));
                  if (!cats.length) return null;
                  const clipId = `hnl-main-room-${room.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                  return <g key={`main-total-${room.id}`} data-hnl-floor-main-total-highlight="true" pointerEvents="none">
                    <defs><clipPath id={clipId}>
                      {room.points?.length && room.points.length >= 3
                        ? <polygon points={room.points.map(p=>`${p.x},${p.y}`).join(' ')} />
                        : <polygon points={`${room.x},${room.y} ${room.x + room.width},${room.y} ${room.x + room.width},${room.y + room.height} ${room.x},${room.y + room.height}`} />}
                    </clipPath></defs>
                    <g clipPath={`url(#${clipId})`}>
                    {cats.flatMap(cat => {
                      const main = room.categoryHighlightShapes?.[cat]?.length ? room.categoryHighlightShapes[cat] :
                        (room.categoryHighlightRegions?.[cat] ? [room.categoryHighlightRegions[cat]] : []);
                      const shapes = [
                        ...(mapLayers.totalHighlightRegions ? (room.categoryHighlightTotalShapes?.[cat] || []).map(shape => ({shape,color:'#64748b',label:'total'})) : []),
                        ...(mapLayers.mainHighlightRegions ? main.map(shape => ({shape,color:highlightColorLegend.colors[mainHighlightColorKey(cat)] || '#2563eb',label:'main'})) : []),
                      ];
                      return shapes.flatMap(({shape,color,label},i) => {
                        const points = getHighlightShapeFloorPoints(room,shape);
                        return points ? [<polygon key={`${cat}-${label}-${i}`} points={points.map(p=>`${p.x},${p.y}`).join(' ')}
                          fill={color} fillOpacity={0.1} stroke={color} strokeWidth={1.8}
                          strokeDasharray={label==='total' ? '5 3' : undefined} vectorEffect="non-scaling-stroke" />] : [];
                      });
                    })}
                    </g>
                  </g>;
                })}
                {/* Saved ĐVT Cái markers: paint-only; never intercept room selection or Defect pins. */}
                {ADVANCED_HIGHLIGHT_ENABLED && mapLayers.countPoints && !isCountDrawing && displayedFloorRooms.flatMap(room =>
                  (room.isPolyline || room.width<=0 || room.height<=0 ? [] : (room.subItems||[]).flatMap(stage =>
                    (stage.highlightCountPoints||[]).filter(marker => Number.isFinite(marker.x) && Number.isFinite(marker.y) && marker.x>=0 && marker.x<=100 && marker.y>=0 && marker.y<=100)
                      .map(marker => {
                        const cx=room.x+room.width*marker.x/100,cy=room.y+room.height*marker.y/100;
                        return <g key={`count-${room.id}-${stage.id}-${marker.id}`} pointerEvents="none" data-hnl-count-saved-marker="true">
                          <circle cx={cx} cy={cy} r="0.85" stroke="white" strokeWidth="0.15" fill={stage.highlightColor||'#0f766e'} />
                          <text x={cx} y={cy+0.3} fontSize="0.65" textAnchor="middle" fontWeight="bold" fill="white">{marker.count??1}</text>
                        </g>;
                      })
                  )))}
                {/* Optional stage areas are paint-only overlays: never alter room hit testing,
                    room geometry, stage quantities or Defect coordinates. */}
                {ADVANCED_HIGHLIGHT_ENABLED && mapLayers.subItemRegions && displayedFloorRooms.map((room) => {
                  if (room.isPolyline || !(room.width > 0 && room.height > 0)) return null;
                  const coloredStages = (room.subItems || []).filter(sub => ((sub.highlightRegions || []).length > 0 || (sub.highlightShapes || []).length > 0) &&
                    (!visibleSubHighlightName || sub.name === visibleSubHighlightName));
                  if (!coloredStages.length) return null;
                  const roomClipId = `hnl-stage-room-${room.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                  return <g key={`advanced-stage-${room.id}`} data-hnl-floor-subitem-highlight="true" pointerEvents="none">
                    <defs>
                      <clipPath id={roomClipId}>
                        {room.points?.length && room.points.length >= 3 ?
                          <polygon points={room.points.map(p => `${p.x},${p.y}`).join(' ')} /> :
                          <rect x={room.x} y={room.y} width={room.width} height={room.height} />}
                      </clipPath>
                    </defs>
                    <g clipPath={`url(#${roomClipId})`}>
                      {coloredStages.map((stage, index) => {
                        const cat = stage.category || room.workCategory || '';
                        const mainRects = room.categoryHighlightRegions?.[cat];
                        const mainShapes = room.categoryHighlightShapes?.[cat]?.length
                          ? room.categoryHighlightShapes[cat] : (mainRects ? [mainRects] : []);
                        const totalShapes = room.categoryHighlightTotalShapes?.[cat] || [];
                        const roomKey = room.id.replace(/[^a-zA-Z0-9_-]/g, '-');
                        const mainClipId = `hnl-stage-main-${roomKey}-${index}`;
                        const totalClipId = `hnl-stage-total-${roomKey}-${index}`;
                        const c = highlightColorLegend.colors[childHighlightColorKey(cat, stage.name?.trim() || stage.id)] || stage.highlightColor || '#16a34a';
                        const shapes = stage.highlightShapes?.length ? stage.highlightShapes : (stage.highlightRegions || []);
                        return <g key={stage.id}>
                          {mainShapes.length > 0 && <defs><clipPath id={mainClipId}>
                            {mainShapes.flatMap((shape,i) => {
                              const p = getHighlightShapeFloorPoints(room,shape);
                              return p ? [<polygon key={i} points={p.map(q=>`${q.x},${q.y}`).join(' ')} />] : [];
                            })}
                          </clipPath></defs>}
                          {totalShapes.length > 0 && <defs><clipPath id={totalClipId}>
                            {totalShapes.flatMap((shape,i) => {
                              const p = getHighlightShapeFloorPoints(room,shape);
                              return p ? [<polygon key={i} points={p.map(q=>`${q.x},${q.y}`).join(' ')} />] : [];
                            })}
                          </clipPath></defs>}
                          <g clipPath={totalShapes.length ? `url(#${totalClipId})` : undefined}>
                            <g clipPath={mainShapes.length ? `url(#${mainClipId})` : undefined}>
                              {shapes.flatMap((shape,i) => {
                                const p = getHighlightShapeFloorPoints(room,shape);
                                return p ? [<polygon key={`${stage.id}-${i}`} points={p.map(q=>`${q.x},${q.y}`).join(' ')}
                                  fill={c} fillOpacity={0.28} stroke={c} strokeWidth={1.7} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />] : [];
                              })}
                            </g>
                          </g>
                        </g>;
                      })}
                    </g>
                  </g>;
                })}
              </svg>
                  );
                })()}

            {/* INTERACTIVE DRAG & RESIZE HANDLES OVERLAY */}
            {canManageStructure && mapLayers.roomRegions && !isShapeDrawing && (viewMode === 'all' || viewMode === 'highlight') && (
              <>
                {displayedFloorRooms.map((room) => {
                  const isSelectedForDrag = selectedRoomForDragId === room.id || selectedRoomIds.includes(room.id) || (drawTool === 'drag' && hoveredRoomId === room.id);

                  if (!isSelectedForDrag) return null;

              const rx = room.x;
              const ry = room.y;
              const rw = room.width || 20;
              const rh = room.height || 15;
              const cx = rx + rw / 2;
              const cy = ry + rh / 2;

              const isPolygon = room.points && room.points.length >= 3;
              const isLocked = lockedRoomIds.has(room.id);
              const isPrimarySelection = selectedRoomForDragId === room.id;
              const rotateHandleAbove = ry >= 7;
              const rotateHandleY = rotateHandleAbove ? Math.max(1.8, ry - 4.8) : Math.min(98.2, ry + rh + 4.8);
              const transformToolbarY = rotateHandleAbove ? Math.max(1.8, ry - 9.4) : Math.min(98.2, ry + rh + 9.4);

              return (
                <React.Fragment key={`drag-controls-${room.id}`}>
                  {/* Selection Border / Bounding Box */}
                  <div
                    style={{
                      left: `${rx}%`,
                      top: `${ry}%`,
                      width: `${rw}%`,
                      height: `${rh}%`,
                    }}
                    className={`absolute pointer-events-none rounded-sm border-2 ${
                      selectedRoomForDragId === room.id
                        ? 'border-amber-400 shadow-lg shadow-amber-500/20 ring-2 ring-amber-300 ring-offset-1'
                        : 'border-amber-300/70 border-dashed'
                    }`}
                  />

                  {isLocked ? (
                    <div
                      style={{ left: `${cx}%`, top: `${cy}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-none bg-slate-950 text-amber-300 px-2 py-1 rounded-full shadow-xl border border-amber-400 text-[10px] font-black"
                      title="Căn / Phòng đang khóa vị trí"
                    >
                      🔒
                    </div>
                  ) : (<>
                  {/* Center Move Handle Badge */}
                  <div
                    style={{ left: `${cx}%`, top: `${cy}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'move')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-grab active:cursor-grabbing bg-slate-950 text-amber-400 p-1.5 rounded-full shadow-2xl border-2 border-amber-400 flex items-center justify-center hover:scale-125 transition-transform group"
                    title="Nhấn giữ & kéo rê để di chuyển toàn bộ vùng highlight"
                  >
                    <Move className="w-3.5 h-3.5 group-hover:rotate-12 transition-transform" />
                  </div>

                  {/* Rotation handle + quick transforms. Only the primary selected room owns
                      the controls; multi-select quick actions still transform every selected room
                      around its own center. */}
                  {isPrimarySelection && (
                    <>
                      <div
                        style={{
                          left: `${cx}%`,
                          top: `${rotateHandleAbove ? rotateHandleY : ry + rh}%`,
                          height: `${Math.max(0.8, Math.abs(rotateHandleY - (rotateHandleAbove ? ry : ry + rh)))}%`,
                        }}
                        className="absolute w-px -translate-x-1/2 z-40 pointer-events-none bg-amber-400/90"
                      />
                      <div
                        style={{ left: `${cx}%`, top: `${rotateHandleY}%`, touchAction: 'none' }}
                        onPointerDown={(e) => handleStartDrag(e, room, 'rotate')}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-auto cursor-grab active:cursor-grabbing w-8 h-8 sm:w-7 sm:h-7 bg-indigo-600 text-white rounded-full shadow-2xl border-2 border-white flex items-center justify-center hover:scale-110 transition-transform"
                        title="Giữ và kéo để xoay tự do · tự hít gần 0° / 90° / 180° / 270°"
                        aria-label={`Xoay vùng highlight ${room.roomName}`}
                      >
                        <RotateCw className="w-4 h-4" />
                      </div>
                      {rotationPreview?.roomId === room.id && activeDragHandle === 'rotate' && (
                        <div
                          style={{ left: `${Math.min(96, cx + 4)}%`, top: `${rotateHandleY}%` }}
                          className="absolute -translate-y-1/2 z-50 pointer-events-none px-2 py-1 rounded-lg bg-slate-950 text-amber-300 border border-amber-400 text-[10px] font-black shadow-xl"
                        >
                          {Math.round(((rotationPreview.degrees % 360) + 360) % 360)}°
                        </div>
                      )}
                      <div
                        style={{ left: `${cx}%`, top: `${transformToolbarY}%` }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-auto flex items-center gap-1 rounded-xl bg-slate-950/95 border border-slate-600 p-1 shadow-2xl"
                      >
                        <button type="button" onClick={() => applySelectedRoomTransform('rotate90')} className="h-7 min-w-8 px-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-white text-[10px] font-black" title="Xoay 90° theo chiều kim đồng hồ">90°</button>
                        <button type="button" onClick={() => applySelectedRoomTransform('rotate180')} className="h-7 min-w-9 px-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-white text-[10px] font-black" title="Xoay 180°">180°</button>
                        <button type="button" onClick={() => applySelectedRoomTransform('mirror-horizontal')} className="h-7 min-w-8 px-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-white text-sm font-black" title="Đối xứng ngang">↔</button>
                        <button type="button" onClick={() => applySelectedRoomTransform('mirror-vertical')} className="h-7 min-w-8 px-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-white text-sm font-black" title="Đối xứng dọc">↕</button>
                        <button type="button" data-hnl-highlight-layer-menu="true" className="h-7 min-w-9 px-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-white text-[10px] font-black" title="Thứ tự lớp Highlight"
                          onClick={e => { const rect = e.currentTarget.getBoundingClientRect(); setTouchMenu({mode: 'layers', clientX: rect.left, clientY: rect.bottom, room, rawX: cx, rawY: cy}); }}>Lớp</button>
                      </div>
                    </>
                  )}

                  {/* 4 Corner Resizing Handles */}
                  <div
                    style={{ left: `${rx}%`, top: `${ry}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'nw')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-nwse-resize w-4 h-4 bg-amber-400 border-2 border-slate-950 rounded-full shadow-lg hover:scale-150 transition-transform"
                    title="Kéo chỉnh góc Trên-Trái"
                  />
                  <div
                    style={{ left: `${rx + rw}%`, top: `${ry}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'ne')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-nesw-resize w-4 h-4 bg-amber-400 border-2 border-slate-950 rounded-full shadow-lg hover:scale-150 transition-transform"
                    title="Kéo chỉnh góc Trên-Phải"
                  />
                  <div
                    style={{ left: `${rx}%`, top: `${ry + rh}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'sw')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-nesw-resize w-4 h-4 bg-amber-400 border-2 border-slate-950 rounded-full shadow-lg hover:scale-150 transition-transform"
                    title="Kéo chỉnh góc Dưới-Trái"
                  />
                  <div
                    style={{ left: `${rx + rw}%`, top: `${ry + rh}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'se')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-nwse-resize w-4 h-4 bg-amber-400 border-2 border-slate-950 rounded-full shadow-lg hover:scale-150 transition-transform"
                    title="Kéo chỉnh góc Dưới-Phải"
                  />

                  {/* 4 Side Midpoint Handles */}
                  <div
                    style={{ left: `${cx}%`, top: `${ry}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'n')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-ns-resize w-3.5 h-3.5 bg-amber-300 border-2 border-slate-900 rounded-sm shadow-md hover:scale-150 transition-transform"
                    title="Kéo chỉnh viền Cạnh Trên"
                  />
                  <div
                    style={{ left: `${cx}%`, top: `${ry + rh}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 's')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-ns-resize w-3.5 h-3.5 bg-amber-300 border-2 border-slate-900 rounded-sm shadow-md hover:scale-150 transition-transform"
                    title="Kéo chỉnh viền Cạnh Dưới"
                  />
                  <div
                    style={{ left: `${rx}%`, top: `${cy}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'w')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-ew-resize w-3.5 h-3.5 bg-amber-300 border-2 border-slate-900 rounded-sm shadow-md hover:scale-150 transition-transform"
                    title="Kéo chỉnh viền Cạnh Trái"
                  />
                  <div
                    style={{ left: `${rx + rw}%`, top: `${cy}%`, touchAction: 'none' }}
                    onPointerDown={(e) => handleStartDrag(e, room, 'e')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto cursor-ew-resize w-3.5 h-3.5 bg-amber-300 border-2 border-slate-900 rounded-sm shadow-md hover:scale-150 transition-transform"
                    title="Kéo chỉnh viền Cạnh Phải"
                  />

                  {/* Polygon Point Handles (If polygon) */}
                  {isPolygon &&
                    room.points!.map((pt, pIdx) => (
                      <div
                        key={`poly-handle-${pIdx}`}
                        style={{ left: `${pt.x}%`, top: `${pt.y}%`, touchAction: 'none' }}
                        onPointerDown={(e) => handleStartDrag(e, room, pIdx)}
                    onClick={(e) => e.stopPropagation()}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-45 pointer-events-auto cursor-crosshair w-4 h-4 bg-amber-500 border-2 border-slate-950 rounded-full shadow-lg hover:scale-150 transition-transform flex items-center justify-center text-[8px] font-black text-slate-950"
                        title={`Kéo di chuyển Đỉnh Góc #${pIdx + 1}`}
                      >
                        {pIdx + 1}
                      </div>
                    ))}
                  </>)}

                </React.Fragment>
              );
            })}

            {/* LIVE 2-POINT DRAWING PREVIEW */}
            {drawStartPos && (
              <>
                <div
                  style={{ left: `${drawStartPos.x}%`, top: `${drawStartPos.y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
                >
                  <div className="relative flex items-center justify-center">
                    <div className="w-5 h-5 bg-amber-500 rounded-full border-2 border-white animate-ping opacity-75 absolute" />
                    <div className="w-6 h-6 bg-amber-500 text-slate-950 rounded-full flex items-center justify-center font-black text-xs shadow-lg border-2 border-white">
                      1
                    </div>
                  </div>
                </div>

                {drawHoverPos && (
                  (() => {
                    const minX = Math.min(drawStartPos.x, drawHoverPos.x);
                    const minY = Math.min(drawStartPos.y, drawHoverPos.y);
                    const w = Math.abs(drawHoverPos.x - drawStartPos.x);
                    const h = Math.abs(drawHoverPos.y - drawStartPos.y);
                    return (
                      <div
                        style={{
                          left: `${minX}%`,
                          top: `${minY}%`,
                          width: `${w}%`,
                          height: `${h}%`,
                        }}
                        className="absolute border-2 border-dashed border-amber-400 bg-amber-400/30 backdrop-blur-[1px] z-20 pointer-events-none transition-all duration-75 shadow-xl"
                      />
                    );
                  })()
                )}
              </>
            )}
              </>
            )}

            {/* MINIMALIST OR FULL TEXT BADGES OVERLAY */}
            {mapLayers.roomLabels && (viewMode === 'all' || viewMode === 'highlight') && (
              <>
                {layerDisplayRooms.map((room) => {
                  const isPassed = room.inspectionStatus === 'Đạt nghiệm thu';
                  const isFailed = room.inspectionStatus === 'Chưa đạt (Cần sửa)';
                  const isHovered = hoveredRoomId === room.id;
                  // Display the room's actual saved stages, not the obsolete frame/board fields.
                  const roomMapStages = getRoomMapStageLabels(room).map((label,index)=>room.subItems?.[index]?{...label,name:displayChild(room,room.subItems[index]).name||label.name}:label);
                  const hasMultipleStageCategories = new Set(roomMapStages.map(stage => stage.category).filter(Boolean)).size > 1;

                  // Compute center point for label positioning
                  let cx = room.x + room.width / 2;
                  let cy = room.y + room.height / 2;
                  if (room.points && room.points.length > 0) {
                    cx = room.points.reduce((acc, p) => acc + p.x, 0) / room.points.length;
                    cy = room.points.reduce((acc, p) => acc + p.y, 0) / room.points.length;
                  }

                  if (!showTextOverlay) {
                    // Minimalist Mode: Only render sleek room label badge OR hover tooltip!
                    return (
                      <React.Fragment key={room.id}>
                        {/* Sleek Minimal Room Name Badge at Center */}
                        <div
                          style={{ left: `${cx}%`, top: `${cy}%` }}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRoomSelectClick(e, room);
                          }}
                          onDoubleClick={(e) => {
                            if (isRoomCreationDrawing) return;
                            e.stopPropagation();
                            setSelectedRoomForEdit(room);
                            setIsRoomModalOpen(true);
                          }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-auto cursor-pointer transition-all ${
                            isHovered ? 'scale-110 z-30' : ''
                          }`}
                        >
                          <span style={{ transform: `scale(${roomLabelScalePercent / 100})`, transformOrigin: 'center' }} className={`max-w-[128px] sm:max-w-[180px] whitespace-normal break-words text-center leading-tight text-[9px] sm:text-[10px] font-extrabold px-2 py-0.5 rounded-xl shadow-md backdrop-blur-xs border inline-flex flex-wrap items-center justify-center gap-1 ${
                            isFailed
                              ? 'bg-rose-950/90 text-rose-200 border-rose-500'
                              : isPassed
                              ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500'
                              : 'bg-slate-950/85 text-slate-100 border-slate-600'
                          }`}>
                            {room.roomName}{lockedRoomIds.has(room.id) ? ' 🔒' : ''}
                            {isPassed && ' 🏆'}
                            {isFailed && ' ⚠️'}
                          </span>
                        </div>

                        {/* Hover Popover Tooltip for Clean Mode */}
                        {isHovered && selectedRoomForDragId !== room.id && !selectedRoomIds.includes(room.id) && (
                          <div
                            style={{ left: `${cx}%`, top: `${cy + 6}%` }}
                            className="absolute -translate-x-1/2 z-40 pointer-events-none bg-slate-950/95 text-white p-2 rounded-xl text-[10px] font-bold shadow-2xl border border-slate-700 backdrop-blur-md flex flex-col gap-1 w-[280px] max-w-[90vw] animate-in fade-in duration-150"
                          >
                            <div className="flex items-center justify-between text-amber-300 font-extrabold border-b border-slate-800 pb-1">
                              <span>{room.roomName}</span>
                              <span className="text-[9px]">
                                {isPassed ? '🏆 Đạt' : isFailed ? '⚠️ Sửa' : '⏳ Chờ'}
                              </span>
                            </div>
                            <div data-hnl-room-map-stage-list="true" className="flex flex-col gap-1 text-[10px] pt-0.5">
                              {roomMapStages.map((stage) => (
                                <div key={stage.key} data-hnl-room-map-stage-row="true" className="flex flex-col gap-0.5 rounded border border-slate-700/50 bg-slate-900/80 p-1.5">
                                  <div className="flex items-start gap-2">
                                    <span className="min-w-0 flex-1 break-words font-bold text-indigo-200" title={stage.name}>{stage.name}</span>
                                    <span className="shrink-0 whitespace-nowrap">TC: {getRoomMapConstructionIcon(stage.status)}</span>
                                    <span className={`shrink-0 whitespace-nowrap ${stage.inspectionStatus === 'Đạt nghiệm thu' ? 'text-emerald-300' : stage.inspectionStatus === 'Chưa đạt (Cần sửa)' ? 'text-rose-300' : 'text-slate-400'}`}>
                                      NT: {getRoomMapInspectionIcon(stage.inspectionStatus)}
                                    </span>
                                  </div>
                                  {hasMultipleStageCategories && stage.category && (
                                    <span className="break-words text-[9px] font-medium text-slate-400">{stage.category}</span>
                                  )}
                                  {stage.targetDate && (
                                    <div className="flex items-center justify-between gap-1 text-[9px] font-medium text-slate-400">
                                      <span>Hạn: {formatDateDDMMYYYY(stage.targetDate)}</span>
                                      {stage.status !== 'Đã hoàn thành' && new Date(stage.targetDate).getTime() - Date.now() <= 3 * 24 * 60 * 60 * 1000 && (
                                        <span className="font-bold text-amber-400">⚠️ Sắp đến</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </React.Fragment>
                    );
                  }

                  // Full Text Overlay Mode (If toggled on)
                  return (
                    <div
                      key={room.id}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRoomSelectClick(e, room);
                      }}
                      onDoubleClick={(e) => {
                        if (isRoomCreationDrawing) return;
                        e.stopPropagation();
                        setSelectedRoomForEdit(room);
                        setIsRoomModalOpen(true);
                      }}
                      style={{
                        left: `${cx}%`,
                        top: `${cy}%`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-auto cursor-pointer p-1 flex flex-col items-center gap-0.5 transition-all"
                    >
                      <div className="flex items-center gap-1">
                        <span style={{ transform: `scale(${roomLabelScalePercent / 100})`, transformOrigin: 'center' }} className="max-w-[128px] sm:max-w-[180px] whitespace-normal break-words text-center leading-tight font-extrabold text-[9px] sm:text-[10px] bg-black/85 text-white px-2 py-0.5 rounded-md shadow border border-white/20">
                          {room.roomName}{lockedRoomIds.has(room.id) ? ' 🔒' : ''}
                        </span>
                        {isPassed && (
                          <span className="bg-emerald-600 text-white text-[9px] font-extrabold px-1 rounded-full shadow">
                            🏆
                          </span>
                        )}
                        {isFailed && (
                          <span className="bg-rose-600 text-white text-[9px] font-extrabold px-1 rounded-full shadow">
                            ⚠️
                          </span>
                        )}
                      </div>
                      <div data-hnl-room-map-stage-badges="true" className="flex max-w-[260px] flex-wrap justify-center gap-1 text-[8px] font-bold">
                        {roomMapStages.map((stage) => (
                          <span
                            key={stage.key}
                            title={`${stage.category ? `${stage.category} · ` : ''}${stage.name} · TC: ${stage.status} · NT: ${stage.inspectionStatus || 'Chưa nghiệm thu'}`}
                            className={`max-w-full break-words rounded border px-1 py-0.5 ${
                              stage.inspectionStatus === 'Đạt nghiệm thu' ? 'border-emerald-500 bg-emerald-900 text-emerald-100'
                                : stage.inspectionStatus === 'Chưa đạt (Cần sửa)' ? 'border-rose-500 bg-rose-950 text-rose-100'
                                  : stage.status === 'Đã hoàn thành' ? 'border-blue-700 bg-blue-950 text-blue-200'
                                    : 'border-slate-700 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {stage.name}: {stage.inspectionStatus === 'Chưa đạt (Cần sửa)' || stage.inspectionStatus === 'Đạt nghiệm thu'
                              ? getRoomMapInspectionIcon(stage.inspectionStatus)
                              : getRoomMapConstructionIcon(stage.status)}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {/* MODE 2: DEFECT PIN OVERLAYS */}
            {mapLayers.defects && (viewMode === 'all' || viewMode === 'defect') && (
              <>
                {mapFloorDefects.map((defect) => {
                  const isResolved = defect.status === 'Đã nghiệm thu' || defect.status === 'Đã khắc phục';
                  const isSevere = defect.severity === 'Nghiêm trọng';
                  const shortDefectCode = getDefectShortCode(defect.id);
                  // Spread markers that are almost on top of each other on mobile.
                  const nearby = mapFloorDefects
                    .filter((other) => Math.hypot(Number(other.x) - Number(defect.x), Number(other.y) - Number(defect.y)) <= 2.2)
                    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
                  const clusterIndex = Math.max(0, nearby.findIndex((item) => item.id === defect.id));
                  const x = Number(defect.x) || 0;
                  const y = Number(defect.y) || 0;
                  let markerX: number;
                  let markerY: number;
                  if (nearby.length > 1) {
                    const angle = (Math.PI * 2 * clusterIndex) / nearby.length;
                    const spread = Math.min(4.2, 2.8 + nearby.length * 0.24);
                    markerX = Math.max(2.5, Math.min(97.5, x + Math.cos(angle) * spread));
                    markerY = Math.max(2.5, Math.min(97.5, y + Math.sin(angle) * spread));
                  } else {
                    // Keep the real dot visible even for a single Defect; the label is offset
                    // and connected by a short leader instead of covering the real position.
                    const dx = x > 84 ? -3.6 : 3.6;
                    const dy = y < 12 ? 2.5 : -2.5;
                    markerX = Math.max(2.5, Math.min(97.5, x + dx));
                    markerY = Math.max(2.5, Math.min(97.5, y + dy));
                  }
                  const pinColor = isResolved ? '#10b981' : isSevere ? '#e11d48' : '#f59e0b';
                  // Keep the real dot/leader compact as the drawing zooms, but keep the text
                  // badge close to the Căn / Phòng label size. The old implementation applied
                  // the same 55% scale to the badge at high zoom, which made DF-xx unreadable
                  // around 500-700%. SVG geometry still compensates strongly; the label only
                  // shrinks gently (minimum 92%) because it already uses screen-pixel sizing.
                  const defectVisualScale = Math.max(0.55, Math.min(1, 1 / Math.sqrt(Math.max(1, zoomScale))));
                  const defectLabelScale = Math.max(0.82, Math.min(1, 1 / Math.pow(Math.max(1, zoomScale), 0.06)));
                  const svgZoomCompensation = defectVisualScale / Math.max(1, zoomScale);

                  return (
                    <React.Fragment key={defect.id}>
                      <svg
                        className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <line
                          x1={x}
                          y1={y}
                          x2={markerX}
                          y2={markerY}
                          stroke={pinColor}
                          strokeWidth={0.22 * svgZoomCompensation}
                          opacity="0.82"
                        />
                        <circle
                          cx={x}
                          cy={y}
                          r={0.78 * svgZoomCompensation}
                          fill="white"
                          stroke={pinColor}
                          strokeWidth={0.25 * svgZoomCompensation}
                        />
                        <circle cx={x} cy={y} r={0.30 * svgZoomCompensation} fill={pinColor} />
                      </svg>
                      {/* Existing Defect always wins hit-testing over room regions/drag handles.
                          The visible SVG dot stays presentation-only; this screen-size hit target
                          sits on the REAL defect coordinate so clicking inside a room never selects
                          or moves the room by mistake. */}
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          if (tryHandleDefectPlacementEvent(e)) return;
                          e.stopPropagation();
                          setActiveDefectDetail(defect);
                        }}
                        style={{ left: `${x}%`, top: `${y}%`, touchAction: 'manipulation' }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-auto w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-transparent cursor-pointer"
                        aria-label={`Mở Defect ${shortDefectCode}`}
                        title={`${shortDefectCode} · ${defect.category} · Tạo: ${defect.createdAt ? formatDateDDMMYYYY(defect.createdAt) : 'Chưa ghi nhận'}${defect.description ? ` · ${defect.description}` : ''}`}
                      />
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          if (tryHandleDefectPlacementEvent(e)) return;
                          e.stopPropagation();
                          setActiveDefectDetail(defect);
                        }}
                        style={{ left: `${markerX}%`, top: `${markerY}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer z-50 pointer-events-auto transition-transform hover:scale-110 active:scale-105"
                        title={`${shortDefectCode} · ${defect.category} · Tạo: ${defect.createdAt ? formatDateDDMMYYYY(defect.createdAt) : 'Chưa ghi nhận'}${defect.description ? ` · ${defect.description}` : ''}`}
                      >
                        <div
                          style={{
                            transform: `scale(${defectLabelScale * defectLabelScalePercent / 100})`,
                            transformOrigin: 'center',
                          }}
                          className={`h-5 min-w-6 px-1.5 rounded-lg flex items-center justify-center text-white font-extrabold text-[8px] sm:text-[9px] leading-none shadow border border-white/90 whitespace-nowrap ${
                            isResolved
                              ? 'bg-emerald-500'
                              : isSevere
                              ? 'bg-rose-600'
                              : 'bg-amber-500'
                          }`}
                        >
                          {shortDefectCode}{lockedDefectIds.has(defect.id) ? ' 🔒' : ''}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}

                {/* Pin indicator on click */}
                {pinPos && (
                  <div
                    style={{ left: `${pinPos.x}%`, top: `${pinPos.y}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-30"
                  >
                    <div className="w-8 h-8 rounded-full bg-blue-600/80 border-2 border-white animate-ping flex items-center justify-center text-white font-bold text-xs">
                      🎯
                    </div>
                  </div>
                )}

                {/* Compact Floating Paste & Position Action Target Popover */}
                {canManageStructure && clickChoicePos && (
                  <div
                    style={{
                      left: `clamp(105px, ${clickChoicePos.x}%, calc(100% - 105px))`,
                      top: `clamp(115px, ${clickChoicePos.y}%, calc(100% - 115px))`,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-auto bg-slate-950/95 text-white p-2.5 rounded-2xl shadow-2xl border border-indigo-500/80 backdrop-blur-md flex flex-col gap-2 min-w-[190px] animate-in zoom-in-95 duration-150"
                  >
                    <div className="flex items-center justify-between border-b border-slate-800 pb-1 text-[11px] font-extrabold text-amber-300">
                      <span>🎯 Vị trí ({clickChoicePos.x}%, {clickChoicePos.y}%)</span>
                      <button 
                        type="button"
                        onClick={() => setClickChoicePos(null)} 
                        className="text-slate-400 hover:text-white font-black px-1 text-xs"
                      >
                        ✕
                      </button>
                    </div>

                    {copiedRoomsState.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePasteRoom(clickChoicePos.x, clickChoicePos.y, false)}
                          className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all border border-indigo-400 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Dán thường (tạo bản sao)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePasteRoom(clickChoicePos.x, clickChoicePos.y, true)}
                          className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all border border-emerald-400 cursor-pointer"
                          title="Giữ nguyên tên gốc, ghi đè/cập nhật nếu trùng tên"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Dán đè (giữ nguyên tên)</span>
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={async () => {
                          setDrawTool('2point');
                          setDrawStartPos(clickChoicePos);
                          setDrawHoverPos(clickChoicePos);
                          setClickChoicePos(null);
                        }}
                        className="py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg flex items-center justify-center gap-1 font-extrabold"
                      >
                        <Sparkles className="w-3 h-3" />
                        Vẽ vùng
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setSelectedRoomForEdit(null);
                          setNewRoomClickPos(clickChoicePos);
                          setNewRoomRect({ x: clickChoicePos.x, y: clickChoicePos.y, width: 30, height: 20 });
                          setClickChoicePos(null);
                          setIsRoomModalOpen(true);
                        }}
                        className="py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg flex items-center justify-center gap-1"
                      >
                        <Building2 className="w-3 h-3 text-indigo-400" />
                        Thêm Căn / Phòng
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
                    {isRoomCreationDrawing && objectSnapEnabled && objectSnapPreview && (
                      <div data-hnl-osnap-marker={objectSnapPreview.kind}
                        style={{ left: `${objectSnapPreview.point.x}%`, top: `${objectSnapPreview.point.y}%` }}
                        className="absolute z-[61] pointer-events-none -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-emerald-400 bg-slate-950/70"
                        aria-hidden="true" />
                    )}
                    {/* Exclusive drawing hit-surface: pointer events bubble to imageContainer's
                        existing draw/pan handlers; existing rooms, labels, handles and
                        Defect pins below remain visible but cannot take the click. */}
                    {isRoomCreationDrawing && (
                      <div data-hnl-exclusive-room-draw="true"
                        className="absolute inset-0 z-[60] pointer-events-auto cursor-crosshair bg-transparent"
                        aria-label="Vùng vẽ căn/phòng, không chọn đối tượng đã có" />
                    )}
                  </div>
                </div>
            </div>
          </div>

          {/* Hint text */}
          <p className="text-[10px] text-slate-500 text-center italic">
            {viewMode === 'highlight'
              ? (isRoomPinPlacementMode
                ? '📍 Đang tạo căn mới: chạm vị trí muốn đặt căn; bấm “Hủy đặt căn” để thoát.'
                : '💡 Chạm mặt bằng để xem/kéo; chỉ tạo căn khi bấm “Tạo căn mới” rồi chọn vị trí. Công cụ vẽ vùng vẫn hoạt động riêng.')
              : viewMode === 'defect'
              ? '💡 Bấm “Thêm Defect” rồi chạm đúng vị trí cần ghim; bấm mã Defect để xem chi tiết.'
              : '💡 Mặt bằng tổng hợp đang hiển thị cả Căn / Phòng thi công và vị trí Defect.'}
          </p>
        </div>
      )}

      {/* SECTION FOR HIGHLIGHT MODE: ROOM PROGRESS DASHBOARD & LIST */}
      {(viewMode === 'highlight' || viewMode === 'all') && (
        <div className="space-y-3">
          {emptyCategoryLinks.length > 0 && (
            <details data-hnl-empty-category-links="true" className="group/empty-category-links rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-bold [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">Liên kết chưa sử dụng ({emptyCategoryLinks.length}) · KL 0, không có công đoạn</span>
                <ChevronDown className="hnl-disclosure-chevron h-3.5 w-3.5 shrink-0 group-open/empty-category-links:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-1">Tách khỏi thống kê thi công; chưa xóa dữ liệu. ADMIN có thể gỡ từng liên kết sau khi kiểm tra.</p>
              {emptyCategoryLinks.map(({room, request}) => (
                <div key={JSON.stringify([room.id,request.catalogId])} className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span>{room.roomName} · {request.category}</span>
                  {canManageStructure && onDetachEmptyRoomCategory && <button type="button" data-hnl-empty-category-detach={request.catalogId} disabled={detachingEmptyCategory} onClick={() => void detachEmptyCategory(request, room.roomName)} className="rounded-md px-2 py-1 font-bold text-rose-700 border border-rose-200 bg-white disabled:opacity-50">Gỡ khỏi phòng</button>}
                </div>
              ))}
            </details>
          )}
          {/* Progress summary: prefer real dynamic work categories; keep legacy Khung/Tấm only for old records. */}
          {floorCategorySummary.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {floorCategorySummary.map((stat) => {
                const workPercent = stat.roomCount > 0 ? Math.round((stat.workDoneCount / stat.roomCount) * 100) : 0;
                const inspectionPercent = stat.roomCount > 0 ? Math.round((stat.inspectedCount / stat.roomCount) * 100) : 0;
                const childQuantities = floorChildQuantitySummaries.get(stat.name);
                const volumeText = (Object.entries(stat.volumeByUnit) as Array<[string, number]>)
                  .map(([unit, value]) => `${formatDecimal(value)} ${unit}`)
                  .join(' + ');
                return (
                  <div key={stat.name} data-hnl-active-floor-category-card={stat.name} className="bg-indigo-50/70 p-2.5 rounded-2xl border border-indigo-200/80 shadow-2xs space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-extrabold text-indigo-950 text-[11px] leading-snug break-words">{stat.name}</span>
                      <span className="text-[10px] bg-white text-indigo-700 px-1.5 py-0.5 rounded-md font-black border border-indigo-200 shrink-0">{workPercent}%</span>
                    </div>
                    {volumeText && <div className="text-[10px] text-indigo-700 font-extrabold">KL: {volumeText}</div>}
                    <div className="grid grid-cols-2 gap-1 text-[10px] pt-1 border-t border-indigo-200/60">
                      <div>
                        <span className="text-indigo-500 block">Thi công:</span>
                        <strong className="text-indigo-950">{stat.workDoneCount}/{stat.roomCount} Căn / Phòng</strong>
                      </div>
                      <div>
                        <span className="text-emerald-600 block">Nghiệm thu:</span>
                        <strong className="text-emerald-800">{stat.inspectedCount}/{stat.roomCount} ({inspectionPercent}%)</strong>
                      </div>
                    </div>
                    {stat.totalSteps > 0 && (
                      <div className="text-[9.5px] text-slate-500 font-medium">Công đoạn: {stat.doneSteps}/{stat.totalSteps} xong · {stat.inspectedSteps}/{stat.totalSteps} đạt NT</div>
                    )}
                    {childQuantities && (
                      <details className="group/child-summary mt-1 border-t border-indigo-200/60 pt-1.5 text-[11px] leading-4" data-hnl-child-quantity-summary="true">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-indigo-800 [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0">Tổng KL hạng mục con{childQuantities.rows.length ? ` (${childQuantities.rows.length})` : ''}</span>
                          <ChevronDown className="hnl-disclosure-chevron h-3.5 w-3.5 shrink-0 group-open/child-summary:rotate-180" aria-hidden="true" />
                        </summary>
                        {displayCatalog?.scope===displayScope&&displayCatalog.source==='offline'&&<p className="mt-1 text-slate-500">Danh mục đã lưu offline</p>}
                        {childQuantities.ambiguousCategory ? <p className="mt-1 text-amber-800">Trùng tên hạng mục chính khác mã; không gộp KL con.</p> : (
                          <ul className="mt-1 space-y-1">
                            {childQuantities.rows.map(row => <li key={row.key} className="flex justify-between gap-2 rounded bg-white/70 px-2 py-1">
                              <span className="min-w-0 break-words">{row.name}</span>
                              <strong className="shrink-0 tabular-nums">{formatDecimal(row.quantity)} {row.unit}</strong>
                            </li>)}
                          </ul>
                        )}
                        {childQuantities.unresolved > 0 && <p className="mt-1 text-amber-800">{childQuantities.unresolved} dòng chưa cộng vì thiếu thông tin hoặc trùng mã có dữ liệu khác nhau.</p>}
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          ) : operationalWorkCategoryCatalog.hasCatalog ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500" data-hnl-empty-active-floor-categories="true">Không có hạng mục chính đang hoạt động trên tầng này.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="bg-emerald-50/90 p-2.5 rounded-2xl border border-emerald-200/90 shadow-2xs space-y-1">
                <div className="flex items-center justify-between font-extrabold text-emerald-900">
                  <span className="flex items-center gap-1 text-[11px]">🏗️ Khung trần (dữ liệu cũ)</span>
                  <span className="text-[10px] bg-emerald-200/80 text-emerald-900 px-1.5 py-0.5 rounded-md font-black">{roomSummary.frameInspectPercent}% đạt</span>
                </div>
                <div className="text-[10px] text-emerald-800">Thi công xong: <strong>{roomSummary.frameDone}/{roomSummary.total}</strong> · Đạt NT: <strong>{roomSummary.frameInspectPassed}/{roomSummary.total}</strong></div>
              </div>
              <div className="bg-blue-50/90 p-2.5 rounded-2xl border border-blue-200/90 shadow-2xs space-y-1">
                <div className="flex items-center justify-between font-extrabold text-blue-900">
                  <span className="flex items-center gap-1 text-[11px]">📄 Tấm thạch cao (dữ liệu cũ)</span>
                  <span className="text-[10px] bg-blue-200/80 text-blue-900 px-1.5 py-0.5 rounded-md font-black">{roomSummary.boardInspectPercent}% đạt</span>
                </div>
                <div className="text-[10px] text-blue-800">Thi công xong: <strong>{roomSummary.boardDone}/{roomSummary.total}</strong> · Đạt NT: <strong>{roomSummary.boardInspectPassed}/{roomSummary.total}</strong></div>
              </div>
              <div className="bg-amber-50/90 p-2.5 rounded-2xl border border-amber-200/90 shadow-2xs space-y-1">
                <div className="flex items-center justify-between font-extrabold text-amber-900">
                  <span className="flex items-center gap-1 text-[11px]">🏆 Nghiệm thu hoàn thiện</span>
                  <span className="text-[10px] bg-amber-200/80 text-amber-950 px-1.5 py-0.5 rounded-md font-black">{roomSummary.inspectPercent}%</span>
                </div>
                <div className="text-[10px] text-amber-800">Đạt tổng: <strong>{roomSummary.inspectedPassed}/{roomSummary.total} Căn / Phòng</strong></div>
              </div>
            </div>
          )}

          {/* Room Cards List */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="03" aria-label="Căn / phòng trên tầng">
        <span className="hnl-pc-v3-section-index">03</span>
        <div className="hnl-pc-v3-section-copy"><strong>Căn / phòng trên tầng</strong><small>Tra cứu nghiệm thu theo từng căn đang hiển thị.</small></div>
      </div>

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-indigo-600" />
                Nghiệm thu từng Căn / Phòng ({floorRooms.length})
              </h3>

            </div>

            {floorRooms.length === 0 ? (
              <div className="bg-white rounded-2xl p-6 text-center text-slate-400 text-xs border border-dashed border-slate-300">
                Chưa có Căn / Phòng nào trên mặt bằng này. Hãy dùng công cụ vẽ để tạo vùng highlight!
              </div>
            ) : (
              <>
                {/* Quick Sort Controls */}
                {/* Presentation only: sorting, selection and expansion keep their existing state. */}
                <QuickViewSortToolbar itemCount={floorRooms.length} viewMinItems={1} stacked className="mb-2.5"
                  view={<div data-hnl-room-view-actions="true" className="flex min-w-0 flex-wrap items-center gap-2">
                    <QuickViewBar labels={ROOM_VIEW_LABELS} value={roomListView} onChange={setRoomListView} ariaLabel="Kiểu hiển thị Căn / Phòng"/>
                    <div data-hnl-room-expanded-actions="true" className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={collapseAllRooms}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50 active:scale-95 transition"
                    title="Thu gọn nhanh toàn bộ Căn / Phòng"
                  >
                    <ChevronsUp className="w-3.5 h-3.5 text-indigo-500" />
                    Thu gọn tất cả
                  </button>
                  <button
                    type="button"
                    onClick={expandAllRooms}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50 active:scale-95 transition"
                    title="Mở nhanh toàn bộ Căn / Phòng"
                  >
                    <ChevronsDown className="w-3.5 h-3.5 text-indigo-500" />
                    Mở rộng tất cả
                  </button>
                    </div>
                  </div>}
                  sort={<QuickSortBar
                  itemCount={floorRooms.length}
                  options={[
                    { key: 'name', label: 'Tên Căn / Phòng', kind: 'alpha' },
                    { key: 'createdAt', label: 'Ngày tạo', kind: 'date', defaultOrder: 'desc' },
                    { key: 'updatedAt', label: 'Ngày chỉnh sửa', kind: 'date', defaultOrder: 'desc' },
                  ]}
                  activeKey={roomSortBy === 'manual' ? null : roomSortBy}
                  order={roomSortOrder}
                  onChange={(key, order) => { setRoomSortBy(key); setRoomSortOrder(order); }}
                  onToggleOrder={() => setRoomSortOrder((order) => order === 'asc' ? 'desc' : 'asc')}
                  onReset={() => { setRoomSortBy('manual'); setRoomSortOrder('asc'); }}
                  resetLabel="Thứ tự thủ công"
                />}/>

                {/* Bulk structural actions are ADMIN-only. */}
                {canManageStructure && (
                <div className="flex items-center justify-between bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs gap-2 mb-2">
                  <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={floorRooms.length > 0 && floorRooms.every(item => selectedApartmentIds.includes(item.id))}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedApartmentIds(prev => Array.from(new Set([...prev, ...floorRooms.map(item => item.id)])));
                        } else {
                          setSelectedApartmentIds(prev => prev.filter(id => !floorRooms.some(item => item.id === id)));
                        }
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>Chọn tất cả Căn / Phòng ({floorRooms.length})</span>
                  </label>

                  <div className="flex items-center gap-3 justify-end">
                    {selectedApartmentIds.some(id => floorRooms.some(item => item.id === id)) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const idsToDelete = selectedApartmentIds.filter(id => floorRooms.some(item => item.id === id));
                          if (await confirmAsync(`Bạn có chắc muốn xóa ${idsToDelete.length} Căn / Phòng đã chọn?`)) {
                            if (onDeleteMultipleRoomProgress) {
                              onDeleteMultipleRoomProgress(idsToDelete);
                            } else {
                              idsToDelete.forEach(id => onDeleteRoomProgress(id));
                            }
                            setSelectedApartmentIds(prev => prev.filter(id => !idsToDelete.includes(id)));
                          }
                        }}
                        className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Xóa đã chọn ({selectedApartmentIds.filter(id => floorRooms.some(item => item.id === id)).length})
                      </button>
                    )}
                  </div>
                </div>
                )}

                <div data-hnl-room-list-view={roomListView} className={roomListView === 'large' ? 'grid grid-cols-1 lg:grid-cols-2 gap-3 items-start' : 'grid min-w-0 grid-cols-1 gap-1.5 items-start'}>
                <OperationalViewRows details={roomListView==='details'} label="Bảng chi tiết Căn / Phòng" columns={['Chọn','STT','Căn / Phòng','Hạng mục chính','Hạng mục con','Khối lượng','Thao tác']}>
                {sortedFloorRooms.map((room, index) => {
                  const roomExpanded = expandedRoomIds.has(room.id);
                  const operationalSubItems = getOperationalRoomSubItems(room);
                  const roomSubItemCount = operationalSubItems.length;
                  const roomCategoryNames = new Set<string>();
                  Object.keys(room.categoryVolumes || {}).forEach((rawName) => {
                    const resolved = resolveOperationalCategoryKey(room, rawName);
                    if (resolved && !isEmptyCategoryLink(room, resolved)) roomCategoryNames.add(resolved);
                  });
                  operationalSubItems.forEach((sub) => {
                    const resolved = resolveOperationalSubCategory(room, sub);
                    if (resolved) roomCategoryNames.add(resolved);
                  });
                  const primaryResolvedCategory = resolveOperationalCategoryName(room.workCategory, room.workCategoryId);
                  if (primaryResolvedCategory) roomCategoryNames.add(primaryResolvedCategory);
                  const roomCategoryCount = roomCategoryNames.size;
                  const roomSubItemsByCategory = new Map<string, RoomSubItem[]>();
                  if (roomExpanded) for (const sub of operationalSubItems) {
                    const name = resolveOperationalSubCategory(room, sub);
                    if (!name) continue;
                    const group = roomSubItemsByCategory.get(name);
                    if (group) group.push(sub);
                    else roomSubItemsByCategory.set(name, [sub]);
                  }
                  const displayedRoomCategories = orderRoomCategories(
                    [...roomSubItemsByCategory.keys()], room.categoryOrder,
                    name => roomFormulaCategoryKey(name, workVolumes, room.floorId, name),
                  );
                  const roomVolumeByUnit: Record<string, number> = {};
                  const categoryUnitMax = new Map<string, { value: number; unit: string }>();
                  Object.entries(room.categoryVolumes || {}).forEach(([rawCategoryName, value]) => {
                    const resolved = resolveOperationalCategoryKey(room, rawCategoryName);
                    if (!resolved || isEmptyCategoryLink(room, resolved)) return;
                    const unit = room.categoryVolumeUnits?.[rawCategoryName] || room.volumeUnit || 'm²';
                    const previous = categoryUnitMax.get(resolved);
                    const nextValue = Number(value) || 0;
                    if (!previous || nextValue > previous.value) categoryUnitMax.set(resolved, { value: nextValue, unit });
                  });
                  categoryUnitMax.forEach(({ value, unit }) => {
                    roomVolumeByUnit[unit] = (roomVolumeByUnit[unit] || 0) + value;
                  });
                  if (categoryUnitMax.size === 0 && primaryResolvedCategory && Number(room.workVolume || 0) > 0) {
                    roomVolumeByUnit[room.volumeUnit || 'm²'] = Number(room.workVolume || 0);
                  }
                  const roomVolumeSummary = Object.entries(roomVolumeByUnit)
                    .filter(([, value]) => value > 0)
                    .map(([unit, value]) => `${formatDecimal(value)} ${unit}`)
                    .join(' + ');

                  const roomCard=(
                  <div
                    key={room.id}
                    data-hnl-active-floor-room-card={roomListView==='details'?undefined:room.id}
                    draggable={canManageStructure && roomSortBy === 'manual'}
                    onDragStart={(e) => {
                      if (roomSortBy !== 'manual') return;
                      e.dataTransfer.setData('text/plain', room.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.currentTarget.classList.add('opacity-40');
                    }}
                    onDragEnd={(e) => {
                      e.currentTarget.classList.remove('opacity-40');
                    }}
                    onDragOver={(e) => {
                      if (roomSortBy !== 'manual') return;
                      e.preventDefault();
                    }}
                    onDrop={(e) => {
                      if (roomSortBy !== 'manual') return;
                      e.preventDefault();
                      const draggedId = e.dataTransfer.getData('text/plain');
                      if (draggedId && draggedId !== room.id) {
                        const draggedIndex = sortedFloorRooms.findIndex(r => r.id === draggedId);
                        const targetIndex = sortedFloorRooms.findIndex(r => r.id === room.id);
                        if (draggedIndex !== -1 && targetIndex !== -1) {
                          const updated = [...sortedFloorRooms];
                          const [removed] = updated.splice(draggedIndex, 1);
                          updated.splice(targetIndex, 0, removed);
                          if (onReorderRoomProgressList) {
                            onReorderRoomProgressList(updated);
                          }
                        }
                      }
                    }}
                    className={`min-w-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-colors ${roomListView === 'large' ? 'p-3.5 space-y-2.5' : 'p-2 space-y-1.5'} ${
                      roomSortBy === 'manual' ? 'hover:bg-slate-50/40 select-none' : ''
                    }`}
                  >
                    {/* Card Header: Room Name + Badges */}
                    {roomListView!=='details' && <div className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 ${roomListView === 'large' ? 'pb-2.5 mb-2.5' : 'pb-1.5 mb-1.5'}`}>
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0 w-full sm:flex-1">
                        {canManageStructure && (
                          <input
                            type="checkbox"
                            checked={selectedApartmentIds.includes(room.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedApartmentIds(prev => [...prev, room.id]);
                              } else {
                                setSelectedApartmentIds(prev => prev.filter(id => id !== room.id));
                              }
                            }}
                            className="w-4 h-4 mt-1 sm:mt-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0 transition-colors"
                            aria-label={`Chọn ${room.roomName}`}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="block font-bold text-sm text-slate-800 whitespace-normal break-words leading-snug" title={room.roomName}>
                            {room.roomName}
                          </span>
                        </div>
                        <button aria-expanded={roomExpanded}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRoomExpanded(room.id);
                          }}
                          className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 transition"
                          title={roomExpanded ? 'Thu gọn Căn / Phòng' : 'Mở rộng Căn / Phòng'}
                          aria-label={roomExpanded ? 'Thu gọn Căn / Phòng' : 'Mở rộng Căn / Phòng'}
                        >
                          <ChevronDown data-open={roomExpanded} className="hnl-disclosure-chevron w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-between sm:justify-end shrink-0">
                        {canManageStructure && roomSortBy === 'manual' && (
                          <MoveOrderControls
                            showDragHandle
                            disableUp={index === 0}
                            disableDown={index === sortedFloorRooms.length - 1}
                            onMoveUp={() => {
                              const updated = [...sortedFloorRooms];
                              const idx = updated.findIndex(r => r.id === room.id);
                              if (idx > 0) {
                                [updated[idx - 1], updated[idx]] = [updated[idx], updated[idx - 1]];
                                if (onReorderRoomProgressList) onReorderRoomProgressList(updated);
                              }
                            }}
                            onMoveDown={() => {
                              const updated = [...sortedFloorRooms];
                              const idx = updated.findIndex(r => r.id === room.id);
                              if (idx !== -1 && idx < updated.length - 1) {
                                [updated[idx], updated[idx + 1]] = [updated[idx + 1], updated[idx]];
                                if (onReorderRoomProgressList) onReorderRoomProgressList(updated);
                              }
                            }}
                            className="shrink-0"
                            label="Sắp xếp thứ tự Căn / Phòng"
                          />
                        )}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            onClick={async () => {
                              setSelectedRoomForEdit(room);
                              setIsRoomModalOpen(true);
                            }}
                            className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100/80 px-2.5 py-1.5 rounded-lg border border-indigo-200/60 transition-all flex items-center gap-1 cursor-pointer shadow-3xs active:scale-95"
                            title={canManageStructure ? 'Sửa Căn / Phòng và hạng mục thi công' : 'Cập nhật tiến độ, nghiệm thu và ghi chú hiện trường'}
                            aria-label={canManageStructure ? `Sửa Căn / Phòng ${room.roomName}` : `Cập nhật tiến độ Căn / Phòng ${room.roomName}`}
                          >
                            <Pencil className="w-3.5 h-3.5 text-indigo-700" />
                            <span>{canManageStructure ? 'Sửa' : 'Cập nhật'}</span>
                          </button>

                          {canManageStructure && (
                            <button
                              type="button"
                              onClick={() => setDeletingRoomTarget({ id: room.id, name: room.roomName })}
                              className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100/80 px-2.5 py-1.5 rounded-lg border border-rose-200/60 transition-all flex items-center gap-1 cursor-pointer shadow-3xs active:scale-95"
                              title="Xóa Căn / Phòng / vùng highlight này"
                              aria-label={`Xóa Căn / Phòng ${room.roomName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                              <span>Xóa</span>
                            </button>
                          )}
                        </div>

                        {/* Deleted redundant overall inspection status badge */}
                      </div>
                    </div>}
                    {roomListView==='large'&&!roomExpanded&&<div data-hnl-room-card-summary="true" className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2"><b>{roomCategoryCount}</b> hạng mục chính</div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2"><b>{roomSubItemCount}</b> hạng mục con</div>
                      {roomVolumeSummary&&<div className="col-span-2 rounded-lg bg-indigo-50 p-2 font-semibold text-indigo-700">{roomVolumeSummary}</div>}
                      {room.notes&&<div className="col-span-2 break-words text-slate-600">{room.notes}</div>}
                    </div>}
                    {roomExpanded ? (
                      <>
                    {/* Sub-Items or Dual Grid */}
                    {operationalSubItems.length > 0 ? (
                      <div className="space-y-3">
                        {displayedRoomCategories.map((catName, catIdx) => {
                          const subs = orderRoomChildren<RoomSubItem>(roomSubItemsByCategory.get(catName) || [], room.childItemOrder);
                          return (
                            <div key={`${catName}-${catIdx}`} className="space-y-2 border border-slate-100 bg-slate-50/50 p-2.5 rounded-xl">
                              {/* Group Header */}
                              <div className="flex items-center justify-between border-b border-slate-200/60 pb-1.5 mb-1 text-xs gap-2">
                                <button aria-expanded={!collapsedRoomCategoryKeys.has(`${room.id}::${catName}`)}
                                  type="button"
                                  onClick={() => toggleRoomCategoryCollapsed(room.id, catName)}
                                  className="min-w-0 font-extrabold text-slate-800 flex items-center gap-1 text-left hover:text-indigo-700 transition"
                                  title={collapsedRoomCategoryKeys.has(`${room.id}::${catName}`) ? 'Mở hạng mục chính' : 'Thu gọn hạng mục chính'}
                                >
                                  <ChevronDown data-open={!collapsedRoomCategoryKeys.has(`${room.id}::${catName}`)} className="hnl-disclosure-chevron w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">{catName}</span>
                                  <span className="text-[9px] font-bold text-slate-400 shrink-0">({subs.length})</span>
                                </button>
                                {room.categoryVolumes?.[catName] !== undefined && room.categoryVolumes[catName] !== null && (
                                  <span className="text-[11px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded shrink-0">
                                    {formatDecimal(room.categoryVolumes[catName])} {room.categoryVolumeUnits?.[catName] || room.volumeUnit || 'm²'}
                                  </span>
                                )}
                              </div>

                              {/* Group Content */}
                              {!collapsedRoomCategoryKeys.has(`${room.id}::${catName}`) && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                {subs.map((sub, idx) => (
                                  <div key={`${sub.id || 'sub'}-${idx}`} className="bg-white p-2 rounded-xl border border-slate-200/80 space-y-1.5">
                                    <div className="flex flex-col gap-1">
                                      <div className="min-w-0 break-words font-bold text-[11px] text-slate-800">#{idx + 1}. {displayChild(room,sub).name}</div>
                                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                        {sub.workVolume !== undefined && sub.workVolume !== null && (
                                          <span data-hnl-room-subitem-quantity="true" className="max-w-full rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 break-words">
                                            KL: {formatDecimal(sub.workVolume)} {displayChild(room,sub).unit || 'Chưa rõ ĐVT'}
                                          </span>
                                        )}
                                        {sub.assignedTeam && (
                                          <span data-hnl-room-subitem-team="true" title={sub.assignedTeam} className="min-w-0 max-w-full break-words text-[10px] font-semibold text-slate-600">👷 {sub.assignedTeam}</span>
                                        )}
                                      </div>
                                    </div>
                                    <div data-hnl-pc-v37-room-card-status="outer" className="grid grid-cols-2 gap-1 text-[10px]">
                                      <span className={`py-1 px-1.5 rounded-lg font-bold border text-center ${
                                        sub.status === 'Đã hoàn thành'
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : sub.status === 'Đang làm'
                                          ? 'bg-amber-500 text-white border-amber-500'
                                          : 'bg-white text-slate-600 border-slate-200'
                                      }`}>
                                        {sub.status === 'Đã hoàn thành' ? '✅ Xong' : sub.status === 'Đang làm' ? '🚧 Đang làm' : '⏳ Chưa làm'}
                                      </span>
                                      <span className={`py-1 px-1.5 rounded-lg font-black border text-center ${
                                        sub.inspectionStatus === 'Đạt nghiệm thu'
                                          ? 'bg-emerald-700 text-white border-emerald-700'
                                          : sub.inspectionStatus === 'Chưa đạt (Cần sửa)'
                                          ? 'bg-rose-600 text-white border-rose-600'
                                          : 'bg-white text-slate-700 border-slate-200'
                                      }`}>
                                        {sub.inspectionStatus === 'Đạt nghiệm thu' ? '🏆 Đạt NT' : sub.inspectionStatus === 'Chưa đạt (Cần sửa)' ? '⚠️ Lỗi NT' : '⏳ Chờ NT'}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : operationalWorkCategoryCatalog.hasCatalog && roomCategoryCount === 0 ? (
                      <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium">
                        Căn / Phòng này chưa được gán hạng mục đang hoạt động. Dữ liệu hạng mục đã xóa (nếu có) vẫn được giữ trong cache/lịch sử nhưng không hiển thị như hạng mục thi công hiện hành.
                      </div>
                    ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {/* HẠNG MỤC KHUNG TRẦN */}
                      <div className="bg-slate-50 p-2 rounded-xl border border-slate-200/80 space-y-1.5">
                        <div className="flex items-center justify-between font-bold text-[11px] text-emerald-900">
                          <span>🏗️ Khung Trần:</span>
                        </div>

                        <div data-hnl-pc-v37-room-card-status="outer" className="grid grid-cols-2 gap-1 text-[10px]">
                          <button
                            type="button"
                            onClick={(e) => handleCycleFrame(e, room)}
                            className={`py-1 px-1.5 rounded-lg font-bold transition-all border text-center ${
                              room.frameStatus === 'Đã hoàn thành'
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                : room.frameStatus === 'Đang làm'
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                            title="Bấm để chuyển trạng thái thi công Khung"
                          >
                            Thi công: {room.frameStatus === 'Đã hoàn thành' ? '✅ Xong Khung' : room.frameStatus === 'Đang làm' ? '🚧 Đang làm' : '⏳ Chưa làm'}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleCycleFrameInspection(e, room)}
                            className={`py-1 px-1.5 rounded-lg font-black transition-all border text-center ${
                              room.frameInspectionStatus === 'Đạt nghiệm thu'
                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                : room.frameInspectionStatus === 'Chưa đạt (Cần sửa)'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                            title="Bấm để chuyển kết quả nghiệm thu khung trần"
                          >
                            NT Khung: {room.frameInspectionStatus === 'Đạt nghiệm thu' ? '🏆 Đạt' : room.frameInspectionStatus === 'Chưa đạt (Cần sửa)' ? '⚠️ Sửa' : '⏳ Chờ'}
                          </button>
                        </div>
                      </div>

                      {/* HẠNG MỤC TẤM TRẦN */}
                      <div className="bg-slate-50 p-2 rounded-xl border border-slate-200/80 space-y-1.5">
                        <div className="flex items-center justify-between font-bold text-[11px] text-blue-900">
                          <span>📄 Tấm Trần:</span>
                        </div>

                        <div data-hnl-pc-v37-room-card-status="outer" className="grid grid-cols-2 gap-1 text-[10px]">
                          <button
                            type="button"
                            onClick={(e) => handleCycleBoard(e, room)}
                            className={`py-1 px-1.5 rounded-lg font-bold transition-all border text-center ${
                              room.boardStatus === 'Đã hoàn thành'
                                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                : room.boardStatus === 'Đang làm'
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                            title="Bấm để chuyển trạng thái thi công Bắn Tấm"
                          >
                            Thi công: {room.boardStatus === 'Đã hoàn thành' ? '✅ Xong Tấm' : room.boardStatus === 'Đang làm' ? '🚧 Đang Bắn' : '⏳ Chưa Bắn'}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleCycleBoardInspection(e, room)}
                            className={`py-1 px-1.5 rounded-lg font-black transition-all border text-center ${
                              room.boardInspectionStatus === 'Đạt nghiệm thu'
                                ? 'bg-blue-700 text-white border-blue-700 shadow-2xs'
                                : room.boardInspectionStatus === 'Chưa đạt (Cần sửa)'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                            title="Bấm để chuyển kết quả nghiệm thu tấm trần"
                          >
                            NT Tấm: {room.boardInspectionStatus === 'Đạt nghiệm thu' ? '🏆 Đạt' : room.boardInspectionStatus === 'Chưa đạt (Cần sửa)' ? '⚠️ Sửa' : '⏳ Chờ'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {room.notes && (
                    <p className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-xl border border-slate-100 font-medium">
                      📝 <span className="font-semibold text-slate-800">Ghi chú:</span> {room.notes}
                    </p>
                  )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleRoomExpanded(room.id)}
                        className="w-full flex items-center justify-between gap-2 bg-slate-50/80 hover:bg-indigo-50/70 border border-slate-100 rounded-xl px-3 py-2 text-left transition"
                        title="Mở chi tiết Căn / Phòng"
                      >
                        <span className="min-w-0 text-[11px] font-semibold text-slate-600 truncate">
                          {roomCategoryCount} hạng mục chính
                          {roomSubItemCount > 0 ? ` · ${roomSubItemCount} hạng mục con` : ''}
                          {roomVolumeSummary ? ` · ${roomVolumeSummary}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 shrink-0">
                          <ChevronDown className="w-3.5 h-3.5" /> Mở chi tiết
                        </span>
                      </button>
                    )}
                </div>
                  );
                  if(roomListView!=='details')return roomCard;
                  const move=(direction:-1|1)=>{
                    if(!canManageStructure||roomSortBy!=='manual')return;
                    const updated=[...sortedFloorRooms],from=updated.findIndex(r=>r.id===room.id),to=from+direction;
                    if(from<0||to<0||to>=updated.length)return;
                    [updated[from],updated[to]]=[updated[to],updated[from]];onReorderRoomProgressList?.(updated);
                  };
                  return <tbody key={room.id} data-hnl-room-view-detail-table={room.id} className="border-t border-slate-200">
                    <tr data-hnl-active-floor-room-card={room.id} className={selectedApartmentIds.includes(room.id)?'bg-indigo-50':'hover:bg-slate-50'}>
                      <td className="px-2 py-2">{canManageStructure&&<input type="checkbox" aria-label={`Chọn ${room.roomName}`} checked={selectedApartmentIds.includes(room.id)} onChange={e=>setSelectedApartmentIds(prev=>e.target.checked?Array.from(new Set([...prev,room.id])):prev.filter(id=>id!==room.id))}/>}</td>
                      <td className="px-2 py-2 tabular-nums text-slate-500">{index+1}</td>
                      <td className="px-2 py-2 font-bold text-slate-800">{room.roomName}</td>
                      <td className="px-2 py-2">{roomCategoryCount}</td><td className="px-2 py-2">{roomSubItemCount}</td><td className="px-2 py-2">{roomVolumeSummary||'—'}</td>
                      <td className="px-2 py-2"><div className="flex flex-wrap items-center gap-1">
                        <button type="button" aria-expanded={roomExpanded} onClick={()=>toggleRoomExpanded(room.id)} className="min-h-8 rounded-lg border border-slate-200 bg-white px-2 font-semibold text-indigo-700">{roomExpanded?'Thu gọn':'Mở chi tiết'}</button>
                        <button type="button" onClick={()=>{setSelectedRoomForEdit(room);setIsRoomModalOpen(true);}} aria-label={canManageStructure?`Sửa Căn / Phòng ${room.roomName}`:`Cập nhật tiến độ Căn / Phòng ${room.roomName}`} className="min-h-8 rounded-lg border border-indigo-200 bg-indigo-50 px-2 font-semibold text-indigo-700">{canManageStructure?'Sửa':'Cập nhật'}</button>
                        {canManageStructure&&roomSortBy==='manual'&&<MoveOrderControls disableUp={index===0} disableDown={index===sortedFloorRooms.length-1} onMoveUp={()=>move(-1)} onMoveDown={()=>move(1)} label="Sắp xếp thứ tự Căn / Phòng"/>}
                        {canManageStructure&&<button type="button" onClick={()=>setDeletingRoomTarget({id:room.id,name:room.roomName})} aria-label={`Xóa Căn / Phòng ${room.roomName}`} className="min-h-8 rounded-lg border border-rose-200 bg-rose-50 px-2 font-semibold text-rose-700">Xóa</button>}
                      </div></td>
                    </tr>
                    {roomExpanded&&<tr><td colSpan={7} className="p-2">{roomCard}</td></tr>}
                  </tbody>;
                })}
                </OperationalViewRows>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SECTION FOR DEFECT MODE: DEFECT LIST & FILTER */}
      {(viewMode === 'defect' || viewMode === 'all') && (
        <div data-hnl-pc-v3-inner="floor-defects" className="space-y-3">
          <div className="hnl-pc-v3-section-band" data-hnl-v3-section="04" aria-label="Danh sách Defect">
            <span className="hnl-pc-v3-section-index">04</span>
            <div className="hnl-pc-v3-section-copy"><strong>Danh sách Defect</strong><small>Bộ lọc trạng thái và danh sách lỗi theo mặt bằng.</small></div>
          </div>
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Danh sách Defect ({filteredDefects.length})
            </h3>

            <div className="space-y-2">
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-[11px] text-slate-600">Lọc:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-w-[145px] max-w-full bg-white border border-slate-200 text-[11px] sm:text-xs font-bold rounded-lg px-2.5 py-1.5 text-slate-700 focus:ring-2 focus:ring-indigo-200"
                  title="Lọc Defect theo trạng thái"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="Mới phát hiện">Mới phát hiện / Chưa xử lý</option>
                  <option value="Đang sửa">Đang sửa</option>
                  <option value="Đã khắc phục">Đã khắc phục</option>
                  <option value="Đã nghiệm thu">Đã nghiệm thu</option>
                </select>
              </div>

              <QuickViewSortToolbar itemCount={filteredDefects.length} viewMinItems={1}
                view={<QuickViewBar labels={DEFECT_VIEW_LABELS} value={defectListView} onChange={setDefectListView} ariaLabel="Kiểu hiển thị Defect"/>}
                sort={<QuickSortBar
                itemCount={filteredDefects.length}
                options={[
                  { key: 'createdAt', label: 'Ngày ghi nhận', kind: 'date', defaultOrder: 'desc' },
                  { key: 'priority', label: 'Ưu tiên xử lý', kind: 'generic' },
                  { key: 'dueDate', label: 'Hạn sửa', kind: 'deadline', defaultOrder: 'asc' },
                  { key: 'floorName', label: 'Tầng', kind: 'floor' },
                  { key: 'roomName', label: 'Căn / Phòng', kind: 'alpha' },
                  { key: 'category', label: 'Loại lỗi', kind: 'alpha' },
                  { key: 'assignedTo', label: 'Đội phụ trách', kind: 'alpha' },
                  { key: 'severity', label: 'Mức độ', kind: 'generic' },
                  { key: 'status', label: 'Trạng thái', kind: 'generic' },
                ]}
                activeKey={defectSortBy}
                order={defectSortOrder}
                onChange={(key, order) => { setDefectSortBy(key); setDefectSortOrder(order); }}
                onToggleOrder={() => setDefectSortOrder((order) => order === 'asc' ? 'desc' : 'asc')}
                onReset={() => { setDefectSortBy('createdAt'); setDefectSortOrder('desc'); }}
              />}/>
            </div>
          </div>

          {canDeleteDefects && filteredDefects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs gap-2">
              <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={filteredDefects.length > 0 && filteredDefects.every(item => selectedDefectIds.includes(item.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedDefectIds(prev => Array.from(new Set([...prev, ...filteredDefects.map(item => item.id)])));
                    } else {
                      setSelectedDefectIds(prev => prev.filter(id => !filteredDefects.some(item => item.id === id)));
                    }
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <span>Chọn tất cả Defect ({filteredDefects.length})</span>
              </label>

              <div className="flex items-center gap-3 justify-end">
                {selectedDefectIds.some(id => filteredDefects.some(item => item.id === id)) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const idsToDelete = selectedDefectIds.filter(id => filteredDefects.some(item => item.id === id));
                      if (await confirmAsync(`Bạn có chắc muốn xóa ${idsToDelete.length} Defect đã chọn?`)) {
                        if (onDeleteMultipleDefects) {
                          onDeleteMultipleDefects(idsToDelete);
                        } else {
                          idsToDelete.forEach(id => onDeleteDefect(id));
                        }
                        setSelectedDefectIds(prev => prev.filter(id => !idsToDelete.includes(id)));
                      }
                    }}
                    className="text-rose-600 hover:text-rose-700 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa đã chọn ({selectedDefectIds.filter(id => filteredDefects.some(item => item.id === id)).length})
                  </button>
                )}
              </div>
            </div>
          )}

          {filteredDefects.length === 0 ? (
            <div className="bg-white rounded-2xl p-6 text-center text-slate-400 text-xs border border-dashed border-slate-300">
              Chưa có Defect nào được ghi nhận trên mặt bằng này 🎉
            </div>
          ) : (
            <div data-hnl-defect-list-view={defectListView} className={defectListView === 'large' ? 'grid grid-cols-1 lg:grid-cols-2 gap-3 items-start' : 'grid min-w-0 grid-cols-1 gap-1.5 items-start'}>
            <OperationalViewRows details={defectListView==='details'} label="Bảng chi tiết Defect" columns={['Chọn','STT','Nội dung','Căn / Phòng','Trạng thái','Phụ trách','Ngày tạo','Hạn sửa','Hoàn thành']}>
            {filteredDefects.map((defect, index) => {
              const overdueInfo = getDefectOverdueInfo(defect);
              const contactTeam = resolveDefectTeam(defect, teams);
              const defectRoomName = defect.roomId
                ? floorRoomById.get(defect.roomId)?.roomName || ''
                : '';
              const defectShareText = buildDefectShareText(defect, defectRoomName);
              if(defectListView==='details')return <tbody key={defect.id} data-hnl-defect-view-detail-table={defect.id} className="border-t border-slate-200"><tr data-hnl-defect-list-card={defect.id} tabIndex={0} onClick={()=>setActiveDefectDetail(defect)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setActiveDefectDetail(defect);}}} className={`cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-500 ${selectedDefectIds.includes(defect.id)?'bg-indigo-50':'hover:bg-slate-50'}`}>
                <td className="px-2 py-2">{canDeleteDefects&&<input type="checkbox" aria-label={`Chọn Defect ${getDefectShortCode(defect.id)}`} checked={selectedDefectIds.includes(defect.id)} onClick={event=>event.stopPropagation()} onChange={e=>setSelectedDefectIds(prev=>e.target.checked?Array.from(new Set([...prev,defect.id])):prev.filter(id=>id!==defect.id))}/>}</td>
                <td className="px-2 py-2 tabular-nums text-slate-500">{index+1}</td><td className="px-2 py-2 min-w-[160px] break-words"><b>{defect.category}</b><p>{defect.description}</p></td>
                <td className="px-2 py-2">{defectRoomName||'—'}</td><td className="px-2 py-2"><span data-hnl-defect-status-label="true">{getDefectStatusLabel(defect, defectDisplayNow)}</span><p className="font-semibold">{overdueInfo.shortText}</p></td>
                <td className="px-2 py-2">{defect.assignedTo||'—'}</td><td data-hnl-defect-table-created-at="true" className="px-2 py-2 whitespace-nowrap">{defect.createdAt ? formatDateDDMMYYYY(defect.createdAt) : 'Chưa ghi nhận'}</td>
                <td className="px-2 py-2 whitespace-nowrap">{defect.dueDate?formatDateDDMMYYYY(defect.dueDate):'—'}</td><td className="px-2 py-2 whitespace-nowrap">{defect.completedAt?formatDateDDMMYYYY(defect.completedAt):'—'}</td>
              </tr></tbody>;
              return (
                <div
                  key={defect.id}
                  data-hnl-defect-list-card={defect.id}
                  tabIndex={0}
                  onClick={() => setActiveDefectDetail(defect)}
                  onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setActiveDefectDetail(defect);}}}
                  className={`min-w-0 rounded-2xl border transition-[border-color,box-shadow] duration-150 hover:border-indigo-300 hover:shadow-md cursor-pointer ${defectListView === 'large' ? 'p-3.5 space-y-2.5' : 'p-2 space-y-1.5'} ${
                    selectedDefectIds.includes(defect.id)
                      ? 'border-indigo-300 bg-indigo-50/10 shadow-xs'
                      : 'border-slate-200 bg-white shadow-xs'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {canDeleteDefects && <input
                      type="checkbox"
                      checked={selectedDefectIds.includes(defect.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedDefectIds(prev => [...prev, defect.id]);
                        } else {
                          setSelectedDefectIds(prev => prev.filter(id => id !== defect.id));
                        }
                      }}
                      className="mt-1 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />}

                    <div className={`flex-1 min-w-0 ${defectListView === 'large' ? 'space-y-2.5' : 'space-y-1.5'}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-3 h-3 rounded-full shrink-0 ${
                              defect.status === 'Đã nghiệm thu' || defect.status === 'Đã khắc phục'
                                ? 'bg-emerald-500'
                                : defect.severity === 'Nghiêm trọng'
                                ? 'bg-rose-600 animate-pulse'
                                : 'bg-amber-500'
                            }`}
                          />
                          <div>
                            <span className="text-[10px] font-black text-slate-400 mr-1.5">[{getDefectShortCode(defect.id)}]</span>
                            <span className="text-xs font-extrabold text-slate-900 leading-snug">{defect.category}</span>
                            <p className="mt-0.5 text-[10px] font-semibold text-slate-500" data-hnl-defect-list-created-at="true">
                              Ngày tạo: {defect.createdAt ? formatDateDDMMYYYY(defect.createdAt) : 'Chưa ghi nhận'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Overdue Badge */}
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${overdueInfo.badgeClass}`}>
                            {overdueInfo.shortText}
                          </span>
                          {/* Status Tag */}
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                              defect.status === 'Đã nghiệm thu' || defect.status === 'Đã khắc phục'
                                ? 'bg-emerald-100 text-emerald-800'
                                : defect.status === 'Đang sửa'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            <span data-hnl-defect-status-label="true">{getDefectStatusLabel(defect, defectDisplayNow)}</span>
                          </span>
                        </div>
                      </div>

                      <p className="text-xs font-medium text-slate-700 line-clamp-2 leading-relaxed">{defect.description}</p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-500">
                        <span>📍 Tầng: <strong className="text-slate-700">{defect.floorName || activeFloor?.floorName || 'Chưa rõ'}</strong></span>
                        {defect.roomId && floorRoomById.get(defect.roomId)?.roomName && (
                          <span>🏠 Căn / Phòng: <strong className="text-slate-700">{floorRoomById.get(defect.roomId)?.roomName}</strong></span>
                        )}
                      </div>

                      {/* Expanded metadata is retained in photo cards; compact views open the existing detail panel. */}
                      {defectListView === 'large' && <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] bg-slate-50 rounded-xl border border-slate-100 text-slate-600 p-2">
                        <div>
                          <span className="text-slate-400 block text-[9px] font-bold uppercase">Người tạo</span>
                          <span className="font-bold text-slate-800">{defect.createdBy || 'Giám sát'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9px] font-bold uppercase">Phụ trách</span>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
                            <span className="font-bold text-slate-800">{defect.assignedTo}</span>
                            {contactTeam?.phone && (
                              <ContactMenu
                                target={{ name: defect.assignedTo || 'Đội phụ trách', phone: contactTeam.phone }}
                                context={{ type: 'defect', projectId: currentProjectId, entityId: defect.id, shareText: defectShareText }}
                                triggerLabel="Liên hệ"
                              />
                            )}
                            <ShareEntityMenu
                              projectId={currentProjectId}
                              entityType="defect"
                              entityId={defect.id}
                              title={`Defect ${getDefectShortCode(defect)} · ${defect.floorName || 'Chưa rõ tầng'}`}
                              text={defectShareText}
                              legacyImageUrls={[defect.imageUrl || '', defect.afterImageUrl || '']}
                            />
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9px] font-bold uppercase">Deadline sửa</span>
                          <span className={`font-bold ${overdueInfo.isOverdue ? 'text-rose-600' : 'text-slate-800'}`}>
                            {defect.dueDate ? formatDateDDMMYYYY(defect.dueDate) : 'Chưa đặt'}
                          </span>
                        </div>
                    <div>
                      <span className="text-slate-400 block text-[9px] font-bold uppercase">Ngày hoàn thành</span>
                      <span className="font-bold text-emerald-700">{defect.completedAt ? formatDateDDMMYYYY(defect.completedAt) : 'Chưa xong'}</span>
                    </div>
                  </div>}
                  {defectListView === 'large' && <div data-hnl-defect-view-photo-strips="true" className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <DefectPhotoStrip
                      projectId={currentProjectId}
                      defect={defect}
                      category="defect_before"
                      legacyUrl={defect.imageUrl}
                      label="Ảnh lỗi / trước sửa"
                      emptyText="Chưa có ảnh lỗi"
                      tone="slate"
                      onOpen={(images, initialIndex) => setViewingImageSet({ images, initialIndex })}
                    />
                    <DefectPhotoStrip
                      projectId={currentProjectId}
                      defect={defect}
                      category="defect_after"
                      legacyUrl={defect.afterImageUrl}
                      label="Ảnh sau sửa / khắc phục"
                      emptyText="Chưa có ảnh khắc phục"
                      tone="emerald"
                      onOpen={(images, initialIndex) => setViewingImageSet({ images, initialIndex })}
                    />
                  </div>}
                    </div>
                  </div>
                </div>
              );
            })}
            </OperationalViewRows>
            </div>
          )}
        </div>
      )}

      {/* Room Highlight Modal */}
      {pendingDxfImport && (
        <div className="fixed inset-0 z-[190] bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-6xl rounded-t-3xl sm:rounded-2xl max-h-[96dvh] overflow-hidden flex flex-col shadow-2xl border border-slate-200">
            <div className="px-4 py-3 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h3 className="font-black text-slate-900 text-sm">Kiểm tra nhận diện CAD/DXF</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {pendingDxfImport.fileName} · {pendingDxfImport.floorName} · Đơn vị: {pendingDxfImport.unitLabel}
                </p>
              </div>
              <button type="button" onClick={() => setPendingDxfImport(null)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600">Đóng</button>
            </div>

            {pendingDxfImport.warnings.length > 0 && (
              <div className="mx-4 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[10.5px] text-amber-800 space-y-1">
                {pendingDxfImport.warnings.map((warning, index) => <div key={index}>⚠ {warning}</div>)}
              </div>
            )}

            <div className="px-4 pt-4">
              <label className={`flex items-start gap-3 rounded-xl border p-3 ${pendingDxfImport.cadFloorPlanDataUrl ? 'border-indigo-200 bg-indigo-50/60' : 'border-slate-200 bg-slate-50'}`}>
                <input
                  type="checkbox"
                  checked={Boolean(pendingDxfImport.useCadFloorPlan)}
                  disabled={!pendingDxfImport.cadFloorPlanDataUrl || Boolean(floorPlans.find((item) => item.id === pendingDxfImport.floorId)?.imageUrl)}
                  onChange={(event) => setPendingDxfImport((current) => current ? { ...current, useCadFloorPlan: event.target.checked } : current)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-800">Lấy mặt bằng trực tiếp từ DXF</div>
                  <div className="mt-0.5 text-[10px] leading-4 text-slate-600">
                    {pendingDxfImport.cadFloorPlanDataUrl
                      ? `Render ${pendingDxfImport.cadRenderedEntities || 0} entity CAD · ${pendingDxfImport.cadLayers?.length || 0} layer. Mặt bằng và highlight dùng cùng extents nên khớp tọa độ ngay từ đầu.`
                      : 'DXF này chưa tạo được nền CAD an toàn; vẫn có thể tạo highlight Căn / Phòng.'}
                  </div>
                  {floorPlans.find((item) => item.id === pendingDxfImport.floorId)?.imageUrl && (
                    <div className="mt-1 text-[10px] font-bold text-amber-700">Tầng đã có mặt bằng nên hệ thống không tự ghi đè. Muốn thay nền hãy dùng chức năng Thay mặt bằng để giữ phiên bản và đồng bộ an toàn.</div>
                  )}
                </div>
              </label>
            </div>

            <div className="flex-1 overflow-auto p-4 space-y-4">
              {pendingDxfImport.quantityTakeoff && (
                <section className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-3" aria-label="Bóc tách khối lượng CAD theo layer">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="text-xs font-black text-slate-900">Bóc tách CAD theo Layer (bản xem trước)</div>
                      <p className="text-[10px] text-slate-600 mt-1">Diện tích m² · chu vi m · chiều dài m · số Block. Chỉ thống kê hình học nhận diện an toàn; chưa ghi khối lượng vào dự án.</p>
                    </div>
                    <button type="button" disabled={!pendingDxfImport.quantityTakeoff.layers.length} onClick={() => void downloadPendingDxfTakeoff()}
                      className="rounded-lg bg-sky-700 text-white px-3 py-2 text-[11px] font-black disabled:opacity-50">
                      Xuất CSV theo Layer
                    </button>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                    <table className="min-w-[800px] w-full text-[11px] border-collapse">
                      <thead className="bg-slate-100 text-slate-700">
                        <tr>
                          <th className="p-2 border-b text-left">Layer</th>
                          <th className="p-2 border-b text-right">Diện tích</th>
                          <th className="p-2 border-b text-right">Chu vi</th>
                          <th className="p-2 border-b text-right">Chiều dài</th>
                          <th className="p-2 border-b text-right">Số Block</th>
                          <th className="p-2 border-b text-left">Nguồn đo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingDxfImport.quantityTakeoff.layers.map((layer) => (
                          <tr key={layer.layer}>
                            <td className="p-2 border-b font-bold text-slate-800">{layer.layer}</td>
                            <td className="p-2 border-b text-right tabular-nums">{formatDecimal(layer.areaM2 ?? layer.areaDrawingUnits)} {layer.areaM2 === undefined ? `${pendingDxfImport.unitLabel}²` : 'm²'}</td>
                            <td className="p-2 border-b text-right tabular-nums">{formatDecimal(layer.perimeterM ?? layer.perimeterDrawingUnits)} {layer.perimeterM === undefined ? pendingDxfImport.unitLabel : 'm'}</td>
                            <td className="p-2 border-b text-right tabular-nums">{formatDecimal(layer.lengthM ?? layer.lengthDrawingUnits)} {layer.lengthM === undefined ? pendingDxfImport.unitLabel : 'm'}</td>
                            <td className="p-2 border-b text-right tabular-nums font-bold">{layer.blockCount}</td>
                            <td className="p-2 border-b text-[10px] text-slate-600">
                              HATCH {layer.hatchCount} · Polyline kín {layer.closedPolylineCount} · Polyline hở {layer.openPolylineCount} · Line {layer.lineCount} · Arc {layer.arcCount} · Tròn {layer.circleCount}
                            </td>
                          </tr>
                        ))}
                        {pendingDxfImport.quantityTakeoff.layers.length === 0 && (
                          <tr><td colSpan={6} className="p-3 text-center text-slate-500">Không có đối tượng hình học hỗ trợ để đo.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-sky-200 pt-3 space-y-2">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <h4 className="text-xs font-black text-slate-900">Liên kết Layer → Hạng mục (chỉ xem trước)</h4>
                        <p className="text-[10px] text-slate-600 mt-0.5">Đối chiếu với khối lượng phòng ở đúng tầng; không dùng tổng dự toán toàn dự án. Chưa có thao tác ghi khối lượng.</p>
                      </div>
                      <button type="button" onClick={() => void downloadCadLayerComparison()} disabled={!cadLayerComparisons.length}
                        className="rounded-lg border border-sky-700 px-3 py-1.5 text-[11px] font-bold text-sky-800 disabled:opacity-50">Xuất CSV đối chiếu</button>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="min-w-[680px] w-full text-[11px]">
                        <thead className="bg-slate-100"><tr><th className="p-2 text-left">Layer</th><th className="p-2 text-left">Hạng mục</th><th className="p-2 text-left">Đại lượng</th><th className="p-2 text-left">Đơn vị</th></tr></thead>
                        <tbody>{pendingDxfImport.quantityTakeoff.layers.map((layer) => {
                          const mapping = pendingDxfImport.layerMappings[layer.layer];
                          const work = workVolumes.find((item) => (item.workCategoryId || item.id) === mapping?.workCategoryId);
                          const metrics = supportedCadMetrics(work?.unit || '');
                          return <tr key={layer.layer} className="border-t border-slate-100">
                            <td className="p-2 font-semibold">{layer.layer}</td>
                            <td className="p-2"><select aria-label={`Hạng mục cho layer ${layer.layer}`} value={mapping?.workCategoryId || ''}
                              onChange={(event) => updatePendingDxfLayerMapping(layer.layer, event.target.value)}
                              className="w-full min-w-[220px] rounded border border-slate-300 px-1.5 py-1">
                              <option value="">— Chưa liên kết —</option>
                              {workVolumes.map((category) => <option key={category.id} value={category.workCategoryId || category.id}>{category.title} ({category.unit})</option>)}
                            </select></td>
                            <td className="p-2"><select aria-label={`Đại lượng cho layer ${layer.layer}`} value={mapping?.metric || ''}
                              disabled={!work || !metrics.length}
                              onChange={(event) => updatePendingDxfLayerMapping(layer.layer, mapping?.workCategoryId || '', event.target.value as CadQuantityMetric)}
                              className="w-full rounded border border-slate-300 px-1.5 py-1 disabled:opacity-50">
                              {!metrics.length && <option value={mapping?.metric || ''}>Không tương thích</option>}
                              {metrics.map((metric) => <option key={metric} value={metric}>{metric === 'area' ? 'Diện tích' : metric === 'length' ? 'Chiều dài' : metric === 'perimeter' ? 'Chu vi' : 'Số BLOCK'}</option>)}
                            </select></td>
                            <td className="p-2 whitespace-nowrap">{work?.unit || '—'}</td>
                          </tr>;
                        })}</tbody>
                      </table>
                    </div>
                    {cadLayerComparisons.length > 0 && <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="min-w-[760px] w-full text-[11px]">
                        <thead className="bg-slate-100"><tr><th className="p-2 text-left">Hạng mục</th><th className="p-2 text-right">CAD</th><th className="p-2 text-right">Đã có cùng tầng</th><th className="p-2 text-right">Chênh lệch</th><th className="p-2 text-left">Kiểm tra</th></tr></thead>
                        <tbody>{cadLayerComparisons.map((comparison) => <tr key={comparison.workCategoryId} className="border-t border-slate-100">
                          <td className="p-2 font-semibold">{comparison.categoryName}<div className="text-[10px] font-normal text-slate-500">{comparison.layers.join(', ')}</div></td>
                          <td className="p-2 text-right tabular-nums">{comparison.cadQuantity === undefined ? '—' : `${formatDecimal(comparison.cadQuantity)} ${comparison.unit}`}</td>
                          <td className="p-2 text-right tabular-nums">{comparison.existingQuantity === undefined ? 'Chưa xác minh' : `${formatDecimal(comparison.existingQuantity)} ${comparison.unit}`}</td>
                          <td className="p-2 text-right tabular-nums">{comparison.delta === undefined ? '—' : formatDecimal(comparison.delta)}</td>
                          <td className="p-2 text-[10px] text-amber-800">{comparison.issues.length ? comparison.issues.join(' · ') : 'Đủ điều kiện so sánh sơ bộ; vẫn phải kiểm tra CAD gốc'}</td>
                        </tr>)}</tbody>
                      </table>
                    </div>}
                  </div>
                  <p className="text-[10px] text-amber-800">Kết quả chỉ phục vụ kiểm tra trước khi bóc tách: đường cung trong Polyline, HATCH có biên không hợp lệ, Block lồng nhau và đối tượng trùng nét cần đối chiếu AutoCAD. Không tự động cộng vào hạng mục hoặc ghi Cloud.</p>
                </section>
              )}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-[1120px] w-full text-[11px] border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="p-2 border-b text-center">Chọn</th>
                      <th className="p-2 border-b text-left">Căn / Phòng</th>
                      <th className="p-2 border-b text-left">Nguồn</th>
                      <th className="p-2 border-b text-left">Layer CAD</th>
                      <th className="p-2 border-b text-right">Diện tích</th>
                      <th className="p-2 border-b text-left">Hạng mục thi công</th>
                      <th className="p-2 border-b text-left">Nhận diện tên</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingDxfImport.candidates.map((candidate) => {
                      const existing = roomProgressList.find((room) =>
                        room.floorId === pendingDxfImport.floorId
                        && normalizeDxfCatalogName(room.roomName) === normalizeDxfCatalogName(candidate.roomName)
                      );
                      return (
                        <tr key={candidate.id} className={existing ? 'bg-amber-50/70' : candidate.selected ? 'bg-sky-50/50' : 'bg-white'}>
                          <td className="p-2 border-b text-center">
                            <input
                              type="checkbox"
                              checked={candidate.selected && !existing}
                              disabled={Boolean(existing)}
                              onChange={(event) => updatePendingDxfCandidate(candidate.id, { selected: event.target.checked })}
                              className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                            />
                          </td>
                          <td className="p-2 border-b">
                            <input
                              value={candidate.roomName}
                              onChange={(event) => updatePendingDxfCandidate(candidate.id, { roomName: event.target.value, selected: false })}
                              className="w-full min-w-[140px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                            />
                            {existing && <div className="text-[9px] text-amber-700 font-bold mt-1">Đã tồn tại · không ghi đè</div>}
                          </td>
                          <td className="p-2 border-b font-semibold text-slate-600">{candidate.source}</td>
                          <td className="p-2 border-b text-slate-600">{candidate.layer || '—'}</td>
                          <td className="p-2 border-b text-right font-bold">
                            {candidate.areaM2 !== undefined
                              ? `${formatDecimal(candidate.areaM2)} m²`
                              : `${formatDecimal(candidate.areaDrawingUnits)} ${candidate.drawingUnitLabel}²`}
                          </td>
                          <td className="p-2 border-b">
                            <select
                              value={candidate.workCategoryId || ''}
                              onChange={(event) => {
                                const work = workVolumes.find((item) => (item.workCategoryId || item.id) === event.target.value || item.id === event.target.value);
                                updatePendingDxfCandidate(candidate.id, {
                                  workCategoryId: work ? (work.workCategoryId || work.id) : undefined,
                                  workCategoryName: work?.title,
                                });
                              }}
                              className="w-full min-w-[220px] rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                            >
                              <option value="">-- Chỉ tạo vùng, không nhập KL --</option>
                              {workVolumes.map((work) => {
                                const value = work.workCategoryId || work.id;
                                return <option key={work.id} value={value}>{work.title}</option>;
                              })}
                            </select>
                            {candidate.workCategoryName && candidate.layer && normalizeDxfCatalogName(candidate.workCategoryName) === normalizeDxfCatalogName(candidate.layer) && (
                              <div className="text-[9px] text-emerald-700 font-bold mt-1">Tự map chính xác theo tên Layer</div>
                            )}
                          </td>
                          <td className="p-2 border-b">
                            {candidate.hasDetectedName
                              ? <span className="text-emerald-700 font-bold">{candidate.textType || 'TEXT'} · {Math.round(candidate.confidence * 100)}%</span>
                              : <span className="text-amber-700 font-bold">Chưa có TEXT/MTEXT</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center gap-2">
              <div className="mr-auto text-[11px] text-slate-600">
                <strong>{pendingDxfImport.candidates.filter((candidate) => candidate.selected).length}</strong> / {pendingDxfImport.candidates.length} vùng được chọn
              </div>
              <button type="button" onClick={() => setPendingDxfImport(null)} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600">Hủy</button>
              {pendingDxfImport.createFloor && (
                <button type="button" onClick={createPendingDxfFloorOnly} className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-bold text-indigo-700">
                  Chỉ tạo tầng
                </button>
              )}
              <button type="button" onClick={applyPendingDxfRooms} disabled={!pendingDxfImport.candidates.length} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black disabled:opacity-50">
                {pendingDxfImport.createFloor ? 'Tạo tầng + Căn / Phòng' : 'Tạo Căn / Phòng từ DXF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {quickEditEnabled && showQuickEdit && <React.Suspense fallback={null}>
      <LazyQuickEditGridModal
        open={showQuickEdit}
        title="Bảng chỉnh nhanh · Mặt bằng"
        subtitle={quickEditMode === 'rooms'
          ? 'Nhấn đúp/F2 sửa ô; chuột phải để đổi tên hoặc chuyển cả tầng sang Khu/Khối. Công thức S, L, P, KL (chỉ con). Đơn vị chính theo danh mục, đơn vị con nhập Theo chính hoặc đơn vị riêng. Đổi hạng mục chính riêng một lần lưu; chỉ phòng chưa thi công, không khóa/lịch sử, cùng đơn vị, online. Hạng mục phải xác định đúng tầng.'
          : 'Defect được chỉnh theo defectId; ảnh trước/sau sửa không bị thay đổi.'}
        tabs={[
          { key: 'rooms', label: 'Căn & Hạng mục' },
          { key: 'defects', label: 'Defect' },
        ]}
        activeTab={quickEditMode}
        onTabChange={(key) => setQuickEditMode(key as 'rooms' | 'defects')}
        columns={quickEditMode === 'rooms' ? roomQuickColumns : defectQuickColumns}
        rows={quickEditMode === 'rooms' ? floorQuickRows : defectQuickRows}
        presentRow={quickEditMode==='rooms'?renderQuickRoomRow:undefined}
        requireCanonicalRows
        scopeFilters={quickScopeFilters}
        getCellActions={quickEditMode==='rooms'?quickStructureActions:undefined}
        canEdit={quickEditMode === 'rooms' ? canManageStructure : canEditDefects}
        canAddRows={false}
        onClose={() => setShowQuickEdit(false)}
        syncGroupColumns={quickEditMode === 'rooms' ? ['roomName', 'mainCategory', 'mainVolume','floorName','structureGroup'] : []}
        onSave={quickEditMode === 'rooms' ? saveRoomQuickRows : saveDefectQuickRows}
      />
      </React.Suspense>}

      {geometryReview&&<QuantityAdjustmentDialog plan={geometryReview.plan} rooms={roomProgressList} childDisplayCatalog={displayCatalog?.scope===displayScope?displayCatalog.rows:[]} busy={geometryReviewBusy} error={geometryReviewError} onCancel={clearGeometryReview} onConfirm={()=>void confirmGeometryReview()}/>}
      <RoomSidecarDemoBridge
        projectId={currentProjectId}
        isOpen={isRoomModalOpen}
        onClose={() => {
          setIsRoomModalOpen(false);
          setHealthCenterOrphanRepairRoomId(null);
          if (onContextReturn) onContextReturn();
          else try {
            if (sessionStorage.getItem('qlct_health_center_return_state')) window.dispatchEvent(new Event('qlct-health-center-return'));
          } catch (_) {}
        }}
        contextReturnLabel={contextReturnLabel}
        roomItem={selectedRoomForEdit}
        initialPos={newRoomClickPos}
        initialRect={newRoomRect}
        initialPoints={newRoomPoints}
        floorId={activeFloor?.id || 'fp-1'}
        floorName={activeFloor?.floorName || 'Tầng 1'}
        floorPlanImageUrl={activeFloor?.imageUrl}
        checklistItems={checklistItems}
        onSaveRoom={room=>{
          const opened=selectedRoomForEdit;
          const latest=opened?.id?quickLatestRef.current.roomProgressList.find(r=>r.id===opened.id):undefined;
          assertRoomFormulaSnapshotCurrent(opened,latest,room);
          return onSaveRoomProgress(room);
        }}
        onMeasureBasicRoom={(room, unit, source) => {
          const liveRoom = roomProgressList.find(item => item.id === room.id && !item.deletedAt);
          const sourceFloor = floorPlans.find(item => item.id === liveRoom?.floorId);
          if (!canManageStructure || !liveRoom || lockedRoomIds.has(liveRoom.id) ||
              liveRoom.updatedAt !== room.updatedAt || liveRoom.revision !== room.revision ||
              liveRoom.floorId !== room.floorId) {
            return { valid: false, reason: 'Phòng đã thay đổi, đang khóa hoặc tài khoản không có quyền. Hãy mở lại phòng.' };
          }
          const img = imageContainerRef.current?.querySelector('img');
          if (!sourceFloor?.imageUrl || activeFloor?.id !== sourceFloor.id ||
              !img?.complete || img.getAttribute('src') !== sourceFloor.imageUrl || !img.naturalWidth || !img.naturalHeight) {
            return { valid: false, reason: 'Chưa tải xong đúng ảnh mặt bằng của phòng.' };
          }
          const image = { width: img.naturalWidth, height: img.naturalHeight };
          return source ? measureBasicRoomQuantitySource({ floor: sourceFloor, room: liveRoom, source, image }) :
            measureBasicRoomHighlight({ floor: sourceFloor, room: liveRoom, unit, image });
        }}
        onStartDrawOnMap={(room, category, target) => {
          if (!ADVANCED_HIGHLIGHT_ENABLED) return;
          // Reject invalid targets visibly, while leaving the room form open.
          const liveRoom = roomProgressList.find((item) => item.id === room.id && !item.deletedAt);
          const sourceFloor = floorPlans.find((item) => item.id === liveRoom?.floorId);
          if (!canManageStructure || !liveRoom) {
            window.alert('Không thể mở vẽ: phòng không còn tồn tại hoặc tài khoản không có quyền.');
            return;
          }
          if (!sourceFloor?.imageUrl) {
            window.alert('Chưa có ảnh mặt bằng của tầng chứa phòng. Hãy tải mặt bằng trước khi đo vẽ.');
            return;
          }
          if (liveRoom.positionLocked === true || lockedRoomIds.has(liveRoom.id) || liveRoom.inspectionStatus === 'Đạt nghiệm thu') {
            window.alert('Phòng đang khóa hoặc đã nghiệm thu. Mở khóa/chỉnh trạng thái theo đúng quyền trước khi vẽ.');
            return;
          }
          if (liveRoom.isPolyline || liveRoom.width <= 0 || liveRoom.height <= 0) {
            window.alert('Vùng phòng là tuyến mở hoặc không có diện tích hợp lệ nên không thể đo m². Hãy dùng vùng phòng khép kín.');
            return;
          }
          const resolvedCategory = resolveDirectHighlightLaunchCategory(liveRoom, category, target, workVolumes);
          if (!resolvedCategory) {
            window.alert('Không xác định được hạng mục để vẽ theo dữ liệu hiện có (ID/tên có thể không khớp). Chưa thay đổi dữ liệu.');
            return;
          }
          const targetStage = target === 'main' ? undefined : liveRoom.subItems?.find((item) => item.id === target);
          if (target !== 'main' && (!targetStage || targetStage.status === 'Đã hoàn thành' || targetStage.inspectionStatus === 'Đạt nghiệm thu')) {
            window.alert('Hạng mục con không còn tồn tại, đã hoàn thành hoặc đã nghiệm thu; không thể sửa vùng.');
            return;
          }
          // Only this map transition closes the form; never call its Back handler.
          // The ordinary drawing mode otherwise blocks direct Highlight from mounting.
          setDrawTool('none');
          setIsRoomPinPlacementMode(false);
          setIsDefectPinPlacementMode(false);
          setRelocatingDefectId(null);
          if (sourceFloor.id !== selectedFloorId) setSelectedFloorId(sourceFloor.id);
          setSelectedRoomForDragId(liveRoom.id);
          setSelectedRoomIds([liveRoom.id]);
          setCountLaunchStageId(null);
          setViewMode('highlight');
          setIsRoomModalOpen(false);
          setSelectedRoomForEdit(null);
          setCach2DrawLaunch({roomId:liveRoom.id,category:resolvedCategory,target,token:Date.now()});
        }}
        onStartCountOnMap={(room, stageId) => {
          if (!ADVANCED_HIGHLIGHT_ENABLED) return;
          setSelectedRoomForDragId(room.id);
          setSelectedRoomIds([room.id]);
          setCountLaunchStageId(stageId);
          setViewMode('highlight');
          setIsRoomModalOpen(false);
        }}
        structureReadOnly={!canManageStructure}
        focusOrphanRepair={Boolean(selectedRoomForEdit?.id && healthCenterOrphanRepairRoomId === selectedRoomForEdit.id)}
        onDeleteRoom={canManageStructure ? onDeleteRoomProgress : undefined}
        onStartRedraw2Point={canManageStructure ? handleStartRedraw2Point : undefined}
        teams={teams}
        materialNorms={materialNorms}
        inventory={inventory}
        workVolumes={workVolumes}
        childSuggestionRooms={roomProgressList}
        existingRoomNames={floorRooms.filter((room) => room.id !== selectedRoomForEdit?.id).map((room) => room.roomName)}
        defaultInspectorName={inspectorName}
        onAddInventory={onAddInventory}
      />

      {canManageStructure && showCadAlignmentModal && activeFloor && (
        <div className="fixed inset-0 z-[240] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4">
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">Căn chỉnh CAD với mặt bằng</h3>
                <p className="mt-0.5 text-[10.5px] text-slate-500">
                  Áp dụng cho {cadSourceRoomCount} Căn / Phòng nguồn DXF của {activeFloor.floorName}. Dữ liệu CAD gốc và roomId không đổi.
                </p>
              </div>
              <button type="button" onClick={() => setShowCadAlignmentModal(false)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600">Đóng</button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[10.5px] leading-4 text-amber-900">
                Dùng khi đã import DXF trước rồi mới thêm/thay ảnh hoặc PDF mặt bằng. Chỉnh khung CAD tổng thể thay vì sửa từng căn.
              </div>
              <div className="grid grid-cols-2 gap-3">
                {([
                  ['left', 'Lề trái (%)'],
                  ['top', 'Lề trên (%)'],
                  ['width', 'Chiều rộng CAD (%)'],
                  ['height', 'Chiều cao CAD (%)'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="space-y-1">
                    <span className="font-bold text-slate-700">{label}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      value={cadAlignmentDraft[key]}
                      onChange={(event) => setCadAlignmentDraft((current) => normalizeCadAlignment({ ...current, [key]: Number(event.target.value) }))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                    />
                  </label>
                ))}
              </div>
              <label className="space-y-1 block">
                <span className="font-bold text-slate-700">Xoay lớp CAD</span>
                <select
                  value={cadAlignmentDraft.rotation}
                  onChange={(event) => setCadAlignmentDraft((current) => normalizeCadAlignment({ ...current, rotation: Number(event.target.value) as 0 | 90 | 180 | 270 }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                >
                  <option value={0}>0°</option>
                  <option value={90}>90°</option>
                  <option value={180}>180°</option>
                  <option value={270}>270°</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                <button
                  type="button"
                  onClick={() => setCadAlignmentDraft(DEFAULT_CAD_ALIGNMENT)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"
                >
                  Reset CAD gốc
                </button>
                <button
                  type="button"
                  onClick={() => void applyCadAlignment(cadAlignmentDraft)}
                  className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white"
                >
                  Áp dụng
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                Mẹo: nếu ảnh có viền trắng, tăng Lề trái/Lề trên và giảm Width/Height. Có thể áp dụng lại nhiều lần vì highlight luôn được dựng lại từ rawPoints DXF gốc.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Add New Floor Plan Modal */}
      {canManageStructure && showAddFloorModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">Tải mặt bằng thi công tầng</h3>
              <button onClick={() => setShowAddFloorModal(false)} className="font-bold text-slate-500">✕</button>
            </div>

            <div className="space-y-3 text-xs">
              {normalizedStructureConfig.enabled && (
                <div>
                  <label className="block text-slate-700 font-bold mb-1">{normalizedStructureConfig.label}</label>
                  <select
                    value={newFloorStructureGroupId}
                    onChange={(event) => setNewFloorStructureGroupId(event.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 font-bold"
                  >
                    {normalizedStructureConfig.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Tên tầng / khu vực</label>
                <input
                  type="text"
                  placeholder="Ví dụ: Tầng 3, Tầng Thượng..."
                  value={newFloorName}
                  onChange={(e) => setNewFloorName(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 font-bold"
                />
              </div>

              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2.5">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={smartPdfDetectionEnabled}
                    onChange={(e) => setSmartPdfDetectionEnabled(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 font-extrabold text-indigo-900">
                      <Sparkles className="w-4 h-4" /> Tự nhận diện Căn / Phòng từ PDF highlight
                    </span>
                    <span className="block text-[10.5px] text-indigo-700 mt-0.5">
                      Ưu tiên vùng Highlight/Rectangle/Polygon của PDF và đọc tên nằm trong hoặc gần giữa vùng. Trước khi tạo sẽ có màn hình kiểm tra lại.
                    </span>
                  </span>
                </label>

                {smartPdfDetectionEnabled && (
                  <>
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={smartPdfRasterFallback}
                        onChange={(e) => setSmartPdfRasterFallback(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                      />
                      Nếu PDF đã flatten thành ảnh: dò vùng theo màu highlight
                    </label>

                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={smartPdfHideOriginalAnnotations}
                        onChange={(e) => setSmartPdfHideOriginalAnnotations(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                      />
                      Ẩn highlight/annotation PDF gốc sau nhận diện (khuyên dùng)
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowSmartPdfAdvanced((v) => !v)}
                      className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      {showSmartPdfAdvanced ? 'Ẩn tùy chỉnh nhận diện' : 'Tùy chỉnh nhận diện'}
                    </button>

                    {showSmartPdfAdvanced && (
                      <div className="grid grid-cols-2 gap-2 bg-white/90 rounded-xl border border-indigo-100 p-2.5">
                        <div className="col-span-2 flex items-center justify-between gap-2">
                          <label className="text-[10.5px] font-bold text-slate-700 flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={smartPdfUseColorFilter}
                              onChange={(e) => setSmartPdfUseColorFilter(e.target.checked)}
                              className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                            />
                            Chỉ nhận màu highlight đã chọn
                          </label>
                          <input
                            type="color"
                            value={smartPdfTargetColor}
                            onChange={(e) => setSmartPdfTargetColor(e.target.value.toUpperCase())}
                            disabled={!smartPdfUseColorFilter && !smartPdfRasterFallback}
                            className="w-9 h-7 rounded border border-slate-200 bg-white p-0.5"
                            title="Màu highlight cần nhận diện"
                          />
                        </div>

                        <label className="text-[10px] font-bold text-slate-600">
                          Sai số màu: {smartPdfColorTolerance}
                          <input
                            type="range" min="5" max="70" step="1"
                            value={smartPdfColorTolerance}
                            onChange={(e) => setSmartPdfColorTolerance(Number(e.target.value))}
                            className="w-full mt-1"
                          />
                        </label>

                        <label className="text-[10px] font-bold text-slate-600">
                          Diện tích nhỏ nhất (% trang)
                          <input
                            type="number" min="0.01" max="10" step="0.01"
                            value={smartPdfMinAreaPercent}
                            onChange={(e) => setSmartPdfMinAreaPercent(Math.max(0.01, Number(e.target.value) || 0.12))}
                            className="w-full mt-1 border border-slate-200 rounded-lg px-2 py-1.5"
                          />
                        </label>

                        <label className="text-[10px] font-bold text-slate-600">
                          Vùng tìm tên quanh tâm: {smartPdfCenterSearchMarginPercent}%
                          <input
                            type="range" min="0" max="30" step="1"
                            value={smartPdfCenterSearchMarginPercent}
                            onChange={(e) => setSmartPdfCenterSearchMarginPercent(Number(e.target.value))}
                            className="w-full mt-1"
                          />
                        </label>

                        <label className="text-[10px] font-bold text-slate-600">
                          Diện tích lớn nhất (% trang)
                          <input
                            type="number" min="1" max="100" step="1"
                            value={smartPdfMaxAreaPercent}
                            onChange={(e) => setSmartPdfMaxAreaPercent(Math.max(1, Number(e.target.value) || 35))}
                            className="w-full mt-1 border border-slate-200 rounded-lg px-2 py-1.5"
                          />
                        </label>

                        <label className="col-span-2 flex items-center gap-2 text-[10px] font-bold text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={smartPdfAllowNumericOnlyNames}
                            onChange={(e) => setSmartPdfAllowNumericOnlyNames(e.target.checked)}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                          />
                          Cho phép tên chỉ gồm số (VD: 101, 102). Tắt mặc định để tránh nhận nhầm kích thước CAD như 1200/3000.
                        </label>

                        <div className="col-span-2 text-[10px] font-bold text-slate-600">
                          <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-extrabold text-slate-700">Quy tắc tên Căn / Phòng</span>
                              <span className="shrink-0 rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[9px] font-extrabold text-blue-700">
                                Tự động · Khuyên dùng
                              </span>
                            </div>
                            <p className="mt-1 text-[9.5px] font-medium leading-relaxed text-slate-500">
                              Nhận các dạng phổ biến như A101, A-101, P.101, WC-01, Căn 101, Phòng 01... Không cần nhập ký tự kỹ thuật.
                            </p>
                          </div>

                          <details className="mt-2 rounded-xl border border-slate-200 bg-white">
                            <summary className={`hnl-native-disclosure cursor-pointer select-none px-2.5 py-2 text-[9.5px] font-extrabold [&::-webkit-details-marker]:hidden ${isSmartPdfNamePatternValid ? 'text-slate-500' : 'text-rose-700'}`}>
                              Tùy chỉnh kỹ thuật (Regex)
                              {!isSmartPdfNamePatternValid && <span className="ml-1 text-rose-600">· cần sửa</span>}
                            </summary>
                            <div className="border-t border-slate-100 px-2.5 pb-2.5 pt-2">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[9px] font-medium leading-relaxed text-slate-400">
                                  Chỉ dùng khi bản vẽ có quy ước tên đặc biệt.
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setSmartPdfNamePattern(DEFAULT_PDF_ROOM_NAME_PATTERN)}
                                  className="shrink-0 text-[9px] font-extrabold text-blue-700 hover:text-blue-900"
                                >
                                  Khôi phục mặc định
                                </button>
                              </div>
                              <input
                                type="text"
                                value={smartPdfNamePattern}
                                onChange={(e) => setSmartPdfNamePattern(e.target.value)}
                                spellCheck={false}
                                autoCorrect="off"
                                autoCapitalize="none"
                                dir="ltr"
                                aria-invalid={!isSmartPdfNamePatternValid}
                                className={`mt-2 w-full rounded-lg border px-2 py-1.5 font-mono text-[9.5px] ${isSmartPdfNamePatternValid ? 'border-slate-200 text-slate-600' : 'border-rose-400 bg-rose-50 text-rose-700'}`}
                              />
                              {isSmartPdfNamePatternValid
                                ? <span className="mt-1 block text-[9px] font-medium text-slate-400">Quy tắc kỹ thuật đang hợp lệ.</span>
                                : <span className="mt-1 block text-[9px] font-bold text-rose-600">Quy tắc kỹ thuật không hợp lệ. Hãy sửa hoặc khôi phục mặc định trước khi nhận diện PDF.</span>}
                            </div>
                          </details>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Chọn bản vẽ (PDF/JPG/PNG/WebP/DXF)</label>
                <input
                  type="file"
                  accept=".pdf,.dxf,application/pdf,application/dxf,application/x-dxf,image/jpeg,image/png,image/webp"
                  onChange={handlePlanFileChange}
                  disabled={isUploadingPlan || !newFloorName.trim()}
                  className="w-full text-xs text-slate-500 file:mr-3 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                />
                <p className="text-slate-500 text-[10px] mt-1 leading-relaxed">
                  DXF sẽ nhận diện HATCH/Polyline + TEXT/MTEXT và mở màn hình kiểm tra trước khi tạo tầng/Căn. DXF không tạo ảnh nền; có thể tải ảnh/PDF mặt bằng sau.
                </p>
                {isUploadingPlan && <p className="text-blue-600 text-[11px] mt-1">Đang xử lý bản vẽ...</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddFloorModal(false)}
                  className="px-4 py-2 bg-slate-100 rounded-xl font-bold text-slate-600"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Review detected Căn / Phòng from highlighted PDF before writing project data */}
      {pendingSmartPdfImport && (() => {
        const selectedCount = pendingSmartPdfImport.rooms.filter((room) => room.selected).length;
        const unnamedCount = pendingSmartPdfImport.rooms.filter((room) => room.selected && !room.roomName.trim()).length;
        const lowConfidenceCount = pendingSmartPdfImport.rooms.filter((room) => room.selected && room.confidence < 0.65).length;
        const rasterCount = pendingSmartPdfImport.rooms.filter((room) => room.source === 'raster-color').length;
        const sortedDetectedRooms = [...pendingSmartPdfImport.rooms].sort((a, b) => {
          let comparison = 0;
          if (pdfDetectedRoomSortBy === 'confidence') {
            comparison = a.confidence - b.confidence;
          } else if (pdfDetectedRoomSortBy === 'area') {
            comparison = a.areaPercent - b.areaPercent;
          } else {
            comparison = (a.roomName || '').localeCompare(b.roomName || '', 'vi', { numeric: true, sensitivity: 'base' });
          }
          return pdfDetectedRoomSortOrder === 'asc' ? comparison : -comparison;
        });
        return (
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[260] flex items-end lg:items-center justify-center p-0 lg:p-4">
            <div className="bg-white w-full max-w-6xl rounded-t-3xl lg:rounded-3xl shadow-2xl max-h-[96vh] overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 flex items-center gap-2 text-sm sm:text-base">
                    <Sparkles className="w-5 h-5 text-indigo-600" /> Kiểm tra nhận diện Căn / Phòng từ PDF
                  </h3>
                  <p className="text-[10.5px] sm:text-xs text-slate-500 truncate">
                    {pendingSmartPdfImport.floorName} · {pendingSmartPdfImport.fileName} · Trang {pendingSmartPdfImport.pageNumber}/{pendingSmartPdfImport.pageCount}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPendingSmartPdfImport(null);
                    setShowAddFloorModal(true);
                  }}
                  className="w-8 h-8 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-900 font-black shrink-0"
                  title="Quay lại"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.75fr)] gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                      <span className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold border border-indigo-100">Nhận diện: {pendingSmartPdfImport.rooms.length}</span>
                      <span className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold border border-emerald-100">Đang chọn: {selectedCount}</span>
                      {unnamedCount > 0 && <span className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold border border-rose-100">Chưa có tên: {unnamedCount}</span>}
                      {lowConfidenceCount > 0 && <span className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 font-bold border border-amber-100">Cần kiểm tra: {lowConfidenceCount}</span>}
                    </div>

                    <div className="relative bg-white border border-slate-300 rounded-2xl overflow-hidden shadow-inner min-h-[260px] flex items-center justify-center">
                      <img src={pendingSmartPdfImport.imageUrl} alt="Preview PDF" className="w-full h-auto block select-none" />
                      <div className="absolute inset-0 pointer-events-none">
                        {pendingSmartPdfImport.rooms.map((room, index) => (
                          <div
                            key={room.id}
                            className={`absolute border-2 rounded-sm flex items-center justify-center ${room.selected ? 'border-indigo-600 bg-indigo-400/15' : 'border-slate-400 bg-slate-300/10 opacity-50'}`}
                            style={{ left: `${room.x}%`, top: `${room.y}%`, width: `${room.width}%`, height: `${room.height}%` }}
                            title={`${room.roomName || 'Chưa có tên'} · ${Math.round(room.confidence * 100)}%`}
                          >
                            <span className={`max-w-[90%] truncate px-1 py-0.5 rounded bg-white/90 border shadow-sm text-[8px] sm:text-[10px] font-black ${room.hasDetectedName ? 'text-indigo-800 border-indigo-200' : 'text-rose-700 border-rose-200'}`}>
                              {room.roomName || `? ${index + 1}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[10.5px] text-slate-600 leading-relaxed">
                      <strong className="text-slate-800">Cách nhận diện:</strong> app ưu tiên Annotation/Rectangle/Polygon/Ink/Highlight thật trong PDF. Nếu PDF đã flatten, app có thể dò màu nhưng độ chính xác phụ thuộc màu và khoảng cách giữa các vùng. Tên được đọc từ text PDF nằm trong hoặc gần giữa vùng; PDF dạng ảnh scan không có text layer thì cần nhập tên thủ công.
                      {rasterCount > 0 && <div className="mt-1 text-amber-700 font-semibold">⚠️ Có {rasterCount} vùng lấy từ dò màu. Nếu các highlight chạm liền nhau, chúng có thể bị gộp thành một vùng; nên kiểm tra preview kỹ.</div>}
                    </div>
                  </div>

                  <div className="space-y-2 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-xs font-black text-slate-800">Danh sách vùng nhận diện</h4>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPendingSmartPdfImport((prev) => prev ? { ...prev, rooms: prev.rooms.map((room) => ({ ...room, selected: true })) } : prev)}
                          className="px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold"
                        >
                          Chọn tất cả
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingSmartPdfImport((prev) => prev ? { ...prev, rooms: prev.rooms.map((room) => ({ ...room, selected: false })) } : prev)}
                          className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[10px] font-bold"
                        >
                          Bỏ chọn
                        </button>
                      </div>
                    </div>

                    <QuickSortBar
                      itemCount={pendingSmartPdfImport.rooms.length}
                      options={[
                        { key: 'name', label: 'Tên Căn / Phòng', kind: 'alpha' },
                        { key: 'confidence', label: 'Độ tin cậy', kind: 'number' },
                        { key: 'area', label: 'Diện tích vùng', kind: 'number' },
                      ]}
                      activeKey={pdfDetectedRoomSortBy}
                      order={pdfDetectedRoomSortOrder}
                      onChange={(key, order) => { setPdfDetectedRoomSortBy(key); setPdfDetectedRoomSortOrder(order); }}
                      onReset={() => { setPdfDetectedRoomSortBy('name'); setPdfDetectedRoomSortOrder('asc'); }}
                      summary={`${pendingSmartPdfImport.rooms.length} vùng nhận diện`}
                    />

                    {pendingSmartPdfImport.rooms.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4 text-center text-xs text-amber-900">
                        <AlertTriangle className="w-6 h-6 mx-auto mb-2" />
                        <p className="font-extrabold">Chưa nhận diện được vùng Căn / Phòng.</p>
                        <p className="text-[10.5px] mt-1">Nếu PDF có highlight thật, hãy kiểm tra loại annotation hoặc giảm giới hạn diện tích. Nếu PDF đã flatten, bật dò màu và chọn đúng màu highlight.</p>
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-[52vh] overflow-y-auto pr-1">
                        {sortedDetectedRooms.map((room, index) => (
                          <div key={room.id} className={`rounded-xl border p-2 ${room.selected ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-100 opacity-70'}`}>
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={room.selected}
                                onChange={(e) => updatePendingPdfRoom(room.id, { selected: e.target.checked })}
                                className="w-4 h-4 rounded border-slate-300 text-indigo-600 shrink-0"
                              />
                              <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 inline-flex items-center justify-center text-[10px] font-black shrink-0">{index + 1}</span>
                              <input
                                type="text"
                                value={room.roomName}
                                onChange={(e) => updatePendingPdfRoom(room.id, { roomName: e.target.value, hasDetectedName: Boolean(e.target.value.trim()) })}
                                disabled={!room.selected}
                                placeholder="Nhập tên Căn / Phòng..."
                                className={`min-w-0 flex-1 border rounded-lg px-2 py-1.5 text-xs font-bold outline-none focus:ring-1 focus:ring-indigo-500 ${room.roomName.trim() ? 'border-slate-200 text-slate-900' : 'border-rose-300 bg-rose-50 text-rose-800'}`}
                              />
                            </div>
                            <div className="mt-1.5 ml-8 flex items-center gap-1.5 flex-wrap text-[9.5px]">
                              <span className={`px-1.5 py-0.5 rounded font-bold ${room.confidence >= 0.8 ? 'bg-emerald-50 text-emerald-700' : room.confidence >= 0.65 ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'}`}>
                                Tin cậy {Math.round(room.confidence * 100)}%
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                                {room.source === 'annotation' ? `PDF ${room.annotationSubtype || 'Annotation'}` : 'Dò màu'}
                              </span>
                              <span className="text-slate-400">Vùng {room.areaPercent}% trang</span>
                              {room.color && <span className="inline-flex items-center gap-1 text-slate-500"><i className="w-2.5 h-2.5 rounded-full border border-slate-300" style={{ backgroundColor: room.color }} />{room.color}</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="px-3 sm:px-5 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setPendingSmartPdfImport(null);
                    setShowAddFloorModal(true);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                >
                  ← Quay lại tùy chỉnh
                </button>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => commitPendingSmartPdfImport(false)}
                    className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs"
                  >
                    Chỉ lưu bản vẽ
                  </button>
                  <button
                    type="button"
                    onClick={() => commitPendingSmartPdfImport(true)}
                    disabled={selectedCount === 0 || unnamedCount > 0}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold text-xs shadow-sm"
                  >
                    Tạo mặt bằng &amp; {selectedCount} Căn / Phòng
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* New Defect Form Modal */}
      {canEditDefects && showDefectModal && pinPos && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl lg:max-w-3xl rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
                Định vị Defect tại vị trí ({pinPos.x}%, {pinPos.y}%)
              </h3>
              <button onClick={handleCancelDefectModal} className="font-bold text-slate-500 hover:text-slate-700">✕</button>
            </div>

            <form data-hnl-pc-v3-form="defect-create" onSubmit={handleCreateDefect} className="grid grid-cols-1 lg:grid-cols-6 gap-3.5 text-xs">
              <div className="lg:col-span-2">
                <label className="block text-slate-700 font-bold mb-1">Nhóm lỗi / hạng mục lỗi</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DefectCategory)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 font-bold bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500"
                >
                  {Array.from(new Set([category, ...DEFECT_CATEGORIES])).map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <label className="block text-slate-700 font-bold mb-1">Mô tả lỗi chi tiết</label>
                <textarea
                  placeholder="Ví dụ: Bắn thiếu vít khoảng cách >30cm, khung trần bị võng 10mm..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  className="w-full border border-slate-200 rounded-xl p-2.5"
                  required
                />
                {suggestedDefectCategory && suggestedDefectCategory !== category && (
                  <button
                    type="button"
                    onClick={() => setCategory(suggestedDefectCategory)}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-extrabold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Gợi ý: {suggestedDefectCategory}
                  </button>
                )}
              </div>

              {/* 5 Key Control Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200/80 lg:col-span-6">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">👤 Người Tạo</label>
                  <input
                    type="text"
                    value={currentDefectCreatorLabel}
                    readOnly
                    placeholder="Đang xác định tài khoản Firebase..."
                    className="w-full border border-slate-200 bg-slate-100 rounded-xl p-2 font-semibold text-slate-700"
                  />
                  <p className="mt-1 text-[10px] text-slate-400">Khi lưu, hệ thống tự ghi đúng tài khoản Firebase đang đăng nhập.</p>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">⏱️ Deadline Sửa (Hạn Chót)</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full border border-slate-200 bg-white rounded-xl p-2 font-semibold"
                    required
                  />
                </div>

                <div className="sm:col-span-2">
                  <TeamSelectorInput
                    value={assignedTo}
                    onChange={setAssignedTo}
                    pinPos={pinPos}
                    activeFloorRooms={floorRooms}
                    allRooms={roomProgressList}
                    declaredTeams={teams}
                    listId="defect-team-datalist-create"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">⚠️ Mức Độ Nghiêm Trọng</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as DefectSeverity)}
                    className="w-full border border-slate-200 bg-white rounded-xl p-2 font-semibold"
                  >
                    <option value="Thấp">Thấp</option>
                    <option value="Trung bình">Trung bình</option>
                    <option value="Nghiêm trọng">Nghiêm trọng</option>
                  </select>
                </div>
              </div>

              {/* PhotoAttachmentPicker for multiple photo management during creation */}
              <div className="space-y-3 lg:space-y-0 pt-1 lg:col-span-6 lg:grid lg:grid-cols-2 lg:gap-3">
                <PhotoAttachmentPicker
                  projectId={currentProjectId}
                  entityType="defect"
                  entityId={draftDefectId}
                  category="defect_before"
                  label="Ảnh Báo Lỗi Ban Đầu (Trước Sửa)"
                />
                <PhotoAttachmentPicker
                  projectId={currentProjectId}
                  entityType="defect"
                  entityId={draftDefectId}
                  category="defect_after"
                  label="Ảnh Bằng Chứng Sau Khi Sửa (Tùy Chọn)"
                />
              </div>

              <div data-hnl-pc-v35-actions="defect-save" className="flex gap-2 pt-2 border-t border-slate-100 lg:col-span-6">
                <button
                  type="button"
                  onClick={handleCancelDefectModal}
                  className="flex-1 py-3 bg-slate-100 rounded-xl font-bold text-slate-600"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold shadow-md"
                >
                  Lưu Defect lên mặt bằng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Defect Detail & Control Modal */}
      {activeDefectDetail && (() => {
        const overdueInfo = getDefectOverdueInfo(activeDefectDetail);
        const activeContactTeam = resolveDefectTeam(activeDefectDetail, teams);
        const activeDefectRoomName = activeDefectDetail.roomId
          ? roomProgressList.find((room) => room.id === activeDefectDetail.roomId)?.roomName || ''
          : '';
        const activeDefectShareText = buildDefectShareText(activeDefectDetail, activeDefectRoomName);
        const closeDefectDetail = () => {
          setActiveDefectDetail(null);
          if (onContextReturn) onContextReturn();
          else try {
            if (sessionStorage.getItem('qlct_health_center_return_state')) window.dispatchEvent(new Event('qlct-health-center-return'));
          } catch (_) {}
        };
        const handleDetailFieldChange = (field: keyof DefectItem, value: any) => {
          if (!canEditDefects) return;
          let updated = { ...activeDefectDetail, [field]: value };
          if (field === 'assignedTo') {
            const linkage = resolveDefectLinkageFromSelection(
              { x: activeDefectDetail.x, y: activeDefectDetail.y },
              String(value),
              floorRooms,
              teams
            );
            updated = { ...updated, ...linkage };
          }
          setActiveDefectDetail(updated);
          if (onUpdateDefect) {
            onUpdateDefect(updated);
          }
        };

        const handleStatusChange = async (newStatus: DefectStatus) => {
          if (!canEditDefects) return;
          if (newStatus === 'Đã nghiệm thu' && !activeDefectDetail.afterImageUrl) {
            const afterPhotos = await getEntityPhotos(
              currentProjectId,
              'defect',
              activeDefectDetail.id,
              'defect_after'
            ).catch(() => []);
            const hasAfterEvidence = afterPhotos.some((photo) => !photo.deleted);
            if (!hasAfterEvidence) {
              const ok = await confirmAsync('Defect chưa có ảnh sau sửa/khắc phục. Vẫn chuyển sang Đã nghiệm thu? Chỉ nên tiếp tục khi đã kiểm tra thực tế.');
              if (!ok) return;
            }
          }
          const todayStr = toLocalDateInputValue(new Date());
          const updated = {
            ...activeDefectDetail,
            status: newStatus,
            completedAt: (newStatus === 'Đã khắc phục' || newStatus === 'Đã nghiệm thu')
              ? (activeDefectDetail.completedAt || todayStr)
              : activeDefectDetail.completedAt
          };
          setActiveDefectDetail(updated);
          if (onUpdateDefect) {
            onUpdateDefect(updated);
          } else {
            onUpdateDefectStatus(updated.id, newStatus);
          }
        };

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl rounded-t-3xl sm:rounded-2xl max-h-[95dvh] overflow-y-auto shadow-2xl">
              {/* Sticky actions stay visible while scrolling long Defect content. */}
              <div className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 shadow-sm">
                <span className="min-w-0 truncate text-xs font-bold text-slate-700">Chi tiết Defect</span>
                <div className="flex shrink-0 items-center gap-2">
                  {contextReturnLabel && onContextReturn && (
                    <button type="button" onClick={closeDefectDetail}
                      className="min-h-9 rounded-lg bg-indigo-50 px-3 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                      data-hnl-defect-context-back="true">← Quay lại {contextReturnLabel}</button>
                  )}
                  <button type="button" onClick={closeDefectDetail}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Đóng" aria-label="Đóng chi tiết Defect"
                    data-hnl-defect-detail-dismiss="primary">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="space-y-4 p-5 lg:p-6">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <span className="text-[10px] font-black text-slate-400">[{getDefectShortCode(activeDefectDetail.id)}]</span>
                  <h3 className="text-base font-extrabold text-slate-900">{activeDefectDetail.category}</h3>
                  <p className="mt-1 text-xs font-semibold text-slate-500" data-hnl-defect-created-at="true">
                    Ngày tạo Defect: {activeDefectDetail.createdAt ? formatDateDDMMYYYY(activeDefectDetail.createdAt) : 'Chưa ghi nhận'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {canEditDefects && <button
                    type="button"
                    onClick={() => toggleDefectLock(activeDefectDetail.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black border ${lockedDefectIds.has(activeDefectDetail.id) ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-slate-50 text-slate-600 border-slate-200'}`}
                    title="Khóa vị trí Defect để tránh thay đổi tọa độ ngoài ý muốn"
                  >
                    {lockedDefectIds.has(activeDefectDetail.id) ? '🔒 Mở khóa vị trí' : '🔓 Khóa vị trí'}
                  </button>}
                </div>
              </div>

              {/* Overdue / Progress Banner */}
              <div className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${overdueInfo.badgeClass}`}>
                <div className="flex items-center gap-2.5">
                  <div>
                    <p className="font-black text-xs uppercase tracking-wide">{overdueInfo.statusText}</p>
                    <p className="text-[10px] opacity-80 font-medium">Trạng thái: {getDefectStatusLabel(activeDefectDetail, defectDisplayNow)}</p>
                  </div>
                </div>
                {overdueInfo.isOverdue && (
                  <span className="text-[10px] font-black uppercase px-2.5 py-1 bg-rose-600 text-white rounded-lg animate-pulse shrink-0">
                    Cần xử lý gấp!
                  </span>
                )}
              </div>

              {/* Main Content */}
              <div className="space-y-3 text-xs">
                {/* Description Box */}
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Mô tả lỗi</label>
                  <textarea
                    value={activeDefectDetail.description}
                    readOnly={!canEditDefects}
                    onChange={(e) => handleDetailFieldChange('description', e.target.value)}
                    rows={2}
                    className="w-full border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800"
                  />
                  <div className="flex items-center justify-between gap-2 mt-1 flex-wrap">
                    <p className="text-[10px] text-slate-500 font-medium">
                      📍 Vị trí trên mặt bằng: {activeDefectDetail.floorName || 'Mặt bằng'}
                      {activeDefectRoomName ? <> · 🏠 Căn / Phòng: <strong className="text-slate-700">{activeDefectRoomName}</strong></> : null}
                      {' '}({Math.round(activeDefectDetail.x)}%, {Math.round(activeDefectDetail.y)}%)
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const targetFp = floorPlans.find(f => f.id === activeDefectDetail.floorId || f.floorName === activeDefectDetail.floorName);
                        const floorId = targetFp?.id || activeDefectDetail.floorId || selectedFloorId;
                        pendingFocusRef.current = { floorId, x: activeDefectDetail.x, y: activeDefectDetail.y };
                        const switchingFloor = Boolean(targetFp && targetFp.id !== selectedFloorId);
                        if (switchingFloor && targetFp) setSelectedFloorId(targetFp.id);
                        setSelectedDefectIds([activeDefectDetail.id]);
                        setActiveDefectDetail(null);
                        if (!switchingFloor) {
                          requestAnimationFrame(() => requestAnimationFrame(() => {
                            const pending = pendingFocusRef.current;
                            if (pending) {
                              focusPlanPoint(pending.x, pending.y);
                              pendingFocusRef.current = null;
                            }
                          }));
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-lg text-[11px] font-bold transition-all shadow-2xs shrink-0"
                    >
                      <MapPin className="w-3 h-3 text-indigo-600" />
                      <span>Xem vị trí trên mặt bằng</span>
                    </button>
                    {canEditDefects && (
                      <button
                        type="button"
                        onClick={() => {
                          if (lockedDefectIds.has(activeDefectDetail.id)) {
                            setCopyNotification('🔒 Defect đang khóa vị trí. Mở khóa trước khi di chuyển ghim.');
                            window.setTimeout(() => setCopyNotification(null), 2200);
                            return;
                          }
                          const targetFp = floorPlans.find(f => f.id === activeDefectDetail.floorId || f.floorName === activeDefectDetail.floorName);
                          if (targetFp && targetFp.id !== selectedFloorId) setSelectedFloorId(targetFp.id);
                          setViewMode('all');
                          setMapLayers((prev) => ({ ...prev, defects: true, roomRegions: true, roomLabels: true }));
                          setIsRoomPinPlacementMode(false);
                          setIsDefectPinPlacementMode(false);
                          setDrawTool('none');
                          setSelectedRoomIds([]);
                          setSelectedRoomForDragId(null);
                          setSelectedDefectIds([activeDefectDetail.id]);
                          setRelocatingDefectId(activeDefectDetail.id);
                          setActiveDefectDetail(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 rounded-lg text-[11px] font-black transition-all shadow-2xs shrink-0"
                        title="Chọn vị trí mới cho ghim; hệ thống tự cập nhật liên kết Căn / Phòng và Đội theo vị trí mới"
                      >
                        <Move className="w-3 h-3" />
                        <span>Di chuyển ghim</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 5 Control Fields Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200/80">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">👤 Người Tạo (QC / Giám Sát)</label>
                    <input
                      type="text"
                      value={activeDefectDetail.createdBy || ''}
                      readOnly
                      placeholder="Tự ghi theo tài khoản tạo Defect"
                      className="w-full border border-slate-200 bg-slate-100 rounded-xl p-2 font-semibold text-slate-700"
                    />
                    <p className="mt-1 text-[10px] text-slate-400">Người tạo là thông tin audit, được khóa sau khi tạo Defect.</p>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-1">⏱️ Deadline Sửa (Hạn Chót)</label>
                    <input
                      type="date"
                      value={activeDefectDetail.dueDate || ''}
                      disabled={!canEditDefects}
                      onChange={(e) => handleDetailFieldChange('dueDate', e.target.value)}
                      className="w-full border border-slate-200 bg-white rounded-xl p-2 font-semibold"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-2">
                    {canEditDefects ? (
                      <TeamSelectorInput
                        value={activeDefectDetail.assignedTo || ''}
                        onChange={(val) => handleDetailFieldChange('assignedTo', val)}
                        pinPos={{ x: activeDefectDetail.x, y: activeDefectDetail.y }}
                        activeFloorRooms={floorRooms}
                        allRooms={roomProgressList}
                        declaredTeams={teams}
                        listId="defect-team-datalist-detail"
                      />
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-white p-2 text-[11px] text-slate-700">
                        <span className="font-bold">Đội phụ trách:</span> {activeDefectDetail.assignedTo || 'Chưa gán'}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">Liên hệ người phụ trách / Chia sẻ Defect</div>
                        <div className="mt-0.5 text-[10px] font-semibold text-slate-600">
                          {activeContactTeam?.phone ? `${activeDefectDetail.assignedTo} · ${activeContactTeam.phone}` : 'Chưa có số điện thoại khớp với đội phụ trách. Vẫn có thể sao chép/chia sẻ nội dung Defect.'}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {activeContactTeam?.phone && (
                          <ContactMenu
                            target={{ name: activeDefectDetail.assignedTo || 'Đội phụ trách', phone: activeContactTeam.phone }}
                            context={{ type: 'defect', projectId: currentProjectId, entityId: activeDefectDetail.id, shareText: activeDefectShareText }}
                            triggerLabel="Liên hệ"
                          />
                        )}
                        <ShareEntityMenu
                          projectId={currentProjectId}
                          entityType="defect"
                          entityId={activeDefectDetail.id}
                          title={`Defect ${getDefectShortCode(activeDefectDetail)} · ${activeDefectDetail.floorName || 'Chưa rõ tầng'}`}
                          text={activeDefectShareText}
                          legacyImageUrls={[activeDefectDetail.imageUrl || '', activeDefectDetail.afterImageUrl || '']}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-1">🏁 Ngày Hoàn Thành Thực Tế</label>
                    <input
                      type="date"
                      value={activeDefectDetail.completedAt || ''}
                      disabled={!canEditDefects}
                      onChange={(e) => handleDetailFieldChange('completedAt', e.target.value)}
                      className="w-full border border-slate-200 bg-white rounded-xl p-2 font-semibold"
                    />
                  </div>
                </div>

                {/* Bộ Sưu Tập Ảnh Đính Kèm (Defect Photos) */}
                <div className="space-y-3 pt-1 border-t border-slate-100">
                  <PhotoAttachmentPicker
                    projectId={currentProjectId}
                    entityType="defect"
                    entityId={activeDefectDetail.id}
                    category="defect_before"
                    label="Ảnh Báo Lỗi Ban Đầu (Trước Sửa)"
                    readOnly={!canEditDefects}
                  />
                  <PhotoAttachmentPicker
                    projectId={currentProjectId}
                    entityType="defect"
                    entityId={activeDefectDetail.id}
                    category="defect_after"
                    label="Ảnh Bằng Chứng Sau Khi Sửa (Tùy Chọn)"
                    readOnly={!canEditDefects}
                  />
                </div>

                {/* Status Update Action Grid */}
                {canEditDefects && <div>
                  <label className="block text-slate-700 font-bold mb-1.5">Cập nhật trạng thái kiểm soát</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    <button
                      onClick={() => handleStatusChange('Mới phát hiện')}
                      className={`py-2 px-1 rounded-xl font-bold text-[11px] transition-all ${
                        activeDefectDetail.status === 'Mới phát hiện' ? 'bg-rose-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      🔴 {getDefectStatusLabel({...activeDefectDetail, status: 'Mới phát hiện'}, defectDisplayNow)}
                    </button>

                    <button
                      onClick={() => handleStatusChange('Đang sửa')}
                      className={`py-2 px-1 rounded-xl font-bold text-[11px] transition-all ${
                        activeDefectDetail.status === 'Đang sửa' ? 'bg-amber-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      🟡 Đang Sửa
                    </button>

                    <button
                      onClick={() => handleStatusChange('Đã khắc phục')}
                      className={`py-2 px-1 rounded-xl font-bold text-[11px] transition-all ${
                        activeDefectDetail.status === 'Đã khắc phục' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      🟢 Đã Khắc Phục
                    </button>

                    <button
                      onClick={() => handleStatusChange('Đã nghiệm thu')}
                      className={`py-2 px-1 rounded-xl font-bold text-[11px] transition-all ${
                        activeDefectDetail.status === 'Đã nghiệm thu' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      ✅ Nghiệm thu
                    </button>
                  </div>
                </div>}

                {/* Footer buttons */}
                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                  {canDeleteDefects && <button
                    onClick={async () => {
                      setDeletingDefectTarget(activeDefectDetail);
                      setActiveDefectDetail(null);
                    }}
                    className="text-rose-600 font-bold text-xs hover:underline"
                  >
                    Xóa Lỗi
                  </button>}
                  <button
                    onClick={closeDefectDetail}
                    className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold"
                  >
                    Lưu &amp; Đóng
                  </button>
                </div>
              </div>
              </div>
            </div>
          </div>
        );
      })()}


      {/* FLOOR PLAN APPLY SCOPE — choose one floor or multiple existing floors before selecting a drawing. */}
      {canManageStructure && showFloorPlanApplyScopeModal && updatingFloorPlanId && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[210] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !isConvertingPdf) resetFloorPlanApplyScope(); }}
        >
          <div className="bg-white w-full max-w-xl rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="px-5 pt-5 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Upload className="w-5 h-5 text-indigo-600 shrink-0" />
                  Thêm / Thay bản vẽ mặt bằng
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  Chọn phạm vi áp dụng trước khi chọn ảnh hoặc PDF. Mặc định chỉ thay tầng đang chọn.
                </p>
              </div>
              <button
                type="button"
                onClick={resetFloorPlanApplyScope}
                disabled={isConvertingPdf}
                className="w-9 h-9 shrink-0 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 disabled:opacity-40"
                aria-label="Đóng chọn phạm vi mặt bằng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto overscroll-contain">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFloorPlanApplyMode('single');
                    setFloorPlanApplySelectedIds([updatingFloorPlanId]);
                  }}
                  className={`rounded-2xl border p-3 text-left transition ${floorPlanApplyMode === 'single' ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
                >
                  <div className="text-xs font-extrabold text-slate-900">● Chỉ tầng này</div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {floorPlans.find((plan) => plan.id === updatingFloorPlanId)?.floorName || 'Tầng đang chọn'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFloorPlanApplyMode('multiple');
                    setFloorPlanApplySelectedIds((current) => current.length ? current : [updatingFloorPlanId]);
                  }}
                  className={`rounded-2xl border p-3 text-left transition ${floorPlanApplyMode === 'multiple' ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
                >
                  <div className="text-xs font-extrabold text-slate-900">○ Nhiều tầng</div>
                  <div className="text-[10px] text-slate-500 mt-1">1 tệp bản vẽ dùng chung trên Cloud/R2 · dữ liệu mỗi tầng vẫn riêng</div>
                </button>
              </div>

              {floorPlanApplyMode === 'multiple' && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="text-[11px] font-extrabold text-slate-800">Chọn nhanh khoảng tầng</div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <select
                        value={floorPlanRangeStartId}
                        onChange={(event) => setFloorPlanRangeStartId(event.target.value)}
                        className="min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700"
                      >
                        {orderedFloorPlansForApply.map((plan) => <option key={`from-${plan.id}`} value={plan.id}>{getFloorPlanScopeLabel(plan)}</option>)}
                      </select>
                      <span className="text-slate-400 font-bold">→</span>
                      <select
                        value={floorPlanRangeEndId}
                        onChange={(event) => setFloorPlanRangeEndId(event.target.value)}
                        className="min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700"
                      >
                        {orderedFloorPlansForApply.map((plan) => <option key={`to-${plan.id}`} value={plan.id}>{getFloorPlanScopeLabel(plan)}</option>)}
                      </select>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={selectFloorPlanRange} className="rounded-xl bg-indigo-600 text-white px-3 py-2 text-[10px] font-extrabold hover:bg-indigo-700">Chọn khoảng</button>
                      <button type="button" onClick={() => setFloorPlanApplySelectedIds(orderedFloorPlansForApply.map((plan) => plan.id))} className="rounded-xl bg-white border border-slate-200 text-slate-700 px-3 py-2 text-[10px] font-extrabold hover:bg-slate-100">Chọn tất cả</button>
                      <button type="button" onClick={() => setFloorPlanApplySelectedIds([])} className="rounded-xl bg-white border border-slate-200 text-slate-500 px-3 py-2 text-[10px] font-extrabold hover:bg-slate-100">Bỏ chọn</button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto">
                    {orderedFloorPlansForApply.map((plan) => {
                      const checked = floorPlanApplySelectedIds.includes(plan.id);
                      return (
                        <label key={`apply-${plan.id}`} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-slate-50">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setFloorPlanApplySelectedIds((current) => checked ? current.filter((id) => id !== plan.id) : [...current, plan.id])}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-extrabold text-slate-800 truncate">{getFloorPlanScopeLabel(plan)}</div>
                            <div className="text-[9px] text-slate-500">
                              {plan.id === updatingFloorPlanId ? 'Tầng bắt đầu thao tác · ' : ''}
                              {getFloorPlanAssetGroupInfo(plan).shared
                                ? `Dùng chung bản vẽ · ${getFloorPlanAssetGroupInfo(plan).count} tầng`
                                : 'Bản vẽ riêng'}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[10px] font-semibold text-amber-900">
                    Chỉ thay <b>ảnh nền mặt bằng</b> cho {floorPlanApplySelectedIds.length} tầng. Defect, Căn / Phòng, vùng tô sáng (highlight), tiến độ, checklist và dữ liệu thi công của từng tầng không bị sao chép hoặc trộn.
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Nhiều tầng cần mạng trong lúc áp dụng để upload đúng <b>1 dữ liệu ảnh</b> và công bố cùng một tài nguyên bất biến. Sau đó bộ nhớ ngoại tuyến cũng chỉ tải tài nguyên chung một lần.
                  </div>
                </div>
              )}

              {onUseExistingFloorPlanAsset && floorPlans.length > 1 && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 space-y-2.5">
                  <div>
                    <div className="text-xs font-extrabold text-emerald-950">Hoặc dùng bản vẽ đã có từ tầng khác</div>
                    <div className="mt-0.5 text-[10px] text-emerald-800">
                      Không upload ảnh lại. Chỉ dùng chung asset Cloud/R2 hiện có; dữ liệu thi công của tầng đích vẫn giữ riêng.
                    </div>
                  </div>
                  {reusableFloorPlanSources.length > 0 ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={reuseFloorPlanSourceId}
                        onChange={(event) => setReuseFloorPlanSourceId(event.target.value)}
                        disabled={reuseFloorPlanBusy}
                        className="min-w-0 flex-1 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 disabled:opacity-50"
                      >
                        <option value="">Chọn tầng có bản vẽ sẵn…</option>
                        {reusableFloorPlanSources.map((source) => {
                          const sharedInfo = getFloorPlanAssetGroupInfo(source);
                          return (
                            <option key={source.id} value={source.id}>
                              {getFloorPlanScopeLabel(source)} · {sharedInfo.shared ? `dùng chung ${sharedInfo.count} tầng` : 'bản vẽ riêng'}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={!reuseFloorPlanSourceId || reuseFloorPlanBusy || (floorPlanApplyMode === 'multiple' && floorPlanApplySelectedIds.length === 0)}
                        onClick={() => { void applyExistingFloorPlanAsset(reuseFloorPlanSourceId); }}
                        className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
                      >
                        {reuseFloorPlanBusy ? 'Đang áp dụng…' : 'Dùng bản vẽ này'}
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] font-semibold text-amber-900">
                      Chưa có tầng khác với bản vẽ Cloud đã đồng bộ hoàn chỉnh.
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 bg-white flex items-center justify-between gap-3">
              <div className="text-[10px] font-bold text-slate-500">
                {floorPlanApplyMode === 'multiple' ? `Đã chọn ${floorPlanApplySelectedIds.length}/${floorPlans.length} tầng` : 'Áp dụng 1 tầng'}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={resetFloorPlanApplyScope} disabled={isConvertingPdf} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40">Hủy</button>
                <button
                  type="button"
                  onClick={() => {
                    if (floorPlanApplyMode === 'multiple' && floorPlanApplySelectedIds.length < 2) {
                      alert('Hãy chọn ít nhất 2 tầng hoặc chuyển về “Chỉ tầng này”.');
                      return;
                    }
                    updatePlanInputRef.current?.click();
                  }}
                  disabled={isConvertingPdf || (floorPlanApplyMode === 'multiple' && floorPlanApplySelectedIds.length < 2)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" />
                  {isConvertingPdf ? 'Đang xử lý…' : 'Chọn ảnh / PDF'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}


      {/* MANAGE FLOORS MODAL (Tùy Chỉnh, Đổi Tên, Nhân bản, Xóa tầng) */}
      {canManageStructure && showManageFloorsModal && (
        <div className="hnl-cross-device-safe-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div data-hnl-structure-manager="true" className="hnl-cross-device-safe-dialog bg-white w-full sm:w-[92vw] lg:w-[90vw] max-w-[1360px] rounded-t-3xl sm:rounded-2xl p-4 sm:p-5 space-y-4 max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Settings className="w-5 h-5 text-indigo-600" />
                  Quản lý Khu/Khối &amp; Tầng
                </h3>
                <p className="text-xs text-slate-500 font-medium">Quản lý cấu trúc Khu/Khối → Tầng và các mặt bằng liên quan</p>
              </div>
              <button onClick={() => { setEditingStructureLabel(false); setEditingStructureLabelValue(''); setEditingStructureGroupId(null); setEditingStructureGroupName(''); setEditingFloorId(null); setManagedSelectedFloorIds([]); setManagedTargetStructureGroupId(''); setShowManageFloorsModal(false); }} className="font-bold text-slate-400 hover:text-slate-600 text-lg">✕</button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1 grid grid-cols-1 lg:grid-cols-[minmax(280px,0.30fr)_minmax(0,0.70fr)] gap-4 items-start">
            <div className="lg:sticky lg:top-0">
            {onStructureConfigChange && (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {editingStructureLabel ? (
                      <div className="flex items-center gap-2">
                        <input
                          value={editingStructureLabelValue}
                          onChange={(event) => setEditingStructureLabelValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              setEditingStructureLabel(false);
                              setEditingStructureLabelValue('');
                            }
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-indigo-300 bg-white px-2 py-1.5 text-xs font-bold"
                          placeholder="Tháp, Khối, Xưởng..."
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const nextLabel = editingStructureLabelValue.trim();
                            if (nextLabel && nextLabel !== normalizedStructureConfig.label) {
                              onStructureConfigChange(normalizeStructureGroupConfig({ ...normalizedStructureConfig, label: nextLabel }));
                            }
                            setEditingStructureLabel(false);
                            setEditingStructureLabelValue('');
                          }}
                          className="bg-emerald-600 text-white p-1.5 rounded-lg hover:bg-emerald-700"
                          title="Lưu tên cấp"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => { setEditingStructureLabel(false); setEditingStructureLabelValue(''); }}
                          className="bg-slate-200 text-slate-700 p-1.5 rounded-lg hover:bg-slate-300"
                          title="Hủy"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-extrabold text-slate-900">{normalizedStructureConfig.label}</div>
                          <div className="text-[10px] text-slate-500">Quản lý phân khu → tầng. ID và liên kết dữ liệu giữ nguyên.</div>
                        </div>
                        {normalizedStructureConfig.enabled && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStructureLabel(true);
                              setEditingStructureLabelValue(normalizedStructureConfig.label);
                            }}
                            className="shrink-0 bg-white hover:bg-slate-100 text-slate-700 px-2 py-1.5 rounded-lg border border-indigo-200 text-[10px] font-bold flex items-center gap-1"
                            title="Đổi tên Tháp / Khối / Xưởng"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-indigo-600" /> Sửa tên
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <label className="flex items-center gap-1.5 text-[10px] font-bold shrink-0">
                    <input
                      type="checkbox"
                      checked={normalizedStructureConfig.enabled}
                      onChange={(e) => { void confirmStructureEnabledChange(e.target.checked); }}
                    />
                    Bật
                  </label>
                </div>

                {normalizedStructureConfig.enabled && (
                  <div className="rounded-xl border border-indigo-100 bg-white/80 p-2.5 space-y-1.5">
                    <div className="text-[10px] font-extrabold text-slate-700">Tầng chưa gán nhóm hiển thị tại</div>
                    <select
                      value={normalizedStructureConfig.defaultGroupId}
                      onChange={(event) => onStructureConfigChange(normalizeStructureGroupConfig({
                        ...normalizedStructureConfig,
                        defaultGroupId: event.target.value,
                      }))}
                      className="w-full rounded-lg border border-indigo-200 bg-white px-2 py-2 text-xs font-bold text-slate-800"
                    >
                      {normalizedStructureConfig.groups.map((group) => (
                        <option key={group.id} value={group.id}>{group.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {normalizedStructureConfig.enabled && <>
                  {normalizedStructureConfig.groups.length >= 6 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-800">Sắp xếp Khu/Khối</div>
                      <QuickSortBar
                        itemCount={normalizedStructureConfig.groups.length}
                        options={[
                          { key: 'name', label: 'Tên Khu/Khối', kind: 'alpha' },
                          { key: 'floors', label: 'Số tầng', kind: 'number' },
                        ]}
                        activeKey={groupSortBy === 'none' ? null : groupSortBy}
                        order={groupSortOrder}
                        onChange={(key, order) => applyGroupQuickSort(key, order)}
                        onToggleOrder={() => {
                          if (groupSortBy === 'none') return;
                          applyGroupQuickSort(groupSortBy, groupSortOrder === 'asc' ? 'desc' : 'asc');
                        }}
                        onReset={() => { setGroupSortBy('none'); setGroupSortOrder('asc'); }}
                        resetLabel="Thứ tự đã lưu"
                      />
                    </div>
                  )}

                  <div data-hnl-structure-group-view="fixed" className="space-y-2">
                    {normalizedStructureConfig.groups.map((group, groupIndex) => {
                      const count = floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === group.id).length;
                      const isEditingGroup = editingStructureGroupId === group.id;
                      return (
                        <div key={group.id} data-hnl-structure-group-card={group.id} className="rounded-xl border border-slate-200 bg-white min-w-0 p-2 space-y-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {isEditingGroup ? (
                              <>
                                <input
                                  className="min-w-0 flex-1 rounded-lg border border-indigo-300 px-2 py-1.5 text-xs font-bold"
                                  value={editingStructureGroupName}
                                  onChange={(event) => setEditingStructureGroupName(event.target.value)}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                      setEditingStructureGroupId(null);
                                      setEditingStructureGroupName('');
                                    }
                                  }}
                                  placeholder="Ví dụ: Tháp 1, Khối A"
                                  autoComplete="off"
                                  spellCheck={false}
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextName = editingStructureGroupName.trim();
                                    if (!nextName || nextName === group.name) {
                                      setEditingStructureGroupId(null);
                                      setEditingStructureGroupName('');
                                      return;
                                    }
                                    onStructureConfigChange(normalizeStructureGroupConfig({
                                      ...normalizedStructureConfig,
                                      groups: normalizedStructureConfig.groups.map((item) => item.id === group.id ? { ...item, name: nextName } : item),
                                    }));
                                    setEditingStructureGroupId(null);
                                    setEditingStructureGroupName('');
                                  }}
                                  className="bg-emerald-600 text-white p-1.5 rounded-lg hover:bg-emerald-700"
                                  title="Lưu tên Khu/Khối"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setEditingStructureGroupId(null); setEditingStructureGroupName(''); }}
                                  className="bg-slate-200 text-slate-700 p-1.5 rounded-lg hover:bg-slate-300"
                                  title="Hủy"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-extrabold text-slate-900">{group.name}</div>
                                  <div className="text-[9px] text-slate-500">{count} tầng · ID giữ nguyên</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => { setEditingStructureGroupId(group.id); setEditingStructureGroupName(group.name); }}
                                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1"
                                  title="Sửa tên Khu/Khối"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-indigo-600" /> Sửa
                                </button>
                              </>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <MoveOrderControls
                              disableUp={groupIndex === 0}
                              disableDown={groupIndex === normalizedStructureConfig.groups.length - 1}
                              onMoveUp={() => moveStructureGroup(group.id, 'up')}
                              onMoveDown={() => moveStructureGroup(group.id, 'down')}
                              label="Sắp thứ tự Khu/Khối"
                            />
                            <button
                              type="button"
                              disabled={count > 0 || normalizedStructureConfig.groups.length <= 1 || !onDeleteStructureGroup}
                              onClick={() => {
                                if (!window.confirm(`Đưa Khu/Khối "${group.name}" vào Thùng rác? Chỉ xóa khi không có tầng liên kết, kể cả tầng đã xóa.`)) return;
                                void onDeleteStructureGroup?.(group.id);
                              }}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:text-slate-300 disabled:cursor-not-allowed"
                              title={count > 0 ? 'Hãy chuyển các tầng sang Khu/Khối khác trước khi xóa' : 'Xóa Khu/Khối'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => onStructureConfigChange(normalizeStructureGroupConfig({
                      ...normalizedStructureConfig,
                      groups: [
                        ...normalizedStructureConfig.groups,
                        {
                          id: createStructureGroupId(),
                          name: `${normalizedStructureConfig.label || 'Khu / Khối'} ${normalizedStructureConfig.groups.length + 1}`,
                          order: normalizedStructureConfig.groups.length,
                        },
                      ],
                    }))}
                    data-hnl-pc-v35-trigger="add-structure-group"
                    className="w-full rounded-xl border border-dashed border-indigo-300 bg-white py-2 text-[11px] font-bold text-indigo-700"
                  >
                    <Plus className="inline w-3.5 h-3.5 mr-1" />Thêm {normalizedStructureConfig.label || 'Khu / Khối'}
                  </button>
                </>}
              </div>
            )}

            </div>
            <div className="min-w-0 space-y-4">
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-indigo-950">Thao tác tầng đã chọn</div>
                  <div className="text-[10px] text-indigo-700">Đánh dấu checkbox ở từng tầng hoặc chọn cả Khu/Khối, sau đó Di chuyển thứ tự / Đổi Khu/Khối / Thay bản vẽ / Nhân bản / Xóa.</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setManagedSelectedFloorIds(managementFloorPlans.map((floor) => floor.id))}
                    disabled={managementFloorPlans.length === 0 || managedSelectedFloorIds.length === managementFloorPlans.length}
                    className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-indigo-700 disabled:opacity-40"
                  >
                    Chọn tất cả
                  </button>
                  <button
                    type="button"
                    onClick={clearManagedFloorSelection}
                    disabled={managedSelectedFloorIds.length === 0}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-600 disabled:opacity-40"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-white/70 bg-white/80 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-[11px] font-extrabold text-slate-700">Đã chọn {managedSelectedFloorIds.length} tầng</div>
                  {normalizedStructureConfig.enabled && (
                    <>
                      <select
                        value={managedTargetStructureGroupId}
                        onChange={(event) => setManagedTargetStructureGroupId(event.target.value)}
                        disabled={managedSelectedFloorIds.length === 0}
                        className="min-w-[170px] flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 disabled:opacity-40"
                      >
                        <option value="">Chọn Khu/Khối đích…</option>
                        {normalizedStructureConfig.groups.map((group) => (
                          <option key={group.id} value={group.id}>{group.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={managedSelectedFloorIds.length === 0 || !managedTargetStructureGroupId}
                        onClick={() => { void moveSelectedFloorsToStructureGroupStable(managedSelectedFloorIds, managedTargetStructureGroupId); }}
                        className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Đổi Khu/Khối
                      </button>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-extrabold text-slate-600">Di chuyển thứ tự:</span>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0 || !onReorderFloorPlans || floorSortBy !== 'none'}
                    onClick={() => moveSelectedFloorsWithinGroups('top')}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    title="Đưa các tầng đã chọn lên đầu trong Khu/Khối hiện tại"
                  >
                    <ChevronsUp className="inline h-3.5 w-3.5 mr-1" />Đầu
                  </button>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0 || !onReorderFloorPlans || floorSortBy !== 'none'}
                    onClick={() => moveSelectedFloorsWithinGroups('up')}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    title="Di chuyển các tầng đã chọn lên 1 bậc, giữ nguyên thứ tự nội bộ"
                  >
                    <ArrowUp className="inline h-3.5 w-3.5 mr-1" />Lên
                  </button>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0 || !onReorderFloorPlans || floorSortBy !== 'none'}
                    onClick={() => moveSelectedFloorsWithinGroups('down')}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    title="Di chuyển các tầng đã chọn xuống 1 bậc, giữ nguyên thứ tự nội bộ"
                  >
                    <ArrowDown className="inline h-3.5 w-3.5 mr-1" />Xuống
                  </button>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0 || !onReorderFloorPlans || floorSortBy !== 'none'}
                    onClick={() => moveSelectedFloorsWithinGroups('bottom')}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    title="Đưa các tầng đã chọn xuống cuối trong Khu/Khối hiện tại"
                  >
                    <ChevronsDown className="inline h-3.5 w-3.5 mr-1" />Cuối
                  </button>
                  {floorSortBy !== 'none' && managedSelectedFloorIds.length > 0 && (
                    <span className="text-[9px] font-semibold text-amber-700">Bấm “Thứ tự đã lưu” để bật di chuyển thủ công.</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600">
                    Số bản / tầng
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={managedDuplicateCopies}
                      onChange={(event) => setManagedDuplicateCopies(Math.max(1, Math.min(20, Number(event.target.value) || 1)))}
                      disabled={managedSelectedFloorIds.length === 0}
                      className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-xs font-extrabold text-slate-800 disabled:opacity-40"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0}
                    onClick={() => openFloorPlanApplyScopeForManagedSelection(managedSelectedFloorIds)}
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                    title="Thay ảnh/PDF mặt bằng cho các tầng đang chọn"
                  >
                    <Upload className="inline h-3.5 w-3.5 mr-1" />
                    Thay bản vẽ
                  </button>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0 || !onDuplicateFloorPlan}
                    onClick={() => { void duplicateManagedFloors(); }}
                    className="rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-extrabold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
                  >
                    <Copy className="inline h-3.5 w-3.5 mr-1" />
                    Nhân bản
                  </button>
                  <button
                    type="button"
                    disabled={managedSelectedFloorIds.length === 0 || managedSelectedFloorIds.length >= floorPlans.length}
                    onClick={() => { void deleteManagedFloors(); }}
                    className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                  >
                    <Trash2 className="inline h-3.5 w-3.5 mr-1" />
                    Xóa
                  </button>
                  {managedSelectedFloorIds.length > 0 && (
                    <span className="text-[10px] font-semibold text-slate-500">
                      Nhân bản sẽ tạo {Math.min(50, managedSelectedFloorIds.length * Math.max(1, managedDuplicateCopies || 1))} tầng mới.
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Quick View and Sort Floors Controls */}
            {(normalizedStructureConfig.enabled
              ? Math.max(0, ...normalizedStructureConfig.groups.map((group) =>
                  floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === group.id).length
                ))
              : floorPlans.length) >= 6 && (
              <div className="space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-800">
                  Sắp xếp Tầng trong từng Khu/Khối
                </div>
                <QuickSortBar
                  itemCount={normalizedStructureConfig.enabled
                    ? Math.max(0, ...normalizedStructureConfig.groups.map((group) =>
                        floorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === group.id).length
                      ))
                    : floorPlans.length}
                  options={[
                    { key: 'name', label: 'Tên tầng', kind: 'floor' },
                    { key: 'rooms', label: 'Số Căn / Phòng', kind: 'number' },
                    { key: 'defects', label: 'Số Defect', kind: 'number' },
                  ]}
                  activeKey={floorSortBy === 'none' ? null : floorSortBy}
                  order={floorSortOrder}
                  onChange={(key, order) => applyFloorQuickSortWithinGroups(key, order)}
                  onToggleOrder={() => {
                    if (floorSortBy === 'none') return;
                    applyFloorQuickSortWithinGroups(floorSortBy, floorSortOrder === 'asc' ? 'desc' : 'asc');
                  }}
                  onReset={() => { setFloorSortBy('none'); setFloorSortOrder('asc'); }}
                  resetLabel="Thứ tự đã lưu"
                />
              </div>
            )}

            {normalizedStructureConfig.enabled && normalizedStructureConfig.groups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-extrabold text-slate-700">Hiển thị Khu/Khối & Tầng</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={collapseAllManagedStructureGroups}
                    disabled={normalizedStructureConfig.groups.every((group) => collapsedManagedStructureGroupIds.includes(group.id))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <ChevronsUp className="inline h-3.5 w-3.5 mr-1" />Thu gọn tất cả
                  </button>
                  <button
                    type="button"
                    onClick={expandAllManagedStructureGroups}
                    disabled={collapsedManagedStructureGroupIds.length === 0}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <ChevronsDown className="inline h-3.5 w-3.5 mr-1" />Mở tất cả
                  </button>
                </div>
              </div>
            )}

            {/* List of Floor Plans */}
            <div data-hnl-managed-floor-view="fixed" className="space-y-2.5">
              {managementFloorPlans.map((fp, index) => {
                const isSelected = selectedFloorId === fp.id;
                const roomCount = roomProgressList.filter((r) => r.floorId === fp.id && isOperationalFloorRecord(r)).length;
                const defectCount = defects.filter((d) => d.floorId === fp.id).length;
                const isEditingThis = editingFloorId === fp.id;
                const currentGroupId = normalizedStructureConfig.enabled
                  ? resolveFloorStructureGroupId(fp, normalizedStructureConfig)
                  : '__all__';
                const previousGroupId = index > 0 && normalizedStructureConfig.enabled
                  ? resolveFloorStructureGroupId(managementFloorPlans[index - 1], normalizedStructureConfig)
                  : null;
                const showGroupHeader = normalizedStructureConfig.enabled && currentGroupId !== previousGroupId;
                const currentGroupFloors = normalizedStructureConfig.enabled
                  ? managementFloorPlans.filter((floor) => resolveFloorStructureGroupId(floor, normalizedStructureConfig) === currentGroupId)
                  : managementFloorPlans;
                const currentGroupIndex = currentGroupFloors.findIndex((floor) => floor.id === fp.id);
                const isCurrentGroupCollapsed = normalizedStructureConfig.enabled && collapsedManagedStructureGroupIds.includes(currentGroupId);
                if (isCurrentGroupCollapsed && !showGroupHeader) return null;

                return (
                  <div key={fp.id} className="space-y-2.5">
                    {showGroupHeader && (
                      <div className="flex items-center justify-between rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <label
                              className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[10px] font-bold text-indigo-700"
                              title={`Chọn tất cả ${currentGroupFloors.length} tầng trong ${getStructureGroupName(currentGroupId, normalizedStructureConfig)}`}
                            >
                              <input
                                type="checkbox"
                                checked={currentGroupFloors.length > 0 && currentGroupFloors.every((floor) => managedSelectedFloorIds.includes(floor.id))}
                                onChange={(event) => {
                                  const groupIds = currentGroupFloors.map((floor) => floor.id);
                                  setManagedSelectedFloorIds((current) => {
                                    if (event.target.checked) return Array.from(new Set([...current, ...groupIds]));
                                    const remove = new Set(groupIds);
                                    return current.filter((id) => !remove.has(id));
                                  });
                                }}
                                className="h-4 w-4 shrink-0 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>Chọn tất cả</span>
                            </label>
                          <button aria-expanded={!isCurrentGroupCollapsed}
                            type="button"
                            onClick={() => toggleManagedStructureGroupCollapsed(currentGroupId)}
                            className="min-w-0 flex items-center gap-1 truncate text-left text-xs font-extrabold text-indigo-900 hover:text-indigo-700"
                            title={isCurrentGroupCollapsed ? 'Mở các tầng trong Khu/Khối' : 'Thu gọn các tầng trong Khu/Khối'}
                          >
                            <ChevronDown data-open={!isCurrentGroupCollapsed} className="hnl-disclosure-chevron h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{getStructureGroupName(currentGroupId, normalizedStructureConfig)}</span>
                          </button>
                        </div>
                        <div className="text-[10px] font-bold text-indigo-600">{currentGroupFloors.length} tầng</div>
                      </div>
                    )}
                  {!isCurrentGroupCollapsed && (
                  <div
                    data-hnl-managed-floor-card={fp.id}
                    className={`rounded-2xl border transition-all grid grid-cols-[minmax(0,1fr)_auto] items-start min-w-0 p-3 gap-2.5 ${
                      isSelected
                        ? 'bg-indigo-50/50 border-indigo-300 ring-1 ring-indigo-200'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (isEditingThis) return;
                        setSelectedFloorId(fp.id);
                        setShowManageFloorsModal(false);
                      }}
                      onKeyDown={(event) => {
                        // Children (rename input/checkbox/buttons) own their keyboard input.
                        // Only use Space and Enter to activate the focused floor card itself.
                        if (event.target !== event.currentTarget) return;
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        if (isEditingThis) return;
                        setSelectedFloorId(fp.id);
                        setShowManageFloorsModal(false);
                      }}
                      className="min-w-0 flex flex-1 items-center gap-3 text-left"
                      title={`Mở ${fp.floorName}`}
                    >
                      <input
                          type="checkbox"
                          checked={managedSelectedFloorIds.includes(fp.id)}
                          onChange={(event) => {
                            setManagedSelectedFloorIds((current) => event.target.checked
                              ? Array.from(new Set([...current, fp.id]))
                              : current.filter((id) => id !== fp.id));
                          }}
                          onClick={(event) => event.stopPropagation()}
                          className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          aria-label={`Chọn ${fp.floorName}`}
                        />
                      <div className="rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 relative group w-12 h-12">
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-[9px] text-slate-400 font-bold bg-slate-100">
                          <ImageIcon className="w-4 h-4" />
                          <span>Mặt bằng</span>
                        </div>
                        {fp.imageUrl && (
                          <img
                            src={fp.imageUrl}
                            alt={fp.floorName}
                            loading="lazy"
                            decoding="async"
                            className="relative z-10 w-full h-full object-cover"
                            onError={(event) => { event.currentTarget.style.display = 'none'; }}
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        {isEditingThis ? (
                          <div className="flex items-center gap-1.5 w-full sm:w-auto" onClick={(event) => event.stopPropagation()}>
                            <input
                              type="text"
                              value={editingFloorName}
                              onChange={(e) => setEditingFloorName(e.target.value)}
                              className="min-w-0 flex-1 border border-indigo-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (editingFloorName.trim() && onRenameFloorPlan) {
                                  onRenameFloorPlan(fp.id, editingFloorName.trim());
                                }
                                setEditingFloorId(null);
                              }}
                              className="bg-emerald-600 text-white p-1 rounded-lg text-xs font-bold hover:bg-emerald-700"
                              title="Lưu tên"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFloorId(null)}
                              className="bg-slate-200 text-slate-700 p-1 rounded-lg text-xs font-bold hover:bg-slate-300"
                              title="Hủy"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="min-w-0 truncate font-extrabold text-sm text-slate-900" title={fp.floorName}>{fp.floorName}</span>
                            {isSelected && (
                              <span className="bg-indigo-600 text-white text-[9px] font-extrabold px-2 py-0.2 rounded-full">
                                Đang xem
                              </span>
                            )}
                          </div>
                        )}

                        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium flex-wrap">
                          <span>🎨 {roomCount} Căn / Phòng</span>
                          <span>•</span>
                          <span>📌 {defectCount} ghim lỗi</span>
                          {normalizedStructureConfig.enabled && (
                            <>
                              <span>•</span>
                              <span className="font-bold text-indigo-600">{getFloorStructureGroupName(fp, normalizedStructureConfig)}</span>
                            </>
                          )}
                          <span>•</span>
                          {getFloorPlanAssetGroupInfo(fp).shared ? (
                            <span
                              className="font-bold text-emerald-700"
                              title={`Dùng chung với: ${getFloorPlanAssetGroupInfo(fp).floorNames.join(', ')}`}
                            >
                              🔗 Dùng chung bản vẽ · {getFloorPlanAssetGroupInfo(fp).count} tầng
                            </span>
                          ) : (
                            <span className="font-bold text-slate-500">🖼️ Bản vẽ riêng</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Fixed floor overflow actions: never move with long floor names. */}
                    <details className="relative group shrink-0 justify-self-end self-start">
                      <summary className="list-none cursor-pointer bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all select-none" title="Sửa tên / Nhân bản / Xóa">
                        •••
                      </summary>
                      <div className="absolute right-0 top-full z-30 mt-1 w-40 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                          <button
                            type="button"
                            onClick={(event) => {
                              setEditingFloorId(fp.id);
                              setEditingFloorName(fp.floorName);
                              event.currentTarget.closest('details')?.removeAttribute('open');
                            }}
                            className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-100 flex items-center gap-2"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-indigo-600" /> Đổi tên
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              handleDuplicateFloor(fp.id, fp.floorName);
                              event.currentTarget.closest('details')?.removeAttribute('open');
                            }}
                            className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50 flex items-center gap-2"
                          >
                            <Copy className="w-3.5 h-3.5" /> Nhân bản
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              handleDeleteFloor(fp.id, fp.floorName);
                              event.currentTarget.closest('details')?.removeAttribute('open');
                            }}
                            className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-bold text-rose-700 hover:bg-rose-50 flex items-center gap-2"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Xóa tầng
                          </button>
                      </div>
                    </details>

                    <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                      {normalizedStructureConfig.enabled && (
                        <select
                          value={resolveFloorStructureGroupId(fp, normalizedStructureConfig)}
                          onChange={(event) => changeFloorStructureGroupStable(fp.id, event.target.value)}
                          disabled={managedSelectedFloorIds.length > 0}
                          className="min-w-0 max-w-[150px] rounded-xl border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[10px] font-bold text-indigo-700 disabled:opacity-40"
                          title={`Gán tầng vào ${normalizedStructureConfig.label}`}
                        >
                          {normalizedStructureConfig.groups.map((group) => (
                            <option key={group.id} value={group.id}>{group.name}</option>
                          ))}
                        </select>
                      )}
                      {floorSortBy === 'none' && managedSelectedFloorIds.length === 0 && (
                        <MoveOrderControls
                          disableUp={currentGroupIndex === 0}
                          disableDown={currentGroupIndex === currentGroupFloors.length - 1}
                          onMoveUp={() => moveFloorWithinGroup(fp.id, 'up')}
                          onMoveDown={() => moveFloorWithinGroup(fp.id, 'down')}
                          label="Sắp thứ tự tầng"
                        />
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          openFloorPlanApplyScope(fp.id);
                        }}
                        disabled={managedSelectedFloorIds.length > 0}
                        className="flex bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-2 py-1.5 rounded-xl text-xs font-bold items-center gap-1 transition-all disabled:opacity-40"
                        title="Cập nhật tệp ảnh hoặc PDF bản vẽ mới cho tầng này"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="hidden sm:inline">Bản vẽ</span>
                      </button>
                    </div>
                  </div>
                  )}
                  </div>
                );
              })}
            </div>

            {/* Bottom Add Actions */}
            <div data-hnl-pc-v35-actions="floor-manage-add" className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={async () => {
                  setEditingStructureLabel(false);
                  setEditingStructureLabelValue('');
                  setEditingStructureGroupId(null);
                  setEditingStructureGroupName('');
                  setNewFloorStructureGroupId(getSuggestedNewFloorStructureGroupId());
                  setShowManageFloorsModal(false);
                  setShowQuickAddFloorModal(true);
                }}
                className="flex-1 py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all"
              >
                <Plus className="w-4 h-4" />
                Thêm tầng nhanh (không cần ảnh)
              </button>

              <button
                type="button"
                onClick={async () => {
                  setEditingStructureLabel(false);
                  setEditingStructureLabelValue('');
                  setEditingStructureGroupId(null);
                  setEditingStructureGroupName('');
                  setNewFloorStructureGroupId(getSuggestedNewFloorStructureGroupId());
                  setShowManageFloorsModal(false);
                  setShowAddFloorModal(true);
                }}
                className="flex-1 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                Tải bản vẽ ảnh / PDF
              </button>
            </div>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* QUICK ADD FLOOR MODAL (Thêm Tầng Nhanh) */}
      {canManageStructure && showQuickAddFloorModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-indigo-600" />
                Thêm tầng mới cho dự án
              </h3>
              <button onClick={() => setShowQuickAddFloorModal(false)} className="font-bold text-slate-400">✕</button>
            </div>

            <form onSubmit={handleQuickAddFloorSubmit} className="space-y-3 text-xs">
              {normalizedStructureConfig.enabled && (
                <div>
                  <label className="block text-slate-700 font-bold mb-1">{normalizedStructureConfig.label}</label>
                  <select
                    value={newFloorStructureGroupId}
                    onChange={(event) => setNewFloorStructureGroupId(event.target.value)}
                    className="w-full border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900"
                  >
                    {normalizedStructureConfig.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Tên tầng / khu vực mới</label>
                <input
                  type="text"
                  placeholder="Ví dụ: Tầng 3, Tầng 4, Tầng Thượng..."
                  value={quickFloorNameInput}
                  onChange={(e) => setQuickFloorNameInput(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  autoFocus
                  required
                />
              </div>

              <p className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-100 italic">
                💡 Hệ thống sẽ tự động khởi tạo mặt bằng cho tầng mới. Bạn có thể tự do vẽ các khung highlight hoặc tải bản vẽ riêng lên bất kỳ lúc nào!
              </p>

              <div data-hnl-pc-v35-actions="floor-add" className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickAddFloorModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 rounded-xl font-bold text-slate-600 hover:bg-slate-200"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md"
                >
                  Tạo tầng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE FLOOR MODAL */}
      {deletingFloorTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border border-rose-100 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Xác nhận xóa mặt bằng tầng</h3>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn xóa <span className="font-bold text-rose-600">"{deletingFloorTarget.name}"</span>?
              </p>
              <p className="text-[11px] text-slate-500 mt-2 bg-rose-50 border border-rose-100 rounded-lg p-2 leading-relaxed">
                Sẽ xóa <strong>{roomProgressList.filter((r) => r.floorId === deletingFloorTarget.id && isOperationalFloorRecord(r)).length}</strong> Căn / Phòng và bản vẽ của tầng này.{' '}
                <strong>{defects.filter((d) => d.floorId === deletingFloorTarget.id).length}</strong> Defect và{' '}
                <strong>{checklistItems.filter((c) => c.floorId === deletingFloorTarget.id || c.floorName === deletingFloorTarget.name).length}</strong> Checklist được <strong>giữ làm lịch sử</strong> nhưng bỏ liên kết khỏi tầng đã xóa.
                Khối lượng và nhật ký đội cũng được giữ lại và tự bỏ liên kết tới tầng.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingFloorTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteFloor}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Xóa tầng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DUPLICATE FLOOR MODAL */}
      {duplicatingFloorTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border border-indigo-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <Copy className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Nhân bản tầng</h3>
                <p className="text-xs text-slate-500">Tạo bản sao mặt bằng từ <strong className="text-slate-800">{duplicatingFloorTarget.name}</strong></p>
                <p className="text-[10.5px] text-emerald-700 mt-1">Sao chép bản vẽ, Căn / Phòng, hạng mục và tiêu chí Checklist; tự đặt tiến độ về Chưa làm/Chưa nghiệm thu và không sao chép Defect.</p>
              </div>
            </div>

            <form onSubmit={handleConfirmDuplicateFloor} className="space-y-3">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Tên tầng mới:
                </label>
                <input
                  type="text"
                  value={duplicateFloorNameInput}
                  onChange={(e) => setDuplicateFloorNameInput(e.target.value)}
                  placeholder="VD: Tầng 2, Tầng 3..."
                  className="w-full text-xs font-bold bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-xl px-3 py-2.5 outline-none"
                  autoFocus
                  required
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDuplicatingFloorTarget(null)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmDuplicateFloor()}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-4 h-4" />
                  Xác nhận nhân bản
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE ROOM HIGHLIGHT MODAL */}
      {deletingRoomTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border border-rose-100 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Xóa vùng Căn / Phòng</h3>
              <p className="text-xs text-slate-500 mt-1">
                Xóa vùng highlight <span className="font-bold text-rose-600">"{deletingRoomTarget.name}"</span>?
              </p>
              <p className="text-[10.5px] text-slate-400 mt-1 leading-relaxed">
                Defect và Checklist đã gắn với Căn / Phòng sẽ được giữ lại để không mất lịch sử, nhưng tự bỏ liên kết tới Căn / Phòng đã xóa.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingRoomTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRoom}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE DEFECT PIN MODAL */}
      {canDeleteDefects && deletingDefectTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border border-rose-100 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Xác nhận xóa Vị trí Defect</h3>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn xóa báo lỗi <strong className="text-slate-800 font-bold">[{deletingDefectTarget.id}] - {deletingDefectTarget.category}</strong> tại vị trí ({deletingDefectTarget.x}%, {deletingDefectTarget.y}%) không?
              </p>
              <p className="text-[11px] text-indigo-600 mt-1 font-medium">💡 Thao tác này có thể Hoàn tác.</p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingDefectTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!canDeleteDefects) return;
                  onDeleteDefect(deletingDefectTarget.id);
                  setDeletingDefectTarget(null);
                }}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE ORPHANED ROOMS MODAL */}
      {canManageStructure && confirmDeleteOrphanedModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border border-rose-100 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Xác nhận xóa Phòng Ẩn</h3>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn xóa toàn bộ <span className="font-bold text-rose-600">{orphanedRooms.length} phòng ẩn / mất liên kết</span> khỏi hệ thống không?
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOrphanedModal(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAllOrphaned}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-extrabold text-xs shadow-md"
              >
                Xác nhận xóa Sạch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Editor Modal */}
      {editingPhotoUrl && (
        <ImageEditorModal
          isOpen={isImageEditorOpen}
          onClose={() => {
            setIsImageEditorOpen(false);
            setEditingPhotoUrl(null);
            if (photoInputRef.current) photoInputRef.current.value = '';
          }}
          imageUrl={editingPhotoUrl}
          imageKind="defect"
          onSave={handleSaveEditedPhoto}
        />
      )}

      {/* Image Viewer Modal */}
      {viewingImageUrl && (
        <ImageViewerModal
          isOpen={!!viewingImageUrl}
          onClose={() => setViewingImageUrl(null)}
          imageUrl={viewingImageUrl}
        />
      )}

      {viewingImageSet && (
        <ImageViewerModal
          isOpen={!!viewingImageSet}
          onClose={() => {
            viewingImageSet.images.forEach((url) => {
              if (url.startsWith('blob:')) { try { URL.revokeObjectURL(url); } catch {} }
            });
            setViewingImageSet(null);
          }}
          images={viewingImageSet.images}
          initialIndex={viewingImageSet.initialIndex}
        />
      )}

      {/* MOBILE LONG PRESS TOUCH CONTEXT MENU */}
      {canManageStructure && touchMenu && createPortal(
        <div
          data-hnl-highlight-context-overlay="true"
          data-hnl-highlight-context-mode={touchMenu.mode === 'layers' ? 'layers' : 'context'}
          className={`fixed inset-0 ${isFullscreen ? 'z-[120]' : 'z-50'} bg-black/20 backdrop-blur-[1px]`} 
          onClick={(e) => {
            e.stopPropagation();
            setTouchMenu(null);
          }}
        >
          <div
            style={{
              position: 'fixed',
              top: Math.max(10, Math.min(window.innerHeight - 350, touchMenu.clientY)),
              left: Math.max(10, Math.min(window.innerWidth - (touchMenu.mode === 'layers' ? 330 : 228), touchMenu.clientX)),
              maxHeight: `calc(100dvh - ${Math.max(10, Math.min(window.innerHeight - 350, touchMenu.clientY)) + 10}px)`,
            }}
            data-hnl-highlight-context-panel="true"
            role={touchMenu.mode === 'layers' ? 'dialog' : undefined}
            aria-label={touchMenu.mode === 'layers' ? 'Thứ tự lớp Highlight' : undefined}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 shadow-2xl rounded-2xl p-2.5 w-56 max-w-[calc(100vw-20px)] overflow-y-auto overscroll-contain flex flex-col gap-1 z-55 animate-in fade-in zoom-in duration-100"
          >
            <div data-hnl-highlight-menu-header="true" className="flex shrink-0 items-center gap-2 px-2 py-1 text-[10px] text-slate-400 font-extrabold border-b border-slate-100 pb-1.5 mb-1">
              <div className="min-w-0 flex-1">
                {touchMenu.mode === 'layers' && <div className="flex items-center gap-2 text-sm text-slate-800 font-black"><Layers className="w-4 h-4 text-indigo-600 shrink-0"/>Thứ tự lớp Highlight</div>}
                <div className="truncate">{touchMenu.room ? `Căn: ${touchMenu.room.roomName}` : 'Mặt bằng'}</div>
              </div>
              <button type="button" aria-label="Đóng menu Highlight" onClick={() => setTouchMenu(null)} className="shrink-0 flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"><X className="w-4 h-4"/></button>
            </div>
            
            {(layerMenuRooms.length > 1 || (!menuLayerRoom && layerMenuRooms.length > 0)) && (
              <div data-hnl-highlight-overlap-picker="true" className="flex flex-col gap-1 border-b border-slate-100 pb-1">
                <span className="px-2 text-[10px] font-bold text-slate-500">Chọn Highlight chồng nhau ({layerMenuRooms.length})</span>
                {layerMenuRooms.map((candidate, index) => (
                  <button key={candidate.id} type="button" data-hnl-highlight-layer-choice={candidate.id}
                    aria-pressed={menuLayerRoom?.id === candidate.id}
                    className={'w-full text-left px-2 py-1.5 rounded-lg text-xs break-words '+(menuLayerRoom?.id === candidate.id ? 'bg-indigo-100 text-indigo-900 font-bold' : 'hover:bg-slate-100 text-slate-700')}
                    onClick={() => { setSelectedRoomIds([candidate.id]); setSelectedRoomForDragId(candidate.id); setTouchMenu(prev => prev ? {...prev, room: candidate} : null); }}>
                    {index + 1}. {candidate.roomName}{candidate.workCategory ? ' · '+candidate.workCategory : ''}{touchMenu.mode === 'layers' && (menuLayerRoom?.id === candidate.id ? ' · Đang chọn' : '')}
                  </button>
                ))}
              </div>
            )}
            {menuLayerRoom && onUpdateFloorPlan && mapLayers.roomRegions && !isRoomCreationDrawing && !isShapeDrawing && !isDefectPinPlacementMode && !relocatingDefectId && (
              <div data-hnl-highlight-layer-actions="true" className="flex flex-col gap-1 border-b border-slate-100 pb-1">
                {([['front','⇈ Đưa lên trên cùng'],['forward','↑ Đưa lên một lớp'],['backward','↓ Đưa xuống một lớp'],['back','⇊ Đưa xuống dưới cùng']] as const).map(([move,label]) =>
                  <button type="button" key={move} data-hnl-highlight-layer-move={move} onClick={() => changeHighlightLayer(move)}
                    className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50">{label}</button>)}
              </div>
            )}
            {touchMenu.mode !== 'layers' && (touchMenu.room ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopyRoom(touchMenu.room!);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-50 active:bg-slate-100 rounded-lg text-left transition-colors"
                >
                  <Copy className="w-4 h-4 text-slate-500" />
                  Sao chép căn
                </button>
                
                {copiedRoomsState.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePasteRoom(touchMenu.rawX, touchMenu.rawY, false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-extrabold text-indigo-600 hover:bg-indigo-50 active:bg-indigo-100 rounded-lg text-left transition-colors cursor-pointer"
                    >
                      <Check className="w-4 h-4 text-indigo-500" />
                      Dán thường (Tạo Bản Sao)
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePasteRoom(touchMenu.rawX, touchMenu.rawY, true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-extrabold text-emerald-600 hover:bg-emerald-50 active:bg-emerald-100 rounded-lg text-left transition-colors cursor-pointer"
                    >
                      <Check className="w-4 h-4 text-emerald-500" />
                      Dán đè (Giữ nguyên tên)
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteRoom(touchMenu.room!);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-extrabold text-rose-600 hover:bg-rose-50 active:bg-rose-100 rounded-lg text-left transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 text-rose-500" />
                  Xóa căn
                </button>
              </>
            ) : (
              <>
                {copiedRoomsState.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePasteRoom(touchMenu.rawX, touchMenu.rawY, false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-extrabold text-indigo-600 hover:bg-indigo-50 active:bg-indigo-100 rounded-lg text-left transition-colors cursor-pointer"
                    >
                      <Check className="w-4 h-4 text-indigo-500" />
                      Dán thường (Tạo Bản Sao)
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePasteRoom(touchMenu.rawX, touchMenu.rawY, true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-extrabold text-emerald-600 hover:bg-emerald-50 active:bg-emerald-100 rounded-lg text-left transition-colors cursor-pointer"
                    >
                      <Check className="w-4 h-4 text-emerald-500" />
                      Dán đè (Giữ nguyên tên)
                    </button>
                  </>
                ) : (
                  <div className="px-2 py-1.5 text-[10px] text-amber-600 font-extrabold text-center bg-amber-50 rounded-lg leading-relaxed">
                    Vui lòng đè vào một căn để Sao chép trước!
                  </div>
                )}
              </>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
