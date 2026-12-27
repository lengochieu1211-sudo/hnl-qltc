import {createChildReportProjector,resolveReportProgressWeights,type ChildReportContext} from '../utils/childCatalogReport';
import type {ChildCatalogBackupProject} from '../utils/projectChildCatalog';
import {getCurrentRealFirebaseUser} from '../lib/firebase';
import type {RoomSubItem} from '../types';
import { getCrewTaskDescription } from '../utils/crewTaskDescription';
import { downloadOrShareFile } from '../utils/downloadUtils';
import React, { useState, useEffect, useMemo } from 'react';
import { ViewportModalPortal } from './ViewportModalPortal';
import { FileText, Download, Printer, X, CheckCircle2, Filter, Mail, Package, BarChart3, Building2, ClipboardCheck, FileSpreadsheet, Users, Copy, HelpCircle, Camera, Image as ImageIcon, ChevronDown } from 'lucide-react';
import { InventoryItem, WorkVolume, DefectItem, ChecklistItem, FloorPlan, RoomProgressItem, MaterialNorm, CrewRecord, TeamInfo } from '../types';
import { formatDateDDMMYYYY, formatDateTime, formatFloorName, parseLegacyTimestamp, toLocalDateInputValue } from '../utils/dateFormatter';
import { getCrewShiftCounts } from '../utils/crewUtils';
import { getRoomColorStyle } from '../utils/colorPalette';
import { getDefectOverdueInfo, getDefectShortCode } from '../utils/defectUtils';
import { formatDecimal, useFormatSettings, getNumberFormatPreset } from '../utils/numberUtils';
import { getProjectPhotosWithBinary } from '../utils/photoStorage';
import { computeDefectLabelPositions, computeRoomLabelPositions } from '../utils/pdfMapUtils';
import { canViewFinancials, getCurrentUserRole, UserRole } from '../utils/securityUtils';
import { apiFetch, hasApiBackend } from '../utils/api';
import { saveHtmlPdf, saveTextFileToDownloads, isAndroidExportBridgeAvailable } from '../utils/fileExport';
import { compressImage } from '../utils/imageCompressor';
import { renderCrewPhotoAppendix } from '../utils/crewPhotoPrintAppendix';
import { calculateStockSummary } from '../utils/inventoryUtils';
import { createWarehouseDisplayNames } from '../utils/warehouseDisplayName';
import { useProjectEquipmentLabels } from '../hooks/useProjectEquipmentLabels';
import { isDisplayableFloorPlanUrl, loadFloorPlanImageFromCloud } from '../lib/floorPlanImageSync';
import { buildWorkVolumeTeamScope } from '../utils/workVolumeTeamScope';
import { computeWorkVolumeDetailBreakdown,type ProjectProgressWeightContext } from '../utils/workVolumeComputation';
import { roomProgressDisplayPair,summarizeRoomProgressDisplay,progressDisplayPair } from '../utils/workVolumeProgressDisplay';
import { buildRoomReportDetails, formatRoomReportQuantity, getRoomReportCategorySubQuantities } from '../utils/roomReportDetails';
import {
  getStructureGroupName,
  normalizeStructureGroupConfig,
  resolveFloorStructureGroupId,
  type ProjectStructureConfig,
} from '../utils/structureGroupUtils';

// Keep optional HTML and Android picker exports available in source as a fallback,
// but hide the redundant '...' menu in the normal Report UI on all platforms.
// Do not remove the handlers: this is a reversible, presentation-only change.
const SHOW_LEGACY_REPORT_EXPORT_MENU = false;

const escapeHtml = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const getCrewShiftSummary = (record: CrewRecord): string => {
  const { morning, afternoon, evening } = getCrewShiftCounts(record);
  return [morning > 0 ? `Sáng ${morning}` : '', afternoon > 0 ? `Chiều ${afternoon}` : '', evening > 0 ? `Tối ${evening}` : ''].filter(Boolean).join(' · ') || '—';
};

interface ExportPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  projectLocation?: string;
  contractorName?: string;
  inspectorName?: string;
  activeProjectId?: string;
  warehouseLabelsEnabled?: boolean;
  userRole?: UserRole;
  inventory?: InventoryItem[];
  materialNorms?: MaterialNorm[];
  workVolumes?: WorkVolume[];
  progressWeights?:ProjectProgressWeightContext;
  loadChildReportCatalog?:()=>Promise<ChildCatalogBackupProject>;
  weightUnavailable?:boolean;
  defects: DefectItem[];
  checklist: ChecklistItem[];
  floorPlans: FloorPlan[];
  structureConfig?: ProjectStructureConfig;
  roomProgressList?: RoomProgressItem[];
  crewRecords?: CrewRecord[];
  teams?: TeamInfo[];
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  isOpen,
  onClose,
  projectName,
  projectLocation,
  contractorName,
  inspectorName,
  activeProjectId,
  warehouseLabelsEnabled = false,
  userRole,
  inventory = [],
  materialNorms = [],
  workVolumes = [],
  progressWeights,weightUnavailable=false,loadChildReportCatalog,
  defects = [],
  checklist = [],
  floorPlans = [],
  structureConfig,
  roomProgressList = [],
  crewRecords = [],
  teams = [],
}) => {
  const effectiveRole = userRole || getCurrentUserRole();
  const hasFinancialAccess = canViewFinancials(effectiveRole);
  const reportScope=JSON.stringify([activeProjectId,getCurrentRealFirebaseUser()?.uid||'',effectiveRole]);
  const reportScopeRef=React.useRef(reportScope);reportScopeRef.current=reportScope;
  const reportWeightsRef=React.useRef({progressWeights,weightUnavailable});reportWeightsRef.current={progressWeights,weightUnavailable};
  const getChildReportContext=async():Promise<ChildReportContext>=>{
    let verifiedCatalog:ChildCatalogBackupProject|undefined;
    if(hasFinancialAccess&&loadChildReportCatalog&&(includeWorkVolumes||includeFloorPlan)){
      try{verifiedCatalog=await loadChildReportCatalog();}
      catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;}
    }
    if(reportScopeRef.current!==reportScope||reportScope!==JSON.stringify([activeProjectId,getCurrentRealFirebaseUser()?.uid||'',effectiveRole]))
      throw new DOMException('Dự án hoặc quyền truy cập đã đổi','AbortError');
    return{projectId:activeProjectId,...reportWeightsRef.current,verifiedCatalog,canViewChildRates:hasFinancialAccess};
  };
  const stockSummary = calculateStockSummary(inventory, materialNorms);
  const normalizedStructureConfig = useMemo(() => normalizeStructureGroupConfig(structureConfig), [structureConfig]);
  const [selectedStructureGroupIds, setSelectedStructureGroupIds] = useState<string[]>(['all']);
  const [selectedFloorIds, setSelectedFloorIds] = useState<string[]>(['all']);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>(['all']);
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>(['all']);
  const [showReportStructureGroupPicker, setShowReportStructureGroupPicker] = useState(false);
  const [showReportFloorPicker, setShowReportFloorPicker] = useState(false);
  const [showReportRoomPicker, setShowReportRoomPicker] = useState(false);
  const [showReportTeamPicker, setShowReportTeamPicker] = useState(false);
  useFormatSettings();
  const [copiedText, setCopiedText] = useState(false);
  const [copiedExcelBase64, setCopiedExcelBase64] = useState(false);
  const [copiedHtmlReport, setCopiedHtmlReport] = useState(false);

  // States for uploading directly to Google Drive (APK rescue)
  const [isUploadingExcel, setIsUploadingExcel] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [uploadExcelLink, setUploadExcelLink] = useState<string | null>(null);
  const [uploadPdfLink, setUploadPdfLink] = useState<string | null>(null);
  const [driveUploadError, setDriveUploadError] = useState<string | null>(null);
  const [resolvedFloorPlans, setResolvedFloorPlans] = useState<FloorPlan[]>(floorPlans);
  const [isResolvingFloorPlansForExport, setIsResolvingFloorPlansForExport] = useState(false);

  // Normal project navigation hydrates only the floor currently being viewed. When the
  // report is opened, resolve the selected Cloud floor-plan binaries on demand so PDF
  // export keeps full fidelity without retaining every drawing in RAM all day.
  useEffect(() => {
    let cancelled = false;
    setResolvedFloorPlans(floorPlans);
    const needsCloudFloorPlans = isOpen && !!activeProjectId && floorPlans.some((plan) =>
      !isDisplayableFloorPlanUrl(plan.imageUrl) && !!(plan.driveFileId || plan.cloudFileId || plan.storageProvider)
    );
    setIsResolvingFloorPlansForExport(needsCloudFloorPlans);
    if (!needsCloudFloorPlans) return () => { cancelled = true; };

    const run = async () => {
      const next = [...floorPlans];
      let changed = false;
      try {
        for (let i = 0; i < next.length; i++) {
          if (cancelled) return;
          const plan = next[i];
          if (isDisplayableFloorPlanUrl(plan.imageUrl)) continue;
          if (!plan.driveFileId && !plan.cloudFileId && !plan.storageProvider) continue;
          try {
            const imageUrl = await loadFloorPlanImageFromCloud(activeProjectId, plan);
            if (imageUrl && !cancelled) {
              next[i] = { ...plan, imageUrl };
              changed = true;
            }
          } catch (err) {
            console.warn('PDF floor-plan hydrate warning:', plan.floorName, err);
          }
        }
        if (!cancelled && changed) setResolvedFloorPlans(next);
      } finally {
        if (!cancelled) setIsResolvingFloorPlansForExport(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [isOpen, activeProjectId, floorPlans]);

  const effectiveFloorPlans = resolvedFloorPlans.length === floorPlans.length ? resolvedFloorPlans : floorPlans;


  // Share the same read-only active-category projection in the map legend,
  // progress table and Excel human-readable summary. Durable IDs beat old titles.
  const roomReportDetailCache = new Map<string, ReturnType<typeof buildRoomReportDetails>>();
  const roomReportDetails = (room: RoomProgressItem) => {
    const cached = roomReportDetailCache.get(room.id);
    if (cached) return cached;
    const details = buildRoomReportDetails(room, workVolumes, effectiveFloorPlans.find(f => f.id === room.floorId)?.floorName || room.floorName);
    roomReportDetailCache.set(room.id, details);
    return details;
  };
  const roomReportVolumeHtml = (details: ReturnType<typeof buildRoomReportDetails>) =>
    details.mainQuantities.length
      ? details.mainQuantities.map(row => `${escapeHtml(row.category)}: ${escapeHtml(formatRoomReportQuantity(row))}`).join('<br/>')
      : '—';

  // Module checkboxes
  const [androidReportBusy, setAndroidReportBusy] = useState(false);
  // Synchronously gate repeated taps, including before React renders a busy state.
  const reportExportInFlightRef = React.useRef(false);
  const [reportExportBusy, setReportExportBusy] = useState<'pdf' | 'xlsx' | 'html' | null>(null);
  const [reportExportMessage, setReportExportMessage] = useState('');
  const [includeWarehouse, setIncludeWarehouse] = useState(true);
  const equipmentLabels = useProjectEquipmentLabels(activeProjectId, isOpen && includeWarehouse && warehouseLabelsEnabled);
  const warehouseDisplayNames = useMemo(
    () => createWarehouseDisplayNames(materialNorms, equipmentLabels),
    [materialNorms, equipmentLabels],
  );
  const [includeWorkVolumes, setIncludeWorkVolumes] = useState(true);
  const [includeFloorPlan, setIncludeFloorPlan] = useState(true);
  const [includeChecklist, setIncludeChecklist] = useState(true);
  const [includeCrew, setIncludeCrew] = useState(true);
  const [includeCrewPhotos, setIncludeCrewPhotos] = useState(true);
  const [includeDefectPhotos, setIncludeDefectPhotos] = useState(true);
  const [includeSignatures, setIncludeSignatures] = useState(true);
  const [skipEmptyFloors, setSkipEmptyFloors] = useState(false);
  const [onlyDefectMapIfHasDefects, setOnlyDefectMapIfHasDefects] = useState(true);
  const [pdfPaperSize, setPdfPaperSize] = useState<'A4' | 'A3'>('A4');
  const [pdfOrientation, setPdfOrientation] = useState<'portrait' | 'landscape'>('portrait');

  // PDF map appearance - display-only settings, never written into project data.
  const [pdfHighlightOpacity, setPdfHighlightOpacity] = useState(16);
  const [pdfHighlightBorderWidth, setPdfHighlightBorderWidth] = useState(0.25);
  const [pdfRoomMarkerSizeScale, setPdfRoomMarkerSizeScale] = useState(1);
  const [pdfDefectMarkerSizeScale, setPdfDefectMarkerSizeScale] = useState(0.9);
  const [pdfMarkerFontScale, setPdfMarkerFontScale] = useState(1);
  const [pdfMarkerOpacity, setPdfMarkerOpacity] = useState(96);
  const [pdfShowMarkerOutline, setPdfShowMarkerOutline] = useState(true);
  const [pdfShowLeaderLines, setPdfShowLeaderLines] = useState(true);
  const [pdfShowRoomMarkers, setPdfShowRoomMarkers] = useState(true);
  const [pdfShowDefectMarkers, setPdfShowDefectMarkers] = useState(true);
  const [pdfRoomCodeStyle, setPdfRoomCodeStyle] = useState<'number' | 'hash' | 'room'>('number');
  const [pdfDefectCodeStyle, setPdfDefectCodeStyle] = useState<'number' | 'df'>('number');
  const [defectReportSortMode, setDefectReportSortMode] = useState<'floor-room-category' | 'room-floor-category' | 'category-floor-room' | 'created-desc' | 'status-due' | 'code-asc' | 'code-desc'>('floor-room-category');
  const [warehouseReportSortMode, setWarehouseReportSortMode] = useState<'material-asc' | 'material-desc' | 'stock-desc' | 'stock-asc' | 'status-material'>('material-asc');
  const [workVolumeReportSortMode, setWorkVolumeReportSortMode] = useState<'category-title' | 'title-asc' | 'planned-desc' | 'actual-desc' | 'progress-desc'>('category-title');
  const [floorPlanReportSortMode, setFloorPlanReportSortMode] = useState<'floor-asc' | 'floor-desc' | 'defect-desc' | 'room-desc'>('floor-asc');
  const [roomReportSortMode, setRoomReportSortMode] = useState<'floor-room' | 'room-floor' | 'category-floor-room' | 'work-status' | 'inspection-status' | 'team-floor-room'>('floor-room');
  const [crewReportSortMode, setCrewReportSortMode] = useState<'date-desc' | 'date-asc' | 'team-date' | 'floor-date' | 'workers-desc'>('date-desc');
  const [checklistReportSortMode, setChecklistReportSortMode] = useState<'floor-category' | 'category-floor' | 'status-floor' | 'title-asc'>('floor-category');
  const [defectStatusFilter, setDefectStatusFilter] = useState<string>('all');
  const [defectCategoryFilter, setDefectCategoryFilter] = useState<string>('all');
  const [defectCreatorFilter, setDefectCreatorFilter] = useState<string>('all');
  const [defectCreatedFrom, setDefectCreatedFrom] = useState<string>('');
  const [defectCreatedTo, setDefectCreatedTo] = useState<string>('');
  const [defectCompletedFrom, setDefectCompletedFrom] = useState<string>('');
  const [defectCompletedTo, setDefectCompletedTo] = useState<string>('');
  const [includeWorkVolumeDetails, setIncludeWorkVolumeDetails] = useState(true);

  // Report/PDF images must be self-contained. In Android, saveHtmlPdf() renders the
  // generated HTML in a SECOND WebView, so a blob: URL created by the application
  // WebView is not readable there. Resolve every attachment to an embedded data:image
  // URL before enabling export. This also makes downloaded HTML portable/offline.
  const [crewPhotosMap, setCrewPhotosMap] = useState<Record<string, string[]>>({});
  const [defectPhotosMap, setDefectPhotosMap] = useState<Record<string, { before: string[]; after: string[] }>>({});
  const [isResolvingReportPhotos, setIsResolvingReportPhotos] = useState(false);
  const [reportPhotoWarning, setReportPhotoWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !activeProjectId) {
      setCrewPhotosMap({});
      setDefectPhotosMap({});
      setIsResolvingReportPhotos(false);
      setReportPhotoWarning(null);
      return;
    }
    let isMounted = true;

    async function loadPhotos() {
      if (isMounted) {
        setIsResolvingReportPhotos(true);
        setReportPhotoWarning(null);
      }
      try {
        // requireBinary=true is intentional: never claim a PDF/HTML report is complete
        // while shared R2 metadata exists but the authenticated binary cannot be read.
        const photos = await getProjectPhotosWithBinary(activeProjectId, false);
        const androidPrintThumbnails = isAndroidExportBridgeAvailable();
        const cMap: Record<string, string[]> = {};
        const dMap: Record<string, { before: string[]; after: string[] }> = {};
        const missingReportPhotoIds: string[] = [];

        for (const p of photos) {
          if (!p.id || p.deleted) continue;
          if (p.entityType !== 'crewRecord' && p.entityType !== 'defect') continue;
          const embeddedUrl = String(p.base64 || p.localUri || '');
          if (!embeddedUrl.startsWith('data:image/')) {
            missingReportPhotoIds.push(p.id);
            continue;
          }

          if (p.entityType === 'crewRecord' && p.entityId) {
            if (!cMap[p.entityId]) cMap[p.entityId] = [];
            // These images are displayed in 120×100px print cards. Use a
            // separate thumbnail for Android to limit the native HTML payload.
            // Keep the original on any conversion failure; nothing is written back.
            let reportUrl = embeddedUrl;
            if (androidPrintThumbnails && embeddedUrl.length >= 50000) {
              try {
                const compressed = await compressImage(embeddedUrl, 720, 0.78);
                if (compressed.startsWith('data:image/') && compressed.length < embeddedUrl.length) reportUrl = compressed;
              } catch { /* Preserve source image on conversion failure. */ }
              if (!isMounted) return;
            }
            cMap[p.entityId].push(reportUrl);
          } else if (p.entityType === 'defect' && p.entityId) {
            if (!dMap[p.entityId]) dMap[p.entityId] = { before: [], after: [] };
            if (p.category === 'defect_after') {
              dMap[p.entityId].after.push(embeddedUrl);
            } else {
              dMap[p.entityId].before.push(embeddedUrl);
            }
          }
        }

        if (isMounted) {
          setCrewPhotosMap(cMap);
          setDefectPhotosMap(dMap);
          if (missingReportPhotoIds.length > 0) {
            const previewIds = missingReportPhotoIds.slice(0, 3).join(', ');
            const more = missingReportPhotoIds.length > 3 ? ` và ${missingReportPhotoIds.length - 3} ảnh khác` : '';
            setReportPhotoWarning(`Có ${missingReportPhotoIds.length} ảnh không tải được từ Cloud/R2 (${previewIds}${more}). Báo cáo vẫn có thể xuất, nhưng các ảnh này sẽ được bỏ qua.`);
          } else {
            setReportPhotoWarning(null);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err || 'Không tải được ảnh báo cáo.');
        console.warn('Failed to prepare portable report photos:', err);
        if (isMounted) {
          setCrewPhotosMap({});
          setDefectPhotosMap({});
          setReportPhotoWarning(`Không thể chuẩn bị ảnh báo cáo: ${message}. Bạn vẫn có thể xuất báo cáo không kèm ảnh.`);
        }
      } finally {
        if (isMounted) setIsResolvingReportPhotos(false);
      }
    }

    loadPhotos();
    return () => { isMounted = false; };
  }, [isOpen, activeProjectId]);

  const floorNames: string[] = Array.from(new Set(effectiveFloorPlans.map((fp) => String(fp.floorName || '')).filter(Boolean)));
  const allStructureGroupsSelected = selectedStructureGroupIds.includes('all');
  const groupScopedFloorPlans = normalizedStructureConfig.enabled && !allStructureGroupsSelected
    ? effectiveFloorPlans.filter((floor) => selectedStructureGroupIds.includes(resolveFloorStructureGroupId(floor, normalizedStructureConfig)))
    : effectiveFloorPlans;
  const isAllSelected = selectedFloorIds.includes('all');
  const scopedFloorPlans = isAllSelected ? groupScopedFloorPlans : groupScopedFloorPlans.filter((floor) => selectedFloorIds.includes(floor.id));
  const scopedFloorIdSet = new Set(scopedFloorPlans.map((floor) => floor.id));

  const toggleMulti = (current: string[], value: string, available: string[]): string[] => {
    if (value === 'all') return ['all'];
    if (!available.includes(value)) return current;
    // "Tất cả" is a sentinel, not a lock. Tapping one item while all is active
    // switches immediately to that single item; more items can then be added.
    if (current.includes('all')) return [value];
    const base = current.filter((id) => id !== 'all' && available.includes(id));
    const next = base.includes(value) ? base.filter((id) => id !== value) : [...base, value];
    return next.length === 0 || next.length === available.length ? ['all'] : next;
  };
  const handleToggleStructureGroup = (id: string) => {
    const available = normalizedStructureConfig.groups.map((group) => group.id);
    setSelectedStructureGroupIds((current) => toggleMulti(current, id, available));
  };
  const handleToggleFloor = (id: string) => setSelectedFloorIds((current) => toggleMulti(current, id, groupScopedFloorPlans.map((floor) => floor.id)));

  const floorMatchesScope = (floorId?: string, floorName?: string): boolean => {
    if (effectiveFloorPlans.length === 0) return true;
    const byId = floorId ? effectiveFloorPlans.find((floor) => floor.id === floorId) : undefined;
    const candidates = byId ? [byId] : (floorName ? effectiveFloorPlans.filter((floor) => floor.floorName === floorName) : []);
    return candidates.some((floor) => scopedFloorIdSet.has(floor.id));
  };

  const baseRoomScopeOptions = roomProgressList.filter((room) => floorMatchesScope(room.floorId, room.floorName));
  const roomTeamIds = (room: RoomProgressItem): string[] => Array.from(new Set([room.teamId, ...(room.subItems || []).map((sub) => sub.teamId)].filter(Boolean) as string[]));
  const roomTeamNames = (room: RoomProgressItem): string[] => Array.from(new Set([room.assignedTeam, ...(room.subItems || []).map((sub) => sub.assignedTeam)].map((v) => String(v || '').trim()).filter(Boolean)));
  const availableTeamOptions = teams.filter((team) => baseRoomScopeOptions.filter((room) => selectedRoomIds.includes('all') || selectedRoomIds.includes(room.id)).some((room) =>
    roomTeamIds(room).includes(team.id) || roomTeamNames(room).some((name) => {
      const normalized = name.toLocaleLowerCase('vi-VN');
      return normalized === team.name.trim().toLocaleLowerCase('vi-VN') || normalized === String(team.leader || '').trim().toLocaleLowerCase('vi-VN');
    })
  ));
  const allTeamsSelected = selectedTeamIds.includes('all');
  const workVolumeTeamScope = allTeamsSelected ? undefined : buildWorkVolumeTeamScope(teams, selectedTeamIds, roomProgressList);
  const teamMatchesScope = (teamId?: string, teamName?: string): boolean =>
    !workVolumeTeamScope||workVolumeTeamScope(teamId,teamName);
  const roomMatchesTeamScope = (room: RoomProgressItem): boolean => allTeamsSelected || teamMatchesScope(room.teamId, room.assignedTeam) || (room.subItems || []).some((sub) => teamMatchesScope(sub.teamId, sub.assignedTeam));

  // Cascading options are strictly upstream -> downstream:
  // Khu/Khối -> Tầng -> Căn / Phòng -> Đội. A selected team may filter report rows,
  // but it must never remove room options and create a cyclic/stale selection graph.
  const roomScopeOptions = baseRoomScopeOptions.slice().sort((a, b) => {
    const floorA = effectiveFloorPlans.find((floor) => floor.id === a.floorId)?.floorName || a.floorName || '';
    const floorB = effectiveFloorPlans.find((floor) => floor.id === b.floorId)?.floorName || b.floorName || '';
    return floorA.localeCompare(floorB, 'vi', { numeric: true, sensitivity: 'base' }) || String(a.roomName || '').localeCompare(String(b.roomName || ''), 'vi', { numeric: true, sensitivity: 'base' });
  });
  const allRoomsSelected = selectedRoomIds.includes('all');

  const availableStructureGroupIdsKey = normalizedStructureConfig.enabled
    ? normalizedStructureConfig.groups.map((group) => group.id).sort().join('|')
    : '';
  const groupScopedFloorIdsKey = groupScopedFloorPlans.map((floor) => floor.id).sort().join('|');
  const roomScopeOptionIdsKey = roomScopeOptions.map((room) => room.id).sort().join('|');
  const availableTeamOptionIdsKey = availableTeamOptions.map((team) => team.id).sort().join('|');

  useEffect(() => {
    if (!normalizedStructureConfig.enabled) {
      setSelectedStructureGroupIds(['all']);
      return;
    }
    const availableGroups = new Set(normalizedStructureConfig.groups.map((group) => group.id));
    setSelectedStructureGroupIds((current) => {
      if (current.includes('all')) return current;
      const valid = current.filter((id) => availableGroups.has(id));
      return valid.length > 0 ? valid : ['all'];
    });
  }, [normalizedStructureConfig.enabled, availableStructureGroupIdsKey]);

  useEffect(() => {
    const availableFloors = new Set(groupScopedFloorPlans.map((floor) => floor.id));
    setSelectedFloorIds((current) => current.includes('all') ? current : (current.filter((id) => availableFloors.has(id)).length ? current.filter((id) => availableFloors.has(id)) : ['all']));
  }, [groupScopedFloorIdsKey]);

  useEffect(() => {
    const availableRooms = new Set(roomScopeOptions.map((room) => room.id));
    setSelectedRoomIds((current) => current.includes('all') ? current : (current.filter((id) => availableRooms.has(id)).length ? current.filter((id) => availableRooms.has(id)) : ['all']));
  }, [roomScopeOptionIdsKey]);

  useEffect(() => {
    const availableTeams = new Set(availableTeamOptions.map((team) => team.id));
    setSelectedTeamIds((current) => current.includes('all') ? current : (current.filter((id) => availableTeams.has(id)).length ? current.filter((id) => availableTeams.has(id)) : ['all']));
  }, [availableTeamOptionIdsKey]);

  const reportStructureGroupSummary = allStructureGroupsSelected
    ? `Tất cả ${normalizedStructureConfig.label}`
    : selectedStructureGroupIds.length === 1
      ? (normalizedStructureConfig.groups.find((group) => group.id === selectedStructureGroupIds[0])?.name || `1 ${normalizedStructureConfig.label}`)
      : `${selectedStructureGroupIds.length} ${normalizedStructureConfig.label}`;
  const reportFloorSummary = isAllSelected
    ? 'Tất cả tầng'
    : selectedFloorIds.length === 1
      ? (groupScopedFloorPlans.find((floor) => floor.id === selectedFloorIds[0])?.floorName || '1 tầng')
      : `${selectedFloorIds.length} tầng`;
  const reportRoomSummary = allRoomsSelected
    ? 'Tất cả Căn / Phòng'
    : selectedRoomIds.length === 1
      ? (roomScopeOptions.find((room) => room.id === selectedRoomIds[0])?.roomName || '1 Căn / Phòng')
      : `${selectedRoomIds.length} Căn / Phòng`;
  const reportTeamSummary = allTeamsSelected
    ? 'Tất cả đội'
    : selectedTeamIds.length === 1
      ? (availableTeamOptions.find((team) => team.id === selectedTeamIds[0])?.name || '1 đội')
      : `${selectedTeamIds.length} đội`;

  if (!isOpen) return null;

  const dateInRange = (value: unknown, from: string, to: string): boolean => {
    if (!from && !to) return true;
    const timestamp = parseLegacyTimestamp(value, 0);
    if (!timestamp) return false;
    const date = new Date(timestamp);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (from && key < from) return false;
    if (to && key > to) return false;
    return true;
  };

  const getRoomMapCode = (index: number) => {
    const raw = String(index + 1);
    if (pdfRoomCodeStyle === 'hash') return `#${raw}`;
    if (pdfRoomCodeStyle === 'room') return `C${raw}`;
    return raw;
  };

  const getDefectMapCode = (defect: DefectItem & { markerNumber?: number }) => {
    // PDF marker style must follow the user's selected display mode, not the raw Defect ID.
    // Keep the real Defect ID only in data; the map/legend uses a short stable sequence.
    const markerNumber = Math.max(1, Number(defect.markerNumber) || 1);
    const digits = defectsWithDisplayCode.length >= 100 ? 3 : 2;
    const shortNumber = String(markerNumber).padStart(digits, '0');
    return pdfDefectCodeStyle === 'df' ? `DF-${shortNumber}` : shortNumber;
  };

  const defectsInSelectedScope = defects.filter((d) => !d.archivedAt)
    .filter((d) => floorMatchesScope(d.floorId, d.floorName))
    .filter((d) => allRoomsSelected || selectedRoomIds.includes(String(d.roomId || '')))
    .filter((d) => teamMatchesScope(d.teamId, d.assignedTo));
  const defectCategoryOptions = Array.from(new Set(defectsInSelectedScope.map((d) => String(d.category || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'vi', { sensitivity: 'base' }));
  const defectCreatorOptions = Array.from(new Set(defectsInSelectedScope.map((d) => String(d.createdBy || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'vi', { sensitivity: 'base' }));

  const filteredDefects = defects.filter((d) => {
    if (d.archivedAt) return false;
    if (!floorMatchesScope(d.floorId, d.floorName)) return false;
    if (!allRoomsSelected && !selectedRoomIds.includes(String(d.roomId || ''))) return false;
    if (!teamMatchesScope(d.teamId, d.assignedTo)) return false;
    if (defectStatusFilter !== 'all' && d.status !== defectStatusFilter) return false;
    if (defectCategoryFilter !== 'all' && d.category !== defectCategoryFilter) return false;
    if (defectCreatorFilter !== 'all' && String(d.createdBy || '').trim() !== defectCreatorFilter) return false;
    if (!dateInRange(d.createdAt, defectCreatedFrom, defectCreatedTo)) return false;
    if ((defectCompletedFrom || defectCompletedTo) && !dateInRange(d.completedAt, defectCompletedFrom, defectCompletedTo)) return false;
    return true;
  });

  // One stable defect sequence is shared by the floor-plan marker, legend and defect table.
  // Never derive marker numbers independently from array indexes in different sections.
  const defectsWithDisplayCode = filteredDefects
    .slice()
    .sort((a, b) => {
      const floorCmp = String(a.floorName || '').localeCompare(String(b.floorName || ''), 'vi', { numeric: true, sensitivity: 'base' });
      if (floorCmp !== 0) return floorCmp;
      const roomCmp = String(a.roomId || '').localeCompare(String(b.roomId || ''), 'vi', { numeric: true, sensitivity: 'base' });
      if (roomCmp !== 0) return roomCmp;
      const yCmp = (Number(a.y) || 0) - (Number(b.y) || 0);
      if (Math.abs(yCmp) > 0.01) return yCmp;
      const xCmp = (Number(a.x) || 0) - (Number(b.x) || 0);
      if (Math.abs(xCmp) > 0.01) return xCmp;
      const dateCmp = parseLegacyTimestamp(a.createdAt, 0) - parseLegacyTimestamp(b.createdAt, 0);
      if (dateCmp !== 0) return dateCmp;
      return String(a.id || '').localeCompare(String(b.id || ''));
    })
    .map((d, index) => {
      const markerNumber = index + 1;
      const digits = filteredDefects.length >= 100 ? 3 : 2;
      const markerCode = String(markerNumber).padStart(digits, '0');
      // One visible code follows the user's selected PDF marker style everywhere.
      const displayCode = pdfDefectCodeStyle === 'df' ? `DF-${markerCode}` : markerCode;
      return {
        ...d,
        markerNumber,
        markerCode,
        displayCode,
      };
    });

  const getDefectRoomName = (defect: DefectItem): string => {
    const room = roomProgressList.find((r) => r.id === defect.roomId || (r.floorId === defect.floorId && r.roomName === defect.roomId));
    return String(room?.roomName || defect.positionDetail || defect.axisGrid || 'Chưa xác định phòng').trim();
  };

  const compareTextVi = (a: unknown, b: unknown) => String(a || '').localeCompare(String(b || ''), 'vi', { numeric: true, sensitivity: 'base' });
  const defectsForReport = defectsWithDisplayCode.slice().sort((a, b) => {
    const floorCmp = compareTextVi(a.floorName, b.floorName);
    const roomCmp = compareTextVi(getDefectRoomName(a), getDefectRoomName(b));
    const categoryCmp = compareTextVi(a.category, b.category);

    if (defectReportSortMode === 'room-floor-category') return roomCmp || floorCmp || categoryCmp || compareTextVi(a.id, b.id);
    if (defectReportSortMode === 'category-floor-room') return categoryCmp || floorCmp || roomCmp || compareTextVi(a.id, b.id);
    if (defectReportSortMode === 'created-desc') {
      const createdCmp = parseLegacyTimestamp(b.createdAt, 0) - parseLegacyTimestamp(a.createdAt, 0);
      return createdCmp || floorCmp || roomCmp || compareTextVi(a.id, b.id);
    }
    if (defectReportSortMode === 'code-asc') return (Number(a.markerNumber) || 0) - (Number(b.markerNumber) || 0);
    if (defectReportSortMode === 'code-desc') return (Number(b.markerNumber) || 0) - (Number(a.markerNumber) || 0);
    if (defectReportSortMode === 'status-due') {
      const statusCmp = compareTextVi(a.status, b.status);
      const dueCmp = compareTextVi(a.dueDate || '9999-12-31', b.dueDate || '9999-12-31');
      return statusCmp || dueCmp || floorCmp || roomCmp || compareTextVi(a.id, b.id);
    }
    return floorCmp || roomCmp || categoryCmp || compareTextVi(a.id, b.id);
  });

  const getDefectReportGroupLabel = (defect: DefectItem): string => {
    if (defectReportSortMode === 'category-floor-room') return `Hạng mục: ${defect.category || 'Chưa phân loại'}`;
    if (defectReportSortMode === 'room-floor-category') return `Căn / Phòng: ${getDefectRoomName(defect)} · ${formatFloorName(defect.floorName)}`;
    if (defectReportSortMode === 'created-desc') return `Ngày tạo: ${formatDateDDMMYYYY(defect.createdAt)}`;
    if (defectReportSortMode === 'status-due') return `Trạng thái: ${defect.status}`;
    if (defectReportSortMode === 'code-asc' || defectReportSortMode === 'code-desc') return 'Theo mã Defect hiển thị';
    return `${formatFloorName(defect.floorName)} · ${getDefectRoomName(defect)}`;
  };

  const filteredChecklist = checklist.filter((item) => {
    if (item.archivedAt) return false;
    if (!floorMatchesScope(item.floorId, item.floorName)) return false;
    if (!allRoomsSelected && !selectedRoomIds.includes(String(item.roomId || ''))) return false;
    if (!allTeamsSelected && !selectedTeamIds.includes(String(item.teamId || ''))) return false;
    return true;
  });

  const filteredRooms = roomProgressList.filter((room) => {
    if (!floorMatchesScope(room.floorId, room.floorName)) return false;
    if (!allRoomsSelected && !selectedRoomIds.includes(room.id)) return false;
    if (!roomMatchesTeamScope(room)) return false;
    return true;
  });

  const getRoomSortCategory = (room: RoomProgressItem): string => String(
    Object.keys(room.categoryVolumes || {})[0]
      || (room.subItems || []).find((sub) => sub.category)?.category
      || room.workCategory
      || ''
  );

  const getRoomSortWorkStatus = (room: RoomProgressItem): string => {
    const subs = room.subItems || [];
    if (subs.length > 0) {
      if (subs.every((sub) => sub.status === 'Đã hoàn thành')) return 'Đã hoàn thành';
      if (subs.some((sub) => sub.status === 'Đang làm' || sub.status === 'Đã hoàn thành')) return 'Đang làm';
      return 'Chưa làm';
    }
    if (room.frameStatus === 'Đã hoàn thành' && room.boardStatus === 'Đã hoàn thành') return 'Đã hoàn thành';
    if (room.frameStatus === 'Đang làm' || room.boardStatus === 'Đang làm' || room.frameStatus === 'Đã hoàn thành' || room.boardStatus === 'Đã hoàn thành') return 'Đang làm';
    return 'Chưa làm';
  };

  // Aggregate using original ledger identities before applying display labels.
  const sortedStockSummary = stockSummary.map(item => warehouseDisplayNames.forPresentation(item)).sort((a, b) => {
    if (warehouseReportSortMode === 'material-desc') return compareTextVi(b.materialName, a.materialName);
    if (warehouseReportSortMode === 'stock-desc') return Number(b.currentStock || 0) - Number(a.currentStock || 0) || compareTextVi(a.materialName, b.materialName);
    if (warehouseReportSortMode === 'stock-asc') return Number(a.currentStock || 0) - Number(b.currentStock || 0) || compareTextVi(a.materialName, b.materialName);
    if (warehouseReportSortMode === 'status-material') return compareTextVi(a.status, b.status) || compareTextVi(a.materialName, b.materialName);
    return compareTextVi(a.materialName, b.materialName);
  });

  const sortedWorkVolumes = workVolumes.slice().sort((a, b) => {
    const titleCmp = compareTextVi(a.title, b.title);
    const categoryCmp = compareTextVi(a.category, b.category);
    if (workVolumeReportSortMode === 'title-asc') return titleCmp || categoryCmp;
    if (workVolumeReportSortMode === 'planned-desc') return Number(b.planned || 0) - Number(a.planned || 0) || titleCmp;
    if (workVolumeReportSortMode === 'actual-desc') return Number(b.actual || 0) - Number(a.actual || 0) || titleCmp;
    if (workVolumeReportSortMode === 'progress-desc') {
      const aProgress = Number(a.planned || 0) > 0 ? Number(a.actual || 0) / Number(a.planned || 1) : 0;
      const bProgress = Number(b.planned || 0) > 0 ? Number(b.actual || 0) / Number(b.planned || 1) : 0;
      return bProgress - aProgress || titleCmp;
    }
    return categoryCmp || titleCmp;
  });

  const sortedRooms = filteredRooms.slice().sort((a, b) => {
    const aFloor = effectiveFloorPlans.find((f) => f.id === a.floorId)?.floorName || '';
    const bFloor = effectiveFloorPlans.find((f) => f.id === b.floorId)?.floorName || '';
    const floorCmp = compareTextVi(aFloor, bFloor);
    const roomCmp = compareTextVi(a.roomName, b.roomName);
    const categoryCmp = compareTextVi(getRoomSortCategory(a), getRoomSortCategory(b));
    if (roomReportSortMode === 'room-floor') return roomCmp || floorCmp || categoryCmp;
    if (roomReportSortMode === 'category-floor-room') return categoryCmp || floorCmp || roomCmp;
    if (roomReportSortMode === 'work-status') return compareTextVi(getRoomSortWorkStatus(a), getRoomSortWorkStatus(b)) || floorCmp || roomCmp;
    if (roomReportSortMode === 'inspection-status') return compareTextVi(a.inspectionStatus, b.inspectionStatus) || floorCmp || roomCmp;
    if (roomReportSortMode === 'team-floor-room') return compareTextVi(a.assignedTeam, b.assignedTeam) || floorCmp || roomCmp;
    return floorCmp || roomCmp || categoryCmp;
  });

  const sortedChecklist = filteredChecklist.slice().sort((a, b) => {
    const floorCmp = compareTextVi(a.floorName, b.floorName);
    const categoryCmp = compareTextVi(a.category, b.category);
    if (checklistReportSortMode === 'category-floor') return categoryCmp || floorCmp || compareTextVi(a.title, b.title);
    if (checklistReportSortMode === 'status-floor') return compareTextVi(a.status, b.status) || floorCmp || categoryCmp;
    if (checklistReportSortMode === 'title-asc') return compareTextVi(a.title, b.title) || floorCmp || categoryCmp;
    return floorCmp || categoryCmp || compareTextVi(a.title, b.title);
  });

  const filteredCrew = crewRecords.filter((record) => {
    if (!teamMatchesScope(record.teamId, record.teamName)) return false;
    const floorRefs = [
      ...(record.floorId ? [{ floorId: record.floorId, floorName: record.floorName }] : []),
      ...((record.floorWorks || []).map((work) => ({ floorId: work.floorId, floorName: work.floorName }))),
    ];
    if (floorRefs.length === 0 && record.floorName) {
      record.floorName.split(',').map((name) => name.trim()).filter(Boolean)
        .forEach((name) => floorRefs.push({ floorId: '', floorName: name }));
    }
    if (floorRefs.length === 0) {
      return allStructureGroupsSelected && isAllSelected;
    }
    return floorRefs.some((ref) => floorMatchesScope(ref.floorId, ref.floorName));
  }).sort((a, b) => {
    const dateAsc = compareTextVi(a.date, b.date);
    const dateDesc = compareTextVi(b.date, a.date);
    const teamCmp = compareTextVi(a.teamName, b.teamName);
    const floorCmp = compareTextVi(a.floorName, b.floorName);
    if (crewReportSortMode === 'date-asc') return dateAsc || teamCmp || floorCmp;
    if (crewReportSortMode === 'team-date') return teamCmp || dateDesc || floorCmp;
    if (crewReportSortMode === 'floor-date') return floorCmp || dateDesc || teamCmp;
    if (crewReportSortMode === 'workers-desc') return Number(b.workerCount || 0) - Number(a.workerCount || 0) || dateDesc || teamCmp;
    return dateDesc || teamCmp || floorCmp;
  });


  const hasScopedLocationFilter = !allStructureGroupsSelected || !isAllSelected || !allRoomsSelected || !allTeamsSelected;
  const getWorkVolumeReportItems = (weights?:ProjectProgressWeightContext)=>sortedWorkVolumes
    .map((item) => {
      const detail = computeWorkVolumeDetailBreakdown(
        item,
        workVolumes,
        filteredRooms,
        scopedFloorPlans,
        workVolumeTeamScope,
        weights,
      );
      return { item, detail };
    })
    .filter(({ detail }) => !hasScopedLocationFilter || detail.rows.length > 0)
    .sort((a,b)=>workVolumeReportSortMode==='progress-desc'?(b.detail.totalProgressEquivalentActual??b.detail.totalActual)/Math.max(b.item.planned,1)-(a.detail.totalProgressEquivalentActual??a.detail.totalActual)/Math.max(a.item.planned,1):0);

  const passedCount = filteredChecklist.filter((c) => c.status === 'passed').length;
  const passRate = filteredChecklist.length > 0 ? Math.round((passedCount / filteredChecklist.length) * 100) : 0;
  const openDefectsCount = filteredDefects.filter((d) => d.status !== 'Đã nghiệm thu').length;

  const displayProjectLocation = projectLocation && projectLocation.trim() ? projectLocation.trim() : '';
  const displayContractor = contractorName && contractorName.trim() ? contractorName.trim() : '—';
  const displayInspector = inspectorName && inspectorName.trim() ? inspectorName.trim() : '—';
  const reportScopeParts = [
    normalizedStructureConfig.enabled && !allStructureGroupsSelected
      ? `${normalizedStructureConfig.label}: ${selectedStructureGroupIds.map((id) => getStructureGroupName(id, normalizedStructureConfig)).join(', ')}`
      : '',
    !isAllSelected ? scopedFloorPlans.map((floor) => floor.floorName).join(', ') : '',
    !allRoomsSelected ? `Căn / Phòng: ${selectedRoomIds.map((id) => roomProgressList.find((room) => room.id === id)?.roomName || id).join(', ')}` : '',
    !allTeamsSelected ? `Đội: ${selectedTeamIds.map((id) => teams.find((team) => team.id === id)?.name || id).join(', ')}` : '',
  ].filter(Boolean);
  const reportScopeLabel = reportScopeParts.length > 0 ? reportScopeParts.join(' · ') : 'Toàn bộ công trình';

  const childReportText=(fields:ReturnType<ReturnType<typeof createChildReportProjector>>,unit:string):string=>{
    const labels=[fields.weightPercent===undefined?fields.weightNote:'Tỷ trọng danh mục: '+new Intl.NumberFormat(getNumberFormatPreset()==='comma_dot'?'en-US':'vi-VN',{minimumFractionDigits:0,maximumFractionDigits:2,useGrouping:false}).format(fields.weightPercent)+'%'];
    if(fields.displayUnit&&fields.displayUnit!==unit)labels.push('ĐVT danh mục: '+fields.displayUnit);
    if(hasFinancialAccess)labels.push(fields.rate!==undefined?'Đơn giá danh mục: '+formatDecimal(fields.rate)+' VNĐ/'+fields.rateUnit:fields.rateNote||'Chưa xác nhận đơn giá');
    return labels.filter(Boolean).map(escapeHtml).join(' · ');
  };
  const getWorkVolumeDetailHtml = (projectChild:ReturnType<typeof createChildReportProjector>,workVolumeReportItems:ReturnType<typeof getWorkVolumeReportItems>): string => {
    if (!includeWorkVolumeDetails) return '';
    const detailed = workVolumeReportItems.filter(({ detail }) => detail.rows.length > 0);
    if (detailed.length === 0) return '';
    const h = escapeHtml;
    const roomsById = new Map(filteredRooms.map(room => [room.id,room]));
    const blocks = detailed.map(({ item, detail }) => {
      const totals=summarizeRoomProgressDisplay(detail.rows);
      const body = detail.rows.map((row) => {
        const floor = effectiveFloorPlans.find((candidate) => candidate.id === row.floorId);
        const groupName = normalizedStructureConfig.enabled && floor
          ? getStructureGroupName(resolveFloorStructureGroupId(floor, normalizedStructureConfig), normalizedStructureConfig)
          : '';
        const pair=roomProgressDisplayPair(row);
        const original=(row.progressEquivalentActual!==undefined||row.weightReason)&&formatDecimal(row.actualVolume)!==formatDecimal(pair.actual)?'<br><small>KL gốc: '+formatDecimal(row.actualVolume)+'</small>':'';
        const room = roomsById.get(row.roomId);
        const children = room ? getRoomReportCategorySubQuantities(room, workVolumes, item, floor?.floorName || row.floorName,
          workVolumeTeamScope, roomReportDetails(room)) : [];
        return `
          <tr>
            ${normalizedStructureConfig.enabled ? `<td>${h(groupName)}</td>` : ''}
            <td>${h(row.floorName)}</td>
            <td><strong>${h(row.roomName)}</strong></td>
            <td>${h(row.teamNames.length > 0 ? row.teamNames.join(', ') : 'Chưa gán đội')}</td>
            <td style="text-align:right;">${formatDecimal(pair.assigned)}</td>
            <td style="text-align:right;color:#166534;font-weight:bold;">${formatDecimal(pair.actual)}${original}</td>
            <td style="text-align:right;">${formatDecimal(pair.remaining)}</td>
            <td style="text-align:right;font-weight:bold;">${row.weightReason?'—<br><small>Cần đối chiếu</small>':pair.percent+'%'}</td>
          </tr>
          ${children.length > 0 ? `<tr data-hnl-report-work-volume-children="true" style="font-size:8.8px;">
            <td colspan="${normalizedStructureConfig.enabled ? 8 : 7}" style="padding-left:14px;color:#334155;">
              <strong>Hạng mục con:</strong> ${children.map(child => {const fields=projectChild(child.sub,child.categoryId,child.unit);return `${h(fields.name)}: <strong>${h(formatRoomReportQuantity(child))}</strong><br><small>${childReportText(fields,child.unit)}</small>`;}).join('<br>')}
            </td>
          </tr>` : ''}
        `;
      }).join('');
      return `
        <div class="page-break-avoid" style="margin:10px 0 14px;">
          <div style="font-size:10.5px;font-weight:800;color:#1e3a8a;margin:0 0 5px;">
            ${h(item.title)} · ${h(item.unit || '')}
          </div>
          <table data-hnl-report-work-volume-details="true">
            <thead>
              <tr>
                ${normalizedStructureConfig.enabled ? `<th>${h(normalizedStructureConfig.label)}</th>` : ''}
                <th>Tầng</th>
                <th>Căn / Phòng</th>
                <th>Đội thi công</th>
                <th style="text-align:right;">KL phân bổ tiến độ</th>
                <th style="text-align:right;">Đã thực hiện (tiến độ)</th>
                <th style="text-align:right;">Còn lại</th>
                <th style="text-align:right;">Tiến độ</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
            <tfoot>
              <tr>
                <td colspan="${normalizedStructureConfig.enabled ? 4 : 3}"><strong>TỔNG · ${detail.rows.length} Căn / Phòng</strong></td>
                <td style="text-align:right;"><strong>${formatDecimal(totals.assigned)}</strong></td>
                <td style="text-align:right;color:#166534;"><strong>${formatDecimal(totals.actual)}</strong></td>
                <td style="text-align:right;"><strong>${formatDecimal(totals.remaining)}</strong></td>
                <td>${totals.percent}%${totals.fallbackRows?' · '+totals.fallbackRows+' căn cần đối chiếu':''}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    }).join('');
    return `<div class="section-title">📑 CHI TIẾT KHỐI LƯỢNG THEO ${h(normalizedStructureConfig.enabled ? normalizedStructureConfig.label + ' / ' : '')}TẦNG / CĂN / ĐỘI</div>${blocks}`;
  };

  // High-fidelity HTML Report Generator
  const getReportHtml = (context:ChildReportContext): string => {
    const h = escapeHtml;
    // Export may have awaited the Admin server catalog after render. Recompute
    // every progress total from the same effective snapshot as child rows.
    const exportWeights=resolveReportProgressWeights(context);
    const workVolumeReportItems=getWorkVolumeReportItems(exportWeights.progressWeights);
    const projectChild=createChildReportProjector(context);
    const reportChildQuantity=(sub:RoomSubItem,categoryId:string|undefined,value:number|undefined,unit:string)=>{
      const fields=projectChild(sub,categoryId,unit);
      return `<strong>${h(formatRoomReportQuantity({value,unit}))}</strong><br><small data-hnl-child-catalog-report="true">${childReportText(fields,unit)}</small>`;
    };
    const areaText = reportScopeLabel;

    // Target floor plans to include
    const targetFloorPlans = scopedFloorPlans
      .filter(fp => {
        if (!skipEmptyFloors) return true;
        const fpRooms = filteredRooms.filter(r => r.floorId === fp.id);
        const fpDefects = defectsForReport.filter(d => d.floorName === fp.floorName || d.floorId === fp.id);
        return fpRooms.length > 0 || fpDefects.length > 0;
      })
      .sort((a, b) => {
        const floorCmp = compareTextVi(a.floorName, b.floorName);
        if (floorPlanReportSortMode === 'floor-desc') return -floorCmp;
        if (floorPlanReportSortMode === 'defect-desc') {
          const aCount = defectsForReport.filter((d) => d.floorName === a.floorName || d.floorId === a.id).length;
          const bCount = defectsForReport.filter((d) => d.floorName === b.floorName || d.floorId === b.id).length;
          return bCount - aCount || floorCmp;
        }
        if (floorPlanReportSortMode === 'room-desc') {
          const aCount = filteredRooms.filter((r) => r.floorId === a.id).length;
          const bCount = filteredRooms.filter((r) => r.floorId === b.id).length;
          return bCount - aCount || floorCmp;
        }
        return floorCmp;
      });

    return `
      <!DOCTYPE html>
      <html lang="vi">
      <head>
        <meta charset="UTF-8">
        <title>Báo cáo tổng hợp thi công &amp; nghiệm thu - ${h(projectName || 'Công trình')}</title>
        <style>
          @page { size: ${pdfPaperSize} ${pdfOrientation}; margin: 14mm 12mm 15mm 12mm; }
          * { box-sizing: border-box; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; margin: 0; padding: 12px; color: #0f172a; line-height: 1.4; background: #fff; font-size: 10px; }
          .header { border-bottom: 2.5px solid #2563eb; padding-bottom: 9px; margin-bottom: 12px; page-break-inside: avoid; break-inside: avoid; }
          .header .report-meta { display: flex; gap: 12px; justify-content: space-between; margin-top: 9px; text-align: left; }
          .header .report-meta > div:first-child { flex: 1.7; min-width: 0; }
          .header .report-meta > div:last-child { flex: 1; min-width: 0; text-align: right; }
          .header h1 { margin: 0; color: #1e3a8a; font-size: 16px; line-height: 1.35; font-weight: 800; text-align: center; text-transform: uppercase; letter-spacing: -0.2px; }
          .header p { margin: 2px 0 0; color: #475569; font-size: 10.5px; }
          .badge { display: inline-block; max-width: 100%; padding: 2px 5px; border-radius: 4px; font-weight: 700; font-size: 8.8px; white-space: normal; word-break: break-word; overflow-wrap: anywhere; line-height: 1.25; text-align: center; vertical-align: middle; }
          .badge-passed { background-color: #d1fae5; color: #065f46; border: 1px solid #a7f3d0; }
          .badge-defect { background-color: #ffe4e6; color: #9f1239; border: 1px solid #fecdd3; }
          .badge-pending { background-color: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
          .summary-box { display: flex; gap: 8px; margin-bottom: 14px; }
          .card { flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; background: #f8fafc; text-align: center; }
          .card h3 { margin: 0; font-size: 15px; color: #0f172a; font-weight: 800; }
          .card p { margin: 2px 0 0; font-size: 8.5px; color: #64748b; font-weight: 700; text-transform: uppercase; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 9.5px; page-break-inside: auto; table-layout: fixed; }
          thead { display: table-header-group; }
          tfoot { display: table-footer-group; }
          tr { page-break-inside: avoid; page-break-after: auto; }
          th { background-color: #1e293b; color: #ffffff; text-align: left; padding: 5px 7px; font-weight: 700; border: 1px solid #0f172a; word-break: normal; overflow-wrap: break-word; white-space: normal; }
          td { padding: 5px 7px; border: 1px solid #cbd5e1; word-break: break-word; overflow-wrap: anywhere; white-space: normal; vertical-align: top; line-height: 1.3; height: auto; }
          .status-cell { text-align: center; vertical-align: middle; white-space: normal; word-break: break-word; overflow-wrap: anywhere; }
          .wrap-cell { white-space: normal; word-break: break-word; overflow-wrap: anywhere; line-height: 1.3; }
          .map-legend td, .map-legend th { padding: 4px 5px; }
          [data-hnl-report-room-legend] th { background-color: #e2e8f0; border-color: #cbd5e1; }
          .map-legend th { background-color: #ffe4e6; border-color: #fecdd3; }
          tr:nth-child(even) { background-color: #f8fafc; }
          .section-title { font-size: 12px; font-weight: 800; margin-top: 14px; margin-bottom: 8px; color: #1e3a8a; border-left: 4px solid #2563eb; padding-left: 8px; background: #f1f5f9; padding-top: 4px; padding-bottom: 4px; page-break-after: avoid; break-after: avoid; text-transform: uppercase; }
          .footer { font-size: 8.5px; color: #94a3b8; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 6px; margin-top: 20px; }
          .page-break-avoid { page-break-inside: avoid; break-inside: avoid; }
          @media print {
            body { padding: 0; }
            .no-print { display: none !important; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="background: #eff6ff; border: 1.5px solid #bfdbfe; color: #1e3a8a; padding: 12px 16px; border-radius: 10px; margin-bottom: 18px; font-size: 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
          <div style="font-size: 13px; font-weight: 800; color: #1d4ed8; margin-bottom: 4px; display: flex; align-items: center; gap: 6px;">
            📥 HƯỚNG DẪN LƯU / TẢI BÁO CÁO DẠNG FILE PDF:
          </div>
          <div style="font-weight: 500; line-height: 1.5; color: #1e40af;">
            Ở bảng in vừa xuất hiện, tại mục <strong>"Máy in đích" (Destination)</strong>, chọn <strong>"Lưu dưới dạng PDF" (Save as PDF)</strong>, sau đó nhấn nút <strong>"Lưu" (Save)</strong> để tải file báo cáo về máy.
          </div>
        </div>

        <div class="header">
          <h1>Báo cáo tổng hợp thi công &amp; nghiệm thu</h1>
          <div class="report-meta">
            <div>
            <p><strong>Dự án:</strong> ${h(projectName || '—')} | <strong>Khu vực:</strong> ${h(areaText)}</p>
            ${displayProjectLocation ? `<p><strong>Địa điểm:</strong> ${h(displayProjectLocation)}</p>` : ''}
            ${displayContractor !== '—' ? `<p><strong>Đơn vị thi công:</strong> ${h(displayContractor)}</p>` : ''}
            ${displayInspector !== '—' ? `<p><strong>Kỹ sư phụ trách:</strong> ${h(displayInspector)}</p>` : ''}
          </div>
          <div style="text-align: right;">
            <p><strong>Ngày xuất:</strong> ${formatDateTime(new Date())}</p>
            <p style="color: #2563eb; font-weight: bold;">Hệ thống quản lý thi công &amp; nghiệm thu</p>
            </div>
          </div>
        </div>

        <div class="summary-box">
          ${includeWarehouse ? `
            <div class="card">
              <h3>${stockSummary.length}</h3>
              <p>Mặt hàng kho</p>
            </div>
          ` : ''}
          ${includeWorkVolumes ? `
            <div class="card">
              <h3 style="color: #2563eb;">${workVolumes.length}</h3>
              <p>Hạng mục thi công</p>
            </div>
          ` : ''}
          ${includeFloorPlan ? `
            <div class="card">
              <h3 style="color: #2563eb;">${filteredRooms.length}</h3>
              <p>Khu vực / Phòng</p>
            </div>
            <div class="card">
              <h3 style="color: #e11d48;">${filteredDefects.length}</h3>
              <p>Defect</p>
            </div>
          ` : ''}
          ${includeChecklist ? `
            <div class="card">
              <h3 style="color: #059669;">${filteredChecklist.length > 0 ? `${passRate}%` : '—'}</h3>
              <p>${filteredChecklist.length > 0 ? 'Đạt Checklist' : 'Chưa có Checklist'}</p>
            </div>
          ` : ''}
          ${includeCrew ? `
            <div class="card">
              <h3 style="color: #2563eb;">${filteredCrew.reduce((sum, c) => sum + c.workerCount, 0)}</h3>
              <p>TỔNG LƯỢT NHÂN CÔNG</p>
            </div>
          ` : ''}
        </div>

        ${includeWarehouse ? (stockSummary.length > 0 ? `
          <div class="section-title">📦 KHO VẬT TƯ &amp; TỒN KHO CÔNG TRÌNH</div>
          <table>
            <thead>
              <tr>
                <th style="width: 35px; text-align: center;">STT</th>
                <th>Mã / Tên Vật Tư</th>
                <th style="width: 60px; text-align: center;">ĐVT</th>
                <th style="width: 80px; text-align: right;">Tồn Kho</th>
                <th style="width: 110px;">Vị trí lưu kho</th>
                <th style="width: 100px;">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              ${sortedStockSummary.map((item, idx) => `
                <tr>
                  <td style="text-align: center;">${idx + 1}</td>
                  <td><strong>${escapeHtml(item.materialName)}</strong></td>
                  <td style="text-align: center;">${escapeHtml(item.unit)}</td>
                  <td style="text-align: right;"><strong>${formatDecimal(item.currentStock)}</strong></td>
                  <td>Kho tổng</td>
                  <td><span class="badge ${item.statusSeverity === 'danger' ? 'badge-defect' : item.statusSeverity === 'warning' ? 'badge-pending' : 'badge-passed'}">${item.status}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `
          <div class="section-title">📦 KHO VẬT TƯ &amp; TỒN KHO CÔNG TRÌNH</div>
          <p style="color: #64748b; font-style: italic; margin-bottom: 16px;">Không có dữ liệu kho vật tư.</p>
        `) : ''}

        ${includeWorkVolumes ? (workVolumeReportItems.length > 0 ? `
          <div class="section-title">📊 KHỐI LƯỢNG THI CÔNG &amp; SẢN LƯỢNG</div>
          ${exportWeights.weightUnavailable?'<p>Chưa xác nhận tỷ trọng từ máy chủ; dùng cách tính tiến độ hiện tại.</p>':''}
          <table>
            <thead>
              <tr>
                <th style="width: 35px; text-align: center;">STT</th>
                <th>Hạng mục công việc</th>
                <th style="width: 90px;">Phân Loại</th>
                <th style="width: 55px; text-align: center;">ĐVT</th>
                <th style="width: 75px; text-align: right;">KL Kế Hoạch</th>
                <th style="width: 75px; text-align: right;">KL Phân Bổ</th>
                <th style="width: 75px; text-align: right;">KL Thực Hiện (tiến độ)</th>
                <th style="width: 60px; text-align: right;">% KH</th>
                ${hasFinancialAccess ? `
                <th style="width: 85px; text-align: right;">Đơn Giá (đ)</th>
                <th style="width: 95px; text-align: right;">Thành Tiền (đ)</th>
                ` : ''}
              </tr>
            </thead>
            <tbody>
              ${workVolumeReportItems.map(({ item: wv, detail }, idx) => {const scoped=summarizeRoomProgressDisplay(detail.rows);const plan=progressDisplayPair(wv.planned,scoped.actual);return `
                <tr>
                  <td style="text-align: center;">${idx + 1}</td>
                  <td><strong>${wv.title || ''}</strong></td>
                  <td>${wv.category || ''}</td>
                  <td style="text-align: center;">${wv.unit || ''}</td>
                  <td style="text-align: right;">${formatDecimal(wv.planned)}</td>
                  <td style="text-align: right;">${formatDecimal(scoped.assigned)}</td>
                  <td style="text-align: right; color: #2563eb; font-weight: bold;">${formatDecimal(scoped.actual)}${formatDecimal(scoped.actual)!==formatDecimal(detail.totalActual)?`<br><small>KL gốc: ${formatDecimal(detail.totalActual)}</small>`:''}${scoped.fallbackRows?`<br><small>${scoped.fallbackRows} căn cần đối chiếu</small>`:''}</td>
                  <td style="text-align:right;">${plan.percent}%${!allTeamsSelected?`<br><small>Phần giao: ${scoped.percent}%</small>`:''}</td>
                  ${hasFinancialAccess ? `
                  <td style="text-align: right;">${formatDecimal(wv.unitPrice)}</td>
                  <td style="text-align: right; font-weight: bold;">${formatDecimal((detail.totalActual ?? 0) * (wv.unitPrice ?? 0))}</td>
                  ` : ''}
                </tr>
              `}).join('')}
            </tbody>
          </table>
          ${getWorkVolumeDetailHtml(projectChild,workVolumeReportItems)}
        ` : `
          <div class="section-title">📊 KHỐI LƯỢNG THI CÔNG &amp; SẢN LƯỢNG</div>
          <p style="color: #64748b; font-style: italic; margin-bottom: 16px;">Không có dữ liệu khối lượng thi công.</p>
        `) : ''}

        ${includeFloorPlan && targetFloorPlans.length > 0 ? `
          <div class="section-title">🖼️ MẶT BẰNG CĂN / PHÒNG &amp; SƠ ĐỒ DEFECT</div>
          <div class="page-break-avoid" style="display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:0 0 10px;padding:7px 9px;border:1px solid #cbd5e1;border-radius:7px;background:#f8fafc;font-size:8.8px;color:#475569;">
            <span><strong style="color:#2563eb;">● Căn / Phòng:</strong> ${pdfRoomCodeStyle === 'hash' ? '#1, #2…' : pdfRoomCodeStyle === 'room' ? 'C1, C2…' : '1, 2, 3…'}</span>
            <span><strong style="color:#e11d48;">● Defect:</strong> ${pdfDefectCodeStyle === 'df' ? 'DF-01, DF-02…' : '01, 02, 03…'}</span>
            <span>Số/mã trên bản vẽ khớp với bảng chú giải, danh sách Defect và phụ lục ảnh.</span>
            <span style="color:#64748b;">Mã hệ thống DF-xxxx chỉ dùng để truy vết kỹ thuật.</span>
          </div>
          ${targetFloorPlans.map(fp => {
            const fpRooms = filteredRooms.filter(r => r.floorId === fp.id);
            const fpDefects = defectsForReport.filter(d => d.floorName === fp.floorName || d.floorId === fp.id);
            const hasRooms = fpRooms.length > 0;
            const hasDefects = fpDefects.length > 0;

            if (!hasRooms && !hasDefects) {
              return `
                <div class="page-break-avoid" style="margin-bottom: 16px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #f8fafc;">
                  <span style="font-weight: bold; color: #1e3a8a; font-size: 11px;">📍 Sơ đồ mặt bằng: ${h(formatFloorName(fp.floorName))}</span>
                  <span style="color: #64748b; font-size: 10px; margin-left: 8px;">(Chưa có khu vực/phòng được đánh dấu &amp; Không có Defect)</span>
                </div>
              `;
            }

            const roomCollisionScale = pdfRoomMarkerSizeScale * (pdfRoomCodeStyle === 'number' ? 1 : 1.22);
            const defectCollisionScale = pdfDefectMarkerSizeScale * (pdfDefectCodeStyle === 'df' ? 1.55 : 1);
            const roomPositions = computeRoomLabelPositions(
              fpRooms,
              fpDefects.map((d) => ({ x: d.x, y: d.y, radius: 1.15 * pdfDefectMarkerSizeScale })),
              roomCollisionScale
            );
            const defectPositions = computeDefectLabelPositions(
              fpDefects,
              roomPositions
                .map((rp, roomIndex) => ({ rp, roomIndex }))
                .filter(({ rp }) => rp.showLabel && pdfShowRoomMarkers)
                .map(({ rp, roomIndex }) => ({
                  x: rp.lx,
                  y: rp.ly,
                  radius: (String(roomIndex + 1).length <= 1 ? 1.15 : String(roomIndex + 1).length === 2 ? 1.45 : 1.70) * roomCollisionScale,
                })),
              defectCollisionScale
            );

            return `
              <div style="margin-bottom: 20px; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; background: #fff;">
                <h4 style="margin: 0 0 10px 0; font-size: 12.5px; color: #1e3a8a; font-weight: bold; border-bottom: 2px solid #2563eb; padding-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
                  <span>📍 Sơ đồ mặt bằng: <strong>${h(formatFloorName(fp.floorName))}</strong></span>
                  <span style="font-size: 10px; font-weight: normal; color: #475569;">(${fpRooms.length} khu vực/phòng, ${fpDefects.length} defect)</span>
                </h4>

                <div style="display: flex; flex-direction: column; gap: 14px;">
                  <!-- Vùng đánh dấu Map -->
                  <div style="width: 100%;">
                    <p style="margin: 0 0 6px 0; font-size: 10.5px; font-weight: bold; color: #2563eb;">
                      1. Mặt bằng vùng đánh dấu khu vực / phòng (${fpRooms.length} khu vực)
                    </p>

                    ${fp.imageUrl ? `
                      <div style="position: relative; width: 100%; border: 1px solid #cbd5e1; border-radius: 0; overflow: hidden; background: #ffffff; margin-bottom: 8px; font-size: 0; line-height: 0;">
                        <img src="${fp.imageUrl}" style="width: 100%; height: auto; display: block; margin: 0 auto; vertical-align: top;" />

                        <svg style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;" viewBox="0 0 100 100" preserveAspectRatio="none">
                          ${fpRooms.map((r, rIdx) => {
                            const { fill: bgCol, stroke: borderColor } = getRoomColorStyle(r, rIdx, 'palette');
                            if (r.points && r.points.length >= 2) {
                              const ptsStr = r.points.map(p => `${p.x},${p.y}`).join(' ');
                              if (r.isPolyline) {
                                return `<polyline points="${ptsStr}" fill="none" stroke="${borderColor}" stroke-width="${Math.max(0.1, pdfHighlightBorderWidth * 1.35)}" stroke-linecap="round" stroke-linejoin="round" opacity="${Math.max(0.35, pdfHighlightOpacity / 100)}" />`;
                              }
                              return `<polygon points="${ptsStr}" fill="${bgCol}" fill-opacity="${pdfHighlightOpacity / 100}" stroke="${borderColor}" stroke-width="${pdfHighlightBorderWidth}" stroke-linejoin="miter" stroke-miterlimit="2" data-hnl-report-room-polygon="true" />`;
                            }
                            return `<rect x="${r.x}" y="${r.y}" width="${r.width || 15}" height="${r.height || 15}" fill="${bgCol}" fill-opacity="${pdfHighlightOpacity / 100}" stroke="${borderColor}" stroke-width="${pdfHighlightBorderWidth}" stroke-linejoin="miter" rx="0" ry="0" data-hnl-report-room-rect="true" />`;
                          }).join('')}

                          <!-- Room marker labels - user adjustable in PDF export settings. -->
                          ${pdfShowRoomMarkers ? fpRooms.map((r, rIdx) => {
                            const rPos = roomPositions[rIdx] || { x: 50, y: 50, lx: 50, ly: 50, isOffset: false, showLabel: true };
                            let badgeBg = '#2563eb';
                            if (r.inspectionStatus === 'Đạt nghiệm thu') badgeBg = '#059669';
                            else if (r.inspectionStatus === 'Chưa đạt (Cần sửa)') badgeBg = '#dc2626';

                            if (!rPos.showLabel) return '';
                            const roomCode = getRoomMapCode(rIdx);
                            const pillWBase = Math.max(1.75, roomCode.length * 0.72 + 0.65);
                            const pillW = pillWBase * pdfRoomMarkerSizeScale;
                            const pillH = 1.70 * pdfRoomMarkerSizeScale;
                            const fontSize = (roomCode.length >= 4 ? 0.78 : roomCode.length >= 3 ? 0.86 : 0.96) * pdfMarkerFontScale;
                            const markerOpacity = Math.max(0.1, Math.min(1, pdfMarkerOpacity / 100));
                            return `
                              <g opacity="${markerOpacity}">
                                ${rPos.isOffset && pdfShowLeaderLines ? `
                                  <circle cx="${rPos.x}" cy="${rPos.y}" r="${0.23 * pdfRoomMarkerSizeScale}" fill="${badgeBg}" />
                                  <line x1="${rPos.x}" y1="${rPos.y}" x2="${rPos.lx}" y2="${rPos.ly}" stroke="${badgeBg}" stroke-width="${0.18 * pdfRoomMarkerSizeScale}" stroke-dasharray="0.45,0.35" opacity="0.82" />
                                ` : ''}
                                <rect
                                  x="${rPos.lx - pillW / 2}"
                                  y="${rPos.ly - pillH / 2}"
                                  width="${pillW}"
                                  height="${pillH}"
                                  rx="${pillH / 2}"
                                  fill="#ffffff"
                                  fill-opacity="0.96"
                                  stroke="${pdfShowMarkerOutline ? badgeBg : 'none'}"
                                  stroke-width="${pdfShowMarkerOutline ? 0.22 * pdfRoomMarkerSizeScale : 0}"
                                />
                                <text x="${rPos.lx}" y="${rPos.ly + 0.12 * pdfRoomMarkerSizeScale}" text-anchor="middle" dominant-baseline="middle" fill="${badgeBg}" font-size="${fontSize}" font-weight="900" style="font-family: Arial, sans-serif;">${roomCode}</text>
                              </g>
                            `;
                          }).join('') : ''}
                        </svg>
                      </div>

                      <!-- Legend Table below Vùng đánh dấu Map -->
                      ${fpRooms.length > 0 ? `
                        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px;">
                          <p style="margin: 0 0 4px 0; font-size: 9.5px; font-weight: bold; color: #1e3a8a;">Chú giải mã vị trí khu vực / phòng (${h(formatFloorName(fp.floorName))}):</p>
                          <p style="margin: 0 0 5px 0; font-size: 8.5px; color: #64748b;">🟣 Ký hiệu tím = Căn / Phòng. Mã trên bản vẽ khớp với cột Mã trong bảng chú giải.</p>
                          <table data-hnl-report-room-legend="true" style="width: 100%; border-collapse: collapse; margin-bottom: 0; font-size: 9px; table-layout: fixed;">
                            <thead>
                              <tr style="background: #e2e8f0;">
                                <th style="width: 7%; text-align: center; color: #334155; padding: 4px;">Mã</th>
                                <th style="width: 22%; color: #334155; padding: 4px;">Căn / Phòng</th>
                                <th style="width: 24%; color: #334155; padding: 4px;">Hạng mục thi công</th>
                                <th style="width: 18%; color: #334155; padding: 4px;">Khối lượng</th>
                                <th style="width: 15%; color: #334155; padding: 4px;">Nghiệm thu</th>
                                <th style="width: 14%; color: #334155; padding: 4px;">Đội / Giám sát</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${fpRooms.map((r, rIdx) => {
                                const details = roomReportDetails(r);
                                const { categoryNames } = details;
                                const volumeText = roomReportVolumeHtml(details);
                                const assignedTeams = Array.from(new Set([
                                  r,...details.subs.map(({sub})=>sub),
                                ].filter(entry=>teamMatchesScope(entry.teamId,entry.assignedTeam)).map(entry=>entry.assignedTeam)
                                  .filter((value): value is string => Boolean(value && value.trim()))));
                                return `
                                  <tr data-hnl-report-room-main="true">
                                    <td style="text-align: center; font-weight: 900; color: #2563eb; padding: 4px;">${getRoomMapCode(rIdx)}</td>
                                    <td style="font-weight: bold; padding: 4px; color: #0f172a; word-break: normal; overflow-wrap: break-word;">${h(r.roomName)}</td>
                                    <td style="padding: 4px; word-break: normal; overflow-wrap: break-word;">${categoryNames.length > 0 ? categoryNames.map((name) => h(name)).join('<br/>') : '—'}</td>
                                    <td style="padding: 4px; word-break: normal; overflow-wrap: break-word;">${workVolumeTeamScope?'<small>KL toàn căn:</small><br/>':''}${volumeText}</td>
                                    <td style="padding: 4px;"><span class="badge ${r.inspectionStatus === 'Đạt nghiệm thu' ? 'badge-passed' : r.inspectionStatus === 'Chưa đạt (Cần sửa)' ? 'badge-defect' : 'badge-pending'}">${r.inspectionStatus}</span>${workVolumeTeamScope?'<br><small>Toàn căn</small>':''}</td>
                                    <td style="padding: 4px; word-break: normal; overflow-wrap: break-word;">${h(assignedTeams.length > 0 ? assignedTeams.join(', ') : '—')}<br/><span style="font-size: 8px; color: #64748b;">${h(r.inspectorName || displayInspector)}</span></td>
                                  </tr>
                                  ${details.subs.filter(({sub})=>!workVolumeTeamScope||workVolumeTeamScope(sub.teamId,sub.assignedTeam)).map(({ sub, category, categoryId, value, unit }) => `
                                    <tr data-hnl-report-room-child="true" style="font-size: 8.5px;">
                                      <td style="text-align:center;color:#64748b;">↳</td>
                                      <td style="padding-left:10px;color:#334155;">${h(projectChild(sub,categoryId,unit).name)}</td>
                                      <td>${h(category)}</td>
                                      <td>${reportChildQuantity(sub,categoryId,value,unit)}</td>
                                      <td><span class="badge ${sub.inspectionStatus === 'Đạt nghiệm thu' ? 'badge-passed' : sub.inspectionStatus === 'Chưa đạt (Cần sửa)' ? 'badge-defect' : 'badge-pending'}">${h(sub.inspectionStatus || 'Chưa nghiệm thu')}</span></td>
                                      <td>${h(sub.assignedTeam || (!workVolumeTeamScope?r.assignedTeam:'') || '—')}</td>
                                    </tr>
                                  `).join('')}
                                `;
                              }).join('')}
                            </tbody>
                          </table>
                        </div>
                      ` : ''}

                      ${!hasDefects ? `
                        <p style="margin: 4px 0 0 0; font-size: 9.5px; color: #166534; font-weight: bold;">✅ ${h(formatFloorName(fp.floorName))} không có Defect nào.</p>
                      ` : ''}
                    ` : '<p style="font-size: 10px; color: #94a3b8; font-style: italic;">Chưa có ảnh bản vẽ.</p>'}
                  </div>

                  <!-- Defect Map (Only rendered when hasDefects === true) -->
                  ${hasDefects ? `
                    <div style="width: 100%; border-top: 1px dashed #cbd5e1; padding-top: 10px;">
                      <p style="margin: 0 0 6px 0; font-size: 10.5px; font-weight: bold; color: #e11d48;">
                        2. Sơ đồ Defect vị trí lỗi (${fpDefects.length} lỗi)
                      </p>

                      ${fp.imageUrl ? `
                        <div style="position: relative; width: 100%; border: 1px solid #cbd5e1; border-radius: 0; overflow: hidden; background: #ffffff; margin-bottom: 8px; font-size: 0; line-height: 0;">
                          <img src="${fp.imageUrl}" style="width: 100%; height: auto; display: block; margin: 0 auto; vertical-align: top;" />

                          <svg style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;" viewBox="0 0 100 100" preserveAspectRatio="none">
                            ${pdfShowDefectMarkers ? fpDefects.map((d, idx) => {
                              const pos = defectPositions[idx] || { x: d.x, y: d.y, lx: d.x + 3, ly: d.y - 3, showLabel: true, clusterIndex: 0, clusterCount: 1 };
                              let pinColor = '#e11d48';
                              if (d.status === 'Đã nghiệm thu' || d.status === 'Đã khắc phục') {
                                pinColor = '#059669';
                              } else if (d.status === 'Đang sửa') {
                                pinColor = '#d97706';
                              }

                              const defectCode = getDefectMapCode(d);
                              const markerOpacity = Math.max(0.1, Math.min(1, pdfMarkerOpacity / 100));
                              const pillH = 2.10 * pdfDefectMarkerSizeScale;
                              const pillW = Math.max(pillH, (defectCode.length * 0.82 + 0.9) * pdfDefectMarkerSizeScale);
                              const fontSize = (defectCode.length >= 6 ? 0.72 : defectCode.length >= 4 ? 0.86 : 1.05) * pdfMarkerFontScale;

                              return `
                                <g opacity="${markerOpacity}">
                                  ${pos.clusterIndex === 0 ? `
                                    <circle cx="${pos.x}" cy="${pos.y}" r="${(pos.clusterCount > 1 ? 0.92 : 0.72) * pdfDefectMarkerSizeScale}" fill="#ffffff" fill-opacity="0.92" stroke="${pdfShowMarkerOutline ? pinColor : 'none'}" stroke-width="${pdfShowMarkerOutline ? 0.24 * pdfDefectMarkerSizeScale : 0}" />
                                    <circle cx="${pos.x}" cy="${pos.y}" r="${0.24 * pdfDefectMarkerSizeScale}" fill="${pinColor}" />
                                    ${pos.clusterCount > 1 ? `<text x="${pos.x}" y="${Math.max(1.0, pos.y - 1.05 * pdfDefectMarkerSizeScale)}" text-anchor="middle" fill="${pinColor}" font-size="${1.0 * pdfMarkerFontScale}" font-weight="900" style="font-family: Arial, sans-serif;">×${pos.clusterCount}</text>` : ''}
                                  ` : ''}

                                  ${pos.showLabel ? `
                                    ${pdfShowLeaderLines ? `<line x1="${pos.x}" y1="${pos.y}" x2="${pos.lx}" y2="${pos.ly}" stroke="${pinColor}" stroke-width="${0.18 * pdfDefectMarkerSizeScale}" opacity="0.78" />` : ''}
                                    <rect x="${pos.lx - pillW / 2}" y="${pos.ly - pillH / 2}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="${pinColor}" fill-opacity="0.94" stroke="${pdfShowMarkerOutline ? '#ffffff' : 'none'}" stroke-width="${pdfShowMarkerOutline ? 0.28 * pdfDefectMarkerSizeScale : 0}" />
                                    <text x="${pos.lx}" y="${pos.ly + 0.16 * pdfDefectMarkerSizeScale}" text-anchor="middle" dominant-baseline="middle" fill="#ffffff" font-size="${fontSize}" font-weight="900" style="font-family: Arial, sans-serif;">${defectCode}</text>
                                  ` : ''}
                                </g>
                              `;
                            }).join('') : ''}
                          </svg>
                        </div>

                        <!-- Legend Table for Defect Map 1:1 -->
                        <div style="background: #fff5f5; border: 1px solid #fecdd3; border-radius: 6px; padding: 6px 8px;">
                          <p style="margin: 0 0 4px 0; font-size: 9.5px; font-weight: bold; color: #9f1239;">Chú giải vị trí Defect trên bản vẽ (${h(formatFloorName(fp.floorName))}):</p>
                          <p style="margin: 0 0 5px 0; font-size: 8.5px; color: #64748b;">🔴 Ký hiệu đỏ = Defect. Mã trên bản vẽ, danh sách Defect và phụ lục ảnh dùng cùng một mã hiển thị.</p>
                          <table class="map-legend" style="width: 100%; border-collapse: collapse; margin-bottom: 0; font-size: 8.5px; table-layout: fixed;">
                            <thead>
                              <tr style="background: #ffe4e6;">
                                <th style="width: 6%; text-align: center; color: #881337;">STT</th>
                                <th style="width: 10%; color: #881337;">Tầng</th>
                                <th style="width: 11%; color: #881337;">Phòng</th>
                                <th style="width: 14%; color: #881337;">Loại lỗi</th>
                                <th style="width: 25%; color: #881337;">Mô tả</th>
                                <th style="width: 12%; color: #881337;">Đội phụ trách</th>
                                <th style="width: 13%; color: #881337; text-align: center;">Trạng thái</th>
                                <th style="width: 9%; color: #881337; text-align: center;">Deadline</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${fpDefects.map((d) => {
                                const matchedRoom = roomProgressList.find(r => r.id === d.roomId || (r.floorId === d.floorId && r.roomName === d.roomId));
                                const roomName = matchedRoom ? matchedRoom.roomName : (d.roomId || '—');
                                return `
                                <tr>
                                  <td style="text-align: center; font-weight: 900; color: #e11d48;">${getDefectMapCode(d)}</td>
                                  <td class="wrap-cell">${h(formatFloorName(d.floorName))}</td>
                                  <td class="wrap-cell" style="font-weight: 700;">${h(roomName)}</td>
                                  <td class="wrap-cell" style="font-weight: 700; color: #9f1239;">${h(d.category)}</td>
                                  <td class="wrap-cell">${h(d.description || '—')}</td>
                                  <td class="wrap-cell"><strong>${h(d.assignedTo || '—')}</strong></td>
                                  <td class="status-cell"><span class="badge ${d.status === 'Đã nghiệm thu' || d.status === 'Đã khắc phục' ? 'badge-passed' : d.status === 'Đang sửa' ? 'badge-pending' : 'badge-defect'}">${d.status}</span></td>
                                  <td class="status-cell">${d.dueDate ? formatDateDDMMYYYY(d.dueDate) : '—'}</td>
                                </tr>
                              `;
                              }).join('')}
                            </tbody>
                          </table>
                        </div>
                      ` : '<p style="font-size: 10px; color: #94a3b8; font-style: italic;">Chưa có ảnh bản vẽ.</p>'}
                    </div>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('')}
        ` : ''}

        ${includeFloorPlan && filteredRooms.length > 0 ? `
          <div class="section-title">🏠 TIẾN ĐỘ THI CÔNG &amp; NGHIỆM THU CĂN / PHÒNG</div>
          <table data-hnl-report-room-progress="true" style="table-layout: fixed; width: 100%;">
            <thead>
              <tr>
                <th style="width: 19%;">Căn / Phòng</th>
                <th style="width: 10%;">Tầng</th>
                <th style="width: 20%;">Hạng mục</th>
                <th style="width: 14%;">Khối lượng</th>
                <th style="width: 13%;">Thi công</th>
                <th style="width: 13%;">Nghiệm thu</th>
                <th style="width: 11%;">Đội</th>
              </tr>
            </thead>
            <tbody>
              ${sortedRooms.map(r => {
                const fp = effectiveFloorPlans.find(f => f.id === r.floorId);
                const details = roomReportDetails(r);
                const reportSubItems = details.subs.filter(({sub})=>!workVolumeTeamScope||workVolumeTeamScope(sub.teamId,sub.assignedTeam));
                const hasSubs = reportSubItems.length > 0;
                const { categoryNames } = details;
                const volumeText = roomReportVolumeHtml(details);
                const roomWorkStatus = hasSubs
                  ? (reportSubItems.every(({sub}) => sub.status === 'Đã hoàn thành') ? 'Đã hoàn thành' : reportSubItems.some(({sub}) => sub.status === 'Đang làm' || sub.status === 'Đã hoàn thành') ? 'Đang làm' : 'Chưa làm')
                  : (r.frameStatus === 'Đã hoàn thành' && r.boardStatus === 'Đã hoàn thành' ? 'Đã hoàn thành' : r.frameStatus === 'Đang làm' || r.boardStatus === 'Đang làm' || r.frameStatus === 'Đã hoàn thành' || r.boardStatus === 'Đã hoàn thành' ? 'Đang làm' : 'Chưa làm');

                const mainRow = `
                  <tr style="${hasSubs ? 'background-color: #f1f5f9; font-weight: bold;' : ''}">
                    <td style="word-break: normal; overflow-wrap: break-word;"><strong>${h(r.roomName)}</strong></td>
                    <td style="word-break: normal; overflow-wrap: break-word;">${h(formatFloorName(fp?.floorName))}</td>
                    <td style="word-break: normal; overflow-wrap: break-word;">${categoryNames.length > 0 ? categoryNames.map((name) => h(name)).join('<br/>') : '—'}</td>
                    <td style="word-break: normal; overflow-wrap: break-word;">${workVolumeTeamScope?'<small>KL toàn căn:</small><br/>':''}${volumeText}</td>
                    <td><span class="badge ${roomWorkStatus === 'Đã hoàn thành' ? 'badge-passed' : roomWorkStatus === 'Đang làm' ? 'badge-pending' : ''}">${roomWorkStatus}</span></td>
                    <td><span class="badge ${r.inspectionStatus === 'Đạt nghiệm thu' ? 'badge-passed' : r.inspectionStatus === 'Chưa đạt (Cần sửa)' ? 'badge-defect' : 'badge-pending'}">${r.inspectionStatus}</span>${workVolumeTeamScope?'<br><small>Toàn căn</small>':''}</td>
                    <td style="word-break: normal; overflow-wrap: break-word;">${h(teamMatchesScope(r.teamId,r.assignedTeam)?r.assignedTeam||'—':'—')}<br/><span style="font-size: 8px; color: #64748b;">${h(r.inspectorName || displayInspector)}</span></td>
                  </tr>
                `;

                const subRows = hasSubs ? reportSubItems.map(({sub, category, categoryId, value, unit}) => `
                  <tr data-hnl-report-room-child="true" style="background-color: #ffffff; font-size: 8.5px;">
                    <td style="padding-left: 16px; color: #334155; word-break: normal; overflow-wrap: break-word;">↳ ${h(projectChild(sub,categoryId,unit).name)}</td>
                    <td style="color: #64748b;">${h(formatFloorName(fp?.floorName))}</td>
                    <td style="color: #334155; word-break: normal; overflow-wrap: break-word;">${h(category)}</td>
                    <td>${reportChildQuantity(sub,categoryId,value,unit)}</td>
                    <td><span class="badge ${sub.status === 'Đã hoàn thành' ? 'badge-passed' : sub.status === 'Đang làm' ? 'badge-pending' : ''}">${sub.status}</span></td>
                    <td><span class="badge ${sub.inspectionStatus === 'Đạt nghiệm thu' ? 'badge-passed' : sub.inspectionStatus === 'Chưa đạt (Cần sửa)' ? 'badge-defect' : 'badge-pending'}">${sub.inspectionStatus || 'Chưa nghiệm thu'}</span></td>
                    <td style="color: #475569;">${h(sub.assignedTeam || (!workVolumeTeamScope?r.assignedTeam:'') || '—')}</td>
                  </tr>
                `).join('') : '';

                return mainRow + subRows;
              }).join('')}
            </tbody>
          </table>
        ` : ''}

        ${includeFloorPlan && defectsWithDisplayCode.length > 0 ? `
          <div class="section-title">🔴 DANH SÁCH DEFECT &amp; KIỂM SOÁT HẠN SỬA LỖI</div>
          <table style="table-layout: fixed; width: 100%;">
            <thead>
              <tr>
                <th style="width: 7%; text-align: center;">Mã lỗi</th>
                <th style="width: 13%;">Vị trí / Tầng</th>
                <th style="width: 14%;">Hạng mục lỗi</th>
                <th style="width: 25%;">Mô tả &amp; thông tin kiểm soát</th>
                <th style="width: 13%;">Người tạo &amp; hạn</th>
                <th style="width: 14%;">Trách Nhiệm</th>
                <th style="width: 14%; text-align: center;">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              ${defectsForReport.map((d, index) => {
                const overdue = getDefectOverdueInfo(d);
                const roomName = getDefectRoomName(d);
                const locationText = `${formatFloorName(d.floorName)} - ${roomName}`;
                const groupLabel = getDefectReportGroupLabel(d);
                const previousGroup = index > 0 ? getDefectReportGroupLabel(defectsForReport[index - 1]) : '';
                const groupHeader = groupLabel !== previousGroup
                  ? `<tr><td colspan="7" style="background:#eff6ff;color:#1d4ed8;font-weight:900;font-size:9px;padding:5px 7px;border-top:1.4px solid #bfdbfe;">${h(groupLabel)}</td></tr>`
                  : '';
                return `${groupHeader}
                <tr>
                  <td style="text-align: center;"><strong>${getDefectMapCode(d)}</strong></td>
                  <td style="word-break: normal; overflow-wrap: break-word;">${h(locationText)}</td>
                  <td><strong style="color: #9f1239; word-break: normal; overflow-wrap: break-word;">${h(d.category)}</strong></td>
                  <td style="word-break: normal; overflow-wrap: break-word;">${h(d.description)}</td>
                  <td style="font-size: 9px;">
                    <div>Tạo: <strong>${h(d.createdBy || 'QC')}</strong></div>
                    ${d.dueDate ? `<div style="color: #e11d48; font-weight: bold;">Hạn: ${formatDateDDMMYYYY(d.dueDate)}</div>` : ''}
                    ${d.completedAt ? `<div style="color: #166534; font-size: 8px;">Xong: ${formatDateDDMMYYYY(d.completedAt)}</div>` : ''}
                  </td>
                  <td style="word-break: normal; overflow-wrap: break-word;"><strong>${h(d.assignedTo)}</strong></td>
                  <td class="status-cell">
                    <div style="margin-bottom: 2px;">
                      <span class="badge ${d.status === 'Đã nghiệm thu' || d.status === 'Đã khắc phục' ? 'badge-passed' : d.status === 'Đang sửa' ? 'badge-pending' : 'badge-defect'}">${d.status}</span>
                    </div>
                    ${overdue.statusText ? `
                      <div>
                        <span class="badge ${overdue.badgeClass === 'red' ? 'badge-defect' : overdue.badgeClass === 'green' ? 'badge-passed' : 'badge-pending'}">
                          ${overdue.statusText}
                        </span>
                      </div>
                    ` : ''}
                  </td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
        ` : ''}

        <!-- Phụ lục hình ảnh Defect trước & sau khi sửa -->
        ${includeDefectPhotos && defectsWithDisplayCode.length > 0 ? (() => {
          const defectsWithImages = defectsForReport.filter(d => {
            const hasPropBefore = !!d.imageUrl;
            const hasPropAfter = !!d.afterImageUrl;
            const mapEntry = defectPhotosMap[d.id];
            const hasMapBefore = mapEntry && mapEntry.before.length > 0;
            const hasMapAfter = mapEntry && mapEntry.after.length > 0;
            return hasPropBefore || hasPropAfter || hasMapBefore || hasMapAfter;
          });

          if (defectsWithImages.length === 0) return '';

          return `
            <div class="page-break-avoid" style="margin-top: 16px; background: #fff5f5; border: 1.5px solid #fecdd3; border-radius: 10px; padding: 10px;">
              <h4 style="margin: 0 0 10px 0; font-size: 11.5px; color: #9f1239; font-weight: 800; border-bottom: 1.5px solid #fda4af; padding-bottom: 4px;">
                📸 PHỤ LỤC HÌNH ẢNH DEFECT TRƯỚC VÀ SAU SỬA (${defectsWithImages.length} defect có ảnh)
              </h4>
              <div style="display: flex; flex-direction: column; gap: 10px;">
                ${defectsWithImages.map(d => {
                  const mapEntry = defectPhotosMap[d.id];
                  const beforeList: string[] = [];
                  if (d.imageUrl) beforeList.push(d.imageUrl);
                  if (mapEntry?.before) beforeList.push(...mapEntry.before);

                  const afterList: string[] = [];
                  if (d.afterImageUrl) afterList.push(d.afterImageUrl);
                  if (mapEntry?.after) afterList.push(...mapEntry.after);

                  const hasAfter = afterList.length > 0;

                  return `
                    <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px;">
                      <div style="font-weight: 800; font-size: 10px; color: #0f172a; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #e11d48; font-weight: 900;">Defect ${getDefectMapCode(d)} - ${h(d.category)}</span>
                        <span style="font-size: 8.5px; background: #f1f5f9; padding: 1px 6px; border-radius: 4px; color: #475569;">${h(formatFloorName(d.floorName))} | Đội: ${h(d.assignedTo)}</span>
                      </div>

                      <div style="font-size: 9px; color: #334155; margin-bottom: 2px;">Mô tả: ${h(d.description)}</div>
                      <div style="font-size: 7.8px; color: #94a3b8; margin-bottom: 6px;">Mã hệ thống: ${h(getDefectShortCode(d.id))}</div>

                      <div style="display: flex; gap: 8px;">
                        <!-- Before Photos -->
                        <div style="${hasAfter ? 'flex: 1;' : 'width: 100%; max-width: 450px;'}">
                          <div style="font-size: 8.5px; font-weight: bold; color: #9f1239; margin-bottom: 3px;">ẢNH TRƯỚC KHẮC PHỤC</div>
                          <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                            ${beforeList.map(url => `
                              <div style="width: 120px; height: 100px; background: #f8fafc; border-radius: 4px; overflow: hidden; border: 1px solid #cbd5e1;">
                                <img src="${url}" style="width: 100%; height: 100%; object-fit: contain; display: block;" />
                              </div>
                            `).join('')}
                          </div>
                        </div>

                        <!-- After Photos (Only if exists) -->
                        ${hasAfter ? `
                          <div style="flex: 1;">
                            <div style="font-size: 8.5px; font-weight: bold; color: #166534; margin-bottom: 3px;">ẢNH SAU KHẮC PHỤC</div>
                            <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                              ${afterList.map(url => `
                                <div style="width: 120px; height: 100px; background: #f8fafc; border-radius: 4px; overflow: hidden; border: 1px solid #cbd5e1;">
                                  <img src="${url}" style="width: 100%; height: 100%; object-fit: contain; display: block;" />
                                </div>
                              `).join('')}
                            </div>
                          </div>
                        ` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        })() : ''}

        ${includeChecklist && filteredChecklist.length > 0 ? `
          <div class="section-title">📋 CHECKLIST TIÊU CHUẨN NGHIỆM THU THẠCH CAO</div>
          <table>
            <thead>
              <tr>
                <th style="width: 60px;">Tầng</th>
                <th style="width: 130px;">Phân loại hạng mục</th>
                <th>Nội dung tiêu chí kiểm tra</th>
                <th style="width: 90px;">Kết quả</th>
                <th style="width: 110px;">Người giám sát</th>
                <th style="width: 100px;">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              ${sortedChecklist.map(c => `
                <tr>
                  <td><strong>${h(c.floorName)}</strong></td>
                  <td>${h(c.category)}</td>
                  <td>${h(c.title)}</td>
                  <td><span class="badge ${c.status === 'passed' ? 'badge-passed' : c.status === 'defect' ? 'badge-defect' : 'badge-pending'}">${c.status === 'passed' ? '✅ ĐẠT' : c.status === 'defect' ? '🔴 DEFECT' : '🟡 CHỜ'}</span></td>
                  <td>${h(c.inspectedBy || displayInspector)}</td>
                  <td>${h(c.notes || '-')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}

        ${includeCrew && filteredCrew.length > 0 ? `
          <div class="section-title">👷 NHẬT KÝ QUÂN SỐ &amp; ĐỘI THI CÔNG HẰNG NGÀY</div>
          <table>
            <thead>
              <tr>
                <th style="width: 35px; text-align: center;">STT</th>
                <th style="width: 75px;">Ngày</th>
                <th style="width: 110px;">Tên đội thi công</th>
                <th style="width: 90px;">Trưởng nhóm</th>
                <th style="width: 50px; text-align: center;">Quân số</th>
                <th style="width: 70px; text-align: center;">Ca làm</th>
                <th style="width: 80px;">Tầng</th>
                <th>Nhiệm vụ thi công chi tiết</th>
              </tr>
            </thead>
            <tbody>
              ${filteredCrew.map((c, idx) => `
                <tr>
                  <td style="text-align: center;">${idx + 1}</td>
                  <td>${formatDateDDMMYYYY(c.date)}</td>
                  <td><strong>${escapeHtml(c.teamName)}</strong></td>
                  <td>${escapeHtml(c.leaderName)}</td>
                  <td style="text-align: center; font-weight: bold; color: #2563eb;">${c.workerCount}</td>
                  <td style="text-align: center;">${escapeHtml(getCrewShiftSummary(c))}</td>
                  <td>${escapeHtml(c.floorName || '-')}</td>
                  <td>
                    <div><strong>${escapeHtml(getCrewTaskDescription(c))}</strong></div>
                    ${c.notes ? `<div style="color: #64748b; font-size: 8.5px;">Ghi chú: ${escapeHtml(c.notes)}</div>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}

        <!-- Phụ lục hình ảnh thi công theo đội -->
        ${includeCrewPhotos ? renderCrewPhotoAppendix(filteredCrew.map(record => ({
          date: formatDateDDMMYYYY(record.date),
          team: record.teamName,
          floor: record.floorName || 'Công trình',
          workers: record.workerCount,
          task: getCrewTaskDescription(record),
          photos: crewPhotosMap[record.id] || [],
        }))) : ''}

        ${includeSignatures ? `
          <div style="margin-top: 30px; display: flex; justify-content: space-between; page-break-inside: avoid; break-inside: avoid;">
            <div style="text-align: center; width: 45%;">
              <p style="margin: 0; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #334155;">ĐẠI DIỆN ĐƠN VỊ THI CÔNG</p>
              <p style="margin: 3px 0 30px; font-size: 10px; color: #64748b; font-style: italic;">(Ký và ghi rõ họ tên)</p>
              <p style="margin: 0; font-size: 11.5px; font-weight: bold; color: #0f172a;">${h(displayContractor)}</p>
            </div>
            <div style="text-align: center; width: 45%;">
              <p style="margin: 0; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #334155;">NGƯỜI LẬP / KỸ SƯ PHỤ TRÁCH</p>
              <p style="margin: 3px 0 30px; font-size: 10px; color: #64748b; font-style: italic;">(Ký và ghi rõ họ tên)</p>
              <p style="margin: 0; font-size: 11.5px; font-weight: bold; color: #0f172a;">${h(displayInspector)}</p>
            </div>
          </div>
        ` : ''}

        <div class="footer">
          <p>Báo cáo tổng hợp tự động từ Hệ thống quản lý thi công &amp; nghiệm thu.</p>
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
      </html>
    `;
  };

  const ensureReportPhotosReady = () => {
    const needsAttachmentPhotos = includeCrewPhotos || includeDefectPhotos;
    if (!needsAttachmentPhotos) return true;
    if (isResolvingReportPhotos) {
      alert('Đang tải và nhúng ảnh R2 vào báo cáo. Vui lòng chờ hoàn tất rồi xuất lại.');
      return false;
    }
    if (reportPhotoWarning) {
      return window.confirm(`${reportPhotoWarning}\n\nBạn có muốn tiếp tục xuất báo cáo với các ảnh hiện có không?`);
    }
    return true;
  };

  // Direct HTML report file download for easy offline opening/printing
  const handleDownloadHtmlReport = async () => {
    if (!ensureReportPhotosReady()) return;
    if (includeFloorPlan && isResolvingFloorPlansForExport) {
      alert('Đang tải ảnh mặt bằng từ Cloud để xuất báo cáo. Vui lòng chờ hoàn tất.');
      return;
    }
    try {
      const htmlContent = getReportHtml(await getChildReportContext());
      const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
      const safeProjectName = (projectName || 'Du_An').replace(/[^a-zA-Z0-9_-\s]/g, '').trim().replace(/\s+/g, '_');
      const dateStr = toLocalDateInputValue(new Date());
      await downloadOrShareFile(`Bao_Cao_Tong_Hop_${safeProjectName}_${dateStr}.html`, blob, 'text/html');
    } catch (err) {
      console.error('Download HTML report error:', err);
      alert('Không thể tải tệp báo cáo HTML.');
    }
  };

  const handleDownloadHtmlToQLTC = async () => {
    if (!ensureReportPhotosReady()) return;
    if (includeFloorPlan && isResolvingFloorPlansForExport) {
      alert('Đang tải ảnh mặt bằng từ Cloud. Vui lòng chờ hoàn tất.');
      return;
    }
    try {
      setAndroidReportBusy(true);
      const safeName = (projectName || 'Du_An').replace(/[^a-zA-Z0-9_-\s]/g,'').trim().replace(/\s+/g,'_');
      const fileName='Bao_Cao_Tong_Hop_'+safeName+'_'+toLocalDateInputValue(new Date())+'.html';
      await saveTextFileToDownloads(getReportHtml(await getChildReportContext()),fileName,'text/html;charset=utf-8');
    } catch(e) {
      alert('Không lưu được HTML vào QLTC: '+(e instanceof Error?e.message:String(e)));
    } finally { setAndroidReportBusy(false); }
  };

  // High-fidelity HTML Print / Save as PDF with FULL Unicode Vietnamese support (Có dấu 100%)
  const handlePrintHTML = async (readyPrintWindow: Window | null = null, preflightPassed = false) => {
    if (!preflightPassed && !ensureReportPhotosReady()) return;
    if (!preflightPassed && includeFloorPlan && isResolvingFloorPlansForExport) {
      alert('Đang tải ảnh mặt bằng từ Cloud để xuất PDF. Vui lòng chờ hoàn tất.');
      return;
    }
    const htmlContent = getReportHtml(await getChildReportContext());
    const androidSafeProjectName = (projectName || 'Du_An').replace(/[^a-zA-Z0-9_-\s]/g, '').trim().replace(/\s+/g, '_');
    const androidDateStr = toLocalDateInputValue(new Date());
    if (saveHtmlPdf(htmlContent, `Bao_Cao_Tong_Hop_${androidSafeProjectName}_${androidDateStr}.pdf`)) {
      return;
    }
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);

    // A popup is opened in the original click gesture before yielding for a paint.
    // Navigate that same window after report generation; do not open a second popup.
    if (readyPrintWindow && !readyPrintWindow.closed) {
      try {
        readyPrintWindow.location.replace(blobUrl);
        readyPrintWindow.focus();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
        return;
      } catch (error) {
        console.warn('Prepared PDF window unavailable; falling back to standard print:', error);
      }
    }

    try {
      const printWindow = window.open(blobUrl, '_blank');
      if (printWindow) {
        printWindow.focus();
        return;
      }
    } catch (e) {
      console.warn('window.open blocked:', e);
    }

    // Fallback: Use iframe print
    let printIframe = document.getElementById('pdf-print-iframe') as HTMLIFrameElement | null;
    if (printIframe) {
      printIframe.parentNode?.removeChild(printIframe);
    }
    
    printIframe = document.createElement('iframe') as HTMLIFrameElement;
    printIframe.id = 'pdf-print-iframe';
    printIframe.style.position = 'fixed';
    printIframe.style.right = '0';
    printIframe.style.bottom = '0';
    printIframe.style.width = '0';
    printIframe.style.height = '0';
    printIframe.style.border = '0';
    printIframe.style.opacity = '0';
    printIframe.style.pointerEvents = 'none';
    
    document.body.appendChild(printIframe);

    const doc = printIframe.contentWindow?.document || printIframe.contentDocument;
    if (doc) {
      doc.open();
      doc.write(htmlContent);
      doc.close();

      setTimeout(() => {
        try {
          printIframe?.contentWindow?.focus();
          printIframe?.contentWindow?.print();
        } catch (err) {
          console.warn('Iframe print error, falling back to direct file download:', err);
          handleDownloadHtmlReport();
          alert('⚠️ Trình duyệt hạn chế cửa sổ in. Đã tải tệp báo cáo (.html) về thiết bị của bạn! Hãy mở tệp để in hoặc Lưu dưới dạng PDF.');
        }
      }, 500);
    } else {
      handleDownloadHtmlReport();
      alert('⚠️ Đã tự động tải tệp báo cáo (.html) về thiết bị! Mở tệp để xem và in/lưu dưới dạng PDF.');
    }
  };

  const handleCopySummaryText = async () => {
    const areaText = reportScopeLabel;
    const text = `
📋 *BÁO CÁO THI CÔNG & NGHIỆM THU - ${projectName.toUpperCase()}*
${displayProjectLocation ? `📍 *Địa điểm:* ${displayProjectLocation}\n` : ''}📍 *Khu vực:* ${areaText}
📅 *Thời gian:* ${formatDateTime(new Date())}

📊 *TỔNG QUAN:*
- Kho vật tư: ${stockSummary.length} mặt hàng
- Khối lượng thi công: ${workVolumes.length} hạng mục
- Khu vực / phòng: ${filteredRooms.length} vị trí
- Defect phát hiện: ${filteredDefects.length} (Cần xử lý: ${openDefectsCount})
- Checklist: ${filteredChecklist.length} tiêu chí (Đạt ${passRate}%)
${includeCrew ? `- Tổng lượt nhân công: ${filteredCrew.reduce((sum, c) => sum + c.workerCount, 0)} người` : ''}

---
Báo cáo từ Hệ Thống Quản Lý Thi Công & Nghiệm Thu
    `.trim();

    try {
      if (typeof navigator.clipboard?.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        // WebView/older browsers can lack Clipboard API: use a temporary,
        // off-screen textarea without modifying any project data.
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.left = '-10000px';
        document.body.appendChild(textarea);
        try {
          textarea.select();
          if (!document.execCommand('copy')) throw new Error('Clipboard not available');
        } finally {
          textarea.remove();
        }
      }
      setCopiedText(true);
      setReportExportMessage('Đã sao chép nội dung báo cáo. Có thể dán vào Zalo hoặc Email.');
      setTimeout(() => setCopiedText(false), 3000);
    } catch (error) {
      console.warn('Copy report summary failed:', error);
      setCopiedText(false);
      alert('Không sao chép được nội dung. Hãy kiểm tra quyền bộ nhớ tạm hoặc thử lại.');
    }
  };

  const handleCopyHtmlReport = async () => {
    if (!ensureReportPhotosReady()) return;
    try {
      const htmlContent = getReportHtml(await getChildReportContext());
      navigator.clipboard.writeText(htmlContent).then(() => {
        setCopiedHtmlReport(true);
        setTimeout(() => setCopiedHtmlReport(false), 3000);
      });
    } catch (err) {
      console.error('Failed to copy HTML report:', err);
      alert('Không thể tự động sao chép. Vui lòng thử lại.');
    }
  };

  const handleExportExcel = async (destination: 'picker' | 'downloads' = 'picker') => {
    const { exportAllToExcel } = await import('../utils/excelExport');
    const childReportContext=await getChildReportContext();
    await exportAllToExcel({
      projectName,
      projectLocation: displayProjectLocation,
      inventory,
      equipmentMaster: equipmentLabels,
      materialNorms,
      workVolumes,
      roomProgressList: filteredRooms,
      defects: filteredDefects,
      checklist: filteredChecklist,
      floorPlans: scopedFloorPlans,
      structureConfig: normalizedStructureConfig,
      workVolumeTeamFilter: workVolumeTeamScope,
      workVolumeLocationScoped:hasScopedLocationFilter,
      ...resolveReportProgressWeights(childReportContext),childReportContext,
      includeWorkVolumeDetails,
      crewRecords: filteredCrew,
      canViewFinancials: hasFinancialAccess,
      selectedModules: {
        inventory: includeWarehouse,
        workVolumes: includeWorkVolumes,
        floorPlan: includeFloorPlan,
        checklist: includeChecklist,
        crew: includeCrew,
      },
    }, destination);
  };

  // Permit the browser to show the pending state before blocking on large report
  // HTML/base64 or XLSX generation. Keep a timer fallback for a background tab.
  const waitForReportPaint = (): Promise<void> => new Promise(resolve => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      resolve();
    };
    const timeout = window.setTimeout(done, 250);
    window.requestAnimationFrame(() => window.requestAnimationFrame(done));
  });

  const runReportExport = async (format: 'pdf' | 'xlsx' | 'html') => {
    if (reportExportInFlightRef.current || androidReportBusy) return;
    // Keep PDF popup creation in the original user gesture on PC/Web. Android
    // uses the native PrintManager bridge, not a browser window.
    if (format === 'pdf') {
      if (!ensureReportPhotosReady()) return;
      if (includeFloorPlan && isResolvingFloorPlansForExport) {
        alert('Đang tải ảnh mặt bằng từ Cloud để xuất PDF. Vui lòng chờ hoàn tất.');
        return;
      }
    }
    reportExportInFlightRef.current = true;
    setReportExportBusy(format);
    setReportExportMessage('');
    let printWindow: Window | null = null;
    if (format === 'pdf' && typeof window.AndroidExport?.saveHtmlPdf !== 'function') {
      try {
        printWindow = window.open('about:blank', '_blank');
        if (printWindow) {
          printWindow.document.write('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Đang chuẩn bị PDF</title><body style="font: 16px system-ui,sans-serif;padding:24px">Đang chuẩn bị báo cáo PDF…</body></html>');
          printWindow.document.close();
        }
      } catch (error) {
        console.warn('Cannot prepare the PDF print window:', error);
        printWindow = null;
      }
    }
    try {
      await waitForReportPaint();
      if (format === 'pdf') {
        await handlePrintHTML(printWindow, true);
        setReportExportMessage(isAndroidExportBridgeAvailable()
          ? 'Đã mở màn hình in PDF. Hãy chọn nơi lưu; nếu Tải xuống tạo file 0 byte, chọn thư mục khác và kiểm tra file đã lưu.'
          : 'Đã mở bản xem trước để in hoặc lưu PDF.');
      } else if (format === 'xlsx') {
        await handleExportExcel(isAndroidExportBridgeAvailable() ? 'downloads' : 'picker');
        setReportExportMessage(isAndroidExportBridgeAvailable()
          ? 'Đã lưu Excel vào Tải xuống/QLTC.'
          : 'Đã yêu cầu tải Excel. Hãy kiểm tra thư mục tải xuống.');
      } else if (isAndroidExportBridgeAvailable()) {
        await handleDownloadHtmlToQLTC();
        setReportExportMessage('Đã yêu cầu lưu HTML vào Tải xuống/QLTC.');
      } else {
        await handleDownloadHtmlReport();
        setReportExportMessage('Đã yêu cầu tải HTML. Hãy kiểm tra thư mục tải xuống.');
      }
    } catch (error) {
      if (printWindow && !printWindow.closed) printWindow.close();
      console.error('Report export failed:', error);
      setReportExportMessage('Lỗi xuất báo cáo: ' + (error instanceof Error ? error.message : String(error)));
      alert('Không thể chuẩn bị báo cáo. ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      reportExportInFlightRef.current = false;
      setReportExportBusy(null);
    }
  };

  const handleUploadExcelToDrive = async () => {
    setIsUploadingExcel(true);
    setDriveUploadError(null);
    try {
      if (!hasApiBackend()) {
        throw new Error('Tải PDF lên Google Drive cần máy chủ backend. Bản Firebase Hosting hiện chạy tĩnh; hãy tải tệp trực tiếp về máy.');
      }

      const { exportAllToExcelBase64 } = await import('../utils/excelExport');
      const childReportContext=await getChildReportContext();
      const base64 = exportAllToExcelBase64({
        projectName,
        projectLocation: displayProjectLocation,
        inventory,
        equipmentMaster: equipmentLabels,
        materialNorms,
        workVolumes,
        roomProgressList: filteredRooms,
        defects: filteredDefects,
        checklist: filteredChecklist,
        floorPlans: scopedFloorPlans,
      structureConfig: normalizedStructureConfig,
        workVolumeTeamFilter: workVolumeTeamScope,
        workVolumeLocationScoped:hasScopedLocationFilter,
        ...resolveReportProgressWeights(childReportContext),childReportContext,
        includeWorkVolumeDetails,
        crewRecords: filteredCrew,
        canViewFinancials: hasFinancialAccess,
        selectedModules: {
          inventory: includeWarehouse,
          workVolumes: includeWorkVolumes,
          floorPlan: includeFloorPlan,
          checklist: includeChecklist,
          crew: includeCrew,
        },
      });

      const cleanProjectName = (projectName || 'Du_An').replace(/[^a-zA-Z0-9_-\s]/g, '').trim().replace(/\s+/g, '_');
      const response = await apiFetch('/api/drive/upload-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: `Bao_Cao_Tong_Hop_${cleanProjectName}_${Date.now()}.xlsx`,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          base64Data: base64,
        }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Bạn cần mở mục "Cấu hình Google" ở thanh Tab dưới cùng rồi nhấn đăng nhập tài khoản Google Drive trước.');
        }
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Lỗi hệ thống khi tải tệp lên Drive.');
      }

      const resData = await response.json();
      if (resData.success && resData.webViewLink) {
        setUploadExcelLink(resData.webViewLink);
        alert('🎉 Đã xuất và lưu tệp Excel trực tiếp vào Google Drive thành công! Bạn có thể nhấn vào liên kết màu xanh ở mục điện thoại bên dưới để mở hoặc chia sẻ.');
      } else {
        throw new Error(resData.message || 'Không nhận được đường dẫn từ Drive.');
      }
    } catch (err: any) {
      console.error('Failed to upload Excel to Drive:', err);
      setDriveUploadError(err.message);
      alert(`Không thể tải lên Drive: ${err.message}`);
    } finally {
      setIsUploadingExcel(false);
    }
  };

  const handleUploadHtmlToDrive = async () => {
    setIsUploadingPdf(true);
    setDriveUploadError(null);
    try {
      if (!hasApiBackend()) {
        throw new Error('Tải PDF lên Google Drive cần máy chủ backend. Bản Firebase Hosting hiện chạy tĩnh; hãy tải tệp trực tiếp về máy.');
      }

      const htmlContent = getReportHtml(await getChildReportContext());
      const base64 = window.btoa(unescape(encodeURIComponent(htmlContent)));

      const cleanProjectName = (projectName || 'Du_An').replace(/[^a-zA-Z0-9_-\s]/g, '').trim().replace(/\s+/g, '_');
      const response = await apiFetch('/api/drive/upload-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: `Bao_Cao_PDF_In_${cleanProjectName}_${Date.now()}.html`,
          mimeType: 'text/html',
          base64Data: base64,
        }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Bạn cần mở mục "Cấu hình Google" ở thanh Tab dưới cùng rồi nhấn đăng nhập tài khoản Google Drive trước.');
        }
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Lỗi hệ thống khi tải tệp lên Drive.');
      }

      const resData = await response.json();
      if (resData.success && resData.webViewLink) {
        setUploadPdfLink(resData.webViewLink);
        alert('🎉 Đã tải bản báo cáo in PDF/HTML lên Google Drive thành công! Bạn có thể mở trực tiếp trên điện thoại để xem và in ấn.');
      } else {
        throw new Error(resData.message || 'Không nhận được đường dẫn từ Drive.');
      }
    } catch (err: any) {
      console.error('Failed to upload HTML/PDF to Drive:', err);
      setDriveUploadError(err.message);
      alert(`Không thể tải lên Drive: ${err.message}`);
    } finally {
      setIsUploadingPdf(false);
    }
  };

  return (
    <ViewportModalPortal>
    <div data-hnl-pc-v32-window="report-export" className="hnl-ios-safe-modal fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[210] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="hnl-ios-safe-dialog bg-white w-full sm:max-w-2xl md:max-w-3xl lg:max-w-5xl rounded-t-3xl sm:rounded-2xl flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden border border-slate-100 shadow-2xl">
        {/* Header stays outside the scrolling content to prevent an exposed padding gap. */}
        <div data-hnl-report-fixed-header="true" className="shrink-0 z-20 flex items-center justify-between border-b border-slate-100 bg-white px-5 lg:px-6 pt-5 lg:pt-6 pb-3">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Xuất báo cáo PDF &amp; Excel</h3>
              <p className="text-xs text-slate-500"></p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div data-hnl-report-scrollbody="true" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 lg:px-6 pt-4 pb-5 lg:pb-6">
        {/* Options */}
        <div className="space-y-4 text-xs">
          {/* Unified report scope + Defect filters */}
          <div data-hnl-pc-v32-region="report-filters" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm text-slate-700 font-bold flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-indigo-600" />
                Phạm vi &amp; bộ lọc báo cáo
              </label>
              <button
                type="button"
                onClick={() => {
                  setSelectedStructureGroupIds(['all']);
                  setSelectedFloorIds(['all']);
                  setSelectedRoomIds(['all']);
                  setSelectedTeamIds(['all']);
                  setShowReportStructureGroupPicker(false);
                  setShowReportFloorPicker(false);
                  setShowReportRoomPicker(false);
                  setShowReportTeamPicker(false);
                  setDefectStatusFilter('all');
                  setDefectCategoryFilter('all');
                  setDefectCreatorFilter('all');
                  setDefectCreatedFrom('');
                  setDefectCreatedTo('');
                  setDefectCompletedFrom('');
                  setDefectCompletedTo('');
                }}
                className="text-xs font-extrabold text-indigo-600 hover:text-indigo-800"
              >
                Xóa bộ lọc
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-3">
              <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${normalizedStructureConfig.enabled ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
                {normalizedStructureConfig.enabled && (
                  <div className="relative">
                    <button
                      type="button" aria-expanded={showReportStructureGroupPicker}
                      onClick={() => {
                        setShowReportStructureGroupPicker((value) => !value);
                        setShowReportFloorPicker(false);
                        setShowReportRoomPicker(false);
                        setShowReportTeamPicker(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-indigo-200 bg-white p-2.5 text-left text-xs font-semibold"
                    >
                      <span className="truncate">{reportStructureGroupSummary}</span>
                      <ChevronDown data-open={showReportStructureGroupPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                    </button>
                    {showReportStructureGroupPicker && (
                      <div className="absolute left-0 right-0 z-40 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50">
                          <input type="checkbox" checked={allStructureGroupsSelected} onChange={() => handleToggleStructureGroup('all')} /> Tất cả {normalizedStructureConfig.label}
                        </label>
                        {normalizedStructureConfig.groups.map((group) => (
                          <label key={group.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50">
                            <input type="checkbox" checked={allStructureGroupsSelected || selectedStructureGroupIds.includes(group.id)} onChange={() => handleToggleStructureGroup(group.id)} /> {group.name}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="relative">
                  <button
                    type="button" aria-expanded={showReportFloorPicker}
                    onClick={() => {
                      setShowReportFloorPicker((value) => !value);
                      setShowReportStructureGroupPicker(false);
                      setShowReportRoomPicker(false);
                      setShowReportTeamPicker(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold"
                  >
                    <span className="truncate">{reportFloorSummary}</span>
                    <ChevronDown data-open={showReportFloorPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                  </button>
                  {showReportFloorPicker && (
                    <div className="absolute left-0 right-0 z-40 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50">
                        <input type="checkbox" checked={isAllSelected} onChange={() => handleToggleFloor('all')} /> Tất cả tầng
                      </label>
                      {groupScopedFloorPlans.map((floor) => (
                        <label key={floor.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50">
                          <input type="checkbox" checked={isAllSelected || selectedFloorIds.includes(floor.id)} onChange={() => handleToggleFloor(floor.id)} /> {floor.floorName}
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button
                    type="button" aria-expanded={showReportRoomPicker}
                    onClick={() => {
                      setShowReportRoomPicker((value) => !value);
                      setShowReportStructureGroupPicker(false);
                      setShowReportFloorPicker(false);
                      setShowReportTeamPicker(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold"
                  >
                    <span className="truncate">{reportRoomSummary}</span>
                    <ChevronDown data-open={showReportRoomPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                  </button>
                  {showReportRoomPicker && (
                    <div className="absolute left-0 right-0 z-40 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50">
                        <input type="checkbox" checked={allRoomsSelected} onChange={() => setSelectedRoomIds(['all'])} /> Tất cả Căn / Phòng
                      </label>
                      {roomScopeOptions.map((room) => {
                        const floorName = effectiveFloorPlans.find((floor) => floor.id === room.floorId)?.floorName || room.floorName || '';
                        return (
                          <label key={room.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50">
                            <input type="checkbox" checked={allRoomsSelected || selectedRoomIds.includes(room.id)} onChange={() => setSelectedRoomIds((current) => toggleMulti(current, room.id, roomScopeOptions.map((item) => item.id)))} />
                            <span className="min-w-0 truncate">{floorName ? `${floorName} · ` : ''}{room.roomName}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button
                    type="button" aria-expanded={showReportTeamPicker}
                    onClick={() => {
                      setShowReportTeamPicker((value) => !value);
                      setShowReportStructureGroupPicker(false);
                      setShowReportFloorPicker(false);
                      setShowReportRoomPicker(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs font-semibold"
                  >
                    <span className="truncate">{reportTeamSummary}</span>
                    <ChevronDown data-open={showReportTeamPicker} className="hnl-disclosure-chevron h-4 w-4 text-slate-500" aria-hidden="true" />
                  </button>
                  {showReportTeamPicker && (
                    <div className="absolute left-0 right-0 z-40 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs font-semibold hover:bg-slate-50">
                        <input type="checkbox" checked={allTeamsSelected} onChange={() => setSelectedTeamIds(['all'])} /> Tất cả đội
                      </label>
                      {availableTeamOptions.map((team) => (
                        <label key={team.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-xs hover:bg-slate-50">
                          <input type="checkbox" checked={allTeamsSelected || selectedTeamIds.includes(team.id)} onChange={() => setSelectedTeamIds((current) => toggleMulti(current, team.id, availableTeamOptions.map((item) => item.id)))} /> {team.name}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3">
                <div className="mb-2 text-xs font-extrabold text-slate-600">Defect trong phạm vi trên</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  <select value={defectStatusFilter} onChange={(e) => setDefectStatusFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700">
                    <option value="all">Tất cả trạng thái Defect</option>
                    <option value="Mới phát hiện">Mới phát hiện</option>
                    <option value="Đang sửa">Đang sửa</option>
                    <option value="Đã khắc phục">Đã khắc phục</option>
                    <option value="Đã nghiệm thu">Đã nghiệm thu</option>
                  </select>
                  <select value={defectCategoryFilter} onChange={(e) => setDefectCategoryFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700">
                    <option value="all">Tất cả hạng mục lỗi</option>
                    {defectCategoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                  <select value={defectCreatorFilter} onChange={(e) => setDefectCreatorFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700">
                    <option value="all">Tất cả người tạo</option>
                    {defectCreatorOptions.map((creator) => <option key={creator} value={creator}>{creator}</option>)}
                  </select>
                </div>
                {/* Compact date groups keep one-line captions and the original four filter states. */}
                <div data-hnl-report-defect-dates="compact-groups" className="mt-2 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                  <div role="group" aria-label="Ngày tạo Defect" className="min-w-0">
                    <p className="mb-1 text-xs font-semibold leading-4 text-slate-600">Ngày tạo Defect</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="min-w-0">
                        <span className="mb-1 block text-xs font-medium leading-4 text-slate-600">Từ ngày</span>
                        <input type="date" aria-label="Defect tạo từ ngày" value={defectCreatedFrom} onChange={(e) => setDefectCreatedFrom(e.target.value)} className="block min-w-0 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs" />
                      </label>
                      <label className="min-w-0">
                        <span className="mb-1 block text-xs font-medium leading-4 text-slate-600">Đến ngày</span>
                        <input type="date" aria-label="Defect tạo đến ngày" value={defectCreatedTo} onChange={(e) => setDefectCreatedTo(e.target.value)} className="block min-w-0 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs" />
                      </label>
                    </div>
                  </div>
                  <div role="group" aria-label="Ngày hoàn thành" className="min-w-0">
                    <p className="mb-1 text-xs font-semibold leading-4 text-slate-600">Ngày hoàn thành</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="min-w-0">
                        <span className="mb-1 block text-xs font-medium leading-4 text-slate-600">Từ ngày</span>
                        <input type="date" aria-label="Hoàn thành từ ngày" value={defectCompletedFrom} onChange={(e) => setDefectCompletedFrom(e.target.value)} className="block min-w-0 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs" />
                      </label>
                      <label className="min-w-0">
                        <span className="mb-1 block text-xs font-medium leading-4 text-slate-600">Đến ngày</span>
                        <input type="date" aria-label="Hoàn thành đến ngày" value={defectCompletedTo} onChange={(e) => setDefectCompletedTo(e.target.value)} className="block min-w-0 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs" />
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-slate-500">
                Khu/Khối → Tầng → Căn / Phòng → Đội là phạm vi chung. Bộ lọc trạng thái/hạng mục/người tạo/ngày chỉ thu hẹp phần Defect và phụ lục ảnh Defect.
              </p>
            </div>
          </div>

          {/* Sorting for each report section. Photo appendices intentionally inherit their parent table order. */}
          <details open data-hnl-report-typography="sort-order" className="group bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden">
            <summary className="cursor-pointer select-none px-3 py-2.5 text-sm font-extrabold text-slate-800 flex items-center justify-between gap-2">
              <span>↕️ Sắp xếp từng phần trong PDF</span>
              <ChevronDown className="hnl-disclosure-chevron h-4 w-4 text-slate-500 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="border-t border-slate-200 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Kho vật tư</span>
                <select value={warehouseReportSortMode} onChange={(e) => setWarehouseReportSortMode(e.target.value as typeof warehouseReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="material-asc">Tên vật tư A → Z</option>
                  <option value="material-desc">Tên vật tư Z → A</option>
                  <option value="stock-desc">Tồn kho nhiều → ít</option>
                  <option value="stock-asc">Tồn kho ít → nhiều</option>
                  <option value="status-material">Trạng thái → Tên vật tư</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Khối lượng thi công</span>
                <select value={workVolumeReportSortMode} onChange={(e) => setWorkVolumeReportSortMode(e.target.value as typeof workVolumeReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="category-title">Phân loại → Hạng mục</option>
                  <option value="title-asc">Hạng mục A → Z</option>
                  <option value="planned-desc">KL kế hoạch lớn → nhỏ</option>
                  <option value="actual-desc">KL thực hiện lớn → nhỏ</option>
                  <option value="progress-desc">% hoàn thành cao → thấp</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Mặt bằng</span>
                <select value={floorPlanReportSortMode} onChange={(e) => setFloorPlanReportSortMode(e.target.value as typeof floorPlanReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="floor-asc">Tầng thấp → cao / A → Z</option>
                  <option value="floor-desc">Tầng cao → thấp / Z → A</option>
                  <option value="defect-desc">Tầng nhiều Defect → ít</option>
                  <option value="room-desc">Tầng nhiều Căn / Phòng → ít</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Tiến độ Căn / Phòng</span>
                <select value={roomReportSortMode} onChange={(e) => setRoomReportSortMode(e.target.value as typeof roomReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="floor-room">Tầng → Căn / Phòng</option>
                  <option value="room-floor">Căn / Phòng → Tầng</option>
                  <option value="category-floor-room">Hạng mục → Tầng → Căn / Phòng</option>
                  <option value="work-status">Trạng thái thi công → Tầng/Phòng</option>
                  <option value="inspection-status">Nghiệm thu → Tầng/Phòng</option>
                  <option value="team-floor-room">Đội → Tầng → Căn / Phòng</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Nhật ký nhân công + phụ lục ảnh</span>
                <select value={crewReportSortMode} onChange={(e) => setCrewReportSortMode(e.target.value as typeof crewReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="date-desc">Ngày mới → cũ</option>
                  <option value="date-asc">Ngày cũ → mới</option>
                  <option value="team-date">Đội → Ngày mới nhất</option>
                  <option value="floor-date">Tầng → Ngày mới nhất</option>
                  <option value="workers-desc">Quân số nhiều → ít</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Checklist</span>
                <select value={checklistReportSortMode} onChange={(e) => setChecklistReportSortMode(e.target.value as typeof checklistReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="floor-category">Tầng → Hạng mục</option>
                  <option value="category-floor">Hạng mục → Tầng</option>
                  <option value="status-floor">Kết quả → Tầng</option>
                  <option value="title-asc">Tiêu chí A → Z</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-bold text-slate-600">Defect + phụ lục ảnh Defect</span>
                <select value={defectReportSortMode} onChange={(e) => setDefectReportSortMode(e.target.value as typeof defectReportSortMode)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                  <option value="floor-room-category">Tầng → Căn / Phòng → Hạng mục</option>
                  <option value="room-floor-category">Căn / Phòng → Tầng → Hạng mục</option>
                  <option value="category-floor-room">Hạng mục → Tầng → Căn / Phòng</option>
                  <option value="created-desc">Defect mới nhất → cũ nhất</option>
                  <option value="status-due">Trạng thái → Hạn xử lý → Tầng/Phòng</option>
                  <option value="code-asc">Mã Defect 01 → 02 → 03</option>
                  <option value="code-desc">Mã Defect lớn → nhỏ</option>
                </select>
              </label>
            </div>
            <p className="px-3 pb-3 text-[11px] leading-relaxed text-slate-500">Phụ lục ảnh Defect đi đúng thứ tự Defect đã chọn; phụ lục ảnh nhân công đi theo đúng thứ tự Nhật ký nhân công.</p>
          </details>

          {/* Report Content Checkboxes */}
          <div>
            <label className="block text-sm text-slate-700 font-bold mb-1.5">Hạng mục chọn xuất báo cáo</label>
            <div className="grid grid-cols-2 gap-2">
              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeWarehouse ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeWarehouse}
                  onChange={(e) => setIncludeWarehouse(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <Package className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-xs">Kho Vật Tư</span>
              </label>

              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeWorkVolumes ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeWorkVolumes}
                  onChange={(e) => setIncludeWorkVolumes(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <BarChart3 className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-xs">Khối lượng</span>
              </label>

              {includeWorkVolumes && (
                <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeWorkVolumeDetails ? 'bg-blue-50 border-blue-300 text-blue-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                  <input
                    type="checkbox"
                    checked={includeWorkVolumeDetails}
                    onChange={(e) => setIncludeWorkVolumeDetails(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="text-xs">Chi tiết Khối lượng</span>
                </label>
              )}

              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeFloorPlan ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeFloorPlan}
                  onChange={(e) => setIncludeFloorPlan(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-xs">Mặt bằng &amp; Defect</span>
              </label>

              {checklist.length > 0 && <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeChecklist ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeChecklist}
                  onChange={(e) => setIncludeChecklist(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <ClipboardCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="text-xs">Checklist</span>
              </label>}

              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeCrew ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeCrew}
                  onChange={(e) => setIncludeCrew(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <Users className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-xs">Nhật ký nhân công</span>
              </label>

              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeCrewPhotos ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeCrewPhotos}
                  onChange={(e) => setIncludeCrewPhotos(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <Camera className="w-4 h-4 text-sky-600 shrink-0" />
                <span className="text-xs">Phụ lục ảnh đội</span>
              </label>

              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeDefectPhotos ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeDefectPhotos}
                  onChange={(e) => setIncludeDefectPhotos(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <ImageIcon className="w-4 h-4 text-rose-600 shrink-0" />
                <span className="text-xs">Phụ lục ảnh Defect</span>
              </label>

              <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${includeSignatures ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <input
                  type="checkbox"
                  checked={includeSignatures}
                  onChange={(e) => setIncludeSignatures(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="text-xs">Chữ ký đơn vị</span>
              </label>
            </div>
          </div>

          {/* Tùy chỉnh nâng cao */}
          <div data-hnl-report-typography="page-layout" className="pt-1 space-y-2 text-slate-700 bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <span className="block font-bold text-slate-800 text-sm">⚙️ Tùy chỉnh bố cục báo cáo:</span>
            <div className="grid grid-cols-2 gap-2 pb-1">
              <label className="space-y-1">
                <span className="block text-xs font-semibold text-slate-600">Khổ giấy PDF</span>
                <select
                  value={pdfPaperSize}
                  onChange={(e) => setPdfPaperSize(e.target.value as 'A4' | 'A3')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                >
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-xs font-semibold text-slate-600">Hướng giấy</span>
                <select
                  value={pdfOrientation}
                  onChange={(e) => setPdfOrientation(e.target.value as 'portrait' | 'landscape')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                >
                  <option value="portrait">Dọc (Dọc)</option>
                  <option value="landscape">Ngang (Ngang)</option>
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium">
              <input
                type="checkbox"
                checked={skipEmptyFloors}
                onChange={(e) => setSkipEmptyFloors(e.target.checked)}
                className="w-3.5 h-3.5 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500"
              />
              <span>🚫 Bỏ qua các tầng/mặt bằng không có dữ liệu</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium">
              <input
                type="checkbox"
                checked={onlyDefectMapIfHasDefects}
                onChange={(e) => setOnlyDefectMapIfHasDefects(e.target.checked)}
                className="w-3.5 h-3.5 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500"
              />
              <span>↔️ Mở rộng full 100% sơ đồ mặt bằng khi tầng có 0 Defect</span>
            </label>

            <details className="group bg-white border border-indigo-100 rounded-xl overflow-hidden">
              <summary className="cursor-pointer select-none px-3 py-2 text-sm font-extrabold text-indigo-800 flex items-center justify-between gap-2">
                <span>🎨 Tùy chỉnh highlight & ký hiệu trên PDF</span>
                <ChevronDown className="hnl-disclosure-chevron h-4 w-4 text-slate-500 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="border-t border-indigo-100 p-3 space-y-3">
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Chỉ ảnh hưởng bản PDF/HTML xuất ra, không làm thay đổi màu, tọa độ hay dữ liệu Căn / Phòng trong dự án.
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 min-w-0">
                    <span className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600">
                      <span>Độ đậm highlight</span><strong className="text-indigo-700">{pdfHighlightOpacity}%</strong>
                    </span>
                    <input type="range" min="0" max="60" step="2" value={pdfHighlightOpacity} onChange={(e) => setPdfHighlightOpacity(Number(e.target.value))} className="w-full accent-indigo-600" />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600">
                      <span>Độ dày viền vùng</span><strong className="text-indigo-700">{pdfHighlightBorderWidth.toFixed(2)}</strong>
                    </span>
                    <input type="range" min="0" max="0.8" step="0.05" value={pdfHighlightBorderWidth} onChange={(e) => setPdfHighlightBorderWidth(Number(e.target.value))} className="w-full accent-indigo-600" />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600">
                      <span>Size ký hiệu Căn / Phòng</span><strong className="text-indigo-700">{Math.round(pdfRoomMarkerSizeScale * 100)}%</strong>
                    </span>
                    <input type="range" min="0.7" max="1.8" step="0.1" value={pdfRoomMarkerSizeScale} onChange={(e) => setPdfRoomMarkerSizeScale(Number(e.target.value))} className="w-full accent-indigo-600" />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600">
                      <span>Size ký hiệu Defect</span><strong className="text-rose-700">{Math.round(pdfDefectMarkerSizeScale * 100)}%</strong>
                    </span>
                    <input type="range" min="0.6" max="1.6" step="0.1" value={pdfDefectMarkerSizeScale} onChange={(e) => setPdfDefectMarkerSizeScale(Number(e.target.value))} className="w-full accent-rose-600" />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600">
                      <span>Size chữ ký hiệu</span><strong className="text-indigo-700">{Math.round(pdfMarkerFontScale * 100)}%</strong>
                    </span>
                    <input type="range" min="0.7" max="1.8" step="0.1" value={pdfMarkerFontScale} onChange={(e) => setPdfMarkerFontScale(Number(e.target.value))} className="w-full accent-indigo-600" />
                  </label>
                  <label className="space-y-1 min-w-0 col-span-2">
                    <span className="flex items-center justify-between gap-1 text-xs font-bold text-slate-600">
                      <span>Độ mờ ký hiệu</span><strong className="text-indigo-700">{pdfMarkerOpacity}%</strong>
                    </span>
                    <input type="range" min="30" max="100" step="5" value={pdfMarkerOpacity} onChange={(e) => setPdfMarkerOpacity(Number(e.target.value))} className="w-full accent-indigo-600" />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="block text-xs font-bold text-slate-600">Ký hiệu Căn / Phòng</span>
                    <select value={pdfRoomCodeStyle} onChange={(e) => setPdfRoomCodeStyle(e.target.value as 'number' | 'hash' | 'room')} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                      <option value="number">Số ngắn: 1, 2, 11</option>
                      <option value="hash">Dạng #: #1, #2</option>
                      <option value="room">Dạng C: C1, C2</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-xs font-bold text-slate-600">Ký hiệu Defect</span>
                    <select value={pdfDefectCodeStyle} onChange={(e) => setPdfDefectCodeStyle(e.target.value as 'number' | 'df')} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                      <option value="number">Số ngắn: 01, 02</option>
                      <option value="df">Mã ngắn: DF-01, DF-02</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-xs text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer select-none"><input type="checkbox" checked={pdfShowRoomMarkers} onChange={(e) => setPdfShowRoomMarkers(e.target.checked)} className="w-3.5 h-3.5 rounded text-indigo-600" /><span>Hiện ký hiệu Căn / Phòng</span></label>
                  <label className="flex items-center gap-2 cursor-pointer select-none"><input type="checkbox" checked={pdfShowDefectMarkers} onChange={(e) => setPdfShowDefectMarkers(e.target.checked)} className="w-3.5 h-3.5 rounded text-indigo-600" /><span>Hiện ký hiệu Defect</span></label>
                  <label className="flex items-center gap-2 cursor-pointer select-none"><input type="checkbox" checked={pdfShowMarkerOutline} onChange={(e) => setPdfShowMarkerOutline(e.target.checked)} className="w-3.5 h-3.5 rounded text-indigo-600" /><span>Viền/vòng quanh ký hiệu</span></label>
                  <label className="flex items-center gap-2 cursor-pointer select-none"><input type="checkbox" checked={pdfShowLeaderLines} onChange={(e) => setPdfShowLeaderLines(e.target.checked)} className="w-3.5 h-3.5 rounded text-indigo-600" /><span>Đường dẫn tới vị trí</span></label>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-700">Xem trước nhanh ký hiệu PDF</span>
                    <span className="text-[11px] text-slate-400">Vùng tím = Căn / Phòng · Chấm đỏ = vị trí Defect thật · Nhãn = ký hiệu in</span>
                  </div>
                  <div className="relative h-24 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'linear-gradient(#cbd5e1 1px, transparent 1px), linear-gradient(90deg, #cbd5e1 1px, transparent 1px)', backgroundSize: '16px 16px' }} />
                    {/* One simple room + one simple defect: preview must mirror exactly what will be printed. */}
                    <div className="absolute left-[9%] top-[22%] w-[38%] h-[52%] rounded-md" style={{ backgroundColor: `rgba(79,70,229,${pdfHighlightOpacity / 100})`, border: `${Math.max(1, pdfHighlightBorderWidth * 4)}px solid rgba(79,70,229,.75)` }} />
                    {pdfShowRoomMarkers && (
                      <div
                        className="absolute left-[28%] top-[48%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white text-indigo-700 font-black flex items-center justify-center"
                        style={{ minWidth: `${28 * pdfRoomMarkerSizeScale}px`, height: `${22 * pdfRoomMarkerSizeScale}px`, paddingInline: `${5 * pdfRoomMarkerSizeScale}px`, fontSize: `${10 * pdfMarkerFontScale}px`, opacity: pdfMarkerOpacity / 100, border: pdfShowMarkerOutline ? '2px solid #2563eb' : 'none' }}
                      >
                        {pdfRoomCodeStyle === 'hash' ? '#1' : pdfRoomCodeStyle === 'room' ? 'C1' : '1'}
                      </div>
                    )}
                    {pdfShowDefectMarkers && (
                      <>
                        {/* Dot is always the real defect location. */}
                        <div
                          className="absolute left-[67%] top-[56%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white z-10"
                          style={{ width: `${11 * pdfDefectMarkerSizeScale}px`, height: `${11 * pdfDefectMarkerSizeScale}px`, opacity: pdfMarkerOpacity / 100, border: pdfShowMarkerOutline ? '2px solid #e11d48' : '1px solid #e11d48' }}
                        >
                          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-600" style={{ width: `${4 * pdfDefectMarkerSizeScale}px`, height: `${4 * pdfDefectMarkerSizeScale}px` }} />
                        </div>
                        {pdfShowLeaderLines && (
                          <div className="absolute left-[68%] top-[55.6%] w-[7.5%] border-t-2 border-rose-400 origin-left" />
                        )}
                        <div
                          className="absolute left-[79%] top-[56%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-600 text-white font-black flex items-center justify-center z-20"
                          style={{ minWidth: `${34 * pdfDefectMarkerSizeScale}px`, height: `${22 * pdfDefectMarkerSizeScale}px`, paddingInline: `${5 * pdfDefectMarkerSizeScale}px`, fontSize: `${9 * pdfMarkerFontScale}px`, opacity: pdfMarkerOpacity / 100, border: pdfShowMarkerOutline ? '2px solid white' : 'none' }}
                        >
                          {pdfDefectCodeStyle === 'df' ? 'DF-01' : '01'}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 bg-indigo-50/60 border border-indigo-100 rounded-lg p-2">
                  <span className="text-[11px] text-indigo-800 leading-relaxed">Khuyến nghị in thi công: highlight 14–20%, viền 0.20–0.30, Căn / Phòng 100%, Defect 90%, giữ đường dẫn.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPdfHighlightOpacity(16);
                      setPdfHighlightBorderWidth(0.25);
                      setPdfRoomMarkerSizeScale(1);
                      setPdfDefectMarkerSizeScale(0.9);
                      setPdfMarkerFontScale(1);
                      setPdfMarkerOpacity(96);
                      setPdfShowMarkerOutline(true);
                      setPdfShowLeaderLines(true);
                      setPdfShowRoomMarkers(true);
                      setPdfShowDefectMarkers(true);
                      setPdfRoomCodeStyle('number');
                      setPdfDefectCodeStyle('number');
                    }}
                    className="shrink-0 px-2 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 font-bold text-xs hover:bg-indigo-100"
                  >
                    Mặc định
                  </button>
                </div>
              </div>
            </details>
          </div>

          {/* Keep only three primary actions visible. Legacy HTML/picker routes remain intact. */}
          <section data-hnl-pc-v32-region="report-actions" data-hnl-report-export-actions="true" aria-label="Xuất và chia sẻ báo cáo" className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-800">Xuất báo cáo</h4>
              {/* Temporarily hide the complete legacy menu (including its trigger) on Web, Windows and APK. */}
              {SHOW_LEGACY_REPORT_EXPORT_MENU && (
              <details data-hnl-report-other-save="true" className="relative">
                <summary title="Tùy chọn xuất khác" aria-label="Tùy chọn xuất khác" className="flex h-8 w-9 cursor-pointer list-none items-center justify-center rounded-lg text-lg font-extrabold text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">⋯</summary>
                <div className="absolute bottom-full right-0 z-30 mb-1 grid w-52 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                  <button type="button" data-hnl-report-secondary-format="html"
                    onClick={() => void runReportExport('html')}
                    disabled={androidReportBusy || reportExportBusy !== null}
                    className="min-h-10 rounded-lg px-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                    Tải HTML (.html)
                  </button>
                  {isAndroidExportBridgeAvailable() && (
                    <>
                      <button type="button" onClick={() => void handleExportExcel('picker')}
                        disabled={androidReportBusy || reportExportBusy !== null}
                        className="min-h-10 rounded-lg px-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                        Excel: chọn nơi lưu
                      </button>
                      <button type="button" onClick={() => void handleDownloadHtmlReport()}
                        disabled={androidReportBusy || reportExportBusy !== null}
                        className="min-h-10 rounded-lg px-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                        HTML: chia sẻ file
                      </button>
                    </>
                  )}
                </div>
              </details>
              )}
            </div>
            {includeFloorPlan && isResolvingFloorPlansForExport && (
              <p role="status" className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700">
                Đang tải ảnh mặt bằng từ Cloud. Vui lòng chờ trước khi xuất PDF/HTML.
              </p>
            )}
            {(reportExportBusy || reportExportMessage) && (
              <p role="status" aria-live="polite" data-hnl-report-export-pending="true" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800">
                {reportExportBusy
                  ? `Đang chuẩn bị ${reportExportBusy === 'pdf' ? 'PDF' : reportExportBusy === 'xlsx' ? 'Excel' : 'HTML'}… Vui lòng chờ.`
                  : reportExportMessage}
              </p>
            )}
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Nội dung, PDF và Excel" data-hnl-export-format-group="true" data-hnl-export-format-count="3">
              <button
                type="button"
                data-hnl-report-format="text"
                onClick={() => void handleCopySummaryText()}
                title="Sao chép nội dung tóm tắt (có quân số khi được chọn) để gửi Zalo hoặc Email"
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-900 bg-slate-900 px-2 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
              >
                {copiedText ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
                {copiedText ? 'Đã chép' : 'Nội dung'}
              </button>
              <button
                type="button"
                data-hnl-report-format="pdf"
                onClick={() => void runReportExport('pdf')}
                disabled={androidReportBusy || reportExportBusy !== null}
                title="Mở màn hình xem/in để lưu PDF"
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-red-600 bg-red-600 px-2 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 focus-visible:ring-offset-2 disabled:opacity-50"
              >
                <Printer className="h-4 w-4 shrink-0" /> {reportExportBusy === 'pdf' ? 'Đang tạo…' : 'PDF'}
              </button>
              <button
                type="button"
                data-hnl-report-format="xlsx"
                onClick={() => void runReportExport('xlsx')}
                disabled={androidReportBusy || reportExportBusy !== null}
                title={isAndroidExportBridgeAvailable() ? 'Lưu Excel vào Tải xuống/QLTC' : 'Tải Excel (.xlsx)'}
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-green-600 bg-green-600 px-2 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-green-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-300 focus-visible:ring-offset-2 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-4 w-4 shrink-0" /> {reportExportBusy === 'xlsx' ? 'Đang tạo…' : 'Excel'}
              </button>
            </div>

          </section>
        </div>
        </div>{/* End of independent report scrollbody */}
      </div>
    </div>
    </ViewportModalPortal>
  );
};
