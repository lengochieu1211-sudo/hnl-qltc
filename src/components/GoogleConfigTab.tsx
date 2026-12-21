import type {WarehouseOrderSync} from '../hooks/useWarehouseOrderSync';
import {WarehouseOrderSyncPanel} from './WarehouseOrderSyncPanel';
import { downloadOrShareFile } from '../utils/downloadUtils';
import React, { useState, useEffect, useMemo } from 'react';
import { APP_VERSION_LABEL } from '../config/appVersion';
import { 
  Cloud, 
  FileSpreadsheet, 
  HardDrive, 
  CheckCircle2, 
  ExternalLink, 
  RefreshCw, 
  ShieldCheck, 
  Info,
  LogOut,
  Save,
  Settings,
  MapPin,
  User,
  Download,
  Upload,
  Check,
  Clock,
  AlertTriangle,
  ArrowLeftRight,
  History,
  Copy,
  ArrowUpCircle,
  ArrowDownCircle,
  Sliders,
  Calendar,
  Hash,
  Trash2,
  RotateCcw,
  Eraser,
  Plus,
  Layers3,
  BookOpen,
  Banknote,
} from 'lucide-react';
import { GoogleAuthStatus, FloorPlan } from '../types';
import { ConflictMergeModal } from './ConflictMergeModal';
import { normalizeImportedData } from '../utils/dataNormalizer';
import { getNumberFormatPreset, setNumberFormatPreset, NumberFormatPreset } from '../utils/numberUtils';
import { getDateFormatPreset, setDateFormatPreset, DateFormatPreset, formatDateTime } from '../utils/dateFormatter';
import { useLanguage } from '../context/LanguageContext';
import { apiFetch, hasApiBackend } from '../utils/api';
import { getImageQualityProfile, getImageQualitySettings, setImageQualitySettings, ImageQualityKind, ImageQualityPreset } from '../utils/imageQualitySettings';
import type { UserRole } from '../utils/securityUtils';
import type { TrashOperation, TrashSettings, TrashRetentionDays } from '../lib/trash';
import { buildDiagnosticBundle, clearRuntimeDiagnostics } from '../lib/runtimeDiagnostics';
import { getFloorPlanImageCacheSnapshot, getFloorPlanImageOutboxSnapshot } from '../lib/floorPlanImageSync';
import { getProjectPhotoDiagnosticSnapshot } from '../utils/photoStorage';
import { HealthCenterPanel } from '../healthCenter/HealthCenterPanel';
import { SettingsAccordionCard } from './SettingsAccordionCard';
import type { LibraryRow } from '../utils/projectPhotoLibrary';
import type { PhotoTrashPurgeRequest } from './ProjectPhotoLibrary';
const LazyProjectPhotoLibrary = React.lazy(() => import('./ProjectPhotoLibrary').then(m => ({ default: m.ProjectPhotoLibrary })));
import { UserGuideCenter } from './UserGuideCenter';
import { WarehouseDeletedVoucherRecovery, type WarehouseTrashPurgeRequest } from './WarehouseDeletedVoucherRecovery';
import { EquipmentDeletedCatalogRecovery, type EquipmentTrashPurgeRequest } from './EquipmentDeletedCatalogRecovery';
import { snapshotWarehouseTrashTargets, type WarehouseTrashTarget } from '../utils/warehouseTrashPolicy';
import { snapshotEquipmentTrashTargets, type EquipmentTrashTarget } from '../utils/equipmentTrashPolicy';
import { confirmAsync } from '../utils/confirmAsync';
import { FIREBASE_ONLY_RUNTIME } from '../config/runtimeArchitecture';
import { WindowsDesktopSyncBridgeCard } from './WindowsDesktopSyncBridgeCard';
import { ProjectOfflineMirrorCard } from './ProjectOfflineMirrorCard';
import { CatalogTemplateManager } from './CatalogTemplateManager';
import {
  createStructureGroupId,
  normalizeStructureGroupConfig,
  resolveFloorStructureGroupId,
  type ProjectStructureConfig,
} from '../utils/structureGroupUtils';

declare const __BUILD_TIME__: string;

interface GoogleConfigTabProps {
  onOpenTeamRateSheet?: () => void;
  projectName: string;
  setProjectName: (name: string) => void;
  contractorName: string;
  setContractorName: (name: string) => void;
  inspectorName: string;
  setInspectorName: (name: string) => void;
  projectLocation: string;
  setProjectLocation: (location: string) => void;
  floorPlans: FloorPlan[];
  structureConfig: ProjectStructureConfig;
  onStructureConfigChange?: (config: ProjectStructureConfig) => void;
  onUpdateFloorPlan?: (id: string, updates: Partial<FloorPlan>) => void;
  onSyncAll: () => Promise<{ success: boolean; url?: string; message?: string }>;
  isSyncing: boolean;
  onRestoreData?: (data: any) => void;
    fullAppData?: any;
  driveSyncStatus: 'synced' | 'syncing' | 'error' | 'idle';
  driveLastSyncTime: string | null;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: (enabled: boolean) => void;
  onDriveSyncUp: (customFolderId?: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  onDriveSyncDown: (customFolderId?: string, forceOverwrite?: boolean) => Promise<{ success: boolean; updated?: boolean; message?: string; error?: string }>;
  activeProjectId?: string;
  
  // Local File Auto Save props
  localFileHandle?: any;
  localSyncStatus?: 'synced' | 'saving' | 'error' | 'idle';
  localSyncPermissionNeeded?: boolean;
  localFileName?: string;
  onLinkLocalFile?: () => void;
  onUnlinkLocalFile?: () => void;
  onRequestLocalFilePermission?: () => void;
  syncCenterContent?: React.ReactNode;
  warehouseOrderSync?: WarehouseOrderSync;

  // Lightweight project trash (metadata only; no Base64/blob duplication).
  userRole?: UserRole;
  roleResolved?: boolean;
  photoLibraryAccessUid?: string;
  trashSettings?: TrashSettings;
  trashOperations?: TrashOperation[];
  trashReadReady?: boolean;
  onRefreshTrash?: () => void;
  onTrashSettingsChange?: (settings: TrashSettings) => void;
  onRestoreTrashOperation?: (operationId: string) => void | Promise<void>;
  onPurgeTrashOperation?: (operationId: string) => void | Promise<void>;
  onEmptyTrash?: (projectId: string, targets: readonly Pick<TrashOperation, 'id' | 'deletedAt'>[]) => void | Promise<void>;
  syncDiagnostics?: {
    cloudInitialReady: boolean;
    snapshotReadyCount: number;
    roleResolved: boolean;
    roleSource?: 'cloud' | 'offline-cache' | 'unresolved';
    online?: boolean;
    dataCloudPhase: string;
    pendingData: number;
    photoPending: number;
    photoPhase: string;
    pendingDriveUploads: number;
    lastSyncAt: number;
    lastSyncError?: string;
    dataSchemaVersion: number;
    firebaseUserEmail?: string;
    duplicateProjectIds: string[];
    recordCounts: Record<string, number>;
  };
}

const formatSyncPhaseLabel = (phase?: string) => {
  switch (String(phase || '').toLowerCase()) {
    case 'syncing': return 'Đang đồng bộ';
    case 'synced': return 'Đã đồng bộ';
    case 'error': return 'Có lỗi';
    case 'conflict': return 'Có xung đột';
    case 'idle':
    default:
      return 'Sẵn sàng';
  }
};

export const GoogleConfigTab: React.FC<GoogleConfigTabProps> = ({
  onOpenTeamRateSheet,
  projectName,
  setProjectName,
  contractorName,
  setContractorName,
  inspectorName,
  setInspectorName,
  projectLocation,
  setProjectLocation,
  floorPlans,
  structureConfig,
  onStructureConfigChange,
  onUpdateFloorPlan,
  onSyncAll,
  isSyncing,
  onRestoreData,
    fullAppData,
  driveSyncStatus,
  driveLastSyncTime,
  autoSyncEnabled,
  setAutoSyncEnabled,
  onDriveSyncUp,
  onDriveSyncDown,
  activeProjectId,
  
  localFileHandle,
  localSyncStatus = 'idle',
  localSyncPermissionNeeded = false,
  localFileName = '',
  onLinkLocalFile,
  onUnlinkLocalFile,
  onRequestLocalFilePermission,
  syncCenterContent,
  warehouseOrderSync,
  userRole = 'VIEWER',
  roleResolved = false,
  photoLibraryAccessUid = '',
  trashSettings = { enabled: true, retentionDays: 7 },
  trashOperations = [],
  trashReadReady = false,
  onRefreshTrash,
  onTrashSettingsChange,
  onRestoreTrashOperation,
  onPurgeTrashOperation,
  onEmptyTrash,
  syncDiagnostics,
}) => {
  const { t } = useLanguage();
  const [authStatus, setAuthStatus] = useState<GoogleAuthStatus>({ authenticated: false });
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [photoDiagnosticSnapshot, setPhotoDiagnosticSnapshot] = useState<any>(null);
  const [catalogDraftDirty, setCatalogDraftDirty] = useState(false);
  const confirmCatalogClose = React.useCallback(() =>
    !catalogDraftDirty || window.confirm('Mẫu có thay đổi chưa lưu. Đóng và bỏ các thay đổi này?'),
  [catalogDraftDirty]);

  const isIframe = typeof window !== 'undefined' && window.self !== window.top;

  // Local Settings State
  const [localProjectName, setLocalProjectName] = useState(projectName);
  const [localContractorName, setLocalContractorName] = useState(contractorName);
  const [localInspectorName, setLocalInspectorName] = useState(inspectorName);
  const [localProjectLocation, setLocalProjectLocation] = useState(projectLocation);
  const [localStructureConfig, setLocalStructureConfig] = useState<ProjectStructureConfig>(() => normalizeStructureGroupConfig(structureConfig));
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // App Format Preferences State
  const [numberFormatPreset, setNumberFormatPresetState] = useState<NumberFormatPreset>(getNumberFormatPreset());
  const [dateFormatPreset, setDateFormatPresetState] = useState<DateFormatPreset>(getDateFormatPreset());
  const [imageQualitySettings, setImageQualitySettingsState] = useState(getImageQualitySettings());
  const [warehouseTrash, setWarehouseTrash] = useState<{ projectId: string; ready: boolean; mutating: boolean; targets: WarehouseTrashTarget[] }>({ projectId: '', ready: false, mutating: false, targets: [] });
  const [warehousePurgeRequest, setWarehousePurgeRequest] = useState<WarehouseTrashPurgeRequest | null>(null);
  const [equipmentPurgeRequest, setEquipmentPurgeRequest] = useState<EquipmentTrashPurgeRequest | null>(null);
  const [trashRefreshToken, setTrashRefreshToken] = useState(0);
  const [photoTrash, setPhotoTrash] = useState<{projectId:string;accessUid:string;count:number;ready:boolean;mutating:boolean;targets:readonly LibraryRow[]}>({projectId:'', accessUid:'', count:0, ready:false, mutating:false,targets:[]});
  const [photoPurgeRequest,setPhotoPurgeRequest]=useState<PhotoTrashPurgeRequest|null>(null);
  const photoPurgeSequenceRef=React.useRef(0);
  const [trashBulkBusy, setTrashBulkBusy] = useState(false);
  const trashBulkBusyRef = React.useRef(false);
  const trashProjectRef = React.useRef(activeProjectId);
  trashProjectRef.current = activeProjectId;
  const photoAccessRef = React.useRef(photoLibraryAccessUid);
  photoAccessRef.current = photoLibraryAccessUid;
  const onPhotoTrashState = React.useCallback((projectId:string, accessUid:string, targets:readonly LibraryRow[], ready:boolean, mutating:boolean) => {
    if (projectId !== trashProjectRef.current || accessUid !== photoAccessRef.current) return;
    setPhotoTrash(prev => prev.projectId===projectId&&prev.accessUid===accessUid&&prev.count===targets.length&&prev.ready===ready&&prev.mutating===mutating&&JSON.stringify(prev.targets)===JSON.stringify(targets) ? prev : {projectId,accessUid,count:targets.length,ready,mutating,targets});
  }, []);
  const [equipmentTrash, setEquipmentTrash] = useState<{ projectId: string; ready: boolean; mutating: boolean; count: number; targets: EquipmentTrashTarget[] }>({ projectId: '', ready: false, mutating: false, count: 0, targets: [] });
  const onWarehouseTrashCount = React.useCallback((projectId: string, targets: readonly WarehouseTrashTarget[], ready: boolean, mutating: boolean) => {
    if (projectId !== trashProjectRef.current) return;
    const next = {projectId, ready, mutating, targets: snapshotWarehouseTrashTargets(targets)};
    setWarehouseTrash(previous => previous.projectId === projectId && previous.ready === ready && previous.mutating === mutating && JSON.stringify(previous.targets) === JSON.stringify(next.targets) ? previous : next);
  }, []);
  const onEquipmentTrashCount = React.useCallback((projectId: string, count: number, targets: readonly EquipmentTrashTarget[], ready: boolean, mutating: boolean) => {
    if (projectId !== trashProjectRef.current) return;
    const next = {projectId, ready, mutating, count, targets: snapshotEquipmentTrashTargets(targets)};
    setEquipmentTrash(previous => previous.projectId === projectId && previous.ready === ready && previous.mutating === mutating && previous.count === count && JSON.stringify(previous.targets) === JSON.stringify(next.targets) ? previous : next);
  }, []);
  const trashSheetEpochRef = React.useRef(0);
  const resetTrashReads = React.useCallback(() => {
    ++trashSheetEpochRef.current;
    setWarehouseTrash({projectId: '', ready: false, mutating: false, targets: []});
    setEquipmentTrash({projectId: '', ready: false, mutating: false, count: 0, targets: []});
    setPhotoTrash({projectId:'', accessUid:'', count:0, ready:false, mutating:false,targets:[]});
    setPhotoPurgeRequest(null);
  }, []);
  const canSeeEquipmentTrash = Boolean(userRole === 'ADMIN' && roleResolved && activeProjectId && FIREBASE_ONLY_RUNTIME);
  const warehouseReady = canSeeEquipmentTrash && warehouseTrash.projectId === activeProjectId && warehouseTrash.ready;
  const equipmentReady = canSeeEquipmentTrash && equipmentTrash.projectId === activeProjectId && equipmentTrash.ready;
  const warehouseTrashCount = warehouseReady ? warehouseTrash.targets.length : 0;
  const equipmentTrashCount = equipmentReady ? equipmentTrash.count : 0;
  const photoTrashCurrent = photoTrash.projectId===activeProjectId && photoTrash.accessUid===photoLibraryAccessUid;
  const photoReady = Boolean(canSeeEquipmentTrash && photoLibraryAccessUid && photoTrashCurrent && photoTrash.ready);
  const photoTrashCount = photoReady ? photoTrash.count : 0;
  const otherTrashMutating = trashBulkBusy || (warehouseTrash.projectId === activeProjectId && warehouseTrash.mutating) || (equipmentTrash.projectId === activeProjectId && equipmentTrash.mutating);
  const trashMutating = otherTrashMutating || (photoTrashCurrent && photoTrash.mutating);
  const allTrashReady = Boolean(trashReadReady && (!canSeeEquipmentTrash || (warehouseReady && equipmentReady)) && syncDiagnostics?.online !== false);
  const purgeableTrashCount = trashOperations.length + warehouseTrashCount + equipmentTrashCount + photoTrashCount;
  const combinedTrashReady = allTrashReady && (!canSeeEquipmentTrash || photoReady);
  const totalTrashCount = trashOperations.length + warehouseTrashCount + equipmentTrashCount + photoTrashCount;
  const formatTrashBytes = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const buildFullDiagnosticBundle = async () => {
    const photoDiagnostics = activeProjectId
      ? await getProjectPhotoDiagnosticSnapshot(activeProjectId).catch((err) => ({ error: err instanceof Error ? err.message : String(err) }))
      : null;
    const photoDiagnosticsClean = Boolean(
      photoDiagnostics &&
      !('error' in photoDiagnostics) &&
      Number(photoDiagnostics.pending || 0) === 0 &&
      Number(photoDiagnostics.active || 0) === Number(photoDiagnostics.ready || 0)
    );
    const floorPlanOutboxRows = activeProjectId
      ? await getFloorPlanImageOutboxSnapshot(activeProjectId).catch(() => [])
      : [];
    const floorPlanCacheSnapshotRows = activeProjectId
      ? await getFloorPlanImageCacheSnapshot(activeProjectId).catch(() => [])
      : [];
    const latestCacheByFloor = new Map<string, any>();
    const cacheByStoragePath = new Map<string, any>();
    for (const row of floorPlanCacheSnapshotRows) {
      const previous = latestCacheByFloor.get(row.floorPlanId);
      if (!previous || Number(row.revision || 0) > Number(previous.revision || 0)) latestCacheByFloor.set(row.floorPlanId, row);
      const cachePath = String(row?.storagePath || '').trim();
      if (cachePath && !cacheByStoragePath.has(cachePath)) cacheByStoragePath.set(cachePath, row);
    }
    const latestOutboxByFloor = new Map<string, any>();
    for (const row of floorPlanOutboxRows) {
      const previous = latestOutboxByFloor.get(row.floorPlanId);
      if (!previous || Number(row.revision || 0) > Number(previous.revision || 0)) latestOutboxByFloor.set(row.floorPlanId, row);
    }
    const floorPlanRows = Array.isArray(fullAppData?.floorPlans) ? fullAppData.floorPlans : [];
    const floorPlanDiagnosticRows = floorPlanRows.map((plan: any) => {
      const imageUrl = String(plan?.imageUrl || '');
      const localBinary = imageUrl.startsWith('data:image/') || imageUrl.startsWith('blob:');
      const outbox = latestOutboxByFloor.get(String(plan?.id || ''));
      const exactCached = latestCacheByFloor.get(String(plan?.id || ''));
      const sharedCached = cacheByStoragePath.get(String(plan?.storagePath || '').trim());
      const cached = exactCached || sharedCached;
      const imageRevision = Number(plan?.imageRevision || 0);
      const effectiveRevision = Math.max(imageRevision, Number(outbox?.revision || 0));
      const cloudRevision = Number(plan?.imageCloudRevision || 0);
      const storageProvider = String(plan?.storageProvider || '');
      const storagePath = String(plan?.storagePath || '');
      const hasCloudPointer = Boolean(storageProvider && storagePath);
      const cloudReady = hasCloudPointer && (effectiveRevision <= 0 || cloudRevision >= effectiveRevision);
      const hasImageEvidence = Boolean(
        localBinary || outbox || imageUrl || effectiveRevision || plan?.imageMimeType || plan?.imageFileSize || hasCloudPointer || plan?.imageUploadState
      );
      let status = 'NO_IMAGE';
      if (cloudReady) status = 'READY';
      else if (outbox && Number(outbox.revision || 0) > cloudRevision) status = 'PENDING_OUTBOX';
      else if (localBinary) status = 'PENDING_LOCAL';
      else if (hasCloudPointer && effectiveRevision > cloudRevision) status = 'CLOUD_POINTER_INCONSISTENT';
      else if (hasImageEvidence) status = 'MISSING_BINARY';
      const pending = status !== 'READY' && status !== 'NO_IMAGE';
      const cachedRevision = exactCached ? Number(cached?.revision || 0) : (sharedCached ? cloudRevision : 0);
      const cachedBytes = Number(cached?.bytes || 0);
      const offlineReady = cloudReady && cachedRevision >= cloudRevision && cachedBytes > 0;
      return {
        id: String(plan?.id || ''),
        floorName: String(plan?.floorName || ''),
        status,
        pending,
        localBinary,
        cachedBinary: cachedBytes > 0,
        cachedRevision,
        cachedBytes,
        offlineReady,
        imageRevision,
        effectiveImageRevision: effectiveRevision,
        imageCloudRevision: cloudRevision,
        imageUploadState: String(plan?.imageUploadState || ''),
        imagePendingByUid: String(plan?.imagePendingByUid || ''),
        imageOutboxRevision: Number(plan?.imageOutboxRevision || 0),
        outboxRevision: Number(outbox?.revision || 0),
        outboxBytes: Number(outbox?.bytes || 0),
        storageProvider,
        storagePath,
        imageCloudSyncedAt: Number(plan?.imageCloudSyncedAt || 0),
      };
    });
    const floorPlanDiagnostics = {
      total: floorPlanRows.length,
      pending: floorPlanDiagnosticRows.filter((row: any) => row.pending).length,
      offlineEligible: floorPlanDiagnosticRows.filter((row: any) => row.status === 'READY').length,
      offlineReady: floorPlanDiagnosticRows.filter((row: any) => row.offlineReady).length,
      cacheCount: floorPlanCacheSnapshotRows.length,
      cacheBytes: floorPlanCacheSnapshotRows.reduce((sum: number, row: any) => sum + Number(row?.bytes || 0), 0),
      outboxCount: floorPlanOutboxRows.length,
      outboxBytes: floorPlanOutboxRows.reduce((sum: number, row: any) => sum + Number(row?.bytes || 0), 0),
      floors: floorPlanDiagnosticRows.slice(0, 50),
    };
    return buildDiagnosticBundle({
      screen: 'system-diagnostics',
      projectId: activeProjectId || 'default',
      firebaseUserEmail: syncDiagnostics?.firebaseUserEmail || '',
      role: userRole,
      roleResolved: syncDiagnostics?.roleResolved ?? false,
      roleSource: syncDiagnostics?.roleSource || 'unresolved',
      cloudInitialReady: syncDiagnostics?.cloudInitialReady ?? false,
      snapshotReadyCount: syncDiagnostics?.snapshotReadyCount ?? 0,
      dataCloudPhase: syncDiagnostics?.dataCloudPhase || 'unknown',
      pendingData: syncDiagnostics?.pendingData ?? 0,
      pendingDriveUploads: photoDiagnosticsClean ? 0 : Math.max(Number(syncDiagnostics?.pendingDriveUploads || 0), Number(photoDiagnostics && !('error' in photoDiagnostics) ? photoDiagnostics.pending : 0)),
      lastSyncAt: syncDiagnostics?.lastSyncAt ?? 0,
      lastSyncError: photoDiagnosticsClean && /ảnh|photo|cloud\/r2/i.test(syncDiagnostics?.lastSyncError || '') ? '' : (syncDiagnostics?.lastSyncError || ''),
      duplicateProjectIds: syncDiagnostics?.duplicateProjectIds || [],
      photoPending: photoDiagnosticsClean ? 0 : Math.max(Number(syncDiagnostics?.photoPending || 0), Number(photoDiagnostics && !('error' in photoDiagnostics) ? photoDiagnostics.pending : 0)),
      photoPhase: photoDiagnosticsClean ? 'idle' : (syncDiagnostics?.photoPhase || 'idle'),
      driveSyncStatus,
      recordCounts: syncDiagnostics?.recordCounts || {},
      photoDiagnostics,
      floorPlanDiagnostics,
    });
  };

  const refreshPhotoDiagnosticSnapshot = async () => {
    if (!activeProjectId) {
      setPhotoDiagnosticSnapshot(null);
      return;
    }
    const snapshot = await getProjectPhotoDiagnosticSnapshot(activeProjectId).catch(() => null);
    setPhotoDiagnosticSnapshot(snapshot);
  };

  useEffect(() => {
    if (!syncDiagnostics) return;
    void refreshPhotoDiagnosticSnapshot();
  }, [activeProjectId, syncDiagnostics?.photoPending, syncDiagnostics?.pendingDriveUploads]);

  const diagnosticPhotoIssues = useMemo(() => {
    const photos = Array.isArray(photoDiagnosticSnapshot?.photos) ? photoDiagnosticSnapshot.photos : [];
    return photos.filter((photo: any) => !photo?.deleted && (
      photo?.binaryUploadState !== 'ready' ||
      photo?.cloudReady !== true ||
      photo?.staleLocalCache === true ||
      (photo?.storageProvider === 'firestore-fallback' && !photo?.localBinary)
    )).slice(0, 20);
  }, [photoDiagnosticSnapshot]);

  const photoSnapshotClean = Boolean(
    photoDiagnosticSnapshot &&
    Number(photoDiagnosticSnapshot?.pending || 0) === 0 &&
    Number(photoDiagnosticSnapshot?.active || 0) === Number(photoDiagnosticSnapshot?.ready || 0) &&
    diagnosticPhotoIssues.length === 0
  );
  const displayedPhotoPending = photoSnapshotClean ? 0 : Math.max(Number(syncDiagnostics?.photoPending || 0), Number(photoDiagnosticSnapshot?.pending || 0));
  const displayedPendingDriveUploads = photoSnapshotClean ? 0 : Math.max(Number(syncDiagnostics?.pendingDriveUploads || 0), Number(photoDiagnosticSnapshot?.pending || 0));
  const displayedPhotoPhase = photoSnapshotClean ? 'idle' : (syncDiagnostics?.photoPhase || 'idle');
  const displayedLastSyncError = photoSnapshotClean && /ảnh|photo|cloud\/r2/i.test(syncDiagnostics?.lastSyncError || '')
    ? ''
    : (syncDiagnostics?.lastSyncError || '');


  const syncCenterStatus = useMemo(() => {
    const offline = syncDiagnostics?.online === false;
    const syncing = Boolean(
      isSyncing ||
      syncDiagnostics?.dataCloudPhase === 'syncing' ||
      displayedPhotoPhase === 'syncing' ||
      driveSyncStatus === 'syncing' ||
      Boolean(warehouseOrderSync?.pendingCount && warehouseOrderSync.cloudState === 'ready' && warehouseOrderSync.conflicts.length === 0)
    );
    const needsSync = Boolean(
      !syncDiagnostics?.cloudInitialReady ||
      !syncDiagnostics?.roleResolved ||
      syncDiagnostics?.dataCloudPhase === 'error' ||
      syncDiagnostics?.dataCloudPhase === 'conflict' ||
      Number(syncDiagnostics?.pendingData || 0) > 0 ||
      Number(displayedPhotoPending || 0) > 0 ||
      Number(displayedPendingDriveUploads || 0) > 0 ||
      Number(warehouseOrderSync?.pendingCount || 0) > 0 ||
      Boolean(warehouseOrderSync && warehouseOrderSync.cloudState !== 'ready') ||
      Number(warehouseOrderSync?.conflicts.length || 0) > 0 ||
      Boolean(warehouseOrderSync?.cloudError || warehouseOrderSync?.saveError)
    );

    if (offline) return { label: 'Ngoại tuyến', className: 'border-slate-200 bg-slate-100 text-slate-600' };
    if (warehouseOrderSync?.conflicts.length) return { label: 'Có xung đột', className: 'border-amber-200 bg-amber-50 text-amber-700' };
    if (warehouseOrderSync?.cloudState === 'error' || warehouseOrderSync?.cloudError || warehouseOrderSync?.saveError) return { label: 'Lỗi đồng bộ', className: 'border-rose-200 bg-rose-50 text-rose-700' };
    if (syncing) return { label: 'Đang đồng bộ', className: 'border-sky-200 bg-sky-50 text-sky-700' };
    if (needsSync) return { label: 'Cần đồng bộ', className: 'border-amber-200 bg-amber-50 text-amber-700' };
    if (syncDiagnostics?.dataCloudPhase === 'synced' || Number(syncDiagnostics?.lastSyncAt || 0) > 0) {
      return { label: 'Đã đồng bộ', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    }
    return { label: 'Cloud sẵn sàng', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
  }, [
    driveSyncStatus,
    displayedPendingDriveUploads,
    displayedPhotoPending,
    displayedPhotoPhase,
    isSyncing,
    syncDiagnostics?.cloudInitialReady,
    syncDiagnostics?.dataCloudPhase,
    syncDiagnostics?.lastSyncAt,
    syncDiagnostics?.online,
    syncDiagnostics?.pendingData,
    syncDiagnostics?.roleResolved,
    warehouseOrderSync?.pendingCount,
    warehouseOrderSync?.cloudState,
    warehouseOrderSync?.conflicts.length,
    warehouseOrderSync?.cloudError,
    warehouseOrderSync?.saveError,
  ]);

  const handleGoToDiagnosticEntity = (photo: any) => {
    const entityType = String(photo?.entityType || '');
    const entityId = String(photo?.entityId || '');
    if (!entityType || !entityId || !activeProjectId) {
      setSyncMsg('Không xác định được bản ghi liên quan đến ảnh này.');
      return;
    }
    try {
      sessionStorage.setItem('qlct_diagnostic_navigation_request', JSON.stringify({
        projectId: activeProjectId,
        entityType,
        entityId,
        photoId: String(photo?.id || ''),
        createdAt: Date.now(),
      }));
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('qlct-diagnostic-open-entity', { detail: { entityType, entityId } }));
    if (entityType !== 'crewRecord') {
      setSyncMsg(entityType === 'defect'
        ? 'Đã mở phân hệ Defect. Điều hướng chính xác tới Defect sẽ được bổ sung ở lượt kế tiếp.'
        : entityType === 'chat'
          ? 'Đã mở Trò chuyện. Điều hướng chính xác tới tin nhắn sẽ được bổ sung ở lượt kế tiếp.'
          : 'Đã mở phân hệ liên quan.');
    }
  };


  const handleImageQualityChange = (kind: ImageQualityKind, preset: ImageQualityPreset) => {
    const next = { ...imageQualitySettings, [kind]: preset };
    setImageQualitySettingsState(next);
    setImageQualitySettings(next);
  };

  const handleNumberFormatChange = (newPreset: NumberFormatPreset) => {
    setNumberFormatPresetState(newPreset);
    setNumberFormatPreset(newPreset);
  };

  const handleDateFormatChange = (newPreset: DateFormatPreset) => {
    setDateFormatPresetState(newPreset);
    setDateFormatPreset(newPreset);
  };

  // Fallbacks for APK/WebView where files cannot download
  const [copiedBackup, setCopiedBackup] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const [showPasteArea, setShowPasteArea] = useState(false);

  // Drive Backup Comparison State
  const [checkingCloud, setCheckingCloud] = useState(false);
  const [comparisonResult, setComparisonResult] = useState<{
    status: 'newer' | 'older' | 'equal' | 'no_cloud' | null;
    localTimeStr: string;
    cloudTimeStr: string;
    cloudProjectName: string;
    localUpdatedAt: number;
    cloudUpdatedAt: number;
  } | null>(null);

  useEffect(() => {
    setLocalProjectName(projectName);
  }, [projectName]);

  useEffect(() => {
    setLocalContractorName(contractorName);
  }, [contractorName]);

  useEffect(() => {
    setLocalInspectorName(inspectorName);
  }, [inspectorName]);

  useEffect(() => {
    setLocalProjectLocation(projectLocation);
  }, [projectLocation]);

  useEffect(() => {
    setLocalStructureConfig(normalizeStructureGroupConfig(structureConfig));
  }, [structureConfig]);

  // Handle data comparison between device and cloud
  const handleCompareData = async () => {
    if (!hasApiBackend()) {
      alert('Đối chiếu Google Drive cần máy chủ backend. Bản Firebase Hosting hiện chạy tĩnh nên chức năng này đang tắt.');
      return;
    }
    setCheckingCloud(true);
    try {
      const res = await apiFetch('/api/drive/sync-down', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId: '1se6PAsmGQ2hwPqUCiQoueksEFPP_YMO6',
          projectId: activeProjectId
        }),
      });
      if (!res.ok) {
        throw new Error('Không thể tải dữ liệu từ Google Drive. Vui lòng kiểm tra quyền kết nối.');
      }
      const result = await res.json();
      const scopedKey = activeProjectId && activeProjectId !== 'default' ? `construction_updated_at_${activeProjectId}` : 'construction_updated_at';
      const localUpdatedAt = parseInt(localStorage.getItem(scopedKey) || localStorage.getItem('construction_updated_at') || '0', 10);
      const localTimeStr = localUpdatedAt ? formatDateTime(localUpdatedAt) : 'Chưa lưu lần nào';

      if (result.success && result.found && result.data) {
        const remoteData = result.data;
        const remoteUpdatedAt = remoteData.updatedAt || 0;
        const cloudTimeStr = remoteUpdatedAt ? formatDateTime(remoteUpdatedAt) : 'Chưa rõ';
        const cloudProj = remoteData.projectName || 'Công Trình Mẫu';

        let status: 'newer' | 'older' | 'equal' = 'equal';
        if (localUpdatedAt > remoteUpdatedAt) {
          status = 'newer';
        } else if (remoteUpdatedAt > localUpdatedAt) {
          status = 'older';
        }

        setComparisonResult({
          status,
          localTimeStr,
          cloudTimeStr,
          cloudProjectName: cloudProj,
          localUpdatedAt,
          cloudUpdatedAt: remoteUpdatedAt
        });
      } else {
        setComparisonResult({
          status: 'no_cloud',
          localTimeStr,
          cloudTimeStr: 'Không tìm thấy file trên Drive',
          cloudProjectName: '-',
          localUpdatedAt,
          cloudUpdatedAt: 0
        });
      }
    } catch (err: any) {
      alert('Lỗi khi so sánh dữ liệu: ' + err.message);
    } finally {
      setCheckingCloud(false);
    }
  };

  const checkAuth = async () => {
    try {
      if (!hasApiBackend()) {
        setAuthStatus({ authenticated: false });
        return;
      }
      const res = await apiFetch('/api/auth/status');
      if (!res.ok) {
        setAuthStatus({ authenticated: false });
        return;
      }
      const text = await res.text();
      let data: GoogleAuthStatus = { authenticated: false };
      try {
        data = JSON.parse(text);
      } catch {
        data = { authenticated: false };
      }
      setAuthStatus(data);
    } catch (e) {
      console.warn('GoogleConfigTab checkAuth error:', e);
      setAuthStatus({ authenticated: false });
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  // Super Admin cards can request a specific Config subsection before this tab mounts.
  // Open the owning <details> first, then focus/highlight the requested destination.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    const focusRequestedSection = () => {
      if (cancelled) return;
      let targetId = '';
      try { targetId = sessionStorage.getItem('qlct_config_focus_target') || ''; } catch (_) {}
      if (!targetId) return;
      const target = document.getElementById(targetId);
      if (!target) {
        attempts += 1;
        if (attempts < 30) timer = window.setTimeout(focusRequestedSection, 50);
        return;
      }
      const ownerDetails = target instanceof HTMLDetailsElement ? target : target.closest('details');
      if (ownerDetails instanceof HTMLDetailsElement) ownerDetails.open = true;
      try { sessionStorage.removeItem('qlct_config_focus_target'); } catch (_) {}
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.add('ring-2', 'ring-indigo-300');
        window.setTimeout(() => target.classList.remove('ring-2', 'ring-indigo-300'), 1800);
      });
    };
    timer = window.setTimeout(focusRequestedSection, 0);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  const handleConnect = async () => {
    try {
      if (!hasApiBackend()) {
        alert('Google Drive/Sheets OAuth cần máy chủ backend. Bản web hiện dùng Firebase Auth/Firestore.');
        return;
      }
      const res = await apiFetch('/api/auth/url');
      const text = await res.text();
      let data: any = {};
      try { data = JSON.parse(text); } catch {}
      if (data.url) {
        window.open(data.url, 'GoogleAuth', 'width=550,height=650');
      } else {
        alert(data.message || 'Không nhận được liên kết đăng nhập Google Drive. Hãy kiểm tra kết nối và cấu hình dịch vụ rồi thử lại.');
      }
    } catch (e) {
      alert('Không thể kết nối dịch vụ xác thực Google. Vui lòng thử lại.');
    }
  };

  const handleLogout = async () => {
    if (!hasApiBackend()) {
      setAuthStatus({ authenticated: false });
      return;
    }
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setAuthStatus({ authenticated: false });
  };

  const handleSync = async () => {
    const res = await onSyncAll();
    if (res.url) {
      setSheetUrl(res.url);
      setSyncMsg(res.message || 'Đã đồng bộ thành công!');
    }
  };

  // Save Settings Handler
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (userRole !== 'ADMIN') {
      setSaveSuccessMsg('Chỉ ADMIN được thay đổi thông tin dự án dùng chung.');
      setTimeout(() => setSaveSuccessMsg(null), 3500);
      return;
    }
    const cleanName = localProjectName.trim() || 'Công Trình Mẫu';
    setProjectName(cleanName);
    setContractorName(localContractorName.trim());
    setInspectorName(localInspectorName.trim());
    setProjectLocation(localProjectLocation.trim());
    onStructureConfigChange?.(normalizeStructureGroupConfig(localStructureConfig));

    setSaveSuccessMsg('🎉 Đã lưu cài đặt dự án thành công!');
    setTimeout(() => setSaveSuccessMsg(null), 4000);
  };

  return (
    <div data-hnl-settings-surface data-hnl-pc-module="settings-center" className="p-4 space-y-4 pb-24 w-full max-w-6xl mx-auto text-xs">
      
      {/* Title */}
      <div>
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <Settings className="w-5 h-5 text-blue-600" />
          {t('config_title')}
        </h2>
        <p className="text-xs text-slate-500 mb-2">{t('config_subtitle')}</p>
        
        <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-2.5 text-[11px] text-indigo-800 space-y-1.5 shadow-sm">
          <div className="flex items-center gap-1.5 font-medium">
            <Info className="w-3.5 h-3.5 text-indigo-500" />
            <span>{t('version')}: {APP_VERSION_LABEL} (Cập nhật: {__BUILD_TIME__})</span>
          </div>
        </div>
      </div>

      {/* PROJECT SETTINGS FORM CARD */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="01" aria-label="Thông tin dự án">
        <span className="hnl-pc-v3-section-index">01</span>
        <div className="hnl-pc-v3-section-copy"><strong>Thông tin dự án</strong><small>Cấu hình hiển thị của dự án và tên đơn vị, không thay quyền cloud.</small></div>
      </div>

      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
        <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2 flex items-center gap-1.5 text-xs">
          <Save className="w-4 h-4 text-blue-600" /> Thông tin dự án
        </h3>

        <form onSubmit={handleSaveSettings} className="space-y-3">
          <div>
            <label className="block text-slate-700 font-bold mb-1">{t('project_name')}</label>
            <input
              type="text"
              value={localProjectName}
              onChange={(e) => setLocalProjectName(e.target.value)}
              disabled={userRole !== 'ADMIN'}
              className="w-full border border-slate-200 rounded-xl p-2.5 font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
              placeholder="Ví dụ: LTIA Sân bay Long Thành"
              required
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 font-bold text-slate-700"><MapPin className="h-3.5 w-3.5 text-indigo-500" /> Địa điểm</label>
            <input
              type="text"
              value={localProjectLocation}
              onChange={(e) => setLocalProjectLocation(e.target.value)}
              disabled={userRole !== 'ADMIN'}
              className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
              placeholder="Ví dụ: Long Thành, Đồng Nai"
            />
            <p className="mt-1 text-[9.5px] text-slate-400">Tự chèn vào báo cáo/ảnh liên quan; để trống thì không hiển thị dòng địa điểm.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-700 font-bold mb-1">{t('contractor')}</label>
              <input
                type="text"
                value={localContractorName}
                onChange={(e) => setLocalContractorName(e.target.value)}
                disabled={userRole !== 'ADMIN'}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                placeholder="Tên công ty / đội thợ"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">{t('inspector')}</label>
              <input
                type="text"
                value={localInspectorName}
                onChange={(e) => setLocalInspectorName(e.target.value)}
                disabled={userRole !== 'ADMIN'}
                className="w-full border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                placeholder="Họ tên người duyệt"
              />
            </div>
          </div>



          <button
            type="submit"
            data-hnl-project-settings-save="true"
            disabled={userRole !== 'ADMIN'}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md active:scale-98 transition-all flex items-center justify-center gap-2 text-xs cursor-pointer disabled:bg-slate-300 disabled:shadow-none disabled:cursor-not-allowed"
          >
            <Save className="w-4 h-4" />
            Lưu cài đặt dự án
          </button>
        </form>

        {userRole !== 'ADMIN' && (
          <p className="text-[10px] text-slate-500">Thông tin dự án là dữ liệu dùng chung. EDITOR/VIEWER chỉ xem; ADMIN mới được sửa để tránh lệch tên giữa các thiết bị.</p>
        )}

        {saveSuccessMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveSuccessMsg}</span>
          </div>
        )}
      </div>


      {onOpenTeamRateSheet && (
        <button type="button" data-hnl-open-project-team-rates="settings" onClick={onOpenTeamRateSheet}
          className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-indigo-300 focus-visible:ring-2 focus-visible:ring-indigo-500">
          <Banknote className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden="true" />
          <span className="min-w-0"><span className="block text-[13px] font-bold text-slate-900">Đơn giá thi công</span>
            <span className="mt-0.5 block text-[12px] text-slate-600">Giá hạng mục con dùng chung cho các đội của dự án.</span>
          </span>
        </button>
      )}

      {/* SYNC / BACKUP CENTER — shared inline Settings accordion */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="02" aria-label="Dữ liệu & đồng bộ">
        <span className="hnl-pc-v3-section-index">02</span>
        <div className="hnl-pc-v3-section-copy"><strong>Dữ liệu & đồng bộ</strong><small>Theo dõi kết nối, sao lưu, đối chiếu và phục hồi an toàn.</small></div>
      </div>

      {syncCenterContent && (
        <SettingsAccordionCard
          id="sync-backup-card"
          icon={RefreshCw}
          iconClassName="text-indigo-600"
          title="Trung tâm đồng bộ & sao lưu"
          description="Đồng bộ dữ liệu · R2/ảnh · sao lưu · khôi phục và đối chiếu dữ liệu."
          badge={syncCenterStatus.label}
          badgeClassName={syncCenterStatus.className}
          lazy
        >
          <div className="space-y-3">
            <ProjectOfflineMirrorCard activeProjectId={activeProjectId} floorPlans={floorPlans} />
            <WindowsDesktopSyncBridgeCard activeProjectId={activeProjectId} userRole={userRole} />
            {syncCenterContent}
          </div>
        </SettingsAccordionCard>
      )}

      {photoLibraryAccessUid && activeProjectId && (
        <SettingsAccordionCard key={activeProjectId + ':' + photoLibraryAccessUid} id="project-photo-library" icon={Layers3} title="Thư viện ảnh dự án" description="Xem, tìm và tải ảnh Mặt bằng, Quân số, Defect, phiếu kho đã đồng bộ." lazy unmountOnClose>
          <React.Suspense fallback={<div>Đang mở thư viện ảnh...</div>}>
            <LazyProjectPhotoLibrary projectId={activeProjectId} accessUid={photoLibraryAccessUid} userRole={roleResolved ? userRole : 'VIEWER'} projectName={projectName} floorPlans={floorPlans} crewRecords={fullAppData?.crewRecords || []} defects={fullAppData?.defects || []} inventory={fullAppData?.inventory || []} />
          </React.Suspense>
        </SettingsAccordionCard>
      )}

      {syncDiagnostics && (
        <SettingsAccordionCard
          id="system-sync-card"
          lazy
          unmountOnClose
          icon={ShieldCheck}
          iconClassName="text-indigo-600"
          title="Trung tâm kiểm tra dữ liệu (Health Center)"
          description="Chẩn đoán hệ thống · cảnh báo đồng bộ/ảnh/quyền · kiểm tra dữ liệu & liên kết."
          badge={syncCenterStatus.label}
          badgeClassName={syncCenterStatus.className}
          bodyClassName="p-0"
        >
          <div className="space-y-3">
        <div id="system-diagnostics-card" className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3 scroll-mt-24 transition-shadow">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2">
            <div>
              <h3 className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                <ShieldCheck className="w-4 h-4 text-indigo-600" /> Trạng thái hệ thống & đồng bộ
              </h3>
              <p className="text-[10px] text-slate-500 mt-1">Dùng khi thiết bị/tài khoản nhìn dữ liệu hoặc ảnh khác nhau. Tệp chẩn đoán không chứa mật khẩu, token hay dữ liệu ảnh nhị phân thực tế.</p>
            </div>
            <span className={`text-[10px] font-bold rounded-lg px-2 py-1 border ${syncCenterStatus.className}`}>
              {syncCenterStatus.label}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1">
              <div><b>Ứng dụng:</b> {APP_VERSION_LABEL}</div>
              <div><b>ID dự án:</b> <span className="font-mono break-all">{activeProjectId || 'default'}</span></div>
              <div><b>Tài khoản:</b> {syncDiagnostics.firebaseUserEmail || 'Chưa xác thực Firebase'}</div>
              <div><b>Quyền:</b> {userRole} · {syncDiagnostics.roleResolved ? (syncDiagnostics.roleSource === 'offline-cache' ? 'dữ liệu ngoại tuyến đã xác minh trước đó' : 'đã xác minh Cloud') : 'chưa xác minh'}</div>
              <div><b>Phiên bản dữ liệu:</b> v{syncDiagnostics.dataSchemaVersion}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1">
              <div><b>Dữ liệu Firestore:</b> {formatSyncPhaseLabel(syncDiagnostics.dataCloudPhase)}</div>
              <div><b>Khởi tạo đồng bộ thời gian thực (realtime):</b> {syncDiagnostics.snapshotReadyCount}/9 {syncDiagnostics.cloudInitialReady ? '· sẵn sàng' : '· đang chờ'}</div>
              <div><b>Dữ liệu chờ:</b> {syncDiagnostics.pendingData}</div>
              {warehouseOrderSync && <div><b>Đặt hàng chờ:</b> {warehouseOrderSync.pendingCount} · <b>Xung đột:</b> {warehouseOrderSync.conflicts.length}</div>}
              <div><b>Ảnh chờ Cloud:</b> {displayedPhotoPending} · {formatSyncPhaseLabel(displayedPhotoPhase)}</div>
              <div><b>Drive:</b> {formatSyncPhaseLabel(driveSyncStatus)} · {displayedPendingDriveUploads} tệp chờ</div>
              <div><b>Đồng bộ gần nhất:</b> {syncDiagnostics.lastSyncAt > 0 ? formatDateTime(syncDiagnostics.lastSyncAt) : 'Chưa có'}</div>
              <div><b>Mạng:</b> {syncDiagnostics.online === false ? 'Ngoại tuyến' : 'Trực tuyến'}</div>
            </div>
          </div>
          {warehouseOrderSync && (
            <WarehouseOrderSyncPanel sync={warehouseOrderSync} canEdit={Boolean(warehouseOrderSync.canEdit && roleResolved && userRole !== 'VIEWER')} />
          )}
          {displayedLastSyncError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[10px] text-rose-800 break-words">
              <b>Lỗi đồng bộ gần nhất:</b> {displayedLastSyncError}
            </div>
          )}
          {syncDiagnostics.duplicateProjectIds.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[10px] text-amber-900">
              <b>Cảnh báo dự án trùng tên:</b> đang có {syncDiagnostics.duplicateProjectIds.length + 1} project cùng tên nhưng khác ID. Không tự gộp. ID khác: {syncDiagnostics.duplicateProjectIds.map((id) => id.slice(0, 8)).join(', ')}.
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(syncDiagnostics.recordCounts).map(([name, count]) => (
              <span key={name} className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[9px] font-bold text-slate-600">{name}: {count}</span>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-extrabold text-slate-800">Ảnh cần xử lý</div>
                <div className="text-[10px] text-slate-500">Chỉ hiện ảnh đang dùng chưa sẵn sàng trên Cloud hoặc ảnh cũ không còn dữ liệu ảnh trên máy.</div>
              </div>
              <button type="button" onClick={() => void refreshPhotoDiagnosticSnapshot()} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] font-bold text-slate-600 flex items-center gap-1">
                <RefreshCw className="w-3.5 h-3.5" /> Kiểm tra lại
              </button>
            </div>
            {diagnosticPhotoIssues.length === 0 ? (
              <div className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2">Không có ảnh active cần xử lý.</div>
            ) : (
              <div className="space-y-1.5">
                {diagnosticPhotoIssues.map((photo: any) => (
                  <div key={photo.id} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-extrabold text-amber-900 truncate">{photo.entityType}/{photo.entityId}</div>
                      <div className="text-[9px] text-amber-700 truncate font-mono">{photo.id} · {photo.storageProvider || 'dữ liệu cũ'} · {photo.binaryUploadState || 'không rõ'}{photo.staleLocalCache ? ' · bộ nhớ đệm cũ' : ''}</div>
                    </div>
                    <button type="button" onClick={() => handleGoToDiagnosticEntity(photo)} className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 text-[10px] font-extrabold flex items-center gap-1">
                      <ExternalLink className="w-3.5 h-3.5" /> {photo.entityType === 'crewRecord' ? 'Đi tới bản ghi' : 'Mở phân hệ'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

        <HealthCenterPanel
          projectId={activeProjectId || 'default'}
          projectName={projectName}
          userRole={userRole}
          accessVerified={Boolean(syncDiagnostics.roleResolved)}
          fullAppData={fullAppData}
          photoDiagnostics={photoDiagnosticSnapshot}
          structureConfig={localStructureConfig}
          onRefreshPhotoDiagnostics={refreshPhotoDiagnosticSnapshot}
          freshness={syncDiagnostics.cloudInitialReady ? 'live' : 'cache'}
          getSystemDiagnostics={() => buildFullDiagnosticBundle()}
          onClearSystemDiagnostics={() => { clearRuntimeDiagnostics(); setSyncMsg('Đã xóa nhật ký chẩn đoán cũ.'); }}
        />
      
          </div>
        </SettingsAccordionCard>
      )}

      <SettingsAccordionCard
        id="catalog-template-manager-card"
        lazy
        unmountOnClose
        beforeClose={confirmCatalogClose}
        icon={Layers3}
        iconClassName="text-indigo-600"
        title="Quản lý mẫu"
        description="Mẫu cá nhân: Đội thi công, Hạng mục thi công, Định mức vật tư, Vật tư và Thiết bị."
        badge="Theo tài khoản Google"
        badgeClassName="border-indigo-100 bg-indigo-50 text-indigo-700"
        bodyClassName="p-0"
      >
        <CatalogTemplateManager onDirtyChange={setCatalogDraftDirty} />
      </SettingsAccordionCard>

      {/* APP FORMATTING PREFERENCES CARD */}
      <div className="hnl-pc-v3-section-band" data-hnl-v3-section="03" aria-label="Tùy chọn ứng dụng">
        <span className="hnl-pc-v3-section-index">03</span>
        <div className="hnl-pc-v3-section-copy"><strong>Tùy chọn ứng dụng</strong><small>Chuẩn số, ngày, chất lượng ảnh và thời hạn thùng rác.</small></div>
      </div>

      <SettingsAccordionCard
        id="formatting-settings-card"
        icon={Sliders}
        iconClassName="text-indigo-600"
        title={t('formatting_settings')}
        description="Cài đặt định dạng hiển thị số và ngày tháng."
        badge={`${numberFormatPreset === 'dot_comma' ? '1.234,56' : '1,234.56'} · ${dateFormatPreset}`}
        badgeClassName="border-indigo-100 bg-indigo-50 text-indigo-700"
        bodyClassName="p-0"
      >
        <div className="space-y-3.5">

        {/* 1. Number Formatting Setting */}
        <div className="space-y-2">
          <label className="block text-slate-800 font-bold flex items-center gap-1.5 text-xs">
            <Hash className="w-3.5 h-3.5 text-indigo-500" /> {t('number_format')}
          </label>

          <div data-hnl-pc-v35-choice-grid="number-format" className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => handleNumberFormatChange('dot_comma')}
              data-hnl-pc-v35-choice-card="number-format"
              className={`p-3 rounded-xl border text-left flex items-start justify-between transition-all ${
                numberFormatPreset === 'dot_comma'
                  ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-bold ring-2 ring-indigo-500/20'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/60 text-slate-700'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <span>Hàng nghìn: Dấu chấm (.) — Thập phân: Dấu phẩy (,)</span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">
                  Ví dụ: <strong className="text-slate-900 font-extrabold">1.234.567,85</strong> (Chuẩn Việt Nam & Châu Âu)
                </p>
              </div>
              {numberFormatPreset === 'dot_comma' && (
                <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNumberFormatChange('comma_dot')}
              data-hnl-pc-v35-choice-card="number-format"
              className={`p-3 rounded-xl border text-left flex items-start justify-between transition-all ${
                numberFormatPreset === 'comma_dot'
                  ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-bold ring-2 ring-indigo-500/20'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/60 text-slate-700'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <span>Hàng nghìn: Dấu phẩy (,) — Thập phân: Dấu chấm (.)</span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">
                  Ví dụ: <strong className="text-slate-900 font-extrabold">1,234,567.85</strong> (Chuẩn Mỹ & Quốc tế)
                </p>
              </div>
              {numberFormatPreset === 'comma_dot' && (
                <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              )}
            </button>
          </div>
        </div>

        {/* 2. Date Formatting Setting */}
        <div className="space-y-2 pt-1 border-t border-slate-100">
          <label className="block text-slate-800 font-bold flex items-center gap-1.5 text-xs pt-1">
            <Calendar className="w-3.5 h-3.5 text-indigo-500" /> {t('date_format')}
          </label>

          <div data-hnl-pc-v35-choice-grid="date-format" className="grid grid-cols-2 gap-2">
            {[
              { id: 'DD/MM/YYYY', label: 'Ngày / Tháng / Năm', eg: '12/08/2026' },
              { id: 'MM/DD/YYYY', label: 'Tháng / Ngày / Năm', eg: '08/12/2026' },
              { id: 'YYYY-MM-DD', label: 'Năm - Tháng - Ngày', eg: '2026-08-12' },
              { id: 'DD-MM-YYYY', label: 'Ngày - Tháng - Năm', eg: '12-08-2026' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleDateFormatChange(opt.id as DateFormatPreset)}
                data-hnl-pc-v35-choice-card="date-format"
                className={`p-2.5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                  dateFormatPreset === opt.id
                    ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-bold ring-2 ring-indigo-500/20'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/60 text-slate-700'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] font-bold">{opt.id}</span>
                  {dateFormatPreset === opt.id && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                </div>
                <p className="text-[10px] text-slate-500 mt-1">Ví dụ: <strong className="text-slate-800">{opt.eg}</strong></p>
              </button>
            ))}
          </div>
        </div>
        </div>
      </SettingsAccordionCard>

      {/* IMAGE QUALITY & STORAGE CARD */}
      <SettingsAccordionCard
        id="image-quality-card"
        icon={Sliders}
        iconClassName="text-indigo-600"
        title="Chất lượng ảnh & dung lượng"
        description="Chất lượng Mặt bằng, Defect và Quân số."
        badge={getImageQualityProfile('floorPlan', imageQualitySettings.floorPlan).label}
        badgeClassName="border-indigo-100 bg-indigo-50 text-indigo-700"
        bodyClassName="p-0"
      >
        <div className="space-y-3.5">
          <p className="text-[10px] text-slate-500">Mặt bằng ưu tiên độ nét chữ; Defect ưu tiên chi tiết lỗi; Quân số ưu tiên cân bằng tốc độ đồng bộ. Thiết lập lưu trên thiết bị này.</p>
        {([
          { kind: 'floorPlan' as const, title: 'Mặt bằng', note: 'PDF/ảnh bản vẽ. Tự động: khoảng 3.200 px trên điện thoại, 4.800 px trên PC; mức Gần gốc vẫn có giới hạn an toàn RAM.', options: ['auto','economy','standard','high','original'] as ImageQualityPreset[] },
          { kind: 'defect' as const, title: 'Ảnh Defect', note: 'Mặc định 1.600 px, ưu tiên nhìn rõ khe, vít, nứt và vị trí lỗi.', options: ['economy','standard','high','original'] as ImageQualityPreset[] },
          { kind: 'crew' as const, title: 'Ảnh báo quân số / thi công', note: 'Mặc định 1.440 px để xem rõ nhưng đồng bộ nhanh hơn.', options: ['economy','standard','high','original'] as ImageQualityPreset[] },
        ]).map((group) => (
          <div key={group.kind} data-hnl-pc-v35-quality-row={group.kind} className="space-y-1.5 border-b border-slate-100 last:border-b-0 pb-3 last:pb-0">
            <div className="flex items-center justify-between gap-2">
              <div><div className="font-extrabold text-slate-800 text-[11px]">{group.title}</div><div className="text-[10px] text-slate-500">{group.note}</div></div>
              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-2 py-1 shrink-0">{getImageQualityProfile(group.kind, imageQualitySettings[group.kind]).label}</span>
            </div>
            <div data-hnl-pc-v35-choice-grid="image-quality" className={`grid gap-1.5 ${group.options.length >= 5 ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'}`}>
              {group.options.map((preset) => {
                const labels: Record<ImageQualityPreset, string> = { auto: 'Tự động', economy: 'Tiết kiệm', standard: 'Tiêu chuẩn', high: 'Cao', original: group.kind === 'floorPlan' ? 'Gần gốc' : 'Rất cao' };
                const active = imageQualitySettings[group.kind] === preset;
                return <button key={preset} type="button" data-hnl-pc-v35-choice-card="image-quality" onClick={() => handleImageQualityChange(group.kind, preset)} className={`px-2 py-2 rounded-xl border text-[10px] font-bold transition-all ${active ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}>{labels[preset]}</button>;
              })}
            </div>
          </div>
        ))}
        <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2">Lưu ý: Chất lượng “Gốc” hoặc “Rất cao” làm tăng dung lượng ảnh và thời gian đồng bộ. Trên điện thoại, nên chọn Mặt bằng: Tự động; Defect: Tiêu chuẩn; Quân số: Tiêu chuẩn.</p>
        </div>
      </SettingsAccordionCard>

      {/* LIGHTWEIGHT TRASH / RECOVERY CARD */}
      <SettingsAccordionCard
        id="trash-recovery-card"
        unmountOnClose
        onOpenChange={resetTrashReads}
        beforeClose={() => !trashMutating}
        icon={Trash2}
        iconClassName="text-rose-600"
        title="Thùng rác"
        description="Khôi phục hoặc dọn mục đã xóa."
        badge={`${combinedTrashReady ? `${totalTrashCount} mục` : 'Thùng rác'} · ${trashSettings.enabled ? 'Đang bật' : 'Đang tắt'}`}
        badgeClassName={trashSettings.enabled ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-600'}
        bodyClassName="p-0"
      >
        <div className="space-y-3.5">
          <div className="space-y-1.5 text-[10px] leading-4">
            <p className="text-slate-600">Mục đã xóa được giữ để khôi phục theo thời hạn bạn chọn. Dự án có Thùng rác riêng. Dữ liệu dự án, phiếu kho và ảnh theo thời hạn lúc xóa; ảnh cũ và thiết bị theo thời hạn hiện tại. Dọn ảnh và thiết bị quá hạn cần xác nhận.</p>
            <p className="text-amber-800">Lưu ý: Bỏ phiếu kho khỏi Thùng rác hiện chưa xóa lịch sử và ảnh của phiếu. Xóa vĩnh viễn ảnh loại bỏ khả năng khôi phục trong ứng dụng; tệp Cloud chưa được dọn để bảo vệ ảnh dùng chung.</p>
          </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-slate-800">Bật Thùng rác</div>
              <div className="text-[10px] leading-4 text-slate-500">Tắt: dữ liệu dự án và phiếu kho xóa mới không được giữ để khôi phục. Ảnh xóa mới cũng không được đưa vào Thùng rác; thiết bị giữ mã gốc.</div>
            </div>
            <input
              type="checkbox"
              checked={trashSettings.enabled}
              disabled={userRole !== 'ADMIN'}
              onChange={(e) => onTrashSettingsChange?.({ ...trashSettings, enabled: e.target.checked })}
              className="w-4 h-4 accent-indigo-600 disabled:opacity-50"
            />
          </label>

          <label className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
            <div className="text-[11px] font-bold text-slate-800">Thời hạn lưu</div>
            <select
              value={trashSettings.retentionDays}
              disabled={userRole !== 'ADMIN' || !trashSettings.enabled}
              onChange={(e) => onTrashSettingsChange?.({ ...trashSettings, retentionDays: Number(e.target.value) as TrashRetentionDays })}
              className="w-full min-h-10 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] font-bold disabled:opacity-50"
            >
              {[3, 7, 15, 30, 60, 90].map((days) => <option key={days} value={days}>{days} ngày</option>)}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] leading-4">
          <div className="text-slate-600">
            {combinedTrashReady ? <><b className="text-slate-900">{totalTrashCount}</b> mục đã xóa</> : <span role="status">{syncDiagnostics?.online === false ? 'Ngoại tuyến – chưa xác minh tổng số mục' : 'Chưa xác minh đủ dữ liệu Thùng rác'}</span>}
          </div>
          {userRole === 'ADMIN' && combinedTrashReady && purgeableTrashCount > 0 && (
            <button
              type="button"
              disabled={trashMutating}
              onClick={async () => {
                if (trashBulkBusyRef.current || trashMutating || !combinedTrashReady || !activeProjectId) return;
                trashBulkBusyRef.current = true; setTrashBulkBusy(true);
                const confirmedProject = activeProjectId;
                const sheetEpoch = trashSheetEpochRef.current;
                const confirmedOperations = trashOperations.filter(item => item.projectId === confirmedProject).map(({id, deletedAt}) => ({id, deletedAt}));
                const confirmedWarehouse = warehouseReady ? snapshotWarehouseTrashTargets(warehouseTrash.targets) : [];
                const confirmedEquipment = equipmentReady ? snapshotEquipmentTrashTargets(equipmentTrash.targets) : [];
                const confirmedPhoto = photoReady ? photoTrash.targets.map(r=>({...r,photo:{...r.photo}})) : [];
                const confirmedPhotoUid=photoLibraryAccessUid||'';
                try {
                  if (!(await confirmAsync('Dọn các mục trong Thùng rác? Chỉ dọn ' + (confirmedOperations.length + confirmedWarehouse.length + confirmedEquipment.length + confirmedPhoto.length) + ' mục đã xác nhận. Mục đã dọn sẽ không thể khôi phục. Riêng phiếu kho hiện vẫn giữ lịch sử và ảnh. Thiết bị giữ mã gốc và dữ liệu đặt hàng. Ảnh sẽ bị bỏ khỏi Thùng rác, không thể khôi phục; tệp Cloud được giữ để tránh mất ảnh dùng chung.', { confirmLabel: 'Dọn sạch' }))) return;
                  if (trashProjectRef.current !== confirmedProject || trashSheetEpochRef.current !== sheetEpoch) return;
                  if (confirmedOperations.length > 0) await onEmptyTrash?.(confirmedProject, confirmedOperations);
                  if (trashProjectRef.current !== confirmedProject || trashSheetEpochRef.current !== sheetEpoch) return;
                  if (confirmedWarehouse.length > 0) setWarehousePurgeRequest(previous => ({projectId: confirmedProject, token: (previous?.token || 0) + 1, targets: confirmedWarehouse}));
                  if (confirmedEquipment.length > 0) setEquipmentPurgeRequest(previous => ({projectId: confirmedProject, token: (previous?.token || 0) + 1, targets: confirmedEquipment}));
                  if(confirmedPhoto.length>0 && confirmedPhotoUid===photoAccessRef.current)setPhotoPurgeRequest({projectId:confirmedProject,accessUid:confirmedPhotoUid,token:++photoPurgeSequenceRef.current,targets:confirmedPhoto});
                } catch (err) { alert('Chưa dọn xong: ' + (err instanceof Error ? err.message : String(err))); }
                finally { trashBulkBusyRef.current = false; setTrashBulkBusy(false); }
              }}
              className="min-h-10 px-3 py-2 text-[10px] rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-bold flex items-center gap-1 hover:bg-rose-100"
            >
              <Eraser className="w-3.5 h-3.5" /> Dọn sạch
            </button>
          )}
        </div>

        {canSeeEquipmentTrash && <button type="button" data-hnl-trash-refresh="true" disabled={trashMutating || syncDiagnostics?.online === false} onClick={() => { if (trashMutating) return; resetTrashReads(); onRefreshTrash?.(); setTrashRefreshToken(value => value + 1); }} className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold text-indigo-700 disabled:opacity-50">Kiểm tra lại toàn bộ</button>}
        {!trashSettings.enabled && (
          <div className="text-[10px] leading-4 text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            Thùng rác dữ liệu dự án và phiếu kho đang tắt. Thiết bị vẫn giữ mã gốc và cần xác nhận dọn. Ảnh xóa mới không được đưa vào Thùng rác.
          </div>
        )}

        <section className="space-y-2 rounded-xl border border-slate-200 p-3">
        <h3 className="text-xs font-bold text-slate-800">Dữ liệu dự án ({trashReadReady ? trashOperations.length : '…'})</h3>
        {!trashReadReady && <p className="text-[10px] text-slate-500">Chưa xác minh dữ liệu dự án từ máy chủ. Dữ liệu tạm chỉ xem.</p>}
        {trashOperations.length === 0 ? (
          trashReadReady ? <p className="text-[10px] text-slate-500">Không có dữ liệu dự án đã xóa.</p> : null
        ) : (
          <div className="space-y-2">
            {trashOperations.map((operation) => {
              const remainingMs = Math.max(0, Number(operation.expiresAt || 0) - Date.now());
              const remainingDays = Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
              const names = (operation.deletedItems || []).slice(0, 3).map((item) => item.label);
              return (
                <div key={operation.id} data-hnl-trash-row="project" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div data-hnl-trash-info="true" className="min-w-0 flex-1 break-words">
                      <div className="text-[11px] font-bold leading-4 text-slate-800 break-words">{names.join(' · ') || 'Dữ liệu đã xóa'}</div>
                      <div className="text-[10px] leading-4 text-slate-500 mt-0.5">
                        {formatDateTime(operation.deletedAt)} · {operation.deletedItems?.length || 0} mục · còn {remainingDays} ngày · Hết hạn {formatDateTime(operation.expiresAt)}
                      </div>
                      {operation.deletedByEmail && <div className="text-[10px] leading-4 text-slate-500 break-all">Xóa bởi: {operation.deletedByEmail}</div>}
                    </div>
                    <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-2 py-1 rounded-md shrink-0">{formatTrashBytes(Number(operation.approxBytes || 0))}</span>
                  </div>
                  {userRole === 'ADMIN' && trashReadReady && (
                    <div data-hnl-pc-v35-actions="trash-record" data-hnl-trash-actions="true" className="grid min-w-0 grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={trashMutating}
                        onClick={() => void onRestoreTrashOperation?.(operation.id)}
                        className="min-w-0 min-h-10 px-2 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1 text-center leading-4 hover:bg-emerald-700"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" /> <span className="min-w-0 break-words">Khôi phục</span>
                      </button>
                      <button
                        type="button"
                        disabled={trashMutating}
                        onClick={async () => {
                          if (await confirmAsync('Xóa mục này khỏi Thùng rác? Sẽ không thể khôi phục. Ảnh không còn sử dụng được dọn khi an toàn.', { confirmLabel: 'Xóa' })) {
                            if (trashProjectRef.current === operation.projectId) void onPurgeTrashOperation?.(operation.id);
                          }
                        }}
                        className="min-w-0 min-h-10 px-2 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold flex items-center justify-center gap-1 text-center leading-4 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" /> <span className="min-w-0 break-words">Xóa vĩnh viễn</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        </section>
        {userRole === 'ADMIN' && roleResolved && FIREBASE_ONLY_RUNTIME && activeProjectId && (
          <WarehouseDeletedVoucherRecovery key={`warehouse-trash:${activeProjectId}`} projectId={activeProjectId} materialNorms={Array.isArray(fullAppData?.materialNorms) ? fullAppData.materialNorms : []} onCountChange={onWarehouseTrashCount} purgeRequest={warehousePurgeRequest} refreshToken={trashRefreshToken} online={syncDiagnostics?.online !== false} />
        )}

        {canSeeEquipmentTrash && activeProjectId && (
          <EquipmentDeletedCatalogRecovery key={`equipment-trash:${activeProjectId}`} projectId={activeProjectId} onCountChange={onEquipmentTrashCount} purgeRequest={equipmentPurgeRequest} retentionDays={trashSettings.retentionDays} refreshToken={trashRefreshToken} online={syncDiagnostics?.online !== false} />
        )}

        {canSeeEquipmentTrash && activeProjectId && (
          <section data-hnl-trash-photo-section="true" className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3">
            <h3 className="text-xs font-bold text-slate-800">Ảnh đã xóa ({photoReady ? photoTrashCount : '…'})</h3>
            {photoLibraryAccessUid ? (
              <React.Suspense fallback={<p className="text-[11px] text-slate-500">Đang mở danh sách ảnh...</p>}>
                <LazyProjectPhotoLibrary key={`photo-trash:${activeProjectId}:${photoLibraryAccessUid}`} scope="trash" projectId={activeProjectId} accessUid={photoLibraryAccessUid} userRole={userRole} projectName={projectName} floorPlans={floorPlans} crewRecords={fullAppData?.crewRecords || []} defects={fullAppData?.defects || []} inventory={fullAppData?.inventory || []} refreshToken={trashRefreshToken} externalBusy={otherTrashMutating} retentionDays={trashSettings.retentionDays} purgeRequest={photoPurgeRequest} onTrashState={onPhotoTrashState} />
              </React.Suspense>
            ) : <p className="text-[10px] text-slate-500">Cần kết nối và xác minh quyền ADMIN để xem ảnh đã xóa.</p>}
          </section>
        )}

        {userRole !== 'ADMIN' && (
          <p className="text-[10px] text-slate-500">Chỉ quản trị viên được thay đổi và dọn Thùng rác.</p>
        )}
        </div>
      </SettingsAccordionCard>

      {/* Read-only, offline-capable manual: shared Settings feature-sheet navigation. */}
      <SettingsAccordionCard
        id="user-guide-center-card"
        icon={BookOpen}
        iconClassName="text-indigo-600"
        title="Hướng dẫn sử dụng & Trợ giúp"
        description="Sổ tay chi tiết theo từng chức năng, có ảnh minh họa riêng cho PC và điện thoại."
        badge="PC · Điện thoại"
        badgeClassName="border-indigo-100 bg-indigo-50 text-indigo-700"
        lazy
        unmountOnClose
      >
        <UserGuideCenter />
      </SettingsAccordionCard>

    </div>
  );
};
