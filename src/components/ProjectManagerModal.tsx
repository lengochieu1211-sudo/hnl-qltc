import { appendProjectBackupDump, assertUniqueBackupIds } from '../utils/projectBackupSerialization';
import { collectProjectBackupSections, assertBackupAdmin } from '../lib/projectBackupSections';
import {AUX_BACKUP_KEY,readAuxiliaryBackup,restoreAuxiliaryBackup,readAuxiliaryPresence} from '../lib/projectAuxiliaryBackup';
import { prepareJsonRestoreProject, linkedChildCatalogRefs, type JsonRestoreReview, type JsonRestoreJournalEntry } from '../lib/projectJsonRestorePlan';
import { ChildRateRestoreReview } from './ChildRateRestoreReview';
import { readChildCatalogBackup, restoreMissingChildCatalog } from '../lib/projectChildCatalogStore';
import { CHILD_CATALOG_BACKUP_KEY, readChildCatalogBackupProject } from '../utils/projectChildCatalog';
import { TEAM_RATE_BACKUP_KEY } from '../utils/projectTeamRateBackup';
import { readProjectTeamRates } from '../lib/projectTeamRateStore';
import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import type {WarehouseOrderSync} from '../hooks/useWarehouseOrderSync';
import { downloadOrShareFile } from '../utils/downloadUtils';
import React, { useState, useEffect, useMemo } from 'react';
import { ViewportModalPortal } from './ViewportModalPortal';
import { 
  X, Plus, Folder, Trash2, HardDrive, Download, Upload, RefreshCw, 
  CheckCircle2, AlertTriangle, ShieldCheck, ArrowLeftRight, Search, Edit3, Check, Building2, Copy, Sparkles, FolderPlus,
  Cloud, CloudUpload, CloudDownload, Smartphone, Monitor, Share2, Layers,
  CheckSquare, Square, FileSpreadsheet, Layers3, CheckCircle, Database, History, Eye,
  Lock, Key, ShieldAlert, Archive
} from 'lucide-react';
import { ProjectInfo, getProjectsList, getActiveProjectId, setActiveProject, saveProjectsList, getKey } from '../App';
import { safeSetLocalStorageItem } from '../utils/storage';
import { getAllStorageData, getStorageKeys, getStorageItem, getAsyncItem, removeAsyncItem, setAsyncItem } from '../utils/asyncStorage';
import { 
  saveCloudBackup, 
  listCloudBackups, 
  deleteCloudBackup, 
  saveProjectToCloud, 
  fetchProjectFromCloud,
  getCloudPayload,
  CloudBackupRecord,
  onAuthUserChanged,
  subscribeProjectSharedSettings,
  saveProjectSharedSettings,
  fetchProjectSharedSettingsSnapshot,
  subscribeCurrentUserProjectsRealtime,
  refreshCurrentUserProjectDiscovery,
  saveProjectMetadataToCloud,
  setProjectArchivedState,
  deleteCloudProject,
  restoreCloudProject,
  fetchProjectDeletionStateFromServer,
  fetchProjectUserRoleFromCloud,
  getCurrentRealFirebaseUser,
  transferProjectMembersToCanonical,
  markProjectMergedIntoCloud
} from '../lib/firebase';
import type { User as FirebaseUser } from 'firebase/auth';
import { ConflictMergeModal } from './ConflictMergeModal';
import { PrimaryDriveStatusCard } from './PrimaryDriveStatusCard';
import { QuickSortBar } from './QuickSortBar';
import { confirmAsync } from '../utils/confirmAsync';
import { 
  normalizeImportedData, 
  isStorageDump, 
  getProjectsFromStorageDump, 
  createProjectId,
  extractProjectsFromImportData,
  smartMergeProjectData,
  ProjectImportCandidate
} from '../utils/dataNormalizer';
import { formatDateTime, parseLegacyTimestamp, toLocalDateInputValue } from '../utils/dateFormatter';
import { useFormatSettings } from '../utils/numberUtils';
import { detectOrphanProjectData, cleanupOrphanProjectData, OrphanScanResult, OrphanProjectInfo } from '../utils/projectReconciliation';
import { isStorageKeyOwnedByProject, getProjectStorageKeys } from '../utils/projectStorageUtils';
import { deleteProjectPhotos, getProjectPhotos, saveProjectPhotos, getProjectPhotosWithBinary, restorePhotosFromBackup, type PhotoAttachment } from '../utils/photoStorage';
import { logAuditAction, UserRole, getCurrentUserRole, canManageProjects, canEditProjectData, canManageBackups } from '../utils/securityUtils';
import { encryptBackupData, decryptBackupData, isEncryptedBackup, EncryptedBackupContainer } from '../utils/cryptoUtils';
import { FIREBASE_ONLY_RUNTIME } from '../config/runtimeArchitecture';
import { refreshProjectPhotoMetadataFromCloud, syncProjectPhotosToCloud } from '../lib/photoCloudSync';
import { floorPlanNeedsCloudUpload, isFloorPlanCloudBinaryReady, loadFloorPlanImageFromCloud, syncFloorPlanImageToCloud } from '../lib/floorPlanImageSync';
import { prepareFloorPlansForBackupRestore } from '../utils/floorPlanBackupRestore';
import { selectAuthoritativeRestorePhotos } from '../utils/backupRestoreMedia';

interface ProjectManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  inline?: boolean;
  activeProjectId?: string;
  initialTab?: 'sync' | 'projects';
  autoSyncEnabled?: boolean;
  setAutoSyncEnabled?: (enabled: boolean) => void;
  onDriveSyncUpAll?: (customFolderId?: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  onDriveSyncDownAll?: (customFolderId?: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  localAllSyncStatus?: 'synced' | 'saving' | 'error' | 'idle';
  localAllFileName?: string;
  localAllFileHandle?: any;
  localAllSyncPermissionNeeded?: boolean;
  onLinkLocalAllFile?: () => void;
  onUnlinkLocalAllFile?: () => void;
  onRequestLocalAllFilePermission?: () => void;
  handleExportAllJson?: () => void;
  handleImportAllJson?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  fullAppData?: any;
  renderTeamRateRestore?: () => React.ReactNode;
  buildCanonicalActiveBackupSnapshot?: (projectId: string) => Promise<Record<string, any>>;
  onRestoreData?: (
    data: any,
    targetProjectId?: string,
    options?: {
      authoritativeBackupRestore?: boolean;
      sharedSettingsRestoreMode?: 'create' | 'replace' | 'merge-newer';
    }
  ) => void | Promise<void>;
  autosaveVersions?: any[];
  onRestoreAutoSaveVersion?: (version: any) => void;
  onCreateManualBackup?: () => void | Promise<void>;
  onDeleteAutoSaveVersion?: (id: string) => void;
  onSwitchProject?: (id: string) => Promise<void>;
  onFlushCurrentProject?: () => Promise<void>;
  userRole?: UserRole;
  warehouseOrderSync?: WarehouseOrderSync;
  dataCloudStatus?: { phase: 'idle' | 'syncing' | 'synced' | 'error' | 'conflict'; lastSyncAt?: number; message?: string };
  photoCloudStatus?: { phase: 'idle' | 'syncing' | 'synced' | 'error'; pending?: number; message?: string; lastSyncAt?: number };
}

export type ScopeType = 'active' | 'selected' | 'all';

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({ 
  isOpen, 
  onClose,
  inline = false,
  activeProjectId,
  initialTab = 'projects',
  autoSyncEnabled = false,
  setAutoSyncEnabled,
  onDriveSyncUpAll,
  onDriveSyncDownAll,
  localAllSyncStatus,
  localAllFileName,
  localAllFileHandle,
  localAllSyncPermissionNeeded,
  onLinkLocalAllFile,
  onUnlinkLocalAllFile,
  onRequestLocalAllFilePermission,
  fullAppData,
  buildCanonicalActiveBackupSnapshot,
  renderTeamRateRestore,
  onRestoreData,
  autosaveVersions = [],
  onRestoreAutoSaveVersion,
  onCreateManualBackup,
  onDeleteAutoSaveVersion,
  onSwitchProject,
  onFlushCurrentProject,
  userRole,
  dataCloudStatus,
  photoCloudStatus,
  warehouseOrderSync,
}) => {
  useFormatSettings();
  const effectiveRole = userRole || getCurrentUserRole();
  const canManage = canManageProjects(effectiveRole);
  const canEdit = canEditProjectData(effectiveRole);
  const orderConflictCount=warehouseOrderSync?.conflicts.length||0;
  const orderSyncError=Boolean(warehouseOrderSync?.cloudError||warehouseOrderSync?.saveError);
  const orderWaiting=Boolean(warehouseOrderSync?.pendingCount);
  const canBackup = canManageBackups(effectiveRole);
  const [creatingVersion,setCreatingVersion]=useState(false);
  const [showRateRestore, setShowRateRestore] = useState(false);
  const hasDriveBackend = !FIREBASE_ONLY_RUNTIME && Boolean(onDriveSyncUpAll && onDriveSyncDownAll);

  const [projects, setProjects] = useState<ProjectInfo[]>(getProjectsList);
  const [activeId, setActiveId] = useState<string>(() => activeProjectId || getActiveProjectId());
  const [searchQuery, setSearchQuery] = useState('');
  const [projectSortBy, setProjectSortBy] = useState<'name' | 'createdAt' | 'updatedAt'>('name');
  const [projectSortOrder, setProjectSortOrder] = useState<'asc' | 'desc'>('asc');
  const [projectViewMode, setProjectViewMode] = useState<'active' | 'archived'>('active');
  const [archivingProjectId, setArchivingProjectId] = useState<string | null>(null);
  const [autosaveSortBy, setAutosaveSortBy] = useState<'date' | 'project' | 'type'>('date');
  const [autosaveSortOrder, setAutosaveSortOrder] = useState<'asc' | 'desc'>('desc');
  const [cloudBackupSortBy, setCloudBackupSortBy] = useState<'date' | 'name' | 'projects'>('date');
  const [cloudBackupSortOrder, setCloudBackupSortOrder] = useState<'asc' | 'desc'>('desc');

  // Google Auth state is declared before the Cloud project subscription so that
  // the subscription can restart whenever Firebase restores/switches accounts.
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);

  useEffect(() => {
    if (!isOpen || !googleUser?.uid || !googleUser?.email) return;
    let cancelled = false;
    let unsubscribe = () => {};

    const start = async () => {
      // Force a compatibility discovery pass every time this modal opens or the Google
      // account changes. This materializes pending invitations into users/{uid}.projects
      // before relying on realtime listeners, fixing "member has role but list = 0".
      await refreshCurrentUserProjectDiscovery().catch((err) =>
        console.warn('Project Manager discovery refresh warning:', err)
      );
      if (cancelled) return;

      unsubscribe = subscribeCurrentUserProjectsRealtime((cloudProjects) => {
        if (cancelled) return;
        const cached = new Map(getProjectsList().map((p) => [p.id, p]));
        const next = cloudProjects.map((p) => ({
          id: p.id,
          name: p.name || cached.get(p.id)?.name || p.id,
          // createdAt must come from projects/{projectId}.createdAt in Firestore.
          // Missing legacy values stay visibly "migrating"; never fake them with cache/updatedAt/Date.now().
          createdAt: Number(p.createdAt || 0),
          createdAtSource: p.createdAt ? 'cloud' as const : 'migrating' as const,
          updatedAt: Number(p.updatedAt || cached.get(p.id)?.updatedAt || 0),
          canonicalProjectId: p.canonicalProjectId,
          aliases: p.aliases,
          archivedAt: Number(p.archivedAt || 0) || undefined,
          archivedByUid: p.archivedByUid,
          archivedByEmail: p.archivedByEmail,
        }));
        saveProjectsList(next); // local cache only
        setProjects(next);
      });
    };

    start();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isOpen, googleUser?.uid, googleUser?.email]);
  
  // JSON export scope only. This is intentionally hidden from the main sync UI so
  // users do not confuse backup-file scope with Firebase realtime/Drive sync scope.
  const [saveScope, setSaveScope] = useState<ScopeType>('active');
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([getActiveProjectId()]);
  const [showJsonScopePicker, setShowJsonScopePicker] = useState(false);

  // Dedicated destination mode. Settings opens Sync/Backup only; the header
  // Project button opens Project List only. Do not cross-navigate inside this modal.
  const modalTab: 'sync' | 'projects' = initialTab === 'sync' ? 'sync' : 'projects';

  // Creation state
  const [isCreating, setIsCreating] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [duplicateFromCurrent, setDuplicateFromCurrent] = useState(false);
  const [templateSourceProjectId, setTemplateSourceProjectId] = useState<string>(() => activeProjectId || getActiveProjectId());
  const [templateCopyOptions, setTemplateCopyOptions] = useState({ structure: true, workVolumes: true, materialNorms: true, teams: true, checklist: true });

  useEffect(() => {
    if (!duplicateFromCurrent) return;
    if (!projects.some((project) => project.id === templateSourceProjectId)) {
      setTemplateSourceProjectId(activeId || getActiveProjectId());
    }
  }, [projects, activeId, duplicateFromCurrent, templateSourceProjectId]);

  // Rename state
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editingProjectName, setEditingProjectName] = useState('');

  // Delete confirm state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletedProjects, setDeletedProjects] = useState<Array<{ projectId: string; name?: string; deletedAt: number; expiresAt: number; retentionDays: number }>>([]);
  const [deletingCloudBackupTarget, setDeletingCloudBackupTarget] = useState<{ id: string; name: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [switchingProjectId, setSwitchingProjectId] = useState<string | null>(null);
  const [mergingDuplicateTargetId, setMergingDuplicateTargetId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const reconcileDeletedProjects = async () => {
      try {
        const raw = JSON.parse(localStorage.getItem('construction_deleted_projects') || '[]');
        const rows = (Array.isArray(raw) ? raw : []).filter((item: any) => item?.deleted && item?.projectId);
        if (cancelled) return;
        setDeletedProjects(rows);

        // Expiry in localStorage is only a hint. Another device may have restored the
        // project after this device went offline. Local data/photos are physically
        // cleaned only after a fresh server read confirms the root is STILL deleted
        // and its retention window is actually expired.
        if (!canManage || rows.length === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
        const now = Date.now();
        const nextRows: typeof rows = [];
        for (const entry of rows) {
          if (cancelled) return;
          if (Number(entry.expiresAt || 0) <= 0 || Number(entry.expiresAt || 0) > now) {
            nextRows.push(entry);
            continue;
          }
          try {
            const serverState = await fetchProjectDeletionStateFromServer(entry.projectId);
            if (!serverState.exists) {
              // Missing root is not proof that cleanup is safe. Retain the local copy.
              nextRows.push(entry);
              continue;
            }
            if (!serverState.deleted) {
              // Restored elsewhere: drop only the stale local trash marker. Never erase data.
              continue;
            }
            if (!serverState.expired) {
              nextRows.push({ ...entry, expiresAt: serverState.expiresAt, retentionDays: serverState.retentionDays });
              continue;
            }

            const keysToRemove = await getProjectStorageKeys(entry.projectId);
            for (const key of keysToRemove) {
              localStorage.removeItem(key);
              await removeAsyncItem(key);
            }
            await deleteProjectPhotos(entry.projectId);
          } catch (err) {
            // Network/RBAC/server verification failure => fail closed and keep local data.
            console.warn('[Project trash] expiry verification deferred:', entry.projectId, err);
            nextRows.push(entry);
          }
        }
        if (cancelled) return;
        setDeletedProjects(nextRows);
        localStorage.setItem('construction_deleted_projects', JSON.stringify(nextRows));
        await setAsyncItem('construction_deleted_projects', nextRows);
      } catch (err) {
        console.warn('[Project trash] local reconciliation warning:', err);
      }
    };

    void reconcileDeletedProjects();
    const retry = () => { void reconcileDeletedProjects(); };
    window.addEventListener('online', retry);
    return () => {
      cancelled = true;
      window.removeEventListener('online', retry);
    };
  }, [isOpen, canManage, googleUser?.uid]);

  const restoreDeletedProject = async (entry: { projectId: string; name?: string; deletedAt: number; expiresAt: number; retentionDays: number }) => {
    if (!canManage) return;
    try {
      const receipt = await restoreCloudProject(entry.projectId);
      if (!receipt.verified || receipt.deleted) throw new Error('PROJECT_RESTORE_SERVER_NOT_VERIFIED');
      const restoredProject: ProjectInfo = {
        id: entry.projectId,
        name: entry.name || `Dự án ${entry.projectId.slice(0, 8)}`,
        createdAt: 0,
        createdAtSource: 'migrating',
        updatedAt: Date.now(),
      };
      const nextProjects = projects.some((p) => p.id === entry.projectId) ? projects : [...projects, restoredProject];
      saveProjectsList(nextProjects);
      setProjects(nextProjects);
      const nextDeleted = deletedProjects.filter((item) => item.projectId !== entry.projectId);
      setDeletedProjects(nextDeleted);
      localStorage.setItem('construction_deleted_projects', JSON.stringify(nextDeleted));
      await setAsyncItem('construction_deleted_projects', nextDeleted);
      logAuditAction('PROJECT_RECOVER_LOCAL', `Khôi phục dự án từ Thùng rác: ${entry.projectId}`, entry.projectId);
    } catch (err) {
      setErrorMessage('Không thể khôi phục dự án: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const purgeDeletedProjectLocal = async (entry: { projectId: string; name?: string; deletedAt: number; expiresAt: number; retentionDays: number }) => {
    if (!canManage) return;
    if (!window.confirm(`Xóa vĩnh viễn dữ liệu cục bộ của "${entry.name || entry.projectId}"? Bản ghi đánh dấu đã xóa (tombstone) trên đám mây vẫn được giữ để dữ liệu cũ không tự xuất hiện trở lại.`)) return;
    try {
      // Even an explicit local purge must verify another device has not restored the
      // Cloud project. Network/RBAC failure keeps the only local recoverable copy.
      const serverState = await fetchProjectDeletionStateFromServer(entry.projectId);
      if (!serverState.exists || !serverState.deleted) {
        throw new Error('PROJECT_LOCAL_PURGE_SERVER_NOT_DELETED');
      }
      const keysToRemove = await getProjectStorageKeys(entry.projectId);
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
        await removeAsyncItem(key);
      }
      await deleteProjectPhotos(entry.projectId);
      const nextDeleted = deletedProjects.filter((item) => item.projectId !== entry.projectId);
      setDeletedProjects(nextDeleted);
      localStorage.setItem('construction_deleted_projects', JSON.stringify(nextDeleted));
      await setAsyncItem('construction_deleted_projects', nextDeleted);
      logAuditAction('PROJECT_DELETE', `Xóa vĩnh viễn dữ liệu cục bộ dự án: ${entry.projectId}`, entry.projectId);
    } catch (err) {
      console.warn('[Project trash] manual local purge blocked:', entry.projectId, err);
      setErrorMessage('Không thể xác minh dự án vẫn đang ở Thùng rác trên Server. Dữ liệu cục bộ chưa bị xóa.');
    }
  };

  // Cloud Backup & Multi-device Sync State
  const [cloudBackups, setCloudBackups] = useState<CloudBackupRecord[]>([]);
  const [isSavingCloudBackup, setIsSavingCloudBackup] = useState(false);
  const [isLoadingCloudBackups, setIsLoadingCloudBackups] = useState(false);
  const [cloudBackupName, setCloudBackupName] = useState('');

  useEffect(() => {
    if (!canBackup) {
      setShowJsonScopePicker(false);
      setShowPasteArea(false);
      setPendingEncryptedPayload(null);
      setDeletingCloudBackupTarget(null);
      setShowConflictModal(false);
      setPendingImportData(null);
      setCloudBackups([]);
    }
  }, [canBackup]);

  // Fail closed on live role downgrade/account switch: clear every ADMIN-only project
  // management state so a modal opened as ADMIN cannot remain actionable as EDITOR/VIEWER.
  useEffect(() => {
    if (!canManage) {
      setIsCreating(false);
      setEditingProjectId(null);
      setEditingProjectName('');
      setConfirmDeleteId(null);
      setOrphanScanResult(null);
      setSelectedOrphanIds([]);
      setRecoveringOrphanId(null);
      setMergingDuplicateTargetId(null);
    }
  }, [canManage]);
  const [cloudSyncCodeInput, setCloudSyncCodeInput] = useState('');
  const [isSyncingCurrentProject, setIsSyncingCurrentProject] = useState(false);

  // Auto Backup toggles per category
  const [syncNorms, setSyncNorms] = useState(() => localStorage.getItem(getKey('construction_sync_opt_norms', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncInventory, setSyncInventory] = useState(() => localStorage.getItem(getKey('construction_sync_opt_inventory', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncWorkVolumes, setSyncWorkVolumes] = useState(() => localStorage.getItem(getKey('construction_sync_opt_workVolumes', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncFloorPlans, setSyncFloorPlans] = useState(() => localStorage.getItem(getKey('construction_sync_opt_floorPlans', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncDefects, setSyncDefects] = useState(() => localStorage.getItem(getKey('construction_sync_opt_defects', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncRoomProgress, setSyncRoomProgress] = useState(() => localStorage.getItem(getKey('construction_sync_opt_roomProgress', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncChecklist, setSyncChecklist] = useState(() => localStorage.getItem(getKey('construction_sync_opt_checklist', activeProjectId || getActiveProjectId())) !== 'false');
  const [syncCrew, setSyncCrew] = useState(() => localStorage.getItem(getKey('construction_sync_opt_crew', activeProjectId || getActiveProjectId())) !== 'false');

  useEffect(() => {
    const pid = activeId || activeProjectId || getActiveProjectId();
    const unsubscribe = subscribeProjectSharedSettings(pid, (settings) => {
      const opt = settings.syncOptions;
      if (!opt) return;
      if (typeof opt.norms === 'boolean') setSyncNorms(opt.norms);
      if (typeof opt.inventory === 'boolean') setSyncInventory(opt.inventory);
      if (typeof opt.workVolumes === 'boolean') setSyncWorkVolumes(opt.workVolumes);
      if (typeof opt.floorPlans === 'boolean') setSyncFloorPlans(opt.floorPlans);
      if (typeof opt.defects === 'boolean') setSyncDefects(opt.defects);
      if (typeof opt.roomProgress === 'boolean') setSyncRoomProgress(opt.roomProgress);
      if (typeof opt.checklist === 'boolean') setSyncChecklist(opt.checklist);
      if (typeof opt.crew === 'boolean') setSyncCrew(opt.crew);
    });
    return unsubscribe;
  }, [activeId, activeProjectId]);

  useEffect(() => {
    const pid = activeId || activeProjectId || getActiveProjectId();
    const options = { norms: syncNorms, inventory: syncInventory, workVolumes: syncWorkVolumes, floorPlans: syncFloorPlans, defects: syncDefects, roomProgress: syncRoomProgress, checklist: syncChecklist, crew: syncCrew };
    Object.entries(options).forEach(([key, value]) => localStorage.setItem(getKey(`construction_sync_opt_${key}`, pid), String(value)));
    saveProjectSharedSettings(pid, { syncOptions: options }).catch((err) => console.warn('Project sync options cloud warning:', err));
  }, [activeId, activeProjectId, syncNorms, syncInventory, syncWorkVolumes, syncFloorPlans, syncDefects, syncRoomProgress, syncChecklist, syncCrew]);
  const [cloudStatusMsg, setCloudStatusMsg] = useState<{ type: 'success' | 'error'; text: string; stats?: any } | null>(null);
  const [driveStatusMsg, setDriveStatusMsg] = useState<{ type: 'success' | 'error'; text: string; stats?: any } | null>(null);
  const [isAutoBackupConfigExpanded, setIsAutoBackupConfigExpanded] = useState(false);
  // Reflect actual export steps; no fabricated time/percentage estimate for Cloud/R2 downloads.
  const [jsonExportProgress, setJsonExportProgress] = useState<{
    phase: 'reading' | 'photos' | 'packing' | 'saving' | 'error';
    title: string;
    detail: string;
    completed?: number;
    total?: number;
  } | null>(null);
  const jsonExportRunningRef = React.useRef(false);
  const [jsonExportElapsedSeconds, setJsonExportElapsedSeconds] = useState(0);
  useEffect(() => {
    if (!jsonExportProgress || jsonExportProgress.phase === 'error') return;
    const startedAt = Date.now() - jsonExportElapsedSeconds * 1000;
    const timer = window.setInterval(() => {
      setJsonExportElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [Boolean(jsonExportProgress) && jsonExportProgress.phase !== 'error']);

  const [exportedFileInfo, setExportedFileInfo] = useState<{
    fileName: string;
    fileSizeStr: string;
    projectsExported: string[];
    categoriesExported: { label: string; count: number; icon: any; details?: string }[];
    imageStats: { hasImages: boolean; imageCount: number; detailStats?: { label: string; count: number }[] };
    isFullBackup: boolean;
    title?: string;
  } | null>(null);

  const [importedFileInfo, setImportedFileInfo] = useState<{
    fileName: string;
    fileSizeStr: string;
    projectsImported: string[];
    categoriesImported: { label: string; count: number; icon: any; details?: string }[];
    imageStats: { hasImages: boolean; imageCount: number; detailStats: { label: string; count: number }[] };
    isFullBackup: boolean;
  } | null>(null);

  // Drive sync state
  const [isDriveSyncing, setIsDriveSyncing] = useState(false);

  // Multi-Project Intelligent Sync & Conflict Resolution state
  const [multiProjectSyncState, setMultiProjectSyncState] = useState<{
    fileName: string;
    fileSize?: number;
    rawData: any;
    items: {
      candidate: ProjectImportCandidate;
      existsLocally: boolean;
      localProjectInfo?: ProjectInfo;
      localUpdatedAt: number;
      isLocalNewer: boolean;
      isIncomingNewer: boolean;
      action: 'CREATE_PRESERVE_ID' | 'KEEP_LOCAL' | 'OVERWRITE_FILE' | 'SMART_MERGE' | 'IMPORT_AS_NEW_COPY' | 'SKIP';
    }[];
  } | null>(null);
  const [isExecutingMultiSync, setIsExecutingMultiSync] = useState(false);
  const [restoreReview,setRestoreReview]=useState<{scope:string;uid:string;signature:string;projects:JsonRestoreReview[]}|null>(null);
  const [restoreJournal,setRestoreJournal]=useState<Record<string,JsonRestoreJournalEntry>>({});
  const restoreScope=multiProjectSyncState?.items.map(item=>[item.candidate.id,item.action]).map(pair=>JSON.stringify(pair)).join('|')||'';
  const currentRestoreReview=restoreReview?.scope===restoreScope&&restoreReview.uid===googleUser?.uid?restoreReview:null;
  const uncertainPrimary=Object.values<JsonRestoreJournalEntry>(restoreJournal).some(entry=>entry.phase==='primary-writing');
  const reviewRequired=useMemo(()=>Boolean(FIREBASE_ONLY_RUNTIME&&multiProjectSyncState?.items.some(it=>{
    if(it.action==='SKIP'||it.action==='KEEP_LOCAL'||restoreJournal[it.candidate.id]?.phase==='done')return false;
    return Boolean(readChildCatalogBackupProject(multiProjectSyncState.rawData,it.candidate.id)||readAuxiliaryBackup(multiProjectSyncState.rawData,it.candidate.id)?.payment.length);
  })),[multiProjectSyncState,restoreJournal]);

  const [multiSyncProgress, setMultiSyncProgress] = useState<{ label: string; done?: number; total?: number } | null>(null);

  // Legacy single project conflict modal state & Paste JSON state
  const [pendingImportData, setPendingImportData] = useState<any | null>(null);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [showPasteArea, setShowPasteArea] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const [pendingImportChoice, setPendingImportChoice] = useState<{ parsedData: any; normalized: any; fileName?: string; fileSize?: number } | null>(null);
  const [selectedDumpProjectId, setSelectedDumpProjectId] = useState<string>('default');

  // Google Auth listener
  useEffect(() => {
    const unsub = onAuthUserChanged((user) => {
      setGoogleUser(user);
    });
    return () => unsub();
  }, []);

  // Encrypted Backup (AES-GCM) states
  const [exportEncrypt, setExportEncrypt] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportHint, setExportHint] = useState('');

  const [pendingEncryptedPayload, setPendingEncryptedPayload] = useState<EncryptedBackupContainer | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [decryptError, setDecryptError] = useState('');
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [pendingImportFileInfo, setPendingImportFileInfo] = useState<{ name?: string; size?: number } | null>(null);
  const [showReencryptOptions, setShowReencryptOptions] = useState(false);
  const [newReencryptPassword, setNewReencryptPassword] = useState('');
  const [newReencryptHint, setNewReencryptHint] = useState('');

  // Orphan project diagnostics & cleanup state
  const [isScanningOrphans, setIsScanningOrphans] = useState(false);
  const [orphanScanResult, setOrphanScanResult] = useState<OrphanScanResult | null>(null);
  const [isCleaningOrphans, setIsCleaningOrphans] = useState(false);
  const [selectedOrphanIds, setSelectedOrphanIds] = useState<string[]>([]);
  const [recoveringOrphanId, setRecoveringOrphanId] = useState<string | null>(null);

  const handleScanOrphans = async () => {
    if (!canManage) return;
    try {
      setIsScanningOrphans(true);
      const allStorage = await getAllStorageData();
      const curProjects = getProjectsList();
      const result = detectOrphanProjectData(allStorage, curProjects);
      setOrphanScanResult(result);
      // Never pre-select local-only project data for permanent deletion.
      setSelectedOrphanIds([]);
    } catch (e: any) {
      setErrorMessage(`Lỗi khi quét dữ liệu mồ côi: ${e?.message || e}`);
    } finally {
      setIsScanningOrphans(false);
    }
  };

  const handleCleanupOrphans = async () => {
    if (!canManage || !orphanScanResult || selectedOrphanIds.length === 0) return;
    const count = selectedOrphanIds.length;
    const confirm = await confirmAsync(
      `⚠️ CẢNH BÁO DỌN DẸP BỘ NHỚ:\n\n` +
      `Bạn có chắc chắn muốn xóa dữ liệu cục bộ của ${count} dự án đã chọn khỏi thiết bị này?\n\n` +
      `Chỉ thực hiện khi bạn chắc chắn dự án đã có trên Cloud hoặc không còn cần dữ liệu này. Thao tác không thể hoàn tác.`
    );
    if (!confirm) return;

    try {
      setIsCleaningOrphans(true);
      const targetOrphans = orphanScanResult.orphanProjects.filter(p => selectedOrphanIds.includes(p.id));
      const specificKeys = targetOrphans.flatMap(p => p.keys);
      const cleanResult = await cleanupOrphanProjectData(selectedOrphanIds, specificKeys);
      
      // Re-scan
      const allStorage = await getAllStorageData();
      const curProjects = getProjectsList();
      const result = detectOrphanProjectData(allStorage, curProjects);
      setOrphanScanResult(result);

      // Only unselect projects that were completely deleted with zero remaining/failed keys
      const successfullyDeletedPids = targetOrphans
        .filter(p => p.keys.every(k => cleanResult.deletedKeys.includes(k) && !cleanResult.remainingKeys.includes(k) && !cleanResult.failedKeys.includes(k)))
        .map(p => p.id);
      
      setSelectedOrphanIds(prev => prev.filter(id => !successfullyDeletedPids.includes(id)));

      logAuditAction('ORPHAN_CLEANUP', `Đã dọn dẹp ${cleanResult.deletedKeys.length} khóa dữ liệu mồ côi thuộc ${count} dự án`);
      
      if (cleanResult.success && cleanResult.remainingKeys.length === 0 && cleanResult.failedKeys.length === 0) {
        alert(`🎉 Đã dọn dẹp và giải phóng hoàn toàn ${cleanResult.deletedKeys.length} khóa dữ liệu mồ côi thuộc ${count} dự án!`);
      } else {
        const errorMsg = cleanResult.errorDetails ? `\nChi tiết lỗi: ${cleanResult.errorDetails.join('; ')}` : '';
        alert(`⚠️ Đã xóa ${cleanResult.deletedKeys.length}/${cleanResult.requestedKeys.length} khóa. Còn ${cleanResult.remainingKeys.length + cleanResult.failedKeys.length} khóa chưa giải phóng xong.${errorMsg}`);
      }
    } catch (e: any) {
      setErrorMessage(`Lỗi khi dọn dẹp dữ liệu: ${e?.message || e}`);
    } finally {
      setIsCleaningOrphans(false);
    }
  };

  const handleExportOrphansBackup = async () => {
    if (!canManage || !orphanScanResult || selectedOrphanIds.length === 0) return;
    try {
      const allStorage = await getAllStorageData();
      const exportData: Record<string, string> = {};
      const targetOrphans = orphanScanResult.orphanProjects.filter(p => selectedOrphanIds.includes(p.id));
      targetOrphans.forEach(p => {
        p.keys.forEach(k => {
          exportData[k] = allStorage[k] || '';
        });
      });
      const jsonStr = JSON.stringify(exportData, null, 2);
      await downloadOrShareFile(`Du_Lieu_Mo_Coi_Backup_${toLocalDateInputValue(new Date())}.json`, jsonStr, 'application/json');
    } catch (e: any) {
      setErrorMessage(`Lỗi khi xuất tệp: ${e?.message || e}`);
    }
  };


  const handleRecoverLocalProject = async (orphan: OrphanProjectInfo) => {
    if (!canManage || !orphan?.id || recoveringOrphanId) return;
    try {
      setRecoveringOrphanId(orphan.id);
      setErrorMessage(null);

      const allStorage = await getAllStorageData();
      const projectStorage: Record<string, string> = {};
      orphan.keys.forEach((key) => {
        const value = allStorage[key];
        projectStorage[key] = typeof value === 'string' ? value : JSON.stringify(value ?? '');
      });

      const normalized = normalizeImportedData(projectStorage, orphan.id);
      const restoredName = String(normalized.projectName || orphan.name || `Dự án ${orphan.id}`).trim();
      const contractorName = String(normalized.contractorName || '');
      const inspectorName = String(normalized.inspectorName || '');
      const projectLocation = String(normalized.projectLocation || '');

      // Preserve the original projectId. This either repairs the old Cloud project
      // index or creates the missing metadata for a genuinely local-only legacy project.
      await saveProjectMetadataToCloud(orphan.id, restoredName, { contractorName, inspectorName, projectLocation });
      await saveProjectToCloud({
        id: orphan.id,
        name: restoredName,
        contractorName,
        inspectorName,
        projectLocation,
        syncCode: orphan.id.toUpperCase().slice(0, 8),
        payload: normalized,
      });

      // Explicit recovery cancels any stale local project-deletion tombstone.
      try {
        const raw = localStorage.getItem('construction_deleted_projects') || '[]';
        const list = Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
        const nextDeleted = list.filter((item: any) => item?.projectId !== orphan.id);
        localStorage.setItem('construction_deleted_projects', JSON.stringify(nextDeleted));
        await setAsyncItem('construction_deleted_projects', nextDeleted);
      } catch (_) {}

      const current = getProjectsList();
      const nextProjects: ProjectInfo[] = current.some((project) => project.id === orphan.id)
        ? current.map((project) =>
            project.id === orphan.id
              ? { ...project, name: restoredName, projectLocation, updatedAt: Date.now() }
              : project
          )
        : [
            ...current,
            {
              id: orphan.id,
              name: restoredName,
              projectLocation,
              createdAt: 0,
              createdAtSource: 'migrating' as const,
              updatedAt: Date.now(),
            },
          ];
      saveProjectsList(nextProjects);
      setProjects(nextProjects);
      setSelectedOrphanIds((prev) => prev.filter((id) => id !== orphan.id));

      const refreshedStorage = await getAllStorageData();
      const refreshed = detectOrphanProjectData(refreshedStorage, nextProjects);
      setOrphanScanResult(refreshed);

      logAuditAction('PROJECT_RECOVER_LOCAL', `Đã khôi phục dự án cục bộ lên Cloud, giữ nguyên ID: ${orphan.id}`, orphan.id);
      alert(`Đã khôi phục dự án “${restoredName}” lên đám mây (Cloud) với đúng ID cũ. Dự án sẽ xuất hiện lại trong danh sách và đồng bộ trên các thiết bị.`);
    } catch (e: any) {
      setErrorMessage(`Không thể khôi phục dự án lên đám mây (Cloud): ${e?.message || e}`);
    } finally {
      setRecoveringOrphanId(null);
    }
  };

  const fetchCloudBackups = async () => {
    if (!canBackup) { setCloudBackups([]); return; }
    try {
      setIsLoadingCloudBackups(true);
      const list = await listCloudBackups();
      setCloudBackups(list);
    } catch (e) {
      console.warn("Lỗi tải danh sách sao lưu đám mây:", e);
    } finally {
      setIsLoadingCloudBackups(false);
    }
  };

  // Re-sync projects when opened
  useEffect(() => {
    if (isOpen) {
      const curList = getProjectsList();
      setProjects(curList);
      const curActive = activeProjectId || getActiveProjectId();
      setActiveId(curActive);
      if (!selectedProjectIds.includes(curActive)) {
        setSelectedProjectIds([curActive]);
      }
      if (canBackup) fetchCloudBackups(); else setCloudBackups([]);
    }
  }, [isOpen, initialTab, activeProjectId, canBackup]);

  // Toggle project selection for 'selected' scope
  const toggleSelectProject = async (id: string) => {
    if (selectedProjectIds.includes(id)) {
      if (selectedProjectIds.length === 1) return; // keep at least one
      setSelectedProjectIds(selectedProjectIds.filter(p => p !== id));
    } else {
      setSelectedProjectIds([...selectedProjectIds, id]);
    }
  };

  const selectAllProjects = async () => {
    setSelectedProjectIds(projects.map(p => p.id));
  };

  const blobToBackupDataUrl = async (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Không chuyển được ảnh mặt bằng sang Data URL.'));
    reader.readAsDataURL(blob);
  });

  const hydrateFloorPlansForBackup = async (
    projectId: string,
    plans: any[],
    onPlanProgress?: (done: number, total: number, floorName: string) => void,
  ): Promise<any[]> => {
    const result: any[] = [];
    const sourcePlans = Array.isArray(plans) ? plans : [];
    for (const rawPlan of sourcePlans) {
      const plan = { ...rawPlan };
      const currentUrl = String(plan.imageUrl || '').trim();
      const hasCloudPointer = Boolean(
        plan.storagePath || plan.driveFileId || plan.cloudFileId || plan.storageProvider ||
        String(plan.driveUrl || '').startsWith('drive:')
      );
      const cloudReady = isFloorPlanCloudBinaryReady(plan as any);

      // Base64/blob can be a stale hydrated cache from an older drawing. If the
      // authoritative row is already cloud-ready, back up the immutable Cloud/R2 asset
      // identified by storagePath/imageCloudRevision instead of trusting that cache.
      let resolved = '';
      if (cloudReady && hasCloudPointer) {
        resolved = String(await loadFloorPlanImageFromCloud(projectId, plan).catch(() => '') || '');
        if (!resolved.startsWith('data:image/')) {
          throw new Error(`Chưa xác minh được ảnh mặt bằng đúng phiên bản máy chủ ở tầng ${plan.floorName || plan.id}. Không xuất JSON bằng ảnh cũ trong bộ nhớ máy; hãy kết nối lại và thử xuất lại.`);
        }
      }
      if (!resolved && currentUrl.startsWith('data:image/')) {
        resolved = currentUrl;
      }
      if (!resolved && currentUrl.startsWith('blob:')) {
        try {
          const response = await fetch(currentUrl);
          if (response.ok) resolved = await blobToBackupDataUrl(await response.blob());
        } catch (_) {}
      }
      if (!resolved && hasCloudPointer) {
        resolved = String(await loadFloorPlanImageFromCloud(projectId, plan).catch(() => '') || '');
      }

      if (!resolved && /^https?:\/\//i.test(currentUrl)) {
        try {
          const response = await fetch(currentUrl);
          if (response.ok) resolved = await blobToBackupDataUrl(await response.blob());
        } catch (_) {}
      }

      if ((currentUrl || hasCloudPointer) && !resolved.startsWith('data:image/')) {
        throw new Error(`Không thể đóng gói ảnh mặt bằng ${plan.floorName || plan.id || ''} của dự án ${projectId}. Từ chối tạo bản sao lưu thiếu ảnh.`);
      }
      result.push({ ...plan, imageUrl: resolved || '' });
      onPlanProgress?.(result.length, sourcePlans.length, String(plan.floorName || plan.id || ''));
    }
    return result;
  };

  const toFirebaseOnlyBackupDump = async (
    scope: ScopeType,
    onProgress?: (kind: 'project' | 'floorPlan', done: number, total: number, name: string) => void,
  ): Promise<Record<string, string>> => {
    const data: Record<string, string> = {};
    const targetIds = scope === 'all'
      ? projects.map((project) => project.id)
      : scope === 'selected'
        ? selectedProjectIds
        : [activeId || getActiveProjectId()];
    const uniqueIds: string[] = Array.from(
      new Set<string>(targetIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
    );
    // The JSON import normalizer uses projectKey(), not App's local-storage getKey().
    // Old projects may not begin with proj_; keep their real IDs in the manifest,
    // but serialize their payload using the exact same key convention as the reader.
    // Never permit two distinct IDs to collapse onto the same dump key.
    assertUniqueBackupIds(uniqueIds);
    const selectedProjects = projects.filter((project) => uniqueIds.includes(project.id));
    data.construction_projects_list = JSON.stringify(selectedProjects.length > 0 ? selectedProjects : uniqueIds.map((id) => ({ id, name: id })));
    if (scope === 'active' || uniqueIds.length === 1) data.active_project_id = uniqueIds[0] || activeId || getActiveProjectId();

    for (const [projectIndex, projectId] of uniqueIds.entries()) {
      let payload: any = null;
      const projectInfo = projects.find((project) => project.id === projectId);
      if (projectId === activeId) {
        if (!buildCanonicalActiveBackupSnapshot) {
          throw new Error('Không có bộ xác minh bản sao lưu của dự án đang mở; từ chối xuất JSON có nguy cơ thiếu dữ liệu.');
        }
        payload = await buildCanonicalActiveBackupSnapshot(projectId);
      } else {
        const cloudRecord = await fetchProjectFromCloud(projectId, { serverOnly: true, forBackup: true });
        payload = cloudRecord ? getCloudPayload(cloudRecord) : null;
      }
      if (!payload) {
        throw new Error(`Không đọc được dữ liệu Firestore của dự án ${projectInfo?.name || projectId}; từ chối tạo bản sao lưu không đầy đủ.`);
      }

      const projectName = payload.projectName || projectInfo?.name || projectId;
      const floorPlansForBackup = await hydrateFloorPlansForBackup(
        projectId, payload.floorPlans || [],
        (done, total, floorName) => onProgress?.('floorPlan', done, total, floorName || projectName),
      );
      const sharedSettings = await fetchProjectSharedSettingsSnapshot(projectId, true);
      appendProjectBackupDump(data, projectId, payload, floorPlansForBackup, sharedSettings, projectName, projectInfo?.updatedAt || Date.now());
      onProgress?.('project', projectIndex + 1, uniqueIds.length, projectName);
    }
    return data;
  };

  // Helper: collect backup data. Firebase-only reads Firestore/live state; legacy mode
  // keeps the old storage-dump compatibility path. Backup is not a runtime source.
  const getStorageDataForScope = async (
    scope: ScopeType,
    onProgress?: (kind: 'project' | 'floorPlan', done: number, total: number, name: string) => void,
  ): Promise<Record<string, string>> => {
    if (FIREBASE_ONLY_RUNTIME) {
      // FIREBASE_ONLY_BACKUP_CLOUD_SOURCE
      return toFirebaseOnlyBackupDump(scope, onProgress);
    }

    const data: Record<string, string> = {};
    const allStorage = await getAllStorageData();
    const allKeys = Object.keys(allStorage);

    if (scope === 'all') {
      // Collect valid keys belonging to currently registered projects and global configs
      const currentProjects = getProjectsList();
      const validProjectIds = new Set(currentProjects.map(p => p.id));
      if (validProjectIds.size === 0) validProjectIds.add('default');

      allKeys.forEach(key => {
        if (!key.startsWith('construction_') && !key.startsWith('active_project_id')) return;

        // Global keys that should always be kept
        const isGlobalKey = [
          'construction_projects_list',
          'active_project_id',
          'construction_theme',
          'construction_format_settings',
          'construction_notification_settings',
          'construction_drive_last_sync',
          'construction_drive_auto_sync_enabled',
          'construction_google_cloud_folder_id'
        ].includes(key) || key.startsWith('construction_sync_opt_');

        if (isGlobalKey) {
          data[key] = allStorage[key] || '';
          return;
        }

        // Project-specific key: verify it belongs to a valid project ID
        let belongsToValid = false;
        for (const pid of validProjectIds) {
          if (isStorageKeyOwnedByProject(key, pid)) {
            belongsToValid = true;
            break;
          }
        }

        if (belongsToValid) {
          data[key] = allStorage[key] || '';
        }
      });
      data['construction_projects_list'] = JSON.stringify(currentProjects);
      if (activeId) {
        data['active_project_id'] = activeId;
      }
    } else if (scope === 'active') {
      const activeProjId = activeId || 'default';
      allKeys.forEach(key => {
        if (key.startsWith('construction_')) {
          if (isStorageKeyOwnedByProject(key, activeProjId)) {
            data[key] = allStorage[key] || '';
          }
        }
      });
      const allProjectsList = JSON.parse(allStorage['construction_projects_list'] || '[]');
      const filteredProjects = allProjectsList.filter((p: any) => p.id === activeProjId);
      data['construction_projects_list'] = JSON.stringify(filteredProjects.length > 0 ? filteredProjects : [{ id: activeProjId, name: 'Dự án hiện tại' }]);
      if (activeProjId) {
        data['active_project_id'] = activeProjId;
      }
    } else if (scope === 'selected') {
      // Selected specific projects
      allKeys.forEach(key => {
        if (key.startsWith('construction_')) {
          const belongsToSelected = selectedProjectIds.some(pId => isStorageKeyOwnedByProject(key, pId));
          if (belongsToSelected) {
            data[key] = allStorage[key] || '';
          }
        }
      });
      const allProjectsList = JSON.parse(allStorage['construction_projects_list'] || '[]');
      const filteredProjects = allProjectsList.filter((p: any) => selectedProjectIds.includes(p.id));
      data['construction_projects_list'] = JSON.stringify(filteredProjects);
      if (selectedProjectIds.length === 1) {
        data['active_project_id'] = selectedProjectIds[0];
      }
    }
    return data;
  };

  const analyzeExportData = (scope: ScopeType, exportedData: any, rawJsonString: string) => {
    const exportedProjects: string[] = [];
    let processedData = { ...exportedData };
    
    if (exportedData && Number(exportedData.schemaVersion || 0) >= 3 && exportedData.data) {
      const d = exportedData.data;
      const pid = exportedData.project?.id || 'active';
      const suffix = pid === 'default' ? '' : `_${pid}`;
      processedData = {
        [`construction_project_name_${pid}`]: d.projectName || exportedData.project?.name || '',
        [`construction_material_norms${suffix}`]: JSON.stringify(d.materialNorms || []),
        [`construction_inventory${suffix}`]: JSON.stringify(d.inventory || []),
        [`construction_work_volumes${suffix}`]: JSON.stringify(d.workVolumes || []),
        [`construction_floor_plans${suffix}`]: JSON.stringify(d.floorPlans || []),
        [`construction_defects${suffix}`]: JSON.stringify(d.defects || []),
        [`construction_room_progress${suffix}`]: JSON.stringify(d.roomProgressList || []),
        [`construction_checklist${suffix}`]: JSON.stringify(d.checklist || []),
        [`construction_crew_records${suffix}`]: JSON.stringify(d.crewRecords || []),
        [`construction_teams${suffix}`]: JSON.stringify(d.teams || []),
      };
    }

    const projListRaw = processedData['construction_projects_list'] || localStorage.getItem('construction_projects_list') || '[]';
    let allProjsList: any[] = [];
    try {
      allProjsList = JSON.parse(projListRaw);
    } catch (_) {}

    let normsCount = 0;
    let invCount = 0;
    let volsCount = 0;
    let plansCount = 0;
    let defectsCount = 0;
    let progressCount = 0;
    let checkCount = 0;
    let crewCount = 0;

    // Granular details
    let invInCount = 0;
    let invOutCount = 0;
    let defectsWithImage = 0;
    let defectsWithAfterImage = 0;
    let floorPlansWithImage = 0;
    let volsDoneCount = 0;
    let volsInProgCount = 0;
    let volsNotStartedCount = 0;

    Object.keys(processedData).forEach(k => {
      try {
        const valStr = processedData[k];
        if (!valStr || valStr.trim() === '') return;

        // Trace project names
        if (k.startsWith('construction_project_name_')) {
          const pId = k.substring('construction_project_name_'.length);
          const foundProj = allProjsList.find(p => p.id === pId);
          if (foundProj && !exportedProjects.includes(foundProj.name)) {
            exportedProjects.push(foundProj.name);
          }
        } else if (k === 'construction_project_name') {
          const defaultProjName = localStorage.getItem('construction_project_name') || 'Dự án mặc định';
          if (!exportedProjects.includes(defaultProjName)) {
            exportedProjects.push(defaultProjName);
          }
        }

        // Granular scanning of standard tables
        if (k.includes('construction_material_norms')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) normsCount += parsed.length;
        }
        else if (k.includes('construction_inventory')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            invCount += parsed.length;
            parsed.forEach((item: any) => {
              if (item.type === 'in') invInCount++;
              if (item.type === 'out') invOutCount++;
            });
          }
        }
        else if (k.includes('construction_work_volumes')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            volsCount += parsed.length;
            parsed.forEach((item: any) => {
              if (item.status === 'Đã hoàn thành') volsDoneCount++;
              else if (item.status === 'Đang thi công') volsInProgCount++;
              else volsNotStartedCount++;
            });
          }
        }
        else if (k.includes('construction_floor_plans')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            plansCount += parsed.length;
            parsed.forEach((item: any) => {
              if (item.imageUrl && item.imageUrl.trim().length > 0) {
                floorPlansWithImage++;
              }
            });
          }
        }
        else if (k.includes('construction_defects')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            defectsCount += parsed.length;
            parsed.forEach((item: any) => {
              if (item.imageUrl && item.imageUrl.trim().length > 0) {
                defectsWithImage++;
              }
              if (item.afterImageUrl && item.afterImageUrl.trim().length > 0) {
                defectsWithAfterImage++;
              }
            });
          }
        }
        else if (k.includes('construction_room_progress')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            progressCount += parsed.length;
          }
        }
        else if (k.includes('construction_checklist')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            checkCount += parsed.length;
          }
        }
        else if (k.includes('construction_crew_records')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            crewCount += parsed.length;
          }
        }
        else if (k.includes('construction_teams')) {
          const parsed = JSON.parse(valStr);
          if (Array.isArray(parsed)) {
            crewCount += parsed.length;
          }
        }
      } catch (_) {}
    });

    if (exportedProjects.length === 0) {
      if (scope === 'active') {
        const curName = projects.find(p => p.id === activeId)?.name || 'Dự án hiện tại';
        exportedProjects.push(curName);
      } else {
        if (projects.length > 0) {
          projects.forEach(p => exportedProjects.push(p.name));
        } else {
          exportedProjects.push('Dự án mặc định');
        }
      }
    }

    const categories: { label: string; count: number; icon: any; details?: string }[] = [];
    if (normsCount > 0) {
      categories.push({ 
        label: 'Định mức vật tư', 
        count: normsCount, 
        icon: Layers3,
        details: `${normsCount} chủng loại định mức thiết lập`
      });
    }
    if (invCount > 0) {
      categories.push({ 
        label: 'Kho & Phân phối', 
        count: invCount, 
        icon: HardDrive,
        details: `${invInCount} Nhập kho | ${invOutCount} Xuất kho`
      });
    }
    if (volsCount > 0) {
      categories.push({ 
        label: 'Khối lượng hoàn thành', 
        count: volsCount, 
        icon: FileSpreadsheet,
        details: `${volsDoneCount} Xong | ${volsInProgCount} Đang làm | ${volsNotStartedCount} Chưa làm`
      });
    }
    if (plansCount > 0) {
      categories.push({ 
        label: 'Mặt bằng & Bản vẽ', 
        count: plansCount, 
        icon: Building2,
        details: `${plansCount} tầng bản vẽ (${floorPlansWithImage} ảnh sơ đồ)`
      });
    }
    if (defectsCount > 0) {
      categories.push({ 
        label: 'Nhật ký lỗi Defect', 
        count: defectsCount, 
        icon: AlertTriangle,
        details: `${defectsCount} lỗi ghim (${defectsWithImage} ảnh trước, ${defectsWithAfterImage} ảnh sau)`
      });
    }
    if (progressCount > 0) {
      categories.push({ 
        label: 'Tiến độ tầng', 
        count: progressCount, 
        icon: CheckCircle,
        details: `${progressCount} Căn / Phòng đã định vị`
      });
    }
    if (checkCount > 0) {
      categories.push({ 
        label: 'Danh mục kiểm tra', 
        count: checkCount, 
        icon: CheckSquare,
        details: `${checkCount} chỉ tiêu nghiệm thu`
      });
    }
    if (crewCount > 0) {
      categories.push({ 
        label: 'Nhân công & Đội thợ', 
        count: crewCount, 
        icon: History,
        details: `${crewCount} đội & nhật ký quân số`
      });
    }

    const matches = rawJsonString.match(/data:image\//g);
    const imageCount = matches ? matches.length : 0;
    const isFullBackup = categories.length >= 4;

    // Detailed image audit
    const imageDetailStats: { label: string; count: number }[] = [];
    if (floorPlansWithImage > 0) {
      imageDetailStats.push({ label: 'Ảnh sơ đồ mặt bằng', count: floorPlansWithImage });
    }
    if (defectsWithImage > 0) {
      imageDetailStats.push({ label: 'Ảnh lỗi phát hiện (Trước)', count: defectsWithImage });
    }
    if (defectsWithAfterImage > 0) {
      imageDetailStats.push({ label: 'Ảnh lỗi khắc phục (Sau)', count: defectsWithAfterImage });
    }

    return {
      projectsExported: exportedProjects,
      categoriesExported: categories,
      imageStats: {
        hasImages: imageCount > 0 || floorPlansWithImage > 0 || defectsWithImage > 0 || defectsWithAfterImage > 0,
        imageCount: floorPlansWithImage + defectsWithImage + defectsWithAfterImage,
        detailStats: imageDetailStats
      },
      isFullBackup
    };
  };

  const analyzeImportData = (parsedData: any) => {
    const importedProjects: string[] = [];
    const projListRaw = localStorage.getItem('construction_projects_list') || '[]';
    let allProjsList: any[] = [];
    try {
      allProjsList = JSON.parse(projListRaw);
    } catch (_) {}

    let normsCount = 0;
    let invCount = 0;
    let volsCount = 0;
    let plansCount = 0;
    let defectsCount = 0;
    let progressCount = 0;
    let checkCount = 0;
    let crewCount = 0;

    // Granular details
    let invInCount = 0;
    let invOutCount = 0;
    let defectsWithImage = 0;
    let defectsWithAfterImage = 0;
    let floorPlansWithImage = 0;
    let volsDoneCount = 0;
    let volsInProgCount = 0;
    let volsNotStartedCount = 0;

    const normalized = normalizeImportedData(parsedData);
    const keys = Object.keys(parsedData || {});
    const isStorageDump = keys.some(k => k.startsWith('construction_') || k === 'active_project_id');

    if (isStorageDump) {
      keys.forEach(k => {
        try {
          const valStr = parsedData[k];
          if (!valStr || typeof valStr !== 'string' || valStr.trim() === '') return;

          // Trace project names
          if (k.startsWith('construction_project_name_')) {
            const pId = k.substring('construction_project_name_'.length);
            const foundProj = allProjsList.find(p => p.id === pId);
            if (foundProj && !importedProjects.includes(foundProj.name)) {
              importedProjects.push(foundProj.name);
            }
          } else if (k === 'construction_project_name') {
            const defaultProjName = localStorage.getItem('construction_project_name') || 'Dự án mặc định';
            if (!importedProjects.includes(defaultProjName)) {
              importedProjects.push(defaultProjName);
            }
          }

          // Granular scanning of standard tables
          if (k.includes('construction_material_norms')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) normsCount += parsed.length;
          }
          else if (k.includes('construction_inventory')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) {
              invCount += parsed.length;
              parsed.forEach((item: any) => {
                if (item.type === 'in') invInCount++;
                if (item.type === 'out') invOutCount++;
              });
            }
          }
          else if (k.includes('construction_work_volumes')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) {
              volsCount += parsed.length;
              parsed.forEach((item: any) => {
                if (item.status === 'Đã hoàn thành') volsDoneCount++;
                else if (item.status === 'Đang thi công') volsInProgCount++;
                else volsNotStartedCount++;
              });
            }
          }
          else if (k.includes('construction_floor_plans')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) {
              plansCount += parsed.length;
              parsed.forEach((item: any) => {
                if (item.imageUrl && item.imageUrl.trim().length > 0) {
                  floorPlansWithImage++;
                }
              });
            }
          }
          else if (k.includes('construction_defects')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) {
              defectsCount += parsed.length;
              parsed.forEach((item: any) => {
                if (item.imageUrl && item.imageUrl.trim().length > 0) {
                  defectsWithImage++;
                }
                if (item.afterImageUrl && item.afterImageUrl.trim().length > 0) {
                  defectsWithAfterImage++;
                }
              });
            }
          }
          else if (k.includes('construction_room_progress')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) progressCount += parsed.length;
          }
          else if (k.includes('construction_checklist')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) checkCount += parsed.length;
          }
          else if (k.includes('construction_crew_records')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) crewCount += parsed.length;
          }
          else if (k.includes('construction_teams')) {
            const parsed = JSON.parse(valStr);
            if (Array.isArray(parsed)) crewCount += parsed.length;
          }
        } catch (_) {}
      });
    } else {
      const pName = normalized.projectName || 'Dự án khôi phục';
      importedProjects.push(pName);

      if (Array.isArray(normalized.materialNorms)) {
        normsCount = normalized.materialNorms.length;
      }
      if (Array.isArray(normalized.inventory)) {
        invCount = normalized.inventory.length;
        normalized.inventory.forEach((item: any) => {
          if (item.type === 'in') invInCount++;
          if (item.type === 'out') invOutCount++;
        });
      }
      if (Array.isArray(normalized.workVolumes)) {
        volsCount = normalized.workVolumes.length;
        normalized.workVolumes.forEach((item: any) => {
          if (item.status === 'Đã hoàn thành') volsDoneCount++;
          else if (item.status === 'Đang thi công') volsInProgCount++;
          else volsNotStartedCount++;
        });
      }
      if (Array.isArray(normalized.floorPlans)) {
        plansCount = normalized.floorPlans.length;
        normalized.floorPlans.forEach((item: any) => {
          if (item.imageUrl && item.imageUrl.trim().length > 0) {
            floorPlansWithImage++;
          }
        });
      }
      if (Array.isArray(normalized.defects)) {
        defectsCount = normalized.defects.length;
        normalized.defects.forEach((item: any) => {
          if (item.imageUrl && item.imageUrl.trim().length > 0) {
            defectsWithImage++;
          }
          if (item.afterImageUrl && item.afterImageUrl.trim().length > 0) {
            defectsWithAfterImage++;
          }
        });
      }
      if (Array.isArray(normalized.roomProgressList)) {
        progressCount = normalized.roomProgressList.length;
      }
      if (Array.isArray(normalized.checklist)) {
        checkCount = normalized.checklist.length;
      }
      if (Array.isArray(normalized.crewRecords)) {
        crewCount += normalized.crewRecords.length;
      }
      if (Array.isArray(normalized.teams)) {
        crewCount += normalized.teams.length;
      }
    }

    if (importedProjects.length === 0) {
      if (projects.length > 0) {
        projects.forEach(p => importedProjects.push(p.name));
      } else {
        importedProjects.push('Dự án mặc định');
      }
    }

    const categories: { label: string; count: number; icon: any; details?: string }[] = [];
    if (normsCount > 0) {
      categories.push({ 
        label: 'Định mức vật tư', 
        count: normsCount, 
        icon: Layers3,
        details: `${normsCount} chủng loại định mức thiết lập`
      });
    }
    if (invCount > 0) {
      categories.push({ 
        label: 'Kho & Phân phối', 
        count: invCount, 
        icon: HardDrive,
        details: `${invInCount} Nhập kho | ${invOutCount} Xuất kho`
      });
    }
    if (volsCount > 0) {
      categories.push({ 
        label: 'Khối lượng hoàn thành', 
        count: volsCount, 
        icon: FileSpreadsheet,
        details: `${volsDoneCount} Xong | ${volsInProgCount} Đang làm | ${volsNotStartedCount} Chưa làm`
      });
    }
    if (plansCount > 0) {
      categories.push({ 
        label: 'Mặt bằng & Bản vẽ', 
        count: plansCount, 
        icon: Building2,
        details: `${plansCount} tầng bản vẽ (${floorPlansWithImage} ảnh sơ đồ)`
      });
    }
    if (defectsCount > 0) {
      categories.push({ 
        label: 'Nhật ký lỗi Defect', 
        count: defectsCount, 
        icon: AlertTriangle,
        details: `${defectsCount} lỗi ghim (${defectsWithImage} ảnh trước, ${defectsWithAfterImage} ảnh sau)`
      });
    }
    if (progressCount > 0) {
      categories.push({ 
        label: 'Tiến độ tầng', 
        count: progressCount, 
        icon: CheckCircle,
        details: `${progressCount} Căn / Phòng đã định vị`
      });
    }
    if (checkCount > 0) {
      categories.push({ 
        label: 'Danh mục kiểm tra', 
        count: checkCount, 
        icon: CheckSquare,
        details: `${checkCount} chỉ tiêu nghiệm thu`
      });
    }
    if (crewCount > 0) {
      categories.push({ 
        label: 'Nhân công & Đội thợ', 
        count: crewCount, 
        icon: History,
        details: `${crewCount} đội & nhật ký quân số`
      });
    }

    const rawJsonString = JSON.stringify(parsedData);
    const matches = rawJsonString.match(/data:image\//g);
    const imageCount = matches ? matches.length : 0;

    const imageDetailStats: { label: string; count: number }[] = [];
    if (floorPlansWithImage > 0) {
      imageDetailStats.push({ label: 'Ảnh sơ đồ mặt bằng', count: floorPlansWithImage });
    }
    if (defectsWithImage > 0) {
      imageDetailStats.push({ label: 'Ảnh lỗi phát hiện (Trước)', count: defectsWithImage });
    }
    if (defectsWithAfterImage > 0) {
      imageDetailStats.push({ label: 'Ảnh lỗi khắc phục (Sau)', count: defectsWithAfterImage });
    }

    return {
      projectsImported: importedProjects,
      categoriesImported: categories,
      imageStats: {
        hasImages: imageCount > 0 || floorPlansWithImage > 0 || defectsWithImage > 0 || defectsWithAfterImage > 0,
        imageCount: floorPlansWithImage + defectsWithImage + defectsWithAfterImage,
        detailStats: imageDetailStats
      },
      isFullBackup: categories.length >= 4
    };
  };

  // Helper to sanitize project name for filenames
  const sanitizeFilename = (name: string) => {
    return name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // Remove accents
      .replace(/đ/g, 'd').replace(/Đ/g, 'D') // Replace đ/Đ
      .replace(/[^a-zA-Z0-9]/g, '_') // Replace non-alphanumeric with underscore
      .replace(/_+/g, '_') // Remove duplicate underscores
      .replace(/^_|_$/g, ''); // Trim underscores
  };

  // 1. Export JSON based on chosen scope
  const handleExportJsonForScope = async () => {
    if (!canBackup) { alert('Chỉ ADMIN (Quản trị) được xuất bản sao dữ liệu dự án.'); return; }
    if (jsonExportRunningRef.current) return;
    if (exportEncrypt && (!exportPassword || exportPassword.length < 4)) {
      alert('Vui lòng nhập mật khẩu mã hóa từ 4 ký tự trở lên để bảo vệ tệp sao lưu.');
      return;
    }

    jsonExportRunningRef.current = true;
    setJsonExportElapsedSeconds(0);
    const reportExport = (
      phase: 'reading' | 'photos' | 'packing' | 'saving' | 'error',
      title: string, detail: string, completed?: number, total?: number,
    ) => setJsonExportProgress({ phase, title, detail, completed, total });
    reportExport('reading', 'Đang đọc dữ liệu dự án', 'Đang thu thập dữ liệu nguồn để tạo bản sao đầy đủ…');
    try {
      const actor=getCurrentRealFirebaseUser();
      if(!actor) throw new Error('Cần đăng nhập ADMIN để sao lưu đơn giá.');
      const rateProjectIds=[...new Set<string>(saveScope==='active'?[activeId]:saveScope==='selected'?selectedProjectIds:projects.map(p=>p.id))];
      if(!rateProjectIds.length || rateProjectIds.some(id=>!id)) throw new Error('Chưa chọn dự án sao lưu.');
      const sections=await collectProjectBackupSections(rateProjectIds,actor.uid);
      // Allow the progress overlay to paint before large synchronous JSON work.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const data = await getStorageDataForScope(saveScope, (kind, done, total, name) => {
        if (kind === 'floorPlan') {
          reportExport('reading', 'Đang đọc ảnh mặt bằng', `${name} · ${done}/${total} mặt bằng`, done, total);
        } else {
          reportExport('reading', 'Đang đọc dữ liệu dự án', `${name} · Đã xử lý ${done}/${total} dự án`, done, total);
        }
      });
      let filename = `Backup_TatCa_${Date.now()}.json`;
      let finalDataToExport: any = data;
      
      if (saveScope === 'active' && activeId) {
        const curName = projects.find(p => p.id === activeId)?.name || activeId;
        const safeName = sanitizeFilename(curName);
        filename = `Backup_${safeName}_${Date.now()}.json`;

        const normalized = normalizeImportedData(data, activeId);
        reportExport('photos', 'Đang kiểm tra ảnh dự án', `Đang xác minh ảnh của ${curName} trên Firestore/R2…`);
        if (FIREBASE_ONLY_RUNTIME) {
          const verifiedPhotoMeta = await refreshProjectPhotoMetadataFromCloud(activeId);
          if (!verifiedPhotoMeta.verified) {
            throw new Error('Không xác minh được thông tin ảnh từ Firestore; từ chối xuất bản sao lưu có nguy cơ thiếu ảnh.');
          }
        }
        normalized.floorPlans = await hydrateFloorPlansForBackup(
          activeId, normalized.floorPlans || [],
          (done, total, floorName) => reportExport('photos', 'Đang đóng gói ảnh mặt bằng', `${floorName} · ${done}/${total} mặt bằng`, done, total),
        );
        reportExport('photos', 'Đang tải ảnh đính kèm', `Đang tải ảnh đầy đủ của ${curName} (không bỏ qua ảnh thiếu)…`);
        const photosWithBinary = await getProjectPhotosWithBinary(activeId, true, (done, total) => {
          reportExport('photos', 'Đang tải ảnh đính kèm', `${curName} · Đã xử lý ${done}/${total} ảnh`, done, total);
        });
        reportExport('photos', 'Đã kiểm tra ảnh đính kèm', `${curName}: ${photosWithBinary.length} ảnh đã xử lý`, photosWithBinary.length, photosWithBinary.length);
        const photoDataMap: Record<string, string> = {};
        photosWithBinary.forEach(p => {
          if (p.id && (p.base64 || p.localUri)) {
            photoDataMap[p.id] = p.base64 || p.localUri;
          }
        });

        finalDataToExport = {
          schemaVersion: 4,
          backupType: "single-project",
          project: {
            id: activeId,
            name: curName
          },
          data: {
            projectName: normalized.projectName || curName,
            contractorName: normalized.contractorName || '',
            inspectorName: normalized.inspectorName || '',
            projectLocation: normalized.projectLocation || '',
            ...(normalized.sharedSettings ? { sharedSettings: normalized.sharedSettings } : {}),
            materialNorms: normalized.materialNorms || [],
            inventory: normalized.inventory || [],
            workVolumes: normalized.workVolumes || [],
            floorPlans: normalized.floorPlans || [],
            defects: normalized.defects || [],
            roomProgressList: normalized.roomProgressList || [],
            checklist: normalized.checklist || [],
            crewRecords: normalized.crewRecords || [],
            teams: normalized.teams || [],
            photos: (photosWithBinary || []).map((photo) => {
              const { base64, localUri, dataUrl, ...metadataOnly } = photo as any;
              return metadataOnly;
            }),
            photoData: photoDataMap,
            tombstones: normalized.tombstones || data[getKey('construction_tombstones', activeId)] || {},
            updatedAt: normalized.updatedAt || Date.now()
          },
          tombstones: normalized.tombstones || data[getKey('construction_tombstones', activeId)] || {}
        };
      } else {
        const targetPids = saveScope === 'selected' ? selectedProjectIds : projects.map(p => p.id);
        if (saveScope === 'selected' && selectedProjectIds.length > 0) {
          filename = `Backup_${selectedProjectIds.length}_DuAn_${Date.now()}.json`;
        }

        const allProjectPhotos: Record<string, any[]> = {};
        const allProjectPhotoData: Record<string, Record<string, string>> = {};

        for (const [projectIndex, pId] of targetPids.entries()) {
          const projectName = projects.find((project) => project.id === pId)?.name || pId;
          reportExport('photos', 'Đang lấy ảnh các dự án', `${projectName} · Dự án ${projectIndex + 1}/${targetPids.length}`, projectIndex, targetPids.length);
          if (FIREBASE_ONLY_RUNTIME) {
            const verifiedPhotoMeta = await refreshProjectPhotoMetadataFromCloud(pId);
            if (!verifiedPhotoMeta.verified) {
              throw new Error(`Không xác minh được thông tin ảnh Firestore của dự án ${pId}; từ chối xuất bản sao lưu thiếu ảnh.`);
            }
          }
          const pPhotos = await getProjectPhotosWithBinary(pId, true, (done, total) => {
            reportExport('photos', 'Đang tải ảnh dự án', `${projectName} · Đã xử lý ${done}/${total} ảnh · Dự án ${projectIndex + 1}/${targetPids.length}`, done, total);
          });
          reportExport('photos', 'Đang lấy ảnh các dự án', `${projectName}: ${pPhotos.length} ảnh · Đã xử lý ${projectIndex + 1}/${targetPids.length} dự án`, projectIndex + 1, targetPids.length);
          if (pPhotos.length > 0) {
            allProjectPhotos[pId] = pPhotos.map((photo) => {
              const { base64, localUri, dataUrl, ...metadataOnly } = photo as any;
              return metadataOnly;
            });
            const pDataMap: Record<string, string> = {};
            pPhotos.forEach(ph => {
              if (ph.id && (ph.base64 || ph.localUri)) {
                pDataMap[ph.id] = ph.base64 || ph.localUri;
              }
            });
            allProjectPhotoData[pId] = pDataMap;
          }
        }

        if (Object.keys(allProjectPhotos).length > 0) {
          finalDataToExport.projectPhotos = allProjectPhotos;
          finalDataToExport.projectPhotoData = allProjectPhotoData;
        }
      }
      
      for(const id of rateProjectIds) await assertBackupAdmin(id,actor.uid);
      Object.assign(finalDataToExport,sections);
      finalDataToExport.backupCoverage='full-project-v1';
      // Analyze export stats before encryption, without changing the backup payload.
      reportExport('packing', 'Đang đóng gói dữ liệu JSON', 'Đang thống kê danh mục và kiểm tra nội dung bản sao…');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const stats = analyzeExportData(saveScope, finalDataToExport, JSON.stringify(finalDataToExport));

      // Apply AES-GCM encryption if user toggled encryption
      if (exportEncrypt && exportPassword) {
        reportExport('packing', 'Đang mã hóa bản sao AES-256', 'Đang mã hóa dữ liệu; cần giữ nguyên cửa sổ cho đến khi hoàn tất…');
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        finalDataToExport = await encryptBackupData(finalDataToExport, exportPassword, exportHint.trim() || undefined);
        filename = filename.replace('.json', '_Encrypted.json');
      }

      reportExport('packing', 'Đang tạo tệp JSON', 'Đang chuyển dữ liệu đã kiểm tra thành nội dung tệp…');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const jsonString = JSON.stringify(finalDataToExport, null, 2);
      reportExport('saving', 'Đang lưu bản sao vào thiết bị', `Tên tệp: ${filename} · Đang ghi dữ liệu, không đóng ứng dụng…`);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      // JSON is text: use the streaming Android text bridge instead of converting the
      // whole file to Base64. Large photo backups previously exhausted WebView memory
      // and could create a visible 0 KB file on Android.
      if(getCurrentRealFirebaseUser()?.uid!==actor.uid) throw new Error('Phiên đăng nhập đã thay đổi.');
      await downloadOrShareFile(filename, jsonString, 'application/json;charset=utf-8');

      // Calculate file size
      let fileSizeStr = '';
      const bytes = jsonString.length;
      if (bytes >= 1024 * 1024) {
        fileSizeStr = `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
      } else {
        fileSizeStr = `${(bytes / 1024).toFixed(1)} KB`;
      }

      logAuditAction('BACKUP_EXPORT', `Xuất file sao lưu (${saveScope}) ${exportEncrypt ? '[AES-GCM Encrypted]' : ''}`);

      setJsonExportProgress(null);
      setExportedFileInfo({
        fileName: filename,
        fileSizeStr,
        ...stats
      });

    } catch (e) {
      reportExport('error', 'Xuất JSON chưa hoàn tất',
        e instanceof Error ? e.message : String(e));
    } finally {
      jsonExportRunningRef.current = false;
    }
  };

  // Handler for decrypting encrypted backup payloads
  const handlePerformDecryption = async () => {
    if (!canBackup || !pendingEncryptedPayload) return;
    if (!decryptPassword) {
      setDecryptError('Vui lòng nhập mật khẩu giải mã.');
      return;
    }
    try {
      setIsDecrypting(true);
      setDecryptError('');
      const decrypted = await decryptBackupData(pendingEncryptedPayload, decryptPassword);
      const fileInfo = pendingImportFileInfo;
      setPendingEncryptedPayload(null);
      setDecryptPassword('');
      setShowReencryptOptions(false);
      setNewReencryptPassword('');
      setNewReencryptHint('');
      await processImportedJsonData(decrypted, fileInfo?.name || 'Bản sao lưu đã giải mã', fileInfo?.size);
    } catch (err: any) {
      console.error('Decryption error:', err);
      setDecryptError('Mật khẩu giải mã không chính xác hoặc dữ liệu bị sửa đổi!');
    } finally {
      setIsDecrypting(false);
    }
  };

  // Handler for changing backup password (decrypt with old key -> re-encrypt with new key)
  const handleReencryptBackupPayload = async () => {
    if (!canBackup || !pendingEncryptedPayload) return;
    if (!decryptPassword) {
      setDecryptError('Vui lòng nhập mật khẩu hiện tại để giải mã.');
      return;
    }
    if (!newReencryptPassword || newReencryptPassword.length < 4) {
      setDecryptError('Mật khẩu mới phải từ 4 ký tự trở lên.');
      return;
    }
    try {
      setIsDecrypting(true);
      setDecryptError('');
      // 1. Decrypt using current password
      const decryptedData = await decryptBackupData(pendingEncryptedPayload, decryptPassword);
      
      // 2. Encrypt with new password
      const reencryptedPayload = await encryptBackupData(decryptedData, newReencryptPassword, newReencryptHint.trim() || undefined);
      
      // 3. Export new file
      let baseName = pendingImportFileInfo?.name || 'Backup_Encrypted.json';
      if (!baseName.endsWith('.json')) baseName += '.json';
      const newFileName = baseName.replace(/\.json$/i, '_NewPassword.json');
      
      const jsonString = JSON.stringify(reencryptedPayload, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      await downloadOrShareFile(newFileName, blob, 'application/json');

      logAuditAction('BACKUP_EXPORT', `Đã đổi mật khẩu mã hóa cho file sao lưu: ${newFileName}`);
      alert(`🎉 Đổi mật khẩu tệp sao lưu thành công!\n\nDữ liệu đã được giải mã bằng mật khẩu cũ và mã hóa lại bằng mật khẩu mới. Tệp mới đã được xuất với tên:\n${newFileName}`);
      
      setPendingEncryptedPayload(null);
      setDecryptPassword('');
      setNewReencryptPassword('');
      setNewReencryptHint('');
      setShowReencryptOptions(false);
    } catch (err: any) {
      console.error('Re-encryption error:', err);
      setDecryptError('Mật khẩu hiện tại không chính xác! Không thể giải mã để đổi mật khẩu mới.');
    } finally {
      setIsDecrypting(false);
    }
  };

  // 2. Process Imported JSON Data (File or Pasted Text)
  const processImportedJsonData = async (parsedData: any, fileName?: string, fileSize?: number) => {
    if (!canBackup) { alert('Chỉ ADMIN (Quản trị) được khôi phục/nhập bản sao dữ liệu dự án.'); return; }
    try {
      const candidates = extractProjectsFromImportData(parsedData);
      if (!candidates || candidates.length === 0) {
        alert('Tệp sao lưu không chứa dữ liệu công trình hợp lệ hoặc cấu trúc không được nhận diện.');
        return;
      }

      // Validate embedded catalog sections before showing the normal JSON recovery confirmation.
      for(const cand of candidates){readChildCatalogBackupProject(parsedData,cand.id);readAuxiliaryBackup(parsedData,cand.id);}

      const curList = getProjectsList();
      const pendingItems: {
        candidate: ProjectImportCandidate;
        existsLocally: boolean;
        localProjectInfo?: ProjectInfo;
        localUpdatedAt: number;
        isLocalNewer: boolean;
        isIncomingNewer: boolean;
        action: 'CREATE_PRESERVE_ID' | 'KEEP_LOCAL' | 'OVERWRITE_FILE' | 'SMART_MERGE' | 'IMPORT_AS_NEW_COPY' | 'SKIP';
      }[] = [];

      for (const cand of candidates) {
        const localMatch = curList.find(p => p.id === cand.id);
        if (!localMatch) {
          // Project does not exist locally: default to creating preserving exact original ID
          pendingItems.push({
            candidate: cand,
            existsLocally: false,
            localUpdatedAt: 0,
            isLocalNewer: false,
            isIncomingNewer: true,
            action: 'CREATE_PRESERVE_ID',
          });
        } else {
          // Project exists locally: compare timestamps
          const localUpdatedStr = localStorage.getItem(getKey('construction_updated_at', cand.id));
          const localUpdatedAt = localUpdatedStr ? parseInt(localUpdatedStr, 10) : (localMatch.updatedAt || 0);

          const isLocalNewer = localUpdatedAt > cand.updatedAt;
          const isIncomingNewer = cand.updatedAt > localUpdatedAt;

          // Default action: SMART_MERGE preserves changes from both sides
          pendingItems.push({
            candidate: cand,
            existsLocally: true,
            localProjectInfo: localMatch,
            localUpdatedAt,
            isLocalNewer,
            isIncomingNewer,
            action: 'SMART_MERGE',
          });
        }
      }

      setRestoreReview(null);
      setRestoreJournal({});
      setMultiProjectSyncState({
        fileName: fileName || 'Tệp sao lưu',
        fileSize,
        rawData: parsedData,
        items: pendingItems,
      });
    } catch (err) {
      console.error('Error analyzing backup file:', err);
      alert('Có lỗi khi phân tích dữ liệu tệp sao lưu: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const processVersionBackup = async (version: any) => {
    if (!canBackup) return;
    const actor=getCurrentRealFirebaseUser();
    if(!actor || (version.ownerUid && version.ownerUid!==actor.uid)) {
      alert('Không đúng tài khoản đã tạo bản sao lưu.');return;
    }
    // Version history uses the same ID-bound confirmation, price comparison and
    // preflight/journal as Import JSON. Never normalize a version into the current project.
    const raw=version.data;
    if(!raw || (!raw.project?.id && !raw.construction_projects_list)){
      alert('Bản sao cũ chưa xác định được ID dự án. Không tự phục hồi vào dự án đang mở.');return;
    }
    try {
      const candidates=extractProjectsFromImportData(raw);
      if(!candidates.length)throw Error('Không tìm thấy ID dự án.');
      // New owner-bound backups may recover a missing project, never an existing
      // project without server ADMIN. Ownerless old versions require exact current access.
      if(!version.ownerUid)for(const candidate of candidates)await assertBackupAdmin(candidate.id,actor.uid);
      if(raw.backupCoverage==='full-project-v1'){
        for(const candidate of candidates){
          if(!readChildCatalogBackupProject(raw,candidate.id)||!readAuxiliaryBackup(raw,candidate.id)||
            !raw[TEAM_RATE_BACKUP_KEY]?.projects?.some((record:any)=>record.projectId===candidate.id))
            throw Error('Điểm phục hồi thiếu dữ liệu bổ sung của '+candidate.name+'.');
        }
      }
      await processImportedJsonData(raw,'Điểm phục hồi · '+formatDateTime(version.timestamp));
    }catch(error){alert(error instanceof Error?error.message:String(error));}
  };

  const executeMultiProjectSync = async () => {
    if (!multiProjectSyncState || isExecutingMultiSync) return;
    setIsExecutingMultiSync(true);
    setMultiSyncProgress({ label: 'Chuẩn bị dữ liệu hiện tại…' });

    try {
      if (onFlushCurrentProject) {
        await onFlushCurrentProject();
      }

      // Firebase-only import is a manual disaster-recovery operation, never a second
      // realtime database. Business records are written through the same Firestore
      // validation/UPSERT path as normal project restore. Legacy IndexedDB is not used
      // as an intermediate source of truth. Binary photo/floor-plan data is migrated to
      // Firebase Storage before the import is considered successful.
      if (FIREBASE_ONLY_RUNTIME) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw new Error('Khôi phục bằng Firebase cần trực tuyến để kiểm tra quyền/phiên bản và tải ảnh lên Firebase Storage.');
        }
        if (!onRestoreData) throw new Error('Thiếu bộ xử lý khôi phục Firestore cho dữ liệu Firebase.');

        let firebaseList = getProjectsList();
        let createdCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        let firstImportedId: string | null = null;
        let childCatalogCreated=0,childPricesCreated=0,childProtected=0,childArchivedSkipped=0,childWeightsCreated=0,childWeightsSkipped=0;
        const actor=getCurrentRealFirebaseUser();
        if(!actor)throw Error('Cần xác minh phiên đăng nhập trước khi phục hồi danh mục/đơn giá.');

        // Preflight all selected projects before any restore write, including later
        // projects with missing team IDs. Re-read after the comparison is reviewed.
        const prepared = new Map<string,Awaited<ReturnType<typeof prepareJsonRestoreProject>>>();
        const reviewProjects:JsonRestoreReview[]=[];
        const journal:Record<string,JsonRestoreJournalEntry>={...restoreJournal};
        const recordPhase=(id:string,entry:JsonRestoreJournalEntry)=>{
          journal[id]=entry;setRestoreJournal({...journal});
        };
        for(const item of multiProjectSyncState.items){
          if(item.action==='SKIP'||item.action==='KEEP_LOCAL'||journal[item.candidate.id]?.phase==='done')continue;
          setMultiSyncProgress({label:'Đối chiếu Cloud · '+item.candidate.name});
          try{
            const plan=await prepareJsonRestoreProject(item,multiProjectSyncState.rawData,actor,journal[item.candidate.id]);
            prepared.set(item.candidate.id,plan);
            if(plan.review)reviewProjects.push(plan.review);
          }catch(error){throw Error(item.candidate.name+': '+(error instanceof Error?error.message:String(error)));}
        }
        const signature=JSON.stringify(reviewProjects);
        if(reviewProjects.length&&(!currentRestoreReview||currentRestoreReview.uid!==actor.uid||currentRestoreReview.signature!==signature)){
          setRestoreReview({scope:restoreScope,uid:actor.uid,signature,projects:reviewProjects});
          return;
        }
        if(getCurrentRealFirebaseUser()?.uid!==actor.uid)throw Error('Phiên đăng nhập đã đổi.');
        const resumedDone=Object.values<JsonRestoreJournalEntry>(journal).filter(entry=>entry.phase==='done').length;
        for(const item of multiProjectSyncState.items){
          const {candidate,action}=item;
          if(action==='SKIP'||action==='KEEP_LOCAL'){skippedCount++;continue;}
          const previous=journal[candidate.id];
          if(previous?.phase==='done')continue;
          const plan=prepared.get(candidate.id)!;
          const {savedChildCatalog,auxBackup}=plan;
          const candData=candidate.normalizedData||{};
          const targetId=previous?.targetId||(action==='IMPORT_AS_NEW_COPY'?createProjectId():candidate.id);
          let payload=plan.payload;
          const displayName=plan.displayName;
          if(action==='IMPORT_AS_NEW_COPY')payload={...payload,updatedAt:Date.now()};

          if (Array.isArray(payload.floorPlans)) {
            payload = {
              ...payload,
              floorPlans: prepareFloorPlansForBackupRestore(payload.floorPlans),
            };
          }

          if(!previous){
            if(getCurrentRealFirebaseUser()?.uid!==actor.uid)throw Error('Phiên đăng nhập đã đổi.');
            setMultiSyncProgress({ label: `Khôi phục dữ liệu · ${displayName}` });
            recordPhase(candidate.id,{uid:actor.uid,targetId,action,phase:'primary-writing'});
            await onRestoreData(payload, targetId, {
              authoritativeBackupRestore: action === 'OVERWRITE_FILE',
              sharedSettingsRestoreMode:
                action === 'OVERWRITE_FILE'
                  ? 'replace'
                  : action === 'SMART_MERGE'
                    ? 'merge-newer'
                    : (action === 'CREATE_PRESERVE_ID' || action === 'IMPORT_AS_NEW_COPY')
                      ? 'create'
                      : undefined,
            });
            recordPhase(candidate.id,{uid:actor.uid,targetId,action,phase:'primary-confirmed'});
          }
          if(savedChildCatalog){
            setMultiSyncProgress({label:'Đối chiếu & phục hồi danh mục hạng mục con còn thiếu…'});
            try{
              const result=await restoreMissingChildCatalog(savedChildCatalog,targetId,actor.uid);
              childCatalogCreated+=result.created;childPricesCreated+=result.prices;childProtected+=result.protected;childArchivedSkipped+=result.skipped;childWeightsCreated+=result.weightRestored;childWeightsSkipped+=result.weightSkipped;
            }catch(err){
              throw Error('Dữ liệu dự án đã được xử lý nhưng danh mục/đơn giá chưa phục hồi đầy đủ. Giữ cửa sổ này và dùng Tiếp tục phần còn thiếu; không ghi đè lại dữ liệu chính: '+(err instanceof Error?err.message:String(err)));
            }
          }
          if(auxBackup&&targetId===candidate.id){
            setMultiSyncProgress({label:'Phục hồi ô thanh toán, bản nháp đặt hàng và danh mục thiết bị còn thiếu…'});
            try{
              const aux=await restoreAuxiliaryBackup(auxBackup,targetId,actor.uid);
              if(aux.skippedArchived)alert(`Đã giữ nguyên các thiết bị hiện có. ${aux.skippedArchived} thiết bị đã xóa trong bản sao chỉ được lưu để đối chiếu, không tự khôi phục.`);
            }catch(err){throw Error('Dữ liệu chính đã phục hồi; dữ liệu bổ sung chưa hoàn tất. Giữ cửa sổ này và dùng Tiếp tục phần còn thiếu; không ghi đè lại dữ liệu chính: '+(err instanceof Error?err.message:String(err)));}
          }
          if (action === 'OVERWRITE_FILE') {
            setMultiSyncProgress({
              label: `Đã xác minh Cloud · ${candidate.itemCounts.defects} Defect · ${displayName}`
            });
          }

          const rawCandidatePhotosSource = candData.photos
            || (multiProjectSyncState.rawData?.projectPhotos && multiProjectSyncState.rawData.projectPhotos[candidate.id]);
          const rawCandidatePhotos: PhotoAttachment[] = Array.isArray(rawCandidatePhotosSource) ? rawCandidatePhotosSource : [];
          const candidatePhotoData = candData.photoData || candData.photoDataMap || candidate.photoData
            || (multiProjectSyncState.rawData?.projectPhotoData && multiProjectSyncState.rawData.projectPhotoData[candidate.id]);
          const authoritativePhotoSelection = action === 'OVERWRITE_FILE'
            ? selectAuthoritativeRestorePhotos(rawCandidatePhotos, payload)
            : { photos: rawCandidatePhotos, skippedParentless: [] as PhotoAttachment[] };
          const candidatePhotos = authoritativePhotoSelection.photos;
          if (authoritativePhotoSelection.skippedParentless.length > 0) {
            console.warn(
              '[JSON Restore] Skipped parentless backup media during authoritative restore:',
              authoritativePhotoSelection.skippedParentless.map((photo: any) => ({
                id: photo?.id || '',
                entityType: photo?.entityType || '',
                entityId: photo?.entityId || '',
              }))
            );
          }
          if (candidatePhotos.length > 0) {
            setMultiSyncProgress({ label: 'Chuẩn bị ảnh từ JSON…', done: 0, total: candidatePhotos.length });
            await restorePhotosFromBackup(targetId, candidatePhotos, candidatePhotoData, {
              concurrency: 2,
              onProgress: (done, total) => setMultiSyncProgress({ label: 'Chuẩn bị ảnh từ JSON…', done, total }),
            });
            setMultiSyncProgress({ label: 'Đối chiếu & đồng bộ ảnh Cloud…', done: 0, total: candidatePhotos.length });
            const photoResult = await syncProjectPhotosToCloud(targetId, {
              // During JSON restore, sync only the media selected from this backup.
              // Stale local cache entries from earlier project history must not turn a
              // valid business restore into an unrelated media repair attempt.
              photoIds: candidatePhotos.map((photo: any) => String(photo?.id || '')).filter(Boolean),
              // Read-only verification can safely run in parallel for unchanged
              // content-addressed R2 objects; actual repairs/uploads remain sequential.
              readyVerifyConcurrency: 3,
              onProgress: (done, total) => setMultiSyncProgress({ label: 'Đối chiếu & đồng bộ ảnh Cloud…', done, total }),
            });
            if (Number(photoResult.failed || 0) > 0) {
              const failedId = String(photoResult.lastErrorPhotoId || '').trim();
              const failedDetail = String(photoResult.lastError || '').trim();
              throw new Error(
                `Đồng bộ ảnh Cloud/R2 dự án ${targetId} thất bại ${photoResult.failed}/${candidatePhotos.length}`
                + (failedId ? ` · photoId=${failedId}` : '')
                + (failedDetail ? ` · ${failedDetail}` : '')
              );
            }
          }

          const floorPlansToUpload = (Array.isArray(payload.floorPlans) ? payload.floorPlans : [])
            .filter((floorPlan: any) => floorPlan?.id && floorPlanNeedsCloudUpload(floorPlan));
          let floorPlanDone = 0;
          if (floorPlansToUpload.length > 0) {
            setMultiSyncProgress({ label: 'Khôi phục ảnh mặt bằng…', done: 0, total: floorPlansToUpload.length });
          }
          for (const floorPlan of floorPlansToUpload) {
            try {
              await syncFloorPlanImageToCloud(targetId, floorPlan);
              floorPlanDone++;
              setMultiSyncProgress({ label: 'Khôi phục ảnh mặt bằng…', done: floorPlanDone, total: floorPlansToUpload.length });
            } catch (err: any) {
              const code = String(err?.code || err?.message || err);
              throw new Error(`Khôi phục ảnh mặt bằng thất bại tại floor_plans/${String(floorPlan.id)}: ${code}`);
            }
          }

          const existingIndex = firebaseList.findIndex((project) => project.id === targetId);
          const info: ProjectInfo = {
            id: targetId,
            name: displayName,
            createdAt: existingIndex >= 0 ? firebaseList[existingIndex].createdAt : 0,
            createdAtSource: existingIndex >= 0 ? firebaseList[existingIndex].createdAtSource : 'migrating',
            updatedAt: Number(payload.updatedAt || candidate.updatedAt || Date.now()),
          };
          if (existingIndex >= 0) {
            firebaseList = firebaseList.map((project, index) => index === existingIndex ? { ...project, ...info } : project);
            updatedCount++;
          } else {
            firebaseList.push(info);
            createdCount++;
          }
          if (!firstImportedId) firstImportedId = targetId;
          recordPhase(candidate.id,{uid:actor.uid,targetId,action,phase:'done'});
          // Retain completed project list/cache if a subsequent project fails.
          saveProjectsList(firebaseList);setProjects(firebaseList);
        }

        setMultiSyncProgress({ label: 'Hoàn tất & cập nhật danh sách dự án…' });
        saveProjectsList(firebaseList);
        setProjects(firebaseList);
        setMultiProjectSyncState(null);
        setRestoreReview(null);setRestoreJournal({});
        logAuditAction('BACKUP_IMPORT_FIREBASE_ONLY', `Import Firestore/Storage: mới ${createdCount}, cập nhật ${updatedCount}, bỏ qua ${skippedCount}`);
        alert(`🎉 Khôi phục dữ liệu Firebase hoàn tất!\n• Mới: ${createdCount}\n• Cập nhật/gộp: ${updatedCount}\n• Bỏ qua: ${skippedCount}${resumedDone?'\n• Đã hoàn tất trước đó: '+resumedDone:''}\n• Danh mục con bổ sung: ${childCatalogCreated} · Đơn giá bổ sung: ${childPricesCreated} · Giữ nguyên: ${childProtected}${childArchivedSkipped?' · Mục lưu trữ bỏ qua: '+childArchivedSkipped:''}${childWeightsCreated||childWeightsSkipped?'\n• Tỷ trọng bổ sung: '+childWeightsCreated+' · Giữ nguyên/cần đối chiếu: '+childWeightsSkipped:''}`);
        if (firstImportedId && onSwitchProject && firstImportedId !== activeId) {
          await onSwitchProject(firstImportedId);
          setActiveId(firstImportedId);
        }
        return;
      }

      let curList = getProjectsList();
      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let newlyCreatedFirstId: string | null = null;

      for (const item of multiProjectSyncState.items) {
        const { candidate, action } = item;
        const candData = candidate.normalizedData;

        if (action === 'SKIP' || action === 'KEEP_LOCAL') {
          skippedCount++;
          continue;
        }

        const candidatePhotos = candData.photos || (multiProjectSyncState.rawData?.projectPhotos && multiProjectSyncState.rawData.projectPhotos[candidate.id]);
        const candidatePhotoData = candData.photoData || candData.photoDataMap || candidate.photoData || (multiProjectSyncState.rawData?.projectPhotoData && multiProjectSyncState.rawData.projectPhotoData[candidate.id]);

        if (action === 'CREATE_PRESERVE_ID') {
          const targetId = candidate.id;
          if (Array.isArray(candidatePhotos)) {
            await restorePhotosFromBackup(targetId, candidatePhotos, candidatePhotoData);
          }
          await Promise.all([
            setAsyncItem(getKey('construction_project_name', targetId), candidate.name),
            setAsyncItem(getKey('construction_contractor', targetId), candidate.contractorName || ''),
            setAsyncItem(getKey('construction_inspector', targetId), candidate.inspectorName || ''),
            setAsyncItem(getKey('construction_project_location', targetId), candidate.projectLocation || candData.projectLocation || ''),
            setAsyncItem(getKey('construction_material_norms', targetId), candData.materialNorms || []),
            setAsyncItem(getKey('construction_inventory', targetId), candData.inventory || []),
            setAsyncItem(getKey('construction_work_volumes', targetId), candData.workVolumes || []),
            setAsyncItem(getKey('construction_floor_plans', targetId), candData.floorPlans || []),
            setAsyncItem(getKey('construction_defects', targetId), candData.defects || []),
            setAsyncItem(getKey('construction_room_progress', targetId), candData.roomProgressList || []),
            setAsyncItem(getKey('construction_checklist', targetId), candData.checklist || []),
            setAsyncItem(getKey('construction_crew_records', targetId), candData.crewRecords || []),
            setAsyncItem(getKey('construction_teams', targetId), candData.teams || []),
            setAsyncItem(getKey('construction_updated_at', targetId), String(candidate.updatedAt || Date.now())),
            ...(candData.tombstones ? [setAsyncItem(getKey('construction_tombstones', targetId), candData.tombstones)] : []),
          ]);

          safeSetLocalStorageItem(getKey('construction_project_name', targetId), candidate.name);
          safeSetLocalStorageItem(getKey('construction_contractor', targetId), candidate.contractorName || '');
          safeSetLocalStorageItem(getKey('construction_inspector', targetId), candidate.inspectorName || '');
          safeSetLocalStorageItem(getKey('construction_project_location', targetId), candidate.projectLocation || candData.projectLocation || '');
          safeSetLocalStorageItem(getKey('construction_updated_at', targetId), String(candidate.updatedAt || Date.now()));
          if (candData.tombstones) {
            safeSetLocalStorageItem(getKey('construction_tombstones', targetId), JSON.stringify(candData.tombstones));
          }

          if (!curList.some(p => p.id === targetId)) {
            curList.push({
              id: targetId,
              name: candidate.name,
              // A preserved-ID restore must not invent a creation time from this device.
              // Realtime Firestore metadata is the only authority for displayed createdAt.
              createdAt: 0,
              createdAtSource: 'migrating',
              updatedAt: candidate.updatedAt || Date.now()
            });
          }
          createdCount++;
          if (!newlyCreatedFirstId) newlyCreatedFirstId = targetId;
        } else if (action === 'OVERWRITE_FILE') {
          const targetId = candidate.id;
          if (Array.isArray(candidatePhotos)) {
            await restorePhotosFromBackup(targetId, candidatePhotos, candidatePhotoData);
          }
          await Promise.all([
            setAsyncItem(getKey('construction_project_name', targetId), candidate.name),
            setAsyncItem(getKey('construction_contractor', targetId), candidate.contractorName || ''),
            setAsyncItem(getKey('construction_inspector', targetId), candidate.inspectorName || ''),
            setAsyncItem(getKey('construction_project_location', targetId), candidate.projectLocation || candData.projectLocation || ''),
            setAsyncItem(getKey('construction_material_norms', targetId), candData.materialNorms || []),
            setAsyncItem(getKey('construction_inventory', targetId), candData.inventory || []),
            setAsyncItem(getKey('construction_work_volumes', targetId), candData.workVolumes || []),
            setAsyncItem(getKey('construction_floor_plans', targetId), candData.floorPlans || []),
            setAsyncItem(getKey('construction_defects', targetId), candData.defects || []),
            setAsyncItem(getKey('construction_room_progress', targetId), candData.roomProgressList || []),
            setAsyncItem(getKey('construction_checklist', targetId), candData.checklist || []),
            setAsyncItem(getKey('construction_crew_records', targetId), candData.crewRecords || []),
            setAsyncItem(getKey('construction_teams', targetId), candData.teams || []),
            setAsyncItem(getKey('construction_updated_at', targetId), String(candidate.updatedAt || Date.now())),
            ...(candData.tombstones ? [setAsyncItem(getKey('construction_tombstones', targetId), candData.tombstones)] : []),
          ]);

          safeSetLocalStorageItem(getKey('construction_project_name', targetId), candidate.name);
          safeSetLocalStorageItem(getKey('construction_contractor', targetId), candidate.contractorName || '');
          safeSetLocalStorageItem(getKey('construction_inspector', targetId), candidate.inspectorName || '');
          safeSetLocalStorageItem(getKey('construction_project_location', targetId), candidate.projectLocation || candData.projectLocation || '');
          safeSetLocalStorageItem(getKey('construction_updated_at', targetId), String(candidate.updatedAt || Date.now()));
          if (candData.tombstones) {
            safeSetLocalStorageItem(getKey('construction_tombstones', targetId), JSON.stringify(candData.tombstones));
          }

          curList = curList.map(p => p.id === targetId ? { ...p, name: candidate.name, updatedAt: candidate.updatedAt || Date.now() } : p);
          updatedCount++;

          if (targetId === activeId && onRestoreData) {
            await onRestoreData(candData, targetId);
          }
        } else if (action === 'SMART_MERGE') {
          const targetId = candidate.id;
          if (Array.isArray(candidatePhotos)) {
            await restorePhotosFromBackup(targetId, candidatePhotos, candidatePhotoData);
          }
          let localData: any = {};
          if (targetId === activeId && fullAppData) {
            localData = fullAppData;
          } else {
            const [norms, inv, vols, plans, defs, rooms, chk, crew, teams, pName, cName, iName, pLocation, uTime, tombstones] = await Promise.all([
              getAsyncItem(getKey('construction_material_norms', targetId), []),
              getAsyncItem(getKey('construction_inventory', targetId), []),
              getAsyncItem(getKey('construction_work_volumes', targetId), []),
              getAsyncItem(getKey('construction_floor_plans', targetId), []),
              getAsyncItem(getKey('construction_defects', targetId), []),
              getAsyncItem(getKey('construction_room_progress', targetId), []),
              getAsyncItem(getKey('construction_checklist', targetId), []),
              getAsyncItem(getKey('construction_crew_records', targetId), []),
              getAsyncItem(getKey('construction_teams', targetId), []),
              getAsyncItem(getKey('construction_project_name', targetId), candidate.name),
              getAsyncItem(getKey('construction_contractor', targetId), ''),
              getAsyncItem(getKey('construction_inspector', targetId), ''),
              getAsyncItem(getKey('construction_project_location', targetId), ''),
              getAsyncItem(getKey('construction_updated_at', targetId), '0'),
              getAsyncItem(getKey('construction_tombstones', targetId), {}),
            ]);
            localData = {
              projectName: pName,
              contractorName: cName,
              inspectorName: iName,
              projectLocation: pLocation,
              materialNorms: norms,
              inventory: inv,
              workVolumes: vols,
              floorPlans: plans,
              defects: defs,
              roomProgressList: rooms,
              checklist: chk,
              crewRecords: crew,
              teams,
              updatedAt: parseInt(uTime || '0', 10),
              tombstones: (tombstones && typeof tombstones === 'object' && !Array.isArray(tombstones)) ? tombstones : {}
            };
          }

          const merged = smartMergeProjectData(localData, candData);

          await Promise.all([
            setAsyncItem(getKey('construction_project_name', targetId), merged.projectName || candidate.name),
            setAsyncItem(getKey('construction_contractor', targetId), merged.contractorName || ''),
            setAsyncItem(getKey('construction_inspector', targetId), merged.inspectorName || ''),
            setAsyncItem(getKey('construction_project_location', targetId), merged.projectLocation || ''),
            setAsyncItem(getKey('construction_material_norms', targetId), merged.materialNorms || []),
            setAsyncItem(getKey('construction_inventory', targetId), merged.inventory || []),
            setAsyncItem(getKey('construction_work_volumes', targetId), merged.workVolumes || []),
            setAsyncItem(getKey('construction_floor_plans', targetId), merged.floorPlans || []),
            setAsyncItem(getKey('construction_defects', targetId), merged.defects || []),
            setAsyncItem(getKey('construction_room_progress', targetId), merged.roomProgressList || []),
            setAsyncItem(getKey('construction_checklist', targetId), merged.checklist || []),
            setAsyncItem(getKey('construction_crew_records', targetId), merged.crewRecords || []),
            setAsyncItem(getKey('construction_teams', targetId), merged.teams || []),
            setAsyncItem(getKey('construction_updated_at', targetId), String(merged.updatedAt || Date.now())),
            ...(merged.tombstones ? [setAsyncItem(getKey('construction_tombstones', targetId), merged.tombstones)] : []),
          ]);

          safeSetLocalStorageItem(getKey('construction_project_name', targetId), merged.projectName || candidate.name);
          safeSetLocalStorageItem(getKey('construction_contractor', targetId), merged.contractorName || '');
          safeSetLocalStorageItem(getKey('construction_inspector', targetId), merged.inspectorName || '');
          safeSetLocalStorageItem(getKey('construction_project_location', targetId), merged.projectLocation || '');
          safeSetLocalStorageItem(getKey('construction_updated_at', targetId), String(merged.updatedAt || Date.now()));
          if (merged.tombstones) {
            safeSetLocalStorageItem(getKey('construction_tombstones', targetId), JSON.stringify(merged.tombstones));
          }

          curList = curList.map(p => p.id === targetId ? { ...p, name: merged.projectName || candidate.name, updatedAt: merged.updatedAt || Date.now() } : p);
          updatedCount++;

          if (targetId === activeId && onRestoreData) {
            await onRestoreData(merged, targetId);
          }
        } else if (action === 'IMPORT_AS_NEW_COPY') {
          const newTargetId = createProjectId();
          const copyName = `${candidate.name} (Bản sao nhập)`;
          await Promise.all([
            setAsyncItem(getKey('construction_project_name', newTargetId), copyName),
            setAsyncItem(getKey('construction_contractor', newTargetId), candidate.contractorName || ''),
            setAsyncItem(getKey('construction_inspector', newTargetId), candidate.inspectorName || ''),
            setAsyncItem(getKey('construction_project_location', newTargetId), candidate.projectLocation || candData.projectLocation || ''),
            setAsyncItem(getKey('construction_material_norms', newTargetId), candData.materialNorms || []),
            setAsyncItem(getKey('construction_inventory', newTargetId), candData.inventory || []),
            setAsyncItem(getKey('construction_work_volumes', newTargetId), candData.workVolumes || []),
            setAsyncItem(getKey('construction_floor_plans', newTargetId), candData.floorPlans || []),
            setAsyncItem(getKey('construction_defects', newTargetId), candData.defects || []),
            setAsyncItem(getKey('construction_room_progress', newTargetId), candData.roomProgressList || []),
            setAsyncItem(getKey('construction_checklist', newTargetId), candData.checklist || []),
            setAsyncItem(getKey('construction_crew_records', newTargetId), candData.crewRecords || []),
            setAsyncItem(getKey('construction_teams', newTargetId), candData.teams || []),
            setAsyncItem(getKey('construction_updated_at', newTargetId), String(Date.now())),
            ...(candData.tombstones ? [setAsyncItem(getKey('construction_tombstones', newTargetId), candData.tombstones)] : []),
          ]);

          safeSetLocalStorageItem(getKey('construction_project_name', newTargetId), copyName);
          safeSetLocalStorageItem(getKey('construction_contractor', newTargetId), candidate.contractorName || '');
          safeSetLocalStorageItem(getKey('construction_inspector', newTargetId), candidate.inspectorName || '');
          safeSetLocalStorageItem(getKey('construction_project_location', newTargetId), candidate.projectLocation || candData.projectLocation || '');
          safeSetLocalStorageItem(getKey('construction_updated_at', newTargetId), String(Date.now()));
          if (candData.tombstones) {
            safeSetLocalStorageItem(getKey('construction_tombstones', newTargetId), JSON.stringify(candData.tombstones));
          }

          curList.push({
            id: newTargetId,
            name: copyName,
            // This is a genuinely new project ID; Firestore assigns its immutable
            // creation time via serverTimestamp() when metadata is first uploaded.
            createdAt: 0,
            createdAtSource: 'migrating',
            updatedAt: Date.now()
          });
          createdCount++;
          if (!newlyCreatedFirstId) newlyCreatedFirstId = newTargetId;
        }
      }

      saveProjectsList(curList);
      setProjects(curList);
      setMultiProjectSyncState(null);

      const summaryParts: string[] = [];
      if (createdCount > 0) summaryParts.push(`Thêm mới ${createdCount} dự án (Bảo toàn ID gốc)`);
      if (updatedCount > 0) summaryParts.push(`Đồng bộ / Cập nhật ${updatedCount} dự án`);
      if (skippedCount > 0) summaryParts.push(`Giữ nguyên ${skippedCount} dự án`);

      const summaryMsg = `🎉 Đồng bộ & Nhập hoàn tất!\n• ${summaryParts.join('\n• ')}`;
      alert(summaryMsg);

      if (newlyCreatedFirstId && (!curList.some(p => p.id === activeId) || createdCount === 1)) {
        if (confirm(`Bạn có muốn chuyển sang xem dự án vừa thêm ("${curList.find(p => p.id === newlyCreatedFirstId)?.name}") ngay không?`)) {
          await handleSwitchProject(newlyCreatedFirstId);
        }
      }
    } catch (err) {
      console.error('Multi project sync error:', err);
      setRestoreReview(null);
      alert('Lỗi khi đồng bộ dự án: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsExecutingMultiSync(false);
      setMultiSyncProgress(null);
    }
  };

  const executeFullReplaceRestore = async () => {
    if (!multiProjectSyncState) return;
    if (FIREBASE_ONLY_RUNTIME) {
      alert('Chế độ Firebase không cho phép khôi phục thay thế toàn bộ theo cách xóa cơ sở dữ liệu cục bộ. Hãy dùng Nhập/Gộp thông minh; dữ liệu trên đám mây chỉ được đánh dấu xóa hoặc di chuyển bằng quy trình sao lưu + chạy thử (dry-run) + xác minh riêng.');
      return;
    }
    const candidates = multiProjectSyncState.items.map(it => it.candidate);
    const count = candidates.length;

    const confirm = await confirmAsync(
      `⚠️ CẢNH BÁO KHÔI PHỤC TOÀN BỘ & THAY THẾ:\n\n` +
      `Thao tác này sẽ:\n` +
      `1. XÓA HOÀN TOÀN các dự án hiện có trên máy không nằm trong tệp sao lưu này.\n` +
      `2. Ghi đè toàn bộ dữ liệu của ${count} dự án trong tệp sao lưu vào máy.\n` +
      `3. Đồng bộ danh sách dự án khớp 100% với tệp sao lưu.\n\n` +
      `Bạn có chắc chắn muốn thực hiện Khôi Phục Thay Thế không?`
    );
    if (!confirm) return;

    try {
      setIsExecutingMultiSync(true);
      const curList = getProjectsList();
      const incomingIds = new Set(candidates.map(c => c.id));
      
      // Atomic snapshot for rollback if operation fails
      const preSnapshot = await getAllStorageData();
      const preProjectsList = [...curList];

      try {
        // 1. Dynamic key cleanup for obsolete local projects not in incoming backup
        const obsoleteProjects = curList.filter(p => !incomingIds.has(p.id));
        for (const p of obsoleteProjects) {
          const keysToRemove = await getProjectStorageKeys(p.id);
          for (const k of keysToRemove) {
            localStorage.removeItem(k);
            await removeAsyncItem(k);
          }
          await deleteProjectPhotos(p.id);
        }

        // 2. Write all incoming projects data with exact original ID using normalizedData
        const newProjectsList: ProjectInfo[] = [];
        let activeRestoredData: any = null;

        for (const cand of candidates) {
          const candData = cand.normalizedData || {};
          const targetId = cand.id;

          const candidatePhotos = candData.photos || (multiProjectSyncState.rawData?.projectPhotos && multiProjectSyncState.rawData.projectPhotos[cand.id]);
          const candidatePhotoData = candData.photoData || candData.photoDataMap || cand.photoData || (multiProjectSyncState.rawData?.projectPhotoData && multiProjectSyncState.rawData.projectPhotoData[cand.id]);

          if (Array.isArray(candidatePhotos)) {
            await restorePhotosFromBackup(targetId, candidatePhotos, candidatePhotoData);
          }

          await Promise.all([
            setAsyncItem(getKey('construction_project_name', targetId), candData.projectName || cand.name),
            setAsyncItem(getKey('construction_contractor', targetId), candData.contractorName || ''),
            setAsyncItem(getKey('construction_inspector', targetId), candData.inspectorName || ''),
            setAsyncItem(getKey('construction_material_norms', targetId), candData.materialNorms || []),
            setAsyncItem(getKey('construction_inventory', targetId), candData.inventory || []),
            setAsyncItem(getKey('construction_work_volumes', targetId), candData.workVolumes || []),
            setAsyncItem(getKey('construction_floor_plans', targetId), candData.floorPlans || []),
            setAsyncItem(getKey('construction_defects', targetId), candData.defects || []),
            setAsyncItem(getKey('construction_room_progress', targetId), candData.roomProgressList || []),
            setAsyncItem(getKey('construction_checklist', targetId), candData.checklist || []),
            setAsyncItem(getKey('construction_crew_records', targetId), candData.crewRecords || []),
            setAsyncItem(getKey('construction_teams', targetId), candData.teams || []),
            setAsyncItem(getKey('construction_updated_at', targetId), String(candData.updatedAt || Date.now())),
            ...(candData.tombstones ? [setAsyncItem(getKey('construction_tombstones', targetId), candData.tombstones)] : []),
          ]);

          safeSetLocalStorageItem(getKey('construction_project_name', targetId), candData.projectName || cand.name);
          safeSetLocalStorageItem(getKey('construction_contractor', targetId), candData.contractorName || '');
          safeSetLocalStorageItem(getKey('construction_inspector', targetId), candData.inspectorName || '');
          safeSetLocalStorageItem(getKey('construction_updated_at', targetId), String(candData.updatedAt || Date.now()));
          if (candData.tombstones) {
            safeSetLocalStorageItem(getKey('construction_tombstones', targetId), JSON.stringify(candData.tombstones));
          }

          const resolvedUpdatedAt = candData.updatedAt || Date.now();

          newProjectsList.push({
            id: targetId,
            name: candData.projectName || cand.name,
            // Full restore replaces local data only. Do not restore/fabricate the
            // display creation date; the same projectId must re-read it from Cloud.
            createdAt: 0,
            createdAtSource: 'migrating',
            updatedAt: resolvedUpdatedAt
          });

          if (targetId === activeId) {
            activeRestoredData = candData;
          }
        }

        saveProjectsList(newProjectsList);
        setProjects(newProjectsList);
        setMultiProjectSyncState(null);

        // If active project is not in new list, switch to first project
        const nextActiveId = newProjectsList.some(p => p.id === activeId) ? activeId! : newProjectsList[0]?.id;
        if (nextActiveId && nextActiveId !== activeId) {
          await handleSwitchProject(nextActiveId);
        } else if (activeRestoredData && onRestoreData && activeId) {
          await onRestoreData(activeRestoredData, activeId);
        }

        logAuditAction('FULL_RESTORE_REPLACE', `Khôi phục thay thế toàn bộ ${count} dự án từ tệp sao lưu`);
        alert(`🎉 Khôi phục hoàn tất! Đã thay thế toàn bộ hệ thống bằng ${count} dự án trong tệp sao lưu.`);
      } catch (innerErr) {
        // Rollback state from preSnapshot on failure
        console.error('Full replace restore failed, rolling back to original state:', innerErr);
        saveProjectsList(preProjectsList);
        setProjects(preProjectsList);

        // Remove any keys created during failed restore that were not present in preSnapshot
        const postKeys = await getStorageKeys();
        const preKeysSet = new Set(Object.keys(preSnapshot));
        for (const k of postKeys) {
          if (!preKeysSet.has(k)) {
            localStorage.removeItem(k);
            await removeAsyncItem(k);
          }
        }

        // Restore all original keys and values from preSnapshot
        for (const k of Object.keys(preSnapshot)) {
          const val = preSnapshot[k];
          if (val !== undefined && val !== null) {
            safeSetLocalStorageItem(k, typeof val === 'string' ? val : JSON.stringify(val));
            await setAsyncItem(k, val);
          }
        }
        throw innerErr;
      }
    } catch (err: any) {
      console.error('Full replace restore error:', err);
      alert('Lỗi khi khôi phục thay thế: ' + (err?.message || err));
    } finally {
      setIsExecutingMultiSync(false);
    }
  };

  const handleImportJsonForScope = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canBackup) { e.target.value = ''; return; }
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        let resultString = event.target?.result as string;
        if (resultString && resultString.startsWith('data:text/json')) {
          const commaIndex = resultString.indexOf(',');
          if (commaIndex !== -1) {
            resultString = decodeURIComponent(resultString.substring(commaIndex + 1));
          }
        }
        const parsedData = JSON.parse(resultString);

        // Check if file is AES-GCM Encrypted
        if (isEncryptedBackup(parsedData)) {
          setPendingEncryptedPayload(parsedData as EncryptedBackupContainer);
          setPendingImportFileInfo({ name: file.name, size: file.size });
          setDecryptPassword('');
          setDecryptError('');
          return;
        }

        await processImportedJsonData(parsedData, file.name, file.size);
      } catch (err) {
        console.error("JSON parse error:", err);
        alert('Tệp JSON không hợp lệ hoặc bị hỏng!');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRestoreFromPastedJson = async () => {
    if (!canBackup) return;
    if (!pasteValue.trim()) return;
    try {
      let resultString = pasteValue.trim();
      if (resultString.startsWith('data:text/json')) {
        const commaIndex = resultString.indexOf(',');
        if (commaIndex !== -1) {
          resultString = decodeURIComponent(resultString.substring(commaIndex + 1));
        }
      }
      const parsedData = JSON.parse(resultString);
      const byteLen = new Blob([resultString]).size;

      // Check if encrypted
      if (isEncryptedBackup(parsedData)) {
        setPendingEncryptedPayload(parsedData as EncryptedBackupContainer);
        setPendingImportFileInfo({ name: 'Nội dung dán mã hóa', size: byteLen });
        setDecryptPassword('');
        setDecryptError('');
        setPasteValue('');
        setShowPasteArea(false);
        return;
      }

      await processImportedJsonData(parsedData, 'Nội dung dán trực tiếp', byteLen);
      setPasteValue('');
      setShowPasteArea(false);
    } catch (err) {
      alert('Nội dung dán không phải là định dạng JSON hợp lệ!');
    }
  };

  // 3. Cloud backup is always scoped to the active project. Multi-project scope is
  // intentionally reserved for explicit JSON export so it cannot be confused with
  // Firebase realtime/Drive behavior.
  const handleCreateCloudBackup = async () => {
    if (!canBackup) return;
    try {
      setIsSavingCloudBackup(true);
      setCloudStatusMsg(null);

      const scopeData = await getStorageDataForScope('active');
      const items = Object.keys(scopeData).map(k => ({ key: k, value: scopeData[k] }));
      const curName = projects.find(p => p.id === activeId)?.name || 'Dự án hiện tại';
      const scopeLabel = `Dự án "${curName}"`;

      const defaultName = cloudBackupName.trim() || `Sao lưu ${scopeLabel} (${formatDateTime(new Date())})`;
      await saveCloudBackup(defaultName, items);
      
      setCloudBackupName('');
      setCloudStatusMsg({ type: 'success', text: '🎉 Đã tạo bản sao lưu đám mây.' });
      await fetchCloudBackups();
    } catch (err) {
      setCloudStatusMsg({ type: 'error', text: 'Lỗi sao lưu đám mây: ' + (err instanceof Error ? err.message : String(err)) });
    } finally {
      setIsSavingCloudBackup(false);
    }
  };

  // Restore Cloud Backup
  
  const handleViewCloudBackupStats = (b: any) => {
    if (!canBackup) return;
    const payload = getCloudPayload(b);
    if (!payload) {
      alert('Không thể đọc dữ liệu chi tiết của bản lưu này.');
      return;
    }
    const stats = analyzeImportData(payload);
    setExportedFileInfo({
      title: 'Chi tiết bản sao lưu đám mây',
      fileName: b.backupName,
      fileSizeStr: formatDateTime(b.createdAt),
      projectsExported: stats.projectsImported,
      categoriesExported: stats.categoriesImported,
      imageStats: stats.imageStats,
      isFullBackup: stats.isFullBackup,
    });
  };

  const handleRestoreCloudBackup = async (backup: CloudBackupRecord) => {
    if (!canBackup) return;
    const payload = getCloudPayload(backup);
    if (!payload) {
      alert('Không thể đọc dữ liệu từ bản sao lưu đám mây này.');
      return;
    }
    await processImportedJsonData(payload, backup.backupName);
  };

  // Delete Cloud Backup
  const handleDeleteCloudBackup = async (b: { id: string; name: string }) => {
    if (!canBackup) return;
    setDeletingCloudBackupTarget(b);
  };

  const executeDeleteCloudBackup = async () => {
    if (!canBackup) return;
    if (!deletingCloudBackupTarget) return;
    try {
      await deleteCloudBackup(deletingCloudBackupTarget.id);
      await fetchCloudBackups();
    } catch (err) {
      alert('Lỗi xóa bản sao lưu: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDeletingCloudBackupTarget(null);
    }
  };

  // Upload Active Project to Cloud (Sync Code)
  const handleUploadActiveProjectToCloud = async () => {
    if (!canManage) { setCloudStatusMsg({ type: 'error', text: 'Chỉ ADMIN được chạy đồng bộ thủ công toàn dự án.' }); return; }
    try {
      setIsSyncingCurrentProject(true);
      setCloudStatusMsg(null);
      const curId = getActiveProjectId();
      const currentProj = projects.find(p => p.id === curId) || { id: curId, name: 'Dự án hiện tại' };

      if (onFlushCurrentProject) await onFlushCurrentProject();

      // FIREBASE_ONLY_PROJECT_MANAGER_CLOUD_FIRST:
      // Manual sync must never rebuild Cloud from the legacy localforage business dump.
      // The active React state is already hydrated/reconciled by Firestore realtime/cache,
      // so use it directly. Legacy mode keeps the old backup-storage path.
      let normalized: any;
      let statsSource: any;
      if (FIREBASE_ONLY_RUNTIME) {
        if (!fullAppData) throw new Error('Thiếu trạng thái Firestore trực tiếp đã xác minh; từ chối đồng bộ từ bộ nhớ đệm dữ liệu cũ.');
        normalized = normalizeImportedData({
          ...fullAppData,
          projectName: fullAppData.projectName || currentProj.name,
        }, curId);
        statsSource = {
          schemaVersion: 4,
          project: { id: curId, name: normalized.projectName || currentProj.name },
          data: normalized,
        };
      } else {
        const projData = await getStorageDataForScope('active');
        normalized = normalizeImportedData(projData, curId);
        statsSource = projData;
      }

      await saveProjectToCloud({
        id: curId,
        name: normalized.projectName || currentProj.name,
        contractorName: normalized.contractorName || '',
        inspectorName: normalized.inspectorName || '',
        projectLocation: normalized.projectLocation || '',
        syncCode: curId.toUpperCase().slice(0, 8),
        payload: normalized
      });

      const jsonString = JSON.stringify(normalized);
      const stats = analyzeExportData('active', statsSource, jsonString);
      setCloudStatusMsg({ 
        type: 'success', 
        text: `✅ Đã đẩy dự án "${normalized.projectName || currentProj.name}" lên Cloud! Mã Sync: ${curId}`,
        stats 
      });
    } catch (err) {
      setCloudStatusMsg({ type: 'error', text: 'Lỗi đồng bộ đám mây: ' + (err instanceof Error ? err.message : String(err)) });
    } finally {
      setIsSyncingCurrentProject(false);
    }
  };

  // Pull Project from Cloud via Sync Code
  const handlePullProjectFromCloud = async () => {
    if (!canManage) return;
    if (!cloudSyncCodeInput.trim()) return;
    const targetId = cloudSyncCodeInput.trim();
    try {
      setIsSyncingCurrentProject(true);
      setCloudStatusMsg(null);
      const rec = await fetchProjectFromCloud(targetId);
      if (!rec) {
        alert('Không tìm thấy dự án trên đám mây với mã này!');
        return;
      }

      const cloudPayload = getCloudPayload(rec) as any;
      if (cloudPayload) {
        const pid = rec.id;
        const pName = cloudPayload.projectName || rec.name || 'Dự án mới';
        const pContractor = cloudPayload.contractorName || '';
        const pInspector = cloudPayload.inspectorName || '';
        let fallbackUpdatedAt = 0;
        const scanArray = (arr: any[]) => {
          if (!Array.isArray(arr)) return;
          for (const item of arr) {
            if (item && typeof item === 'object') {
              const t = parseLegacyTimestamp(item.updatedAt || item.date, 0);
              if (t > fallbackUpdatedAt) fallbackUpdatedAt = t;
            }
          }
        };
        scanArray(cloudPayload.materialNorms);
        scanArray(cloudPayload.inventory);
        scanArray(cloudPayload.workVolumes);
        scanArray(cloudPayload.floorPlans);
        scanArray(cloudPayload.defects);
        scanArray(cloudPayload.roomProgressList);
        scanArray(cloudPayload.checklist);
        scanArray(cloudPayload.crewRecords);
        scanArray(cloudPayload.teams);

        const pUpdatedAt = String(cloudPayload.updatedAt || fallbackUpdatedAt);

        // Metadata is only a lightweight UI/index cache. In Firebase-only, business
        // collections must hydrate from Firestore persistent cache/realtime after switch.
        localStorage.setItem(getKey('construction_project_name', pid), pName);
        localStorage.setItem(getKey('construction_contractor', pid), pContractor);
        localStorage.setItem(getKey('construction_inspector', pid), pInspector);
        localStorage.setItem(getKey('construction_updated_at', pid), pUpdatedAt);

        // FIREBASE_ONLY_PULL_METADATA_ONLY: never materialize Cloud business arrays into
        // localforage/IndexedDB because that would recreate a second business database.
        if (!FIREBASE_ONLY_RUNTIME) {
          await Promise.all([
            setAsyncItem(getKey('construction_project_name', pid), pName),
            setAsyncItem(getKey('construction_contractor', pid), pContractor),
            setAsyncItem(getKey('construction_inspector', pid), pInspector),
            setAsyncItem(getKey('construction_material_norms', pid), cloudPayload.materialNorms || []),
            setAsyncItem(getKey('construction_inventory', pid), cloudPayload.inventory || []),
            setAsyncItem(getKey('construction_work_volumes', pid), cloudPayload.workVolumes || []),
            setAsyncItem(getKey('construction_floor_plans', pid), cloudPayload.floorPlans || []),
            setAsyncItem(getKey('construction_defects', pid), cloudPayload.defects || []),
            setAsyncItem(getKey('construction_room_progress', pid), cloudPayload.roomProgressList || []),
            setAsyncItem(getKey('construction_checklist', pid), cloudPayload.checklist || []),
            setAsyncItem(getKey('construction_crew_records', pid), cloudPayload.crewRecords || []),
            setAsyncItem(getKey('construction_teams', pid), cloudPayload.teams || []),
            setAsyncItem(getKey('construction_updated_at', pid), pUpdatedAt),
          ]);
        }
        
        const curList = getProjectsList();
        if (!curList.some(p => p.id === pid)) {
          curList.push({
            id: pid,
            name: pName,
            createdAt: 0,
            createdAtSource: 'migrating',
            updatedAt: Number(pUpdatedAt || 0),
          });
          saveProjectsList(curList);
        }
        
        setActiveProject(pid);
        alert(`🎉 Tải dữ liệu dự án "${pName}" từ đám mây thành công! Ứng dụng sẽ tự động tải lại.`);
        window.location.reload();
      }
    } catch (err) {
      alert('Lỗi tải dự án đám mây: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsSyncingCurrentProject(false);
    }
  };

  // Google Drive Sync Up
  const handleDriveSyncUpAction = async () => {
    if (!canManage || !onDriveSyncUpAll) return;
    try {
      setIsDriveSyncing(true);
      const res = await onDriveSyncUpAll();
      if (res.success) {
        setCloudStatusMsg({ type: 'success', text: '✅ Đã lưu và đồng bộ toàn bộ lên Google Drive thành công!' });
      } else {
        setCloudStatusMsg({ type: 'error', text: 'Lỗi Google Drive: ' + (res.error || res.message || 'Chưa đăng nhập Google') });
      }
    } catch (e) {
      setCloudStatusMsg({ type: 'error', text: 'Lỗi đồng bộ Google Drive: ' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setIsDriveSyncing(false);
    }
  };

  // Google Drive Sync Down
  const handleDriveSyncDownAction = async () => {
    if (!canManage || !onDriveSyncDownAll) return;
    try {
      setIsDriveSyncing(true);
      const res = await onDriveSyncDownAll();
      if (res.success) {
        alert('🎉 Tải dữ liệu mới từ Google Drive thành công!');
        window.location.reload();
      } else {
        setCloudStatusMsg({ type: 'error', text: 'Lỗi tải từ Drive: ' + (res.error || res.message || 'Chưa đăng nhập Google') });
      }
    } catch (e) {
      setCloudStatusMsg({ type: 'error', text: 'Lỗi tải từ Google Drive: ' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setIsDriveSyncing(false);
    }
  };

  const handleSwitchProject = async (id: string) => {
    if (id === activeId || switchingProjectId) return;
    setSwitchingProjectId(id);
    try {
      if (onSwitchProject) {
        await onSwitchProject(id);
        setActiveId(id);
        onClose();
      } else {
        setActiveProject(id);
        window.location.reload();
      }
    } catch (error) {
      // Keep the existing project/modal if a pending draft cannot be saved.
      setErrorMessage('Chưa chuyển dự án: ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setSwitchingProjectId(null);
    }
  };

  const handleStartRename = (proj: ProjectInfo, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canManage) return;
    setEditingProjectId(proj.id);
    setEditingProjectName(proj.name);
  };

  const handleSaveRename = async (id: string) => {
    if (!canManage || !editingProjectName.trim()) return;
    const trimmed = editingProjectName.trim();
    const now = Date.now();
    const updated = projects.map(p => p.id === id ? { ...p, name: trimmed, updatedAt: now } : p);
    saveProjectsList(updated);
    setProjects(updated);
    saveProjectMetadataToCloud(id, trimmed).catch((err) => console.warn('Rename project cloud sync warning:', err));

    safeSetLocalStorageItem(`construction_project_name_${id}`, trimmed);
    if (id === 'default') {
      safeSetLocalStorageItem('construction_project_name', trimmed);
    }

    setEditingProjectId(null);
    if (id === activeId) {
      if (onFlushCurrentProject) {
        await onFlushCurrentProject();
      }
      if (onSwitchProject) {
        await onSwitchProject(id);
      } else {
        window.location.reload();
      }
    }
  };

  const handleCreateProject = async () => {
    if (!canManage || !newProjectName.trim()) return;
    try {
      if (onFlushCurrentProject) {
        await onFlushCurrentProject();
      }
      const now = Date.now();
      const trimmedName = newProjectName.trim();
      const duplicateNameProject = projects.find((project) =>
        normalizeProjectNameForDuplicate(project.name) === normalizeProjectNameForDuplicate(trimmedName)
      );
      if (duplicateNameProject) {
        setErrorMessage(
          `Đã có dự án “${duplicateNameProject.name}” với ID ${shortProjectId(duplicateNameProject.id)}. ` +
          `Không tạo thêm projectId mới cùng tên. Hãy mở dự án hiện có hoặc dùng công cụ So sánh & hợp nhất nếu đây là dữ liệu bị tách.`
        );
        return;
      }
      const newProjectId = createProjectId();
      const newProject: ProjectInfo = {
        id: newProjectId,
        name: trimmedName,
        // Do not fabricate the displayed creation date locally. Firestore writes
        // serverTimestamp() and the realtime project index fills this value back in.
        createdAt: 0,
        createdAtSource: 'migrating',
        updatedAt: now,
      };

      let templateSourceData: any = duplicateFromCurrent ? fullAppData : null;
      let templateSourceStructure: any = undefined;
      const selectedTemplateProjectId = duplicateFromCurrent ? (templateSourceProjectId || activeId) : '';
      if (duplicateFromCurrent && selectedTemplateProjectId) {
        if (selectedTemplateProjectId !== activeId) {
          const sourceRecord = await fetchProjectFromCloud(selectedTemplateProjectId, { serverOnly: true });
          if (!sourceRecord) throw new Error('Không đọc được dự án nguồn để tạo mẫu.');
          templateSourceData = getCloudPayload(sourceRecord);
        }
        const sourceShared = await fetchProjectSharedSettingsSnapshot(selectedTemplateProjectId, true).catch(() => null);
        templateSourceStructure = sourceShared?.structure;
      }
      const sourceContractor = duplicateFromCurrent ? String(templateSourceData?.contractorName || '') : '';
      const sourceInspector = duplicateFromCurrent ? String(templateSourceData?.inspectorName || '') : '';
      const sourceLocation = duplicateFromCurrent ? String(templateSourceData?.projectLocation || '') : '';
      let hadQuotaIssue = false;

      if (FIREBASE_ONLY_RUNTIME) {
        // FIREBASE_ONLY_TEMPLATE_CLONE_CLOUD_FIRST:
        // New projects are created in Firestore first. The optional copy is a TEMPLATE
        // copy only, matching the UI text: norms + room list + checklist. Operational
        // stock/transactions, volumes, floor plans, defects, manpower and media are NOT
        // cloned accidentally, and no business array is written to localforage.
        if (duplicateFromCurrent) {
          if (!templateSourceData) throw new Error('Thiếu dữ liệu dự án nguồn để sao chép mẫu.');
          if(linkedChildCatalogRefs(templateSourceData).length)throw Error('Mẫu có liên kết danh mục hạng mục con. Chưa hỗ trợ ánh xạ sang dự án mới; không tạo bản sao thiếu dữ liệu.');
          const sourceActor=getCurrentRealFirebaseUser();
          if(sourceActor&&selectedTemplateProjectId){
            const catalog=await readChildCatalogBackup(selectedTemplateProjectId,sourceActor.uid);
            if(catalog.items.length||catalog.rates.length||catalog.progressWeights?.length)throw Error('Mẫu có danh mục hạng mục con/đơn giá. Chưa hỗ trợ ánh xạ sang dự án mới.');
          }
          const resetLifecycle = (item: any) => ({
            ...item,
            revision: 1,
            createdAt: now,
            updatedAt: now,
            deleted: false,
            deletedAt: null,
            deletedByUid: null,
            deletedBy: null,
          });
          const templateFloorPlans = (Array.isArray(templateSourceData.floorPlans) ? templateSourceData.floorPlans : []).map((plan: any) => ({
            id: plan.id,
            floorName: plan.floorName,
            order: plan.order,
            structureGroupId: templateCopyOptions.structure ? plan.structureGroupId : undefined,
            imageUrl: '',
            uploadedAt: '',
            revision: 1,
            createdAt: now,
            updatedAt: now,
            deleted: false,
            deletedAt: null,
            deletedByUid: null,
            deletedBy: null,
          }));
          const templateRooms = (Array.isArray(templateSourceData.roomProgressList) ? templateSourceData.roomProgressList : []).map((room: any) => resetLifecycle({
            ...room,
            frameStatus: 'Chưa làm',
            boardStatus: 'Chưa làm',
            frameInspectionStatus: 'Chưa nghiệm thu',
            boardInspectionStatus: 'Chưa nghiệm thu',
            inspectionStatus: 'Chưa nghiệm thu',
            inspectorName: '',
            notes: '',
            assignedTeam: templateCopyOptions.teams ? (room.assignedTeam || '') : '',
            teamId: templateCopyOptions.teams ? (room.teamId || '') : '',
            targetFrameDate: undefined,
            targetBoardDate: undefined,
            subItems: Array.isArray(room.subItems) ? room.subItems.map((sub: any) => ({
              ...sub,
              status: 'Chưa làm',
              inspectionStatus: 'Chưa nghiệm thu',
              targetDate: undefined,
              assignedTeam: templateCopyOptions.teams ? (sub.assignedTeam || '') : '',
              teamId: templateCopyOptions.teams ? (sub.teamId || '') : '',
            })) : [],
          }));
          const templateChecklist = (Array.isArray(templateSourceData.checklist) ? templateSourceData.checklist : []).map((item: any) => resetLifecycle({
            ...item,
            status: 'pending',
            dueDate: undefined,
            notes: '',
            inspectedBy: '',
            inspectedAt: undefined,
            teamId: templateCopyOptions.teams ? (item.teamId || '') : '',
          }));
          const templateWorkVolumes = (Array.isArray(templateSourceData.workVolumes) ? templateSourceData.workVolumes : []).map((work: any) => resetLifecycle({
            ...work,
            planned: 0,
            actual: 0,
            unitPrice: 0,
            status: 'Chưa thi công',
            dueDate: undefined,
          }));
          const templateTeams = (Array.isArray(templateSourceData.teams) ? templateSourceData.teams : []).map((team: any) => resetLifecycle({
            ...team,
          }));
          const templatePayload = {
            projectName: trimmedName,
            contractorName: sourceContractor,
            inspectorName: sourceInspector,
            projectLocation: sourceLocation,
            materialNorms: templateCopyOptions.materialNorms ? (Array.isArray(templateSourceData.materialNorms) ? templateSourceData.materialNorms : []).map(resetLifecycle) : [],
            inventory: [],
            workVolumes: templateCopyOptions.workVolumes ? templateWorkVolumes : [],
            // Preserve floor IDs/names so copied room references remain valid, but do
            // not copy any floor-plan binary/Storage/Drive pointer into the new project.
            floorPlans: templateCopyOptions.structure ? templateFloorPlans : [],
            defects: [],
            roomProgressList: templateCopyOptions.structure ? templateRooms : [],
            checklist: templateCopyOptions.checklist ? templateChecklist : [],
            crewRecords: [],
            teams: templateCopyOptions.teams ? templateTeams : [],
            updatedAt: now,
          };
          await saveProjectToCloud({
            id: newProjectId,
            name: trimmedName,
            contractorName: sourceContractor,
            inspectorName: sourceInspector,
            projectLocation: sourceLocation,
            syncCode: newProjectId.slice(0, 8).toUpperCase(),
            payload: templatePayload,
          });
          if (templateCopyOptions.structure && templateSourceStructure) {
            await saveProjectSharedSettings(newProjectId, { structure: templateSourceStructure });
          }
        } else {
          await saveProjectMetadataToCloud(newProjectId, trimmedName, {
            contractorName: '',
            inspectorName: '',
            projectLocation: '',
          });
        }
      } else {
        if (duplicateFromCurrent) {
          const activeSuffix = activeId === 'default' ? '' : `_${activeId}`;
          const newSuffix = `_${newProjectId}`;
          const keysToCopy: string[] = [];

          // Legacy-only compatibility: copy from localStorage/localforage.
          const allKeys = await getStorageKeys();
          const allStorage = await getAllStorageData();

          allKeys.forEach(k => {
            if (k && k.startsWith('construction_') && k !== 'construction_projects_list') {
              if (activeId === 'default') {
                if (!k.includes('_proj_')) keysToCopy.push(k);
              } else if (k.endsWith(activeSuffix)) {
                keysToCopy.push(k);
              }
            }
          });

          for (const k of keysToCopy) {
            const val = allStorage[k];
            const newKey = activeId === 'default' ? `${k}${newSuffix}` : k.replace(activeSuffix, newSuffix);
            if (newKey && val !== null && val !== undefined) {
              const isLargeKey = [
                'material_norms', 'inventory', 'work_volumes', 'floor_plans',
                'defects', 'room_progress', 'checklist', 'crew_records', 'teams'
              ].some(b => newKey.includes(`construction_${b}`));

              if (isLargeKey) {
                await setAsyncItem(newKey, val);
              } else {
                const saved = safeSetLocalStorageItem(newKey, val);
                if (!saved) hadQuotaIssue = true;
              }
            }
          }
        } else {
          await Promise.all([
            setAsyncItem(getKey('construction_material_norms', newProjectId), []),
            setAsyncItem(getKey('construction_inventory', newProjectId), []),
            setAsyncItem(getKey('construction_work_volumes', newProjectId), []),
            setAsyncItem(getKey('construction_floor_plans', newProjectId), []),
            setAsyncItem(getKey('construction_defects', newProjectId), []),
            setAsyncItem(getKey('construction_room_progress', newProjectId), []),
            setAsyncItem(getKey('construction_checklist', newProjectId), []),
            setAsyncItem(getKey('construction_crew_records', newProjectId), []),
            setAsyncItem(getKey('construction_teams', newProjectId), []),
            setAsyncItem(getKey('construction_project_name', newProjectId), trimmedName),
            setAsyncItem(getKey('construction_contractor', newProjectId), ''),
            setAsyncItem(getKey('construction_inspector', newProjectId), ''),
            setAsyncItem(getKey('construction_project_location', newProjectId), ''),
            setAsyncItem(getKey('construction_updated_at', newProjectId), String(now)),
          ]);
        }

        await saveProjectMetadataToCloud(newProjectId, trimmedName, {
          contractorName: duplicateFromCurrent ? (localStorage.getItem(getKey('construction_contractor', activeId)) || '') : '',
          inspectorName: duplicateFromCurrent ? (localStorage.getItem(getKey('construction_inspector', activeId)) || '') : '',
          projectLocation: duplicateFromCurrent ? (localStorage.getItem(getKey('construction_project_location', activeId)) || '') : '',
        });
      }

      // Lightweight UI metadata cache only; never business collections/permission authority.
      safeSetLocalStorageItem(getKey('construction_project_name', newProjectId), trimmedName);
      safeSetLocalStorageItem(getKey('construction_contractor', newProjectId), FIREBASE_ONLY_RUNTIME ? sourceContractor : (duplicateFromCurrent ? (localStorage.getItem(getKey('construction_contractor', activeId)) || '') : ''));
      safeSetLocalStorageItem(getKey('construction_inspector', newProjectId), FIREBASE_ONLY_RUNTIME ? sourceInspector : (duplicateFromCurrent ? (localStorage.getItem(getKey('construction_inspector', activeId)) || '') : ''));
      safeSetLocalStorageItem(getKey('construction_project_location', newProjectId), FIREBASE_ONLY_RUNTIME ? sourceLocation : (duplicateFromCurrent ? (localStorage.getItem(getKey('construction_project_location', activeId)) || '') : ''));
      safeSetLocalStorageItem(getKey('construction_updated_at', newProjectId), String(now));

      const updated = [...projects, newProject];
      saveProjectsList(updated);
      setProjects(updated);
      setNewProjectName('');
      setIsCreating(false);

      if (hadQuotaIssue) {
        alert('Tạo dự án mới thành công! Do bộ nhớ đầy, một số dữ liệu trong bộ nhớ đệm cũ (legacy cache) có dung lượng lớn đã được bỏ qua.');
      }

      if (onSwitchProject) {
        await onSwitchProject(newProjectId);
        setActiveId(newProjectId);
        onClose();
      } else {
        setActiveProject(newProjectId);
        window.location.reload();
      }
    } catch (err) {
      console.error("Error creating project:", err);
      setErrorMessage('Lỗi khi tạo dự án mới: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleArchiveProject = async (project: ProjectInfo, archived: boolean) => {
    if (!canManage || archivingProjectId) return;
    if (archived && project.id === activeId) {
      setErrorMessage('Dự án đang mở chưa thể lưu trữ. Hãy chuyển sang dự án khác trước rồi lưu trữ dự án này.');
      return;
    }
    const verb = archived ? 'lưu trữ' : 'khôi phục khỏi lưu trữ';
    const accepted = await confirmAsync(
      archived
        ? `Lưu trữ dự án “${project.name}”?\n\nDữ liệu Firestore/R2 KHÔNG bị xóa. Dự án chỉ được ẩn khỏi danh sách đang hoạt động và có thể khôi phục lại bất cứ lúc nào.`
        : `Đưa dự án “${project.name}” trở lại danh sách đang hoạt động?`
    );
    if (!accepted) return;

    setArchivingProjectId(project.id);
    setErrorMessage(null);
    try {
      const archivedAt = await setProjectArchivedState(project.id, archived);
      const next = projects.map((item) => item.id === project.id ? {
        ...item,
        archivedAt: archived ? archivedAt : undefined,
        archivedByUid: archived ? getCurrentRealFirebaseUser()?.uid : undefined,
        archivedByEmail: archived ? (getCurrentRealFirebaseUser()?.email || '').toLowerCase() : undefined,
        updatedAt: Math.max(Number(item.updatedAt || 0), Date.now()),
      } : item);
      saveProjectsList(next);
      setProjects(next);
      logAuditAction(
        archived ? 'PROJECT_ARCHIVE' : 'PROJECT_UNARCHIVE',
        `${archived ? 'Lưu trữ' : 'Khôi phục'} dự án: ${project.id}`,
        project.id
      );
      if (archived) setProjectViewMode('active');
    } catch (err) {
      console.error('Project archive update failed:', err);
      setErrorMessage(`Không thể ${verb} dự án: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setArchivingProjectId(null);
    }
  };

  const handleDeleteProject = (id: string) => {
    if (!canManage) return;
    if (projects.length === 1) {
      setErrorMessage('Không thể xóa dự án duy nhất!');
      return;
    }
    setConfirmDeleteId(id);
  };

  const confirmDelete = async () => {
    if (!canManage || !confirmDeleteId) return;

    const targetDeleteId = confirmDeleteId;
    const targetProject = projects.find((p) => p.id === targetDeleteId);
    setConfirmDeleteId(null);

    let retentionDays = 7;
    let trashEnabled = true;
    try {
      const raw = JSON.parse(localStorage.getItem(getKey('construction_trash_settings', targetDeleteId)) || '{}');
      trashEnabled = raw?.enabled !== false;
      if ([3, 7, 15, 30, 60, 90].includes(Number(raw?.retentionDays))) retentionDays = Number(raw.retentionDays);
    } catch (_) {}

    let deleteReceipt: Awaited<ReturnType<typeof deleteCloudProject>>;
    try {
      // Cloud soft-delete FIRST. If this fails, keep the project fully visible/local so
      // we never lose the only recoverable copy because of a temporary network issue.
      deleteReceipt = await deleteCloudProject(targetDeleteId, retentionDays);
      if (!deleteReceipt.verified || !deleteReceipt.deleted) throw new Error('PROJECT_DELETE_SERVER_NOT_VERIFIED');
    } catch (err) {
      console.warn('[Project delete] server verification failed:', err);
      setErrorMessage('Không thể xác nhận xóa dự án trên Firebase Server. Dự án chưa bị xóa khỏi máy.');
      return;
    }

    const now = deleteReceipt.deletedAt;
    const expiresAt = deleteReceipt.expiresAt;
    retentionDays = deleteReceipt.retentionDays;
    const updated = projects.filter(p => p.id !== targetDeleteId);
    saveProjectsList(updated);
    setProjects(updated);

    if (trashEnabled) {
      // Do not duplicate or immediately erase local project data/photos. Keeping the
      // original keys in-place costs no extra storage and allows an offline/local restore.
      // They are cleaned only on permanent purge/expiry.
      const entry = {
        projectId: targetDeleteId,
        name: targetProject?.name,
        deleted: true,
        deletedAt: now,
        expiresAt,
        retentionDays,
        updatedAt: now,
      };
      const nextDeleted = [...deletedProjects.filter((d) => d.projectId !== targetDeleteId), entry];
      setDeletedProjects(nextDeleted);
      localStorage.setItem('construction_deleted_projects', JSON.stringify(nextDeleted));
      await setAsyncItem('construction_deleted_projects', nextDeleted);
      logAuditAction('PROJECT_DELETE', `Chuyển dự án vào Thùng rác ${retentionDays} ngày: ${targetDeleteId}`, targetDeleteId);
    } else {
      const keysToRemove = await getProjectStorageKeys(targetDeleteId);
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
        await removeAsyncItem(key);
      }
      await deleteProjectPhotos(targetDeleteId);
      logAuditAction('PROJECT_DELETE', `Xóa dự án khi Thùng rác đang tắt: ${targetDeleteId}`, targetDeleteId);
    }

    if (targetDeleteId === activeId) {
      const nextId = updated[0]?.id || 'default';
      if (onSwitchProject) {
        await onSwitchProject(nextId);
        setActiveId(nextId);
      } else {
        setActiveProject(nextId);
        window.location.reload();
      }
    }
  };

  const normalizeProjectNameForDuplicate = (name: string): string =>
    (name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('vi-VN')
      .replace(/\s+/g, ' ')
      .trim();

  const duplicateGroups = useMemo(() => {
    const groups = new Map<string, ProjectInfo[]>();
    projects.forEach((project) => {
      if (Number(project.archivedAt || 0) > 0) return;
      const key = normalizeProjectNameForDuplicate(project.name);
      if (!key) return;
      const current = groups.get(key) || [];
      current.push(project);
      groups.set(key, current);
    });
    return Array.from(groups.values()).filter((group) => group.length > 1);
  }, [projects]);

  const duplicateProjectIds = useMemo(
    () => new Set(duplicateGroups.flatMap((group) => group.map((project) => project.id))),
    [duplicateGroups]
  );

  const formatProjectCreatedAt = (project: ProjectInfo): string => {
    const timestamp = parseLegacyTimestamp(project.createdAt, 0);
    if (project.createdAtSource === 'migrating') return 'Đang chuẩn hóa từ Cloud…';
    if (!timestamp) return project.createdAtSource === 'local' ? 'Chưa có mốc Cloud' : 'Đang chuẩn hóa từ Cloud…';
    const suffix = project.createdAtSource === 'local' ? ' (cục bộ)' : '';
    return `${formatDateTime(timestamp).split(' ')[0]}${suffix}`;
  };

  const shortProjectId = (projectId: string): string => `…${projectId.slice(-4)}`;

  const summarizeCloudPayload = (payload: any) => {
    const keys = [
      ['materialNorms', 'Định mức'],
      ['inventory', 'Nhập/xuất'],
      ['workVolumes', 'Khối lượng'],
      ['floorPlans', 'Mặt bằng'],
      ['defects', 'Defect'],
      ['roomProgressList', 'Căn/phòng'],
      ['checklist', 'Checklist'],
      ['crewRecords', 'Quân số'],
      ['teams', 'Đội'],
    ] as const;
    return keys.map(([key, label]) => `${label}: ${Array.isArray(payload?.[key]) ? payload[key].length : 0}`).join(', ');
  };

  /**
   * Safely merge same-name/different-ID projects INTO the project chosen by the user.
   * The source project(s) are never deleted automatically. This makes comparison and
   * rollback possible before the user decides which duplicate ID should eventually be removed.
   */
  const handleMergeDuplicateInto = async (target: ProjectInfo) => {
    if (!canManage) return;
    const key = normalizeProjectNameForDuplicate(target.name);
    const group = duplicateGroups.find((items) => normalizeProjectNameForDuplicate(items[0]?.name || '') === key) || [];
    const sources = group.filter((project) => project.id !== target.id);
    if (sources.length === 0 || mergingDuplicateTargetId) return;

    setMergingDuplicateTargetId(target.id);
    try {
      const currentUser = getCurrentRealFirebaseUser();
      if (!currentUser) throw new Error('Cần đăng nhập Google để hợp nhất projectId.');

      const [records, roleChecks] = await Promise.all([
        Promise.all(group.map(async (project) => ({
          project,
          record: await fetchProjectFromCloud(project.id),
        }))),
        Promise.all(group.map(async (project) => ({
          project,
          role: await fetchProjectUserRoleFromCloud(project.id, currentUser),
        }))),
      ]);

      const missing = records.filter((item) => !item.record);
      if (missing.length > 0) {
        throw new Error(`Không đọc được dữ liệu Cloud của: ${missing.map((item) => shortProjectId(item.project.id)).join(', ')}`);
      }

      const targetRole = roleChecks.find((item) => item.project.id === target.id)?.role;
      if (!targetRole?.allowed || !['ADMIN', 'EDITOR'].includes(targetRole.role)) {
        throw new Error('Cần quyền ADMIN hoặc KỸ SƯ trên dự án chính để hợp nhất dữ liệu.');
      }

      const sourceWithoutAdmin = roleChecks.filter((item) =>
        item.project.id !== target.id && (!item.role.allowed || item.role.role !== 'ADMIN')
      );
      if (sourceWithoutAdmin.length > 0) {
        throw new Error(
          `Muốn kết thúc tình trạng cùng tên nhưng khác ID, tài khoản hiện tại phải là ADMIN trên ID nguồn: ` +
          sourceWithoutAdmin.map((item) => shortProjectId(item.project.id)).join(', ') +
          `. Hãy mở ID nguồn bằng tài khoản sở hữu nó, sau đó hợp nhất vào ID dự án chính.`
        );
      }

      for(const {project,record} of records){
        if(project.id===target.id)continue;
        const sourceData=getCloudPayload(record as any)||{};
        const [catalog,aux,legacyRates]=await Promise.all([readChildCatalogBackup(project.id,currentUser.uid),readAuxiliaryPresence(project.id,currentUser.uid),readProjectTeamRates(project.id,currentUser.uid)]);
        if(aux.length)throw Error('Dự án nguồn còn dữ liệu riêng: '+aux.join(', ')+'. Chưa hỗ trợ ánh xạ sang dự án khác; không ghi dữ liệu hoặc chuyển hướng.');
        if(linkedChildCatalogRefs(sourceData).length||catalog.items.length||catalog.rates.length||catalog.progressWeights?.length||legacyRates.length)
          throw Error('Dự án nguồn có danh mục hạng mục con/đơn giá. Chưa hỗ trợ ánh xạ sang dự án khác; không ghi dữ liệu hoặc chuyển hướng.');
      }
      const comparisonLines = records.map(({ project, record }) => {
        const payload = getCloudPayload(record as any) || {};
        const created = formatProjectCreatedAt(project);
        const updated = project.updatedAt ? formatDateTime(Number(project.updatedAt)) : 'Chưa rõ';
        const marker = project.id === target.id ? 'GIỮ LÀM DỰ ÁN CHÍNH' : 'ID nguồn sẽ chuyển hướng';
        return `• ${project.name} ${shortProjectId(project.id)} [${marker}]\n  Khởi tạo: ${created} | Cập nhật: ${updated}\n  ${summarizeCloudPayload(payload)}`;
      });

      const accepted = await confirmAsync(
        `Phát hiện ${group.length} dự án cùng tên nhưng projectId khác nhau.\n\n${comparisonLines.join('\n\n')}\n\n` +
        `Hợp nhất dữ liệu vào ${shortProjectId(target.id)} và dùng ID này làm dự án chính?\n\n` +
        `• Dữ liệu nghiệp vụ được gộp vào ID chính.\n` +
        `• ID nguồn KHÔNG bị xóa; được giữ làm bản lưu/đối chiếu.\n` +
        `• Thành viên được chuyển sang ID chính khi tài khoản này có quyền ADMIN trên ID chính.\n` +
        `• Chat cũ của ID nguồn vẫn được giữ nguyên ở bản nguồn; chat mới sẽ dùng ID chính.\n` +
        `• Sau khi hợp nhất, các tài khoản có quyền trên ID chính sẽ chỉ thấy ID chính trong danh sách.`
      );
      if (!accepted) return;

      for(const source of sources){
        const [catalog,aux,legacyRates]=await Promise.all([readChildCatalogBackup(source.id,currentUser.uid),readAuxiliaryPresence(source.id,currentUser.uid),readProjectTeamRates(source.id,currentUser.uid)]);
        if(aux.length||catalog.items.length||catalog.rates.length||catalog.progressWeights?.length||legacyRates.length)throw Error('Dữ liệu nguồn đã thay đổi hoặc có dữ liệu riêng chưa ánh xạ. Hủy hợp nhất.');
      }
      const targetRecord = records.find((item) => item.project.id === target.id)!.record!;
      let mergedPayload: any = getCloudPayload(targetRecord) || {};
      for (const source of sources) {
        const sourceRecord = records.find((item) => item.project.id === source.id)!.record!;
        mergedPayload = smartMergeProjectData(mergedPayload, getCloudPayload(sourceRecord) || {});
      }

      // 1) Write business data into the selected canonical target.
      await saveProjectToCloud({
        id: target.id,
        name: target.name,
        contractorName: mergedPayload.contractorName || '',
        inspectorName: mergedPayload.inspectorName || '',
        projectLocation: mergedPayload.projectLocation || '',
        payload: mergedPayload,
      });

      // 2) If the current account is ADMIN on the target, copy active members so
      // other accounts can immediately discover and use the same canonical ID.
      let transferredMembers = 0;
      let adminRolesCapped = 0;
      if (targetRole.role === 'ADMIN') {
        for (const source of sources) {
          const transfer = await transferProjectMembersToCanonical(source.id, target.id);
          transferredMembers += transfer.transferred;
          adminRolesCapped += transfer.adminDowngradedToEngineer;
        }
      }

      // 3) Mark every source as a non-destructive redirect. New builds collapse it
      // from Project List/Chat when the canonical target is accessible.
      for (const source of sources) {
        await markProjectMergedIntoCloud(source.id, target.id);
      }

      if (target.id === activeId && onRestoreData) {
        await onRestoreData(mergedPayload, target.id);
      }

      // Force a fresh discovery pass so the current account immediately collapses
      // source IDs and refreshes users/{uid}.projects / invitation compatibility.
      await refreshCurrentUserProjectDiscovery().catch(() => {});

      const memberNote = targetRole.role === 'ADMIN'
        ? `Đã chuyển/đồng bộ ${transferredMembers} quyền thành viên sang ID chính.` +
          (adminRolesCapped > 0 ? ` ${adminRolesCapped} ADMIN chỉ có ở bản nguồn được chuyển an toàn thành KỸ SƯ.` : '')
        : `Tài khoản hiện tại không phải ADMIN của ID chính nên chưa chuyển danh sách thành viên. ADMIN của ID chính cần bổ sung các thành viên còn thiếu.`;

      alert(
        `Đã hợp nhất ${target.name} vào projectId chính ${shortProjectId(target.id)}.\n\n` +
        `${memberNote}\n\n` +
        `ID nguồn vẫn được giữ nguyên trên Cloud để đối chiếu, không xóa dữ liệu/ảnh/chat cũ.`
      );
    } catch (err) {
      console.error('Duplicate project merge error:', err);
      setErrorMessage('Không thể so sánh/hợp nhất dự án trùng: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setMergingDuplicateTargetId(null);
    }
  };

  // Handle ESC key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        if (jsonExportRunningRef.current) {
          e.preventDefault();
          return;
        }
        if (showJsonScopePicker) {
          setShowJsonScopePicker(false);
        } else if (!inline) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [inline, isOpen, onClose, showJsonScopePicker]);

  if (!isOpen) return null;

  const applyOrder = (value: number) => projectSortOrder === 'asc' ? value : -value;
  const sortedProjectsAll = [...projects].sort((a, b) => {
    if (projectSortBy === 'name') {
      const cmp = (a.name || '').localeCompare(b.name || '', 'vi', { numeric: true, sensitivity: 'base' });
      return applyOrder(cmp);
    }
    const av = parseLegacyTimestamp(projectSortBy === 'createdAt' ? a.createdAt : a.updatedAt, 0);
    const bv = parseLegacyTimestamp(projectSortBy === 'createdAt' ? b.createdAt : b.updatedAt, 0);
    return applyOrder(av - bv);
  });

  const activeProjectCount = projects.filter((project) => Number(project.archivedAt || 0) <= 0).length;
  const archivedProjectCount = projects.filter((project) => Number(project.archivedAt || 0) > 0).length;
  const projectSearchTokens = displaySearchTokens(searchQuery);
  const filteredProjects = sortedProjectsAll.filter(p => {
    const archived = Number(p.archivedAt || 0) > 0;
    if ((projectViewMode === 'archived') !== archived) return false;
    return matchesDisplaySearch(projectSearchTokens, p.name, p.id, shortProjectId(p.id));
  });

  const sortedAutosaveVersions = [...autosaveVersions].sort((a, b) => {
    let comparison = 0;
    if (autosaveSortBy === 'project') {
      comparison = String(a?.projectName || '').localeCompare(String(b?.projectName || ''), 'vi', { numeric: true, sensitivity: 'base' });
    } else if (autosaveSortBy === 'type') {
      comparison = String(a?.typeLabel || a?.type || '').localeCompare(String(b?.typeLabel || b?.type || ''), 'vi', { sensitivity: 'base' });
    } else {
      comparison = parseLegacyTimestamp(a?.timestamp, 0) - parseLegacyTimestamp(b?.timestamp, 0);
    }
    return autosaveSortOrder === 'asc' ? comparison : -comparison;
  });

  const sortedCloudBackups = [...cloudBackups].sort((a, b) => {
    let comparison = 0;
    if (cloudBackupSortBy === 'name') {
      comparison = (a.backupName || '').localeCompare(b.backupName || '', 'vi', { numeric: true, sensitivity: 'base' });
    } else if (cloudBackupSortBy === 'projects') {
      comparison = (Number(a.projectCount) || 0) - (Number(b.projectCount) || 0);
    } else {
      comparison = parseLegacyTimestamp(a.createdAt, 0) - parseLegacyTimestamp(b.createdAt, 0);
    }
    return cloudBackupSortOrder === 'asc' ? comparison : -comparison;
  });

  return (
    <div data-hnl-pc-v3-center="project-manager" data-hnl-pc-module="project-manager" className={inline ? 'w-full' : 'fixed inset-0 bg-slate-900/65 backdrop-blur-md z-[180] flex items-center justify-center p-3 md:p-4 animate-in fade-in duration-200'}>
      <div className={inline ? 'relative w-full' : 'bg-white w-full max-w-xl rounded-2xl p-3.5 md:p-5 shadow-2xl relative border border-slate-100 flex flex-col max-h-[92vh] overflow-hidden'}>
        
        {/* Header */}
        {!inline && <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 text-white rounded-xl shadow-md transition-colors ${modalTab === 'sync' ? 'bg-emerald-600' : 'bg-indigo-600'}`}>
              {modalTab === 'sync' ? <RefreshCw className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
                {modalTab === 'sync' ? 'Trung tâm đồng bộ & sao lưu dự án' : 'Quản lý danh sách dự án'}
              </h2>
              <p className="text-[11px] text-slate-500 font-medium">
                {modalTab === 'sync' 
                  ? 'Đồng bộ dữ liệu, R2/ảnh, sao lưu, khôi phục và đối chiếu dự án.'
                  : 'Tạo mới, chuyển đổi, tìm kiếm và quản lý danh sách dự án công trình'}
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 bg-slate-100 hover:bg-slate-200 p-2 rounded-full transition-colors cursor-pointer"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>}

        {/* Error Alert */}
        {errorMessage && (
          <div className="mt-3 mb-1 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button onClick={() => setErrorMessage(null)} className="text-rose-400 hover:text-rose-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Content Body */}
        <div className={inline ? 'space-y-3' : 'flex-1 overflow-y-auto pr-1 space-y-3 pt-2.5'}>

          {/* TAB 1: SAVING & SYNC HUB */}
          {modalTab === 'sync' && (
            <div className="space-y-3">
              
              {/* JSON backup scope is selected only when the user presses Export JSON. */}

              {/* 💾 SECTION 2: LOCAL SAVE & RESTORE (JSON FILE) */}
              {canBackup ? (
              <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4 text-emerald-600" />
                    Nhập / Xuất dữ liệu
                  </span>
                  <span className="text-[9px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-bold border border-emerald-200">
                    Nhanh &amp; An toàn
                  </span>
                </div>

                <div data-hnl-pc-v35-actions="json-transfer" className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const currentId = activeId || activeProjectId || getActiveProjectId();
                      setSaveScope('active');
                      if (currentId && !selectedProjectIds.includes(currentId)) {
                        setSelectedProjectIds([currentId]);
                      }
                      setShowJsonScopePicker(true);
                    }}
                    data-hnl-pc-v35-trigger="json-export"
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 text-xs transition-colors cursor-pointer shadow-xs active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" /> Xuất bản sao JSON {exportEncrypt ? '🔒' : ''}
                  </button>

                  <label data-hnl-pc-v35-trigger="json-import" className="w-full py-2 bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl font-bold flex items-center justify-center gap-1.5 text-xs transition-colors cursor-pointer active:scale-95">
                    <Upload className="w-3.5 h-3.5 text-slate-600" /> Khôi phục từ JSON
                    <input type="file" accept=".json" className="hidden" onChange={handleImportJsonForScope} />
                  </label>
                </div>

                {renderTeamRateRestore && <div className="space-y-2 text-xs text-slate-700">
                  <button type="button" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left font-semibold hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
                    aria-expanded={showRateRestore} onClick={()=>setShowRateRestore(open=>!open)} data-hnl-open-rate-restore-from-project-backup>
                    Khôi phục đơn giá thiếu từ JSON
                  </button>
                  {showRateRestore && renderTeamRateRestore()}
                </div>}

                <div className="group pt-2 border-t border-slate-100">
                  <div className="select-none flex items-center justify-between text-[11px] font-bold text-slate-700">
                    <span>Cài đặt sao lưu nâng cao</span>
                  </div>
                  <div className="pt-2 space-y-2.5">

                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                      <label className="text-[10.5px] font-bold text-slate-700">Tần suất tạo bản sao nền</label>
                      <select
                        defaultValue={localStorage.getItem('construction_backup_interval_ms') || '3600000'}
                        onChange={(e) => localStorage.setItem('construction_backup_interval_ms', e.target.value)}
                        className="w-full py-1.5 px-2 bg-white border border-slate-300 rounded-lg text-[10.5px] font-bold"
                      >
                        <option value="0">Tắt</option>
                        <option value="1800000">30 phút</option>
                        <option value="3600000">1 giờ</option>
                        <option value="10800000">3 giờ</option>
                        <option value="86400000">Hàng ngày</option>
                      </select>
                      <p className="text-[9.5px] text-slate-500">Chỉ tạo bản sao khi ứng dụng đang hiển thị, dự án không chuyển đổi và dữ liệu đã thay đổi.</p>
                    </div>
                {/* AES-GCM Encryption options for exported JSON backup */}
                <div className="pt-1">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 cursor-pointer text-[10.5px] font-bold text-slate-700 select-none">
                      <input 
                        type="checkbox"
                        checked={exportEncrypt}
                        onChange={(e) => {
                          setExportEncrypt(e.target.checked);
                        }}
                        className="w-3.5 h-3.5 text-indigo-600 rounded"
                      />
                      <Lock className="w-3 h-3 text-indigo-600" />
                      <span>Mã hóa AES-256 GCM (Bảo mật sao lưu)</span>
                    </label>
                  </div>

                  {exportEncrypt && (
                    <div className="mt-2 p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2 animate-in fade-in duration-150">
                      <div>
                        <label className="block text-[10px] font-extrabold text-indigo-900 mb-0.5">
                          Mật khẩu mã hóa (Tối thiểu 4 ký tự):
                        </label>
                        <input
                          type="password"
                          placeholder="Nhập mật khẩu bảo vệ tệp..."
                          value={exportPassword}
                          onChange={(e) => setExportPassword(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono outline-none focus:border-indigo-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                          Gợi ý mật khẩu (Tùy chọn - Hiển thị khi mở tệp):
                        </label>
                        <input
                          type="text"
                          placeholder="Ví dụ: Sinh nhật + tên công trình..."
                          value={exportHint}
                          onChange={(e) => setExportHint(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-indigo-600"
                        />
                      </div>
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-[10px] text-rose-800 space-y-1">
                        <div className="font-extrabold flex items-center gap-1 text-rose-900">
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span>CẢNH BÁO BẢO MẬT MẬT KHẨU SAO LƯU:</span>
                        </div>
                        <p className="leading-normal">
                          Mật khẩu này không thể khôi phục nếu bị quên. Hãy lưu mật khẩu ở nơi an toàn. Nếu quên mật khẩu, tệp sao lưu mã hóa sẽ không thể mở hay khôi phục.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Optional Paste JSON text input for devices/mobile without file picker */}
                <div className="pt-1">
                  {!showPasteArea ? (
                    <button
                      type="button"
                      onClick={() => setShowPasteArea(true)}
                      className="text-[10.5px] font-bold text-indigo-600 hover:underline flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3 text-indigo-500" /> Hoặc dán mã JSON trực tiếp (Điện thoại / APK)
                    </button>
                  ) : (
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-indigo-200 space-y-2 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-bold text-indigo-950">Dán nội dung tệp JSON:</span>
                        <button onClick={() => setShowPasteArea(false)} className="text-[10px] text-slate-400 font-bold hover:text-slate-700">Đóng</button>
                      </div>
                      <textarea
                        rows={3}
                        placeholder="Dán mã JSON bản sao lưu vào đây..."
                        value={pasteValue}
                        onChange={(e) => setPasteValue(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-[10.5px] font-mono outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleRestoreFromPastedJson}
                        disabled={!pasteValue.trim()}
                        data-hnl-pc-v35-trigger="json-paste-restore"
                        className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold text-[11px] transition-colors cursor-pointer"
                      >
                        Khôi Phục Dữ Liệu Từ JSON Đã Dán
                      </button>
                    </div>
                  )}
                </div>

                {/* Auto-save file system integration status & controls */}
                {onLinkLocalAllFile && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                        <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-600 animate-pulse" />
                        Liên Kết Auto-Save Tệp Hệ Thống
                      </span>
                      {localAllFileHandle ? (
                        <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-full font-extrabold text-[9.5px] uppercase tracking-wider flex items-center gap-1 shadow-xs">
                          <CheckCircle className="w-3 h-3 text-emerald-600" />
                          Đã Liên Kết
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-500 border border-slate-200 rounded-full font-bold text-[9.5px] uppercase tracking-wider">
                          Chưa Liên Kết
                        </span>
                      )}
                    </div>

                    {localAllFileHandle ? (
                      <div className="bg-emerald-50/90 border border-emerald-200 p-2.5 rounded-xl space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <div className="truncate pr-2">
                            <p className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider">Tệp đĩa đang liên kết:</p>
                            <p className="font-extrabold text-emerald-900 truncate text-[11px]">{localAllFileName || 'file_du_an.json'}</p>
                          </div>
                          {onUnlinkLocalAllFile && (
                            <button
                              type="button"
                              onClick={onUnlinkLocalAllFile}
                              className="text-[10px] text-rose-600 font-bold hover:bg-rose-50 border border-rose-200 px-2 py-1 rounded-lg transition-colors shrink-0"
                            >
                              Hủy liên kết
                            </button>
                          )}
                        </div>

                        {localAllSyncPermissionNeeded && onRequestLocalAllFilePermission && (
                          <button
                            type="button"
                            onClick={onRequestLocalAllFilePermission}
                            data-hnl-pc-v35-trigger="autosave-permission"
                            className="w-full py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[10.5px] flex items-center justify-center gap-1 shadow-xs"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" /> Cho Phép Ghi Để Đồng Bộ Auto-Save
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[10px] text-slate-500 leading-normal">
                          Tự động ghi đè và lưu dữ liệu dự án trực tiếp vào file <code className="font-mono text-indigo-600 bg-slate-100 px-1 py-0.5 rounded font-bold">.json</code> trên đĩa cứng máy tính.
                        </p>
                        <button
                          type="button"
                          onClick={onLinkLocalAllFile}
                          data-hnl-pc-v35-trigger="autosave-link"
                          className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-xl font-extrabold flex items-center justify-center gap-1.5 text-[11px] transition-colors cursor-pointer shadow-xs active:scale-98"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-600" />
                          Chọn tệp trên máy để liên kết tự động lưu
                        </button>
                      </div>
                    )}
                  </div>
                )}

                  </div>
                </div>

                {/* Multi-Version Backup & Restore system (Lịch sử Bản Sao Lưu) */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-indigo-600" />
                      Bản sao gần đây trên thiết bị
                    </span>
                    <span className="hidden sm:inline text-[9px] text-slate-400">Chỉ lưu trên thiết bị này</span>
                    <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">
                      Tối đa: {localStorage.getItem('construction_max_autosave_versions') || '15'} bản
                    </span>
                  </div>

                  <div className="flex gap-2 items-center bg-slate-50 p-2 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-500 font-bold flex-1">
                      Tự động lưu với số bản tối đa:
                    </span>
                    <select
                      value={localStorage.getItem('construction_max_autosave_versions') || '15'}
                      onChange={(e) => {
                        localStorage.setItem('construction_max_autosave_versions', e.target.value);
                        // Force state update to refresh local view
                        setProjects(getProjectsList());
                      }}
                      className="py-1 px-2 bg-white border border-slate-300 rounded-lg text-[10px] font-extrabold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      <option value="5">Lưu 5 bản</option>
                      <option value="10">Lưu 10 bản</option>
                      <option value="15">Lưu 15 bản</option>
                      <option value="20">Lưu 20 bản</option>
                      <option value="30">Lưu 30 bản</option>
                      <option value="50">Lưu 50 bản</option>
                    </select>
                  </div>

                  <p className="text-[9.5px] text-slate-500 leading-relaxed">Lưu cục bộ trên điện thoại/máy tính này. Không phải dữ liệu Firebase realtime và không tự xuất hiện trên thiết bị khác.</p>
                  {FIREBASE_ONLY_RUNTIME&&onCreateManualBackup&&<button type="button" disabled={creatingVersion}
                    onClick={async()=>{if(creatingVersion)return;setCreatingVersion(true);try{await onFlushCurrentProject?.();await onCreateManualBackup();}catch(error){alert(error instanceof Error?error.message:String(error));}finally{setCreatingVersion(false);}}}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold text-[11px] transition-colors">
                    <Plus className="w-3.5 h-3.5"/>{creatingVersion?'Đang tạo điểm phục hồi…':'Tạo điểm phục hồi'}
                  </button>}

                  <QuickSortBar
                    itemCount={autosaveVersions.length}
                    options={[
                      { key: 'date', label: 'Ngày sao lưu', kind: 'date', defaultOrder: 'desc' },
                      { key: 'project', label: 'Dự án', kind: 'alpha' },
                      { key: 'type', label: 'Loại bản sao', kind: 'alpha' },
                    ]}
                    activeKey={autosaveSortBy}
                    order={autosaveSortOrder}
                    onChange={(key, order) => { setAutosaveSortBy(key); setAutosaveSortOrder(order); }}
                    onReset={() => { setAutosaveSortBy('date'); setAutosaveSortOrder('desc'); }}
                    summary={`${autosaveVersions.length} phiên bản`}
                  />

                  {autosaveVersions.length === 0 ? (
                    <div className="text-center py-4 text-slate-400 text-[10px] bg-slate-50 rounded-xl border border-dashed border-slate-200">
                      Chưa có bản sao trên thiết bị.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1 bg-slate-50 p-1.5 rounded-xl border border-slate-100">
                      {sortedAutosaveVersions.map((ver) => {
                        const dateStr = formatDateTime(ver.timestamp);
                        return (
                          <div
                            key={ver.id}
                            className="bg-white border border-slate-200 rounded-lg p-2 flex items-center justify-between gap-1.5 shadow-2xs hover:border-indigo-300 transition-all text-[10px]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 flex-wrap">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase tracking-wider ${
                                    ver.type === 'manual'
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : ver.type === 'monthly'
                                      ? 'bg-purple-100 text-purple-800'
                                      : ver.type === 'weekly'
                                      ? 'bg-blue-100 text-blue-800'
                                      : ver.type === 'daily'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {ver.typeLabel}
                                </span>
                                <span className="text-slate-400 text-[9px] font-medium">{dateStr}</span>
                              </div>
                              <p className="font-bold text-slate-700 truncate text-[10px] mt-0.5">{ver.projectName}</p>
                              <p className="text-slate-400 text-[9px] truncate">{ver.stats}</p>
                              {FIREBASE_ONLY_RUNTIME&&<p className="text-slate-500 text-[9px]">{ver.data?.backupCoverage==='full-project-v1'?'Đầy đủ · theo ID dự án':'Bản cũ · có thể thiếu dữ liệu bổ sung'}</p>}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => FIREBASE_ONLY_RUNTIME ? void processVersionBackup(ver) : onRestoreAutoSaveVersion?.(ver.data)}
                                className="px-1.5 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded transition-colors cursor-pointer text-[9.5px]"
                              >
                                Khôi phục bản này
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (await confirmAsync('Bạn có chắc muốn xóa bản sao lưu này?')) {
                                    if (onDeleteAutoSaveVersion) {
                                      onDeleteAutoSaveVersion(ver.id);
                                    } else {
                                      const raw = localStorage.getItem('construction_autosave_versions');
                                      let versions: any[] = raw ? JSON.parse(raw) : [];
                                      versions = versions.filter((v: any) => v.id !== ver.id);
                                      localStorage.setItem('construction_autosave_versions', JSON.stringify(versions));
                                    }
                                    // Refresh view
                                    setProjects(getProjectsList());
                                  }
                                }}
                                className="p-1 text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                title="Xóa bản sao lưu"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              ) : (
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-[10.5px] text-slate-600">
                  <span className="font-bold">Sao lưu/khôi phục dữ liệu:</span> chỉ ADMIN (Quản trị) được xuất, nhập hoặc phục hồi bản sao dự án. Đồng bộ thời gian thực (realtime) Firebase vẫn hoạt động theo quyền hiện tại.
                </div>
              )}

              {/* ☁️ SECTION 3: CLOUD SYNC & SNAPSHOTS (FIREBASE) */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-indigo-900 text-xs flex items-center gap-1.5">
                    <Cloud className="w-4 h-4 text-indigo-600" />
                    Đồng bộ dữ liệu dự án
                  </span>
                  <span className="text-[9px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full font-bold border border-indigo-200 flex items-center gap-1">
                    <Smartphone className="w-2.5 h-2.5" /> <Monitor className="w-2.5 h-2.5" /> Nhiều thiết bị
                  </span>
                </div>

                {/* Cloud Status Message */}
                {cloudStatusMsg && (
                  <div className={`p-3 rounded-xl border font-bold text-xs flex flex-col gap-2 animate-in fade-in duration-150 mb-2 ${
                    cloudStatusMsg.type === 'success' 
                       ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
                       : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {cloudStatusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                        <span>{cloudStatusMsg.text}</span>
                      </div>
                      <button onClick={() => setCloudStatusMsg(null)} className="text-slate-400 hover:text-slate-700 text-xs font-bold px-1">✕</button>
                    </div>
                    {cloudStatusMsg.type === 'success' && cloudStatusMsg.stats && (
                      <button 
                        onClick={() => setExportedFileInfo({
                          title: 'Chi tiết sao lưu đám mây',
                          fileName: `Cloud_Sync_${getActiveProjectId()}`,
                          fileSizeStr: 'Lưu trữ đám mây',
                          ...cloudStatusMsg.stats
                        })}
                        className="mt-1 self-start flex items-center gap-1.5 px-3 py-1.5 bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[10.5px] shadow-xs transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Xem chi tiết dữ liệu đã sao lưu</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Primary multi-device flow: projectId + verified project permission. */}
                <div className="bg-indigo-50/60 p-2.5 rounded-xl border border-indigo-100 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-indigo-950 text-[11px] flex items-center gap-1">
                        <Share2 className="w-3.5 h-3.5 text-indigo-600" /> Đồng bộ dữ liệu dự án
                      </p>
                      <p className="text-[9.5px] text-indigo-800/80 mt-1 leading-relaxed">
                        Dữ liệu dự án được tự động đồng bộ giữa các thiết bị có quyền truy cập bằng Firebase.
                      </p>
                    </div>
                    <span className={`shrink-0 text-[9px] px-2 py-1 rounded-full font-bold border ${
                      !googleUser || googleUser.isAnonymous ? 'bg-amber-50 text-amber-700 border-amber-200' :
                      typeof navigator !== 'undefined' && !navigator.onLine ? 'bg-slate-100 text-slate-600 border-slate-200' :
                      (dataCloudStatus?.phase === 'conflict' || orderConflictCount>0) ? 'bg-amber-50 text-amber-800 border-amber-200' :
                      (dataCloudStatus?.phase === 'error' || orderSyncError) ? 'bg-rose-50 text-rose-700 border-rose-200' :
                      (dataCloudStatus?.phase === 'syncing' || orderWaiting) ? 'bg-blue-50 text-blue-700 border-blue-200' :
                      'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}>
                      {!googleUser || googleUser.isAnonymous ? 'Chưa xác thực' :
                       typeof navigator !== 'undefined' && !navigator.onLine ? '● Ngoại tuyến' :
                       (dataCloudStatus?.phase === 'conflict' || orderConflictCount>0) ? '● Có xung đột' :
                       (dataCloudStatus?.phase === 'error' || orderSyncError) ? '● Có lỗi đồng bộ' :
                       (dataCloudStatus?.phase === 'syncing' || orderWaiting) ? '● Đang đồng bộ nền' : '● Đã đồng bộ'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[9.5px]">
                    <div className="bg-white border border-indigo-100 rounded-lg px-2 py-1.5">
                      <span className="text-slate-400">Dự án hiện tại</span>
                      <p className="font-bold text-slate-800 truncate">{projects.find(p => p.id === (activeProjectId || activeId))?.name || activeProjectId || activeId}</p>
                    </div>
                    <div className="bg-white border border-indigo-100 rounded-lg px-2 py-1.5">
                      <span className="text-slate-400">Nội dung đám mây</span>
                      <p className="font-bold text-slate-800">Dữ liệu + ảnh đầy đủ</p>
                    </div>
                  </div>
                  <div className="text-[9px] text-slate-500 space-y-1">
                    {googleUser && !googleUser.isAnonymous ? (
                      <p className="flex items-center justify-between gap-2">
                        <span>Dữ liệu nghiệp vụ đồng bộ thời gian thực bằng Firestore; ảnh/tệp mới lưu qua R2 theo quyền dự án.</span>
                        {dataCloudStatus?.lastSyncAt ? <span className="shrink-0">Lần cuối {new Date(dataCloudStatus.lastSyncAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span> : null}
                      </p>
                    ) : (
                      <p className="font-semibold text-amber-700">Tài khoản chưa xác thực. Đăng nhập/đăng xuất được quản lý tại Trung tâm phân quyền.</p>
                    )}
                    {(dataCloudStatus?.phase === 'error' || dataCloudStatus?.phase === 'conflict') && dataCloudStatus.message ? (
                      <p className="text-rose-600 font-semibold">Chưa ghi được lên Firebase: {dataCloudStatus.message}</p>
                    ) : null}
                  </div>

                  {canManage && <div className="group bg-white/70 border border-indigo-100 rounded-lg">
                    <div className="select-none px-2.5 py-2 text-[10px] font-bold text-indigo-700 flex items-center justify-between">
                      <span>Công cụ đồng bộ nâng cao</span>
                    </div>
                    <div className="px-2.5 pb-2.5 space-y-2 border-t border-indigo-100 pt-2">
                      <button
                        type="button"
                        onClick={handleUploadActiveProjectToCloud}
                        disabled={isSyncingCurrentProject || !googleUser || googleUser.isAnonymous}
                        data-hnl-pc-v35-trigger="cloud-resync"
                        className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold text-[10.5px] flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-xs"
                      >
                        <CloudUpload className="w-3.5 h-3.5" /> Đồng bộ lại dự án này
                      </button>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          placeholder="ID dự án (chỉ dùng khi phục hồi/liên kết cũ)"
                          value={cloudSyncCodeInput}
                          onChange={(e) => setCloudSyncCodeInput(e.target.value)}
                          className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[10px] font-semibold outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={handlePullProjectFromCloud}
                          disabled={!cloudSyncCodeInput.trim() || isSyncingCurrentProject}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-lg font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                        >
                          <CloudDownload className="w-3.5 h-3.5 text-indigo-300" /> Phục hồi
                        </button>
                      </div>
                      <p className="text-[9px] text-slate-500">
                        Bình thường không cần nhập mã dự án. ID chỉ giữ lại để xử lý dự án cũ hoặc sự cố đặc biệt.
                      </p>
                    </div>
                  </div>}
                </div>

                {!FIREBASE_ONLY_RUNTIME && (
                  <PrimaryDriveStatusCard
                    activeProjectId={activeProjectId || activeId}
                    userRole={effectiveRole}
                    floorPlans={fullAppData?.floorPlans || []}
                  />
                )}

                {/* Cloud versions only appear when at least one version exists. */}
                {canBackup && cloudBackups.length > 0 && (
                <div className="group pt-2 border-t border-slate-100">
                  <div className="select-none flex items-center justify-between mb-1.5 text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">
                    <span>Bản sao lưu trên đám mây ({cloudBackups.length})</span>
                  </div>
                  <div>

                  <QuickSortBar
                    itemCount={cloudBackups.length}
                    options={[
                      { key: 'date', label: 'Ngày sao lưu', kind: 'date', defaultOrder: 'desc' },
                      { key: 'name', label: 'Tên bản sao', kind: 'alpha' },
                      { key: 'projects', label: 'Số dự án', kind: 'number' },
                    ]}
                    activeKey={cloudBackupSortBy}
                    order={cloudBackupSortOrder}
                    onChange={(key, order) => { setCloudBackupSortBy(key); setCloudBackupSortOrder(order); }}
                    onReset={() => { setCloudBackupSortBy('date'); setCloudBackupSortOrder('desc'); }}
                    summary={`${cloudBackups.length} bản sao`}
                  />

                  {isLoadingCloudBackups ? (
                    <div className="py-2 text-center text-slate-400 text-[10.5px] flex items-center justify-center gap-1">
                      <RefreshCw className="w-3 h-3 animate-spin text-indigo-600" /> Đang tải lịch sử...
                    </div>
                  ) : cloudBackups.length === 0 ? (
                    <p className="text-[10.5px] text-slate-400 italic py-1">Chưa có bản sao lưu nào trên đám mây.</p>
                  ) : (
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {sortedCloudBackups.map((b) => (
                        <div key={b.id} className="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-[10.5px]">
                          <div>
                            <p className="font-bold text-slate-800">{b.backupName}</p>
                            <p className="text-[9.5px] text-slate-400">
                              {formatDateTime(b.createdAt)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleViewCloudBackupStats(b)}
                              className="px-2 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold rounded-lg border border-indigo-200 text-[10px] transition-colors cursor-pointer flex items-center gap-1"
                              title="Xem chi tiết sao lưu"
                            >
                              <Eye className="w-3 h-3" /> Chi tiết
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRestoreCloudBackup(b)}
                              className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold rounded-lg border border-emerald-200 text-[10px] transition-colors cursor-pointer"
                            >
                              Khôi phục
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCloudBackup({ id: b.id, name: b.backupName || 'Bản sao lưu' })}
                              className="p-1 text-rose-600 hover:text-rose-700 rounded transition-colors cursor-pointer"
                              title="Xóa bản sao lưu"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  </div>
                </div>
                )}
              </div>

              {/* 📁 SECTION 4: GOOGLE DRIVE SYNC */}
              {hasDriveBackend && canManage && (
                <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      Đồng bộ trực tiếp Google Drive
                    </span>
                    <span className="text-[9px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold">
                      Google OAuth (xác thực)
                    </span>
                  </div>

                  <div data-hnl-pc-v35-actions="drive-sync" className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDriveSyncUpAction}
                      disabled={isDriveSyncing}
                      className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 text-xs transition-colors cursor-pointer shadow-xs"
                    >
                      {isDriveSyncing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
                      <span>Đẩy lên Google Drive</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDriveSyncDownAction}
                      disabled={isDriveSyncing}
                      className="w-full py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-50 text-slate-800 rounded-xl font-bold flex items-center justify-center gap-1.5 text-xs transition-colors cursor-pointer"
                    >
                      {isDriveSyncing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CloudDownload className="w-3.5 h-3.5" />}
                      <span>Tải từ Google Drive</span>
                    </button>
                  </div>
                  {/* Google Drive Status Message */}
                  {driveStatusMsg && (
                    <div className={`p-3 rounded-xl border font-bold text-xs flex flex-col gap-2 animate-in fade-in duration-150 mt-2 ${
                      driveStatusMsg.type === 'success' 
                         ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
                         : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {driveStatusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                          <span>{driveStatusMsg.text}</span>
                        </div>
                        <button onClick={() => setDriveStatusMsg(null)} className="text-slate-400 hover:text-slate-700 text-xs font-bold px-1">✕</button>
                      </div>
                      {driveStatusMsg.type === 'success' && driveStatusMsg.stats && (
                        <button 
                          onClick={() => setExportedFileInfo({
                            title: 'Chi tiết Sao Lưu Google Drive',
                            fileName: `GoogleDrive_Backup_${toLocalDateInputValue(new Date())}`,
                            fileSizeStr: 'Google Drive',
                            ...driveStatusMsg.stats
                          })}
                          className="mt-1 self-start flex items-center gap-1.5 px-3 py-1.5 bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[10.5px] shadow-xs transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Xem chi tiết dữ liệu đã đồng bộ</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          {/* TAB 2: PROJECTS LIST & MANAGEMENT */}
          {modalTab === 'projects' && (
            <div className="space-y-3">
              
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setProjectViewMode('active')}
                  className={`rounded-lg px-3 py-1.5 text-[10.5px] font-extrabold transition-all ${projectViewMode === 'active' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Đang hoạt động ({activeProjectCount})
                </button>
                <button
                  type="button"
                  onClick={() => setProjectViewMode('archived')}
                  className={`rounded-lg px-3 py-1.5 text-[10.5px] font-extrabold transition-all ${projectViewMode === 'archived' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Đã lưu trữ ({archivedProjectCount})
                </button>
              </div>

              {projectViewMode === 'archived' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-relaxed text-amber-900">
                  Dự án lưu trữ vẫn giữ nguyên Firestore, R2, ảnh và ID. Danh sách hoạt động/Home/Chat không tải dự án này cho tới khi ADMIN khôi phục.
                </div>
              )}

              {/* Search Bar */}
              {projects.length > 2 && (
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input 
                    type="text"
                    placeholder="Tìm kiếm dự án..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 outline-none transition-all"
                  />
                </div>
              )}

              <QuickSortBar
                itemCount={filteredProjects.length}
                options={[
                  { key: 'name', label: 'Tên dự án', kind: 'alpha' },
                  { key: 'createdAt', label: 'Ngày khởi tạo', kind: 'date', defaultOrder: 'desc' },
                  { key: 'updatedAt', label: 'Ngày cập nhật', kind: 'date', defaultOrder: 'desc' },
                ]}
                activeKey={projectSortBy}
                order={projectSortOrder}
                onChange={(key, order) => { setProjectSortBy(key); setProjectSortOrder(order); }}
                onReset={() => { setProjectSortBy('name'); setProjectSortOrder('asc'); }}
                summary={`${filteredProjects.length} dự án`}
              />

              {/* Confirm Delete Alert */}
              {confirmDeleteId && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2.5">
                  <p className="text-xs font-bold text-rose-900">
                    Chuyển dự án này vào Thùng rác? Mặc định có thể khôi phục trong 7 ngày; dữ liệu không bị sao chép nhân đôi.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="flex-1 py-1.5 font-bold text-slate-600 bg-white border border-slate-300 rounded-lg text-xs hover:bg-slate-50 transition-colors"
                    >
                      Hủy bỏ
                    </button>
                    <button
                      type="button"
                      onClick={confirmDelete}
                      className="flex-1 py-1.5 font-bold text-white bg-rose-600 rounded-lg text-xs hover:bg-rose-700 transition-colors shadow-xs"
                    >
                      Chuyển vào Thùng rác
                    </button>
                  </div>
                </div>
              )}

              {duplicateGroups.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl space-y-1.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-amber-900">
                        Phát hiện {duplicateGroups.reduce((sum, group) => sum + group.length, 0)} dự án có tên trùng nhưng projectId khác nhau
                      </p>
                      <p className="text-[10.5px] text-amber-800 leading-relaxed">
                        Cùng tên KHÔNG có nghĩa là cùng dữ liệu Firestore. Nếu các máy thấy số Defect khác nhau, hãy kiểm projectId trên từng máy trước. Chỉ hợp nhất khi đã đối chiếu đúng ID và dữ liệu; bản nguồn luôn được giữ lại.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Project Cards List */}
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {filteredProjects.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-xs font-medium">
                    Không tìm thấy dự án phù hợp
                  </div>
                ) : (
                  filteredProjects.map(proj => {
                    const isActive = proj.id === activeId;
                    const isEditing = editingProjectId === proj.id;
                    const isDuplicate = duplicateProjectIds.has(proj.id);
                    const isArchived = Number(proj.archivedAt || 0) > 0;

                    return (
                      <div 
                        key={proj.id} 
                        className={`p-3 rounded-2xl border transition-all ${
                          isActive 
                            ? 'hnl-project-selected-card bg-gradient-to-r from-blue-50/90 to-blue-50/50 border-indigo-300 ring-2 ring-indigo-500/20 shadow-xs' 
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              autoFocus
                              value={editingProjectName}
                              onChange={e => setEditingProjectName(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') handleSaveRename(proj.id);
                                if (e.key === 'Escape') setEditingProjectId(null);
                              }}
                              className="flex-1 border border-indigo-400 rounded-lg px-2.5 py-1 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-200 bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRename(proj.id)}
                              className="p-1.5 bg-indigo-600 text-white hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer"
                              title="Lưu tên mới"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProjectId(null)}
                              className="p-1.5 bg-slate-100 text-slate-600 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                              title="Hủy"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3">
                            <div 
                              className={`flex-1 min-w-0 ${isArchived ? 'cursor-default' : 'cursor-pointer'}`}
                              onClick={() => { if (!isArchived) void handleSwitchProject(proj.id); }}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Folder className={`w-4 h-4 shrink-0 ${isActive ? 'text-indigo-600' : 'text-slate-400'}`} />
                                <p className={`font-bold text-xs truncate ${isActive ? 'text-indigo-900' : 'text-slate-800'}`}>
                                  {proj.name} <span className="font-mono text-[10px] text-slate-400">· {shortProjectId(proj.id)}</span>
                                </p>
                                {isArchived && (
                                  <span className="shrink-0 text-[9px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded-full">
                                    Đã lưu trữ
                                  </span>
                                )}
                                                                {isDuplicate && (
                                  <span className="shrink-0 text-[9px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded-full">
                                    Trùng tên · ID khác
                                  </span>
                                )}
                                {proj.canonicalProjectId && proj.canonicalProjectId !== proj.id && (
                                  <span
                                    className="shrink-0 text-[9px] font-extrabold bg-sky-50 text-sky-700 border border-sky-200 px-1.5 py-0.5 rounded-full"
                                    title={`Dự án này đã được hợp nhất vào ${proj.canonicalProjectId}. Tài khoản hiện tại chưa đọc được ID chính nên bản nguồn vẫn được hiển thị.`}
                                  >
                                    Đã hợp nhất → {shortProjectId(proj.canonicalProjectId)}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 mt-0.5 pl-6 font-medium">
                                Khởi tạo: {formatProjectCreatedAt(proj)} · ID {shortProjectId(proj.id)}
                                {isArchived && proj.archivedAt ? ` · Lưu trữ: ${formatDateTime(Number(proj.archivedAt))}` : ''}
                              </p>
                            </div>
                            
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isArchived ? (
                                <button
                                  type="button"
                                  onClick={() => void handleArchiveProject(proj, false)}
                                  disabled={archivingProjectId === proj.id}
                                  className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-2.5 py-1 rounded-lg shadow-xs"
                                >
                                  {archivingProjectId === proj.id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Archive className="w-3 h-3" />}
                                  Khôi phục
                                </button>
                              ) : isActive ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-indigo-600 text-white px-2.5 py-1 rounded-lg shadow-xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                                  Đang mở
                                </span>
                              ) : switchingProjectId === proj.id ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-amber-500 text-white px-2.5 py-1 rounded-lg shadow-xs animate-pulse">
                                  Đang chuyển...
                                </span>
                              ) : (
                                <button 
                                  type="button"
                                  onClick={() => handleSwitchProject(proj.id)}
                                  className="text-[11px] font-extrabold bg-slate-100 hover:bg-indigo-600 hover:text-white text-slate-700 px-3 py-1 rounded-lg transition-all cursor-pointer"
                                >
                                  Mở
                                </button>
                              )}
                              
                              {canManage && !isArchived && (
                                <button
                                  type="button"
                                  onClick={(e) => handleStartRename(proj, e)}
                                  className="p-1 text-indigo-700 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                  title="Đổi tên dự án"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {canManage && !isArchived && !isActive && (
                                <button
                                  type="button"
                                  onClick={() => void handleArchiveProject(proj, true)}
                                  disabled={archivingProjectId === proj.id}
                                  className="p-1 text-slate-400 hover:text-amber-700 hover:bg-amber-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                                  title="Lưu trữ dự án (không xóa dữ liệu)"
                                >
                                  {archivingProjectId === proj.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
                                </button>
                              )}

                              {canManage && !isArchived && !isActive && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProject(proj.id)}
                                  className="p-1 text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Xóa dự án"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {!isEditing && !isArchived && isDuplicate && canManage && (
                          <div className="mt-2 pl-6 flex items-center justify-between gap-2 border-t border-amber-100 pt-2">
                            <span className="text-[10px] text-amber-700 font-semibold">
                              Chọn ID này làm dự án chính
                            </span>
                            <button
                              type="button"
                              onClick={() => handleMergeDuplicateInto(proj)}
                              disabled={Boolean(mergingDuplicateTargetId)}
                              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[10px] font-extrabold transition-colors cursor-pointer"
                              title="So sánh dữ liệu các projectId cùng tên rồi hợp nhất vào ID này, không xóa bản nguồn"
                            >
                              {mergingDuplicateTargetId === proj.id ? (
                                <RefreshCw className="w-3 h-3 animate-spin" />
                              ) : (
                                <ArrowLeftRight className="w-3 h-3" />
                              )}
                              So sánh &amp; hợp nhất vào ID này
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {canManage && deletedProjects.length > 0 && (
                <div className="bg-rose-50/60 border border-rose-200 rounded-2xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-800">
                      <Trash2 className="w-4 h-4" /> Dự án trong Thùng rác ({deletedProjects.length})
                    </div>
                    <span className="text-[9px] text-rose-600 font-bold">Mặc định 7 ngày</span>
                  </div>
                  <div className="space-y-1.5">
                    {deletedProjects.map((entry) => {
                      const daysLeft = Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
                      return (
                        <div key={entry.projectId} className="bg-white border border-rose-100 rounded-xl p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-slate-800 truncate">{entry.name || entry.projectId}</div>
                            <div className="text-[9px] text-slate-500">ID {shortProjectId(entry.projectId)} · còn {daysLeft} ngày</div>
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button type="button" onClick={() => void restoreDeletedProject(entry)} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[9px] font-bold hover:bg-emerald-700">Khôi phục</button>
                              <button type="button" onClick={() => void purgeDeletedProjectLocal(entry)} className="px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[9px] font-bold hover:bg-rose-100">Xóa hẳn</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Create New Project Section + local orphan maintenance are ADMIN-only. */}
              {canManage && <>
              {isCreating ? (
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleCreateProject();
                  }}
                  className="bg-slate-50 p-3.5 rounded-2xl border border-indigo-200 space-y-3 animate-in fade-in duration-150"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                    <FolderPlus className="w-4 h-4 text-indigo-600" />
                    <span>Tạo dự án mới</span>
                  </div>

                  <input
                    type="text"
                    autoFocus
                    placeholder="Nhập tên dự án mới..."
                    value={newProjectName}
                    onChange={e => setNewProjectName(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all"
                  />

                  <div className="bg-white p-2.5 rounded-xl border border-slate-200 space-y-2.5">
                    <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={duplicateFromCurrent} 
                        onChange={(e) => {
                          setDuplicateFromCurrent(e.target.checked);
                          if (e.target.checked) setTemplateSourceProjectId(activeId || getActiveProjectId());
                        }}
                        className="w-4 h-4 mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-bold text-slate-800">Tạo từ mẫu công trình</span>
                        <p className="text-[10px] text-slate-500 font-normal mt-0.5">
                          Chỉ sao chép danh mục/cấu trúc đã chọn; luôn đặt lại tiến độ. Không sao chép tồn kho, phiếu nhập/xuất, defect, quân số, ảnh hoặc lịch sử.
                        </p>
                      </div>
                    </label>
                    {duplicateFromCurrent && (
                      <div className="pl-6 space-y-2">
                        <select
                          value={templateSourceProjectId}
                          onChange={(e) => setTemplateSourceProjectId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-800"
                        >
                          {projects.map((project) => <option key={project.id} value={project.id}>Mẫu từ: {project.name}{project.id === activeId ? ' (đang mở)' : ''}</option>)}
                        </select>
                        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                          {([
                            ['structure', 'Khu/Khối · Tầng · Căn'],
                            ['workVolumes', 'Hạng mục thi công'],
                            ['materialNorms', 'Định mức vật tư'],
                            ['teams', 'Danh mục đội thi công'],
                            ['checklist', 'Mẫu checklist'],
                          ] as const).map(([key, label]) => (
                            <label key={key} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1.5 cursor-pointer hover:bg-slate-50">
                              <input
                                type="checkbox"
                                checked={templateCopyOptions[key]}
                                disabled={key === 'workVolumes' && templateCopyOptions.materialNorms}
                                onChange={(e) => setTemplateCopyOptions((current) => {
                                  const next = { ...current, [key]: e.target.checked };
                                  if (key === 'materialNorms' && e.target.checked) next.workVolumes = true;
                                  return next;
                                })}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                              />
                              <span className={`font-semibold ${key === 'workVolumes' && templateCopyOptions.materialNorms ? 'text-slate-400' : 'text-slate-700'}`}>{label}</span>
                            </label>
                          ))}
                        </div>
                        <div className="text-[9px] leading-4 text-amber-700 font-semibold">Thiết bị hiện chưa có master catalog độc lập; không tạo giao dịch kho giả chỉ để làm mẫu.</div>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsCreating(false)}
                      className="flex-1 py-2 font-bold text-slate-600 bg-white border border-slate-300 rounded-xl text-xs hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={!newProjectName.trim()}
                      className="flex-1 py-2 font-bold text-white bg-indigo-600 rounded-xl text-xs hover:bg-indigo-700 disabled:opacity-50 transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1"
                    >
                      <Plus className="w-4 h-4" /> Tạo ngay
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreating(true)}
                  className="w-full py-2.5 bg-white border-2 border-dashed border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50/50 text-indigo-700 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer text-xs shadow-2xs"
                >
                  <Plus className="w-4 h-4 text-indigo-600" />
                  Thêm dự án mới
                </button>
              )}

              {/* 🧹 CARD: ORPHAN PROJECT DIAGNOSTICS & CLEANUP */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-3 mt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-amber-600" />
                    <div>
                      <h4 className="text-xs font-bold text-slate-800">Bảo trì dữ liệu</h4>
                      <p className="text-[10px] text-slate-500">Kiểm tra dữ liệu dự án còn trên thiết bị nhưng chưa có trong danh sách Cloud. Có thể khôi phục trước khi xóa.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleScanOrphans}
                    disabled={isScanningOrphans}
                    className="px-2.5 py-1.5 bg-amber-100/80 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-2xs shrink-0"
                  >
                    {isScanningOrphans ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>{isScanningOrphans ? 'Đang kiểm tra...' : 'Kiểm tra dữ liệu'}</span>
                  </button>
                </div>

                {orphanScanResult && (
                  <div className="space-y-2.5 pt-1">
                    {orphanScanResult.orphanProjects.length === 0 ? (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-emerald-800 text-[11px] font-medium flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Không phát hiện dữ liệu dự án cục bộ bị tách khỏi danh sách Cloud.</span>
                      </div>
                    ) : (
                      <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            Phát hiện {orphanScanResult.orphanProjects.length} dự án cục bộ chưa liên kết Cloud ({orphanScanResult.totalOrphanKeys} khóa dữ liệu)
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedOrphanIds.length === orphanScanResult.orphanProjects.length) {
                                  setSelectedOrphanIds([]);
                                } else {
                                  setSelectedOrphanIds(orphanScanResult.orphanProjects.map(p => p.id));
                                }
                              }}
                              className="text-[10px] font-bold text-amber-800 hover:underline"
                            >
                              {selectedOrphanIds.length === orphanScanResult.orphanProjects.length ? 'Bỏ chọn hết' : 'Chọn tất cả'}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                          {orphanScanResult.orphanProjects.map(p => (
                            <div
                              key={p.id}
                              className="p-2 bg-white rounded-lg border border-amber-200/80 text-[11px] space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-800 truncate">{p.name}</div>
                                  <div className="text-[9px] text-slate-400 font-mono break-all">{p.id}</div>
                                </div>
                                <span className="shrink-0 text-[10px] text-slate-500 font-medium bg-slate-100 px-1.5 py-0.5 rounded">
                                  {p.keys.length} mục
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleRecoverLocalProject(p)}
                                  disabled={Boolean(recoveringOrphanId)}
                                  className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  {recoveringOrphanId === p.id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <CloudUpload className="w-3 h-3" />}
                                  {recoveringOrphanId === p.id ? 'Đang khôi phục...' : 'Khôi phục lên Cloud'}
                                </button>
                                <label className="flex items-center gap-1.5 text-[10px] text-rose-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={selectedOrphanIds.includes(p.id)}
                                    onChange={e => {
                                      if (e.target.checked) {
                                        setSelectedOrphanIds([...selectedOrphanIds, p.id]);
                                      } else {
                                        setSelectedOrphanIds(selectedOrphanIds.filter(id => id !== p.id));
                                      }
                                    }}
                                    className="w-3.5 h-3.5 text-rose-600 rounded"
                                  />
                                  Chọn để xóa khỏi máy
                                </label>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleExportOrphansBackup}
                            disabled={selectedOrphanIds.length === 0}
                            className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <Download className="w-3 h-3 text-slate-500" />
                            <span>Tải bản sao lưu (.json)</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCleanupOrphans}
                            disabled={isCleaningOrphans || selectedOrphanIds.length === 0}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 shadow-xs"
                          >
                            {isCleaningOrphans ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                            <span>Xóa khỏi máy ({selectedOrphanIds.length})</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              </>}

            </div>
          )}

        </div>
      </div>

      {/* Smart Conflict Resolution & Merge Modal */}
      {showConflictModal && pendingImportData && (
        <ViewportModalPortal>
        <ConflictMergeModal
          localData={fullAppData}
          importedData={pendingImportData}
          onClose={() => {
            setShowConflictModal(false);
            setPendingImportData(null);
          }}
          onApplyMerged={(merged) => {
            if (onRestoreData) {
              onRestoreData(merged);
              const stats = analyzeImportData(merged);
              setImportedFileInfo({
                fileName: 'Hợp nhất dữ liệu thông minh',
                fileSizeStr: 'Được gộp & tối ưu',
                ...stats
              });
            }
            setShowConflictModal(false);
            setPendingImportData(null);
          }}
        />
        </ViewportModalPortal>
      )}

      {/* MULTI-PROJECT INTELLIGENT SYNC & IMPORT MODAL */}
      {multiProjectSyncState && (
        <ViewportModalPortal>
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-[340] flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col border border-indigo-100 shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="hnl-multiproject-sync-header p-4 sm:p-5 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-blue-50/40 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    Đồng bộ &amp; nhập dự án
                    <span className="px-2 py-0.5 text-xs font-bold bg-indigo-100 text-indigo-700 rounded-full">
                      {multiProjectSyncState.items.length} dự án
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 truncate max-w-md" title={multiProjectSyncState.fileName}>
                    Nguồn: <span className="font-semibold text-slate-700">{multiProjectSyncState.fileName}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {if(!Object.keys(restoreJournal).length||await confirmAsync('Đóng sẽ mất khả năng tiếp tục tự động phần còn thiếu trong phiên này. Không nhập lại để ghi đè dữ liệu chính. Vẫn đóng?'))setMultiProjectSyncState(null);}}
                disabled={isExecutingMultiSync}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-white transition-all cursor-pointer font-bold text-lg leading-none"
              >
                &times;
              </button>
            </div>

            {/* Subtitle / Tip banner */}
            <div className="px-4 py-2.5 bg-blue-50/70 border-b border-blue-100 text-[11px] text-blue-900 flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                Hệ thống tự động phân loại theo <strong>Mã định danh (ID)</strong> của từng dự án. Các dự án mới sẽ được tạo và giữ nguyên ID gốc để đồng bộ đa thiết bị; dự án trùng ID sẽ được hợp nhất thông minh mà không làm ảnh hưởng lẫn nhau.
              </span>
            </div>

            {/* Projects List */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
              {!multiProjectSyncState.rawData?.[AUX_BACKUP_KEY]&&<p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900">Bản sao chưa có dữ liệu thanh toán, đặt hàng và thiết bị. Dữ liệu hiện hành được giữ nguyên.</p>}
              {multiProjectSyncState.rawData?.[CHILD_CATALOG_BACKUP_KEY]&&<p className="rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-700">
                Danh mục hạng mục con và đơn giá: chỉ bổ sung mục thiếu đúng ID dự án; giữ nguyên mọi mục/giá hiện hành, kể cả 0 hoặc ngừng áp giá. Mục đã lưu trữ không tự kích hoạt lại.
              </p>}
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                {multiProjectSyncState.rawData?.[TEAM_RATE_BACKUP_KEY]
                  ? 'Tệp có đơn giá cũ ngoài danh mục. Giá cũ từ phiên bản trước cần đối chiếu riêng trong Khối lượng → Hạng mục con → Đơn giá cũ chưa chuyển danh mục.'
                  : multiProjectSyncState.rawData?.[CHILD_CATALOG_BACKUP_KEY]
                    ? 'Tệp không có đơn giá cũ ngoài danh mục. Đơn giá hạng mục con được đối chiếu theo từng dự án.'
                    : 'Tệp này chưa có phần đơn giá; đơn giá hiện hành được giữ nguyên.'}
              </p>
              {multiProjectSyncState.items.map((item, idx) => {
                const { candidate, existsLocally, localUpdatedAt, isLocalNewer, isIncomingNewer, action } = item;
                const counts = candidate.itemCounts;

                return (
                  <div
                    key={candidate.id || idx}
                    className={`p-4 rounded-xl border transition-all ${
                      action === 'SKIP'
                        ? 'border-slate-200 bg-slate-50/50 opacity-60'
                        : existsLocally
                        ? 'border-amber-200 bg-amber-50/20'
                        : 'border-emerald-200 bg-emerald-50/20'
                    }`}
                  >
                    {/* Top Row: Name, ID, Exists Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                        <span className="font-extrabold text-sm text-slate-900 truncate" title={candidate.name}>
                          {candidate.name}
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-mono bg-slate-100 text-slate-600 rounded border border-slate-200">
                          ID: {candidate.id}
                        </span>
                      </div>

                      <div>
                        {!existsLocally ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold bg-emerald-100 text-emerald-800 rounded-full border border-emerald-200">
                            ✨ Dự án mới (Chưa có trên máy)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-800 rounded-full border border-amber-200">
                            ⚠️ Đã có trên máy (Trùng ID)
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle: Content stats & Comparison */}
                    <div className="text-xs text-slate-600 bg-white/80 rounded-lg p-2.5 border border-slate-100 mb-3 space-y-1.5">
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700">
                        <span>📦 {counts.inventory} vật tư</span>
                        <span>📋 {counts.workVolumes} đầu việc</span>
                        <span>📐 {counts.floorPlans} bản vẽ</span>
                        <span>⚠️ {counts.defects} lỗi</span>
                        <span>🏢 {counts.roomProgressList} căn</span>
                        <span>✅ {counts.checklist} kiểm</span>
                        <span>👷 {counts.crewRecords} điểm danh</span>
                      </div>

                      {existsLocally && (
                        <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                          <div>
                            <span className="text-slate-400">Máy này:</span>{' '}
                            <span className="font-semibold text-slate-700">
                              {localUpdatedAt ? formatDateTime(localUpdatedAt) : 'Chưa có mốc thời gian'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Trong tệp:</span>{' '}
                            <span className="font-semibold text-slate-700">
                              {candidate.updatedAt ? formatDateTime(candidate.updatedAt) : 'Chưa có mốc thời gian'}
                            </span>
                          </div>
                          <div>
                            {isLocalNewer ? (
                              <span className="text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                ⚡ Dữ liệu trên máy MỚI HƠN
                              </span>
                            ) : isIncomingNewer ? (
                              <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                ✨ Dữ liệu trong tệp MỚI HƠN
                              </span>
                            ) : (
                              <span className="text-slate-500 font-medium">Thời gian tương đương</span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {currentRestoreReview?.projects.find(review=>review.projectId===candidate.id)&&
                      <ChildRateRestoreReview review={currentRestoreReview.projects.find(review=>review.projectId===candidate.id)!}/>}
                    {restoreJournal[candidate.id]&&<p className="mt-2 text-xs text-slate-700">
                       {restoreJournal[candidate.id].phase==='done'?'Đã hoàn tất dự án.':restoreJournal[candidate.id].phase==='primary-confirmed'?'Đã phục hồi dữ liệu chính. Chỉ tiếp tục phần còn thiếu.':'Chưa xác minh xong dữ liệu chính. Dừng ghi đè để đối chiếu Cloud.'}
                    </p>}
                    {/* Action Selector Buttons */}
                    <fieldset disabled={isExecutingMultiSync||Object.keys(restoreJournal).length>0}>
                      <div className="text-[11px] font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                        <span>Hành động áp dụng:</span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          {action === 'CREATE_PRESERVE_ID' && 'Tạo dự án mới giữ nguyên ID để đồng bộ'}
                          {action === 'SMART_MERGE' && 'Gộp 2 bên, tự động giữ mục mới nhất'}
                          {action === 'KEEP_LOCAL' && 'Bỏ qua tệp, bảo toàn 100% dữ liệu máy'}
                          {action === 'OVERWRITE_FILE' && 'Ghi đè hoàn toàn bằng dữ liệu tệp'}
                          {action === 'IMPORT_AS_NEW_COPY' && 'Tạo dự án mới độc lập (mã ID mới)'}
                          {action === 'SKIP' && 'Bỏ qua, không nạp dự án này'}
                        </span>
                      </div>

                      {!existsLocally ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setMultiProjectSyncState(prev => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  items: prev.items.map((it, i) => i === idx ? { ...it, action: 'CREATE_PRESERVE_ID' } : it)
                                };
                              });
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                              action === 'CREATE_PRESERVE_ID'
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <CheckCircle className="w-3.5 h-3.5" /> Khôi phục vào dự án hiện có (giữ ID)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMultiProjectSyncState(prev => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  items: prev.items.map((it, i) => i === idx ? { ...it, action: 'SKIP' } : it)
                                };
                              });
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              action === 'SKIP'
                                ? 'bg-slate-700 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            Bỏ qua
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMultiProjectSyncState(prev => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  items: prev.items.map((it, i) => i === idx ? { ...it, action: 'SMART_MERGE' } : it)
                                };
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                              action === 'SMART_MERGE'
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-indigo-50/50'
                            }`}
                          >
                            <Sparkles className="w-3 h-3 text-amber-300" /> Hợp nhất theo ID & dữ liệu mới hơn
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMultiProjectSyncState(prev => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  items: prev.items.map((it, i) => i === idx ? { ...it, action: 'KEEP_LOCAL' } : it)
                                };
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                              action === 'KEEP_LOCAL'
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-blue-50/50'
                            }`}
                          >
                            Giữ dữ liệu hiện tại
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMultiProjectSyncState(prev => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  items: prev.items.map((it, i) => i === idx ? { ...it, action: 'OVERWRITE_FILE' } : it)
                                };
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                              action === 'OVERWRITE_FILE'
                                ? 'bg-rose-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-rose-50/50'
                            }`}
                          >
                            Khôi phục từ bản sao lưu
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMultiProjectSyncState(prev => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  items: prev.items.map((it, i) => i === idx ? { ...it, action: 'IMPORT_AS_NEW_COPY' } : it)
                                };
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                              action === 'IMPORT_AS_NEW_COPY'
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-purple-50/50'
                            }`}
                          >
                            Tạo bản sao mới
                          </button>
                        </div>
                      )}
                    </fieldset>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 min-w-0">
                <div>{multiProjectSyncState.items.filter(it => it.action !== 'SKIP' && it.action !== 'KEEP_LOCAL').length} / {multiProjectSyncState.items.length} dự án sẽ được nạp/đồng bộ</div>
                {uncertainPrimary&&<p className="mt-1 text-rose-700">Không tự ghi đè lại. Kiểm tra dữ liệu Cloud trước khi tiếp tục.</p>}
                {!uncertainPrimary&&Object.keys(restoreJournal).length>0&&<p className="mt-1 text-slate-700">Giữ cửa sổ này để tiếp tục phần thiếu, tránh phục hồi lại dữ liệu chính.</p>}
                {isExecutingMultiSync && multiSyncProgress ? (
                  <div className="mt-1 font-semibold text-indigo-700 truncate max-w-[280px] sm:max-w-md" title={multiSyncProgress.label}>
                    {multiSyncProgress.label}
                    {Number.isFinite(multiSyncProgress.total) && Number(multiSyncProgress.total) > 0
                      ? ` ${Number(multiSyncProgress.done || 0)}/${Number(multiSyncProgress.total)}`
                      : ''}
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {if(!Object.keys(restoreJournal).length||await confirmAsync('Đóng sẽ mất khả năng tiếp tục tự động phần còn thiếu trong phiên này. Không nhập lại để ghi đè dữ liệu chính. Vẫn đóng?'))setMultiProjectSyncState(null);}}
                  disabled={isExecutingMultiSync}
                  className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl font-bold text-xs cursor-pointer transition-all"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={executeFullReplaceRestore}
                  disabled={isExecutingMultiSync}
                  title="Xóa các dự án khác trên máy và thay thế 100% bằng danh sách dự án trong tệp sao lưu"
                  className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl font-bold text-xs cursor-pointer transition-all shadow-2xs flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>Thay Thế Toàn Bộ (Full Replace)</span>
                </button>
                <button
                  type="button"
                  onClick={executeMultiProjectSync}
                  disabled={isExecutingMultiSync||uncertainPrimary}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs cursor-pointer transition-all shadow-xs flex items-center gap-2 disabled:opacity-50"
                >
                  {isExecutingMultiSync ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> {multiSyncProgress?.label || 'Đang đồng bộ…'}
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" /> {reviewRequired&&!currentRestoreReview?'Đối chiếu trước khi nhập':Object.keys(restoreJournal).length?'Tiếp tục phần còn thiếu':'Tiến hành đồng bộ & nhập'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}

      {/* CONFIRM DELETE CLOUD BACKUP MODAL */}
      {canBackup && deletingCloudBackupTarget && (
        <ViewportModalPortal>
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[330] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 max-w-xs w-full space-y-4 border border-rose-100 shadow-2xl text-center">
            <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Xóa bản sao lưu đám mây</h3>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                Bạn có chắc chắn muốn xóa bản sao lưu đám mây <strong className="text-slate-800 font-bold">"{deletingCloudBackupTarget.name}"</strong> không?
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingCloudBackupTarget(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={executeDeleteCloudBackup}
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs shadow-xs"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}

      {/* 📥 SUCCESSFUL MANUAL EXPORT SUMMARY OVERLAY */}
      {/* JSON export scope picker: shown only on explicit JSON export. */}
      {showJsonScopePicker && (
        <ViewportModalPortal>
        <div data-hnl-viewport-overlay="json-export-scope" className="fixed inset-0 z-[320] flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-4 w-full max-w-md shadow-2xl border border-slate-200 space-y-3 max-h-[86vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <Layers3 className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900">Chọn phạm vi xuất bản sao JSON</h3>
                  <p className="text-[10.5px] text-slate-500 mt-0.5 leading-relaxed">
                    Chỉ áp dụng cho file JSON sắp xuất. Không thay đổi Firebase realtime, Drive hoặc quyền truy cập dự án.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowJsonScopePicker(false)}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 shrink-0"
                title="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSaveScope('active')}
                className={`p-3 rounded-xl border text-left transition-all ${saveScope === 'active' ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-200' : 'border-slate-200 hover:bg-slate-50'}`}
              >
                <div className="text-xs font-extrabold text-slate-800">Dự án hiện tại</div>
                <div className="text-[9.5px] text-slate-500 mt-1 line-clamp-2">
                  {projects.find(p => p.id === activeId)?.name || 'Dự án đang mở'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSaveScope('selected')}
                className={`p-3 rounded-xl border text-left transition-all ${saveScope === 'selected' ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-200' : 'border-slate-200 hover:bg-slate-50'}`}
              >
                <div className="text-xs font-extrabold text-slate-800">Chọn nhiều dự án</div>
                <div className="text-[9.5px] text-slate-500 mt-1">Đã chọn {selectedProjectIds.length}/{projects.length}</div>
              </button>

              <button
                type="button"
                onClick={() => setSaveScope('all')}
                className={`p-3 rounded-xl border text-left transition-all ${saveScope === 'all' ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-200' : 'border-slate-200 hover:bg-slate-50'}`}
              >
                <div className="text-xs font-extrabold text-slate-800">Tất cả dự án</div>
                <div className="text-[9.5px] text-slate-500 mt-1">{projects.length} dự án hiện có</div>
              </button>
            </div>

            {saveScope === 'selected' && (
              <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold text-slate-700">Chọn dự án cần đưa vào tệp JSON</span>
                  <button
                    type="button"
                    onClick={selectAllProjects}
                    className="text-[10px] font-bold text-indigo-600 hover:underline shrink-0"
                  >
                    Chọn tất cả
                  </button>
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                  {sortedProjectsAll.map(p => {
                    const checked = selectedProjectIds.includes(p.id);
                    return (
                      <label key={p.id} className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200/80 hover:border-indigo-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectProject(p.id)}
                          className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 shrink-0"
                        />
                        <span className={`text-[10.5px] font-bold min-w-0 truncate ${checked ? 'text-indigo-900' : 'text-slate-600'}`}>
                          {p.name}{p.id === activeId ? ' · Đang mở' : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[10px] text-amber-900 leading-relaxed">
              File JSON chứa cả đơn giá thi công (chỉ ADMIN từng dự án được xuất). Nên bật mã hóa để bảo vệ giá. File có thể chứa ảnh nên dung lượng có thể lớn. Chọn “Dự án hiện tại” nếu chỉ cần sao lưu công trình đang làm để nhẹ và nhanh hơn.
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowJsonScopePicker(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (saveScope === 'selected' && selectedProjectIds.length === 0) return;
                  setShowJsonScopePicker(false);
                  await handleExportJsonForScope();
                }}
                disabled={saveScope === 'selected' && selectedProjectIds.length === 0}
                className="flex-[1.4] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs"
              >
                <Download className="w-3.5 h-3.5" /> Xuất JSON
              </button>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}

      {jsonExportProgress && (
        <ViewportModalPortal>
          <div className="fixed inset-0 z-[345] flex items-center justify-center bg-slate-900/65 p-3 backdrop-blur-sm" data-hnl-json-export-progress="true">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-5" role={jsonExportProgress.phase === 'error' ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="json-export-progress-title" aria-describedby="json-export-progress-detail">
              <div className="flex items-center gap-3">
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${jsonExportProgress.phase === 'error' ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'}`}>
                  {jsonExportProgress.phase === 'error' ? <AlertTriangle className="h-5 w-5" /> : <RefreshCw className="h-5 w-5 animate-spin" />}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 id="json-export-progress-title" className="text-sm font-extrabold text-slate-900">{jsonExportProgress.title}</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">{jsonExportProgress.phase === 'error' ? 'Không có tệp hoàn tất được xác nhận.' : `Xuất bản sao JSON · ${jsonExportElapsedSeconds} giây`}</p>
                </div>
              </div>
              <p id="json-export-progress-detail" role="status" aria-live="polite" className={`mt-3 break-words rounded-lg border px-3 py-2 text-xs leading-relaxed ${jsonExportProgress.phase === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                {jsonExportProgress.detail}
              </p>
              {jsonExportProgress.phase === 'error' ? (
                <button type="button" onClick={() => setJsonExportProgress(null)} className="mt-4 w-full rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-700">Đóng thông báo</button>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-4 gap-1.5" aria-label="Các bước xuất bản sao">
                    {([
                      ['reading', 'Dữ liệu'], ['photos', 'Ảnh'], ['packing', 'Đóng gói'], ['saving', 'Lưu tệp'],
                    ] as const).map(([phase, label], index) => {
                      const currentIndex = ['reading', 'photos', 'packing', 'saving'].indexOf(jsonExportProgress.phase);
                      return (
                        <div key={phase} className="min-w-0 space-y-1 text-center">
                          <div className={`h-1.5 rounded-full ${index <= currentIndex ? 'bg-indigo-500' : 'bg-slate-200'}`} />
                          <span className={`block text-[10px] font-semibold ${index <= currentIndex ? 'text-indigo-700' : 'text-slate-400'}`}>{label}</span>
                        </div>
                      );
                    })}
                  </div>
                  {typeof jsonExportProgress.total === 'number' && jsonExportProgress.total > 0 && typeof jsonExportProgress.completed === 'number' && (
                    <p className="mt-2 text-center text-xs font-bold text-indigo-700">
                      Đã xử lý {jsonExportProgress.completed}/{jsonExportProgress.total}
                    </p>
                  )}
                  <p className="mt-3 text-center text-[11px] text-slate-500">Vui lòng giữ ứng dụng mở. Tệp lớn và nhiều ảnh có thể cần thời gian.</p>
                </>
              )}
            </div>
          </div>
        </ViewportModalPortal>
      )}

      {exportedFileInfo && (
        <ViewportModalPortal>
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[330] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-4 border border-emerald-100 shadow-2xl relative">
            <button 
              type="button" 
              onClick={() => setExportedFileInfo(null)} 
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-all font-bold"
            >
              &times;
            </button>

            <div className="text-center">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-2 shadow-xs">
                <CheckCircle className="w-6 h-6 text-emerald-600" />
              </div>
              <h3 className="text-sm font-extrabold text-slate-950">Xuất tệp JSON thành công!</h3>
              <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                Ứng dụng đã hoàn tất việc tạo và gửi tệp JSON đến bộ lưu trên thiết bị. Hãy kiểm tra thư mục Tải xuống.
              </p>
            </div>

            <div className="bg-slate-50/70 rounded-xl border border-slate-200/60 p-3 space-y-2.5">
              {/* File details */}
              <div className="grid grid-cols-2 gap-x-2 text-[10px] border-b border-slate-200/40 pb-2">
                <div>
                  <span className="text-slate-500 font-semibold block">Tên tệp tin:</span>
                  <span className="text-slate-800 font-extrabold truncate block max-w-[140px]" title={exportedFileInfo.fileName}>
                    {exportedFileInfo.fileName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block">Dung lượng tệp:</span>
                  <span className="text-emerald-700 font-black block">
                    {exportedFileInfo.fileSizeStr}
                  </span>
                </div>
              </div>

              {/* Projects List */}
              <div className="space-y-1">
                <span className="text-slate-500 text-[9px] font-bold uppercase tracking-wider block">Dự án đã xuất ({exportedFileInfo.projectsExported.length})</span>
                <div className="flex flex-wrap gap-1 max-h-[60px] overflow-y-auto">
                  {exportedFileInfo.projectsExported.map((name, i) => (
                    <span key={i} className="bg-indigo-50 text-indigo-700 text-[9px] font-extrabold px-2 py-0.5 rounded border border-indigo-100/60">
                      🏢 {name}
                    </span>
                  ))}
                </div>
              </div>

              {/* Categories Grid */}
              <div className="space-y-1.5 pt-0.5">
                <span className="text-slate-500 text-[9px] font-bold uppercase tracking-wider block">Chi tiết danh mục đã đóng gói ({exportedFileInfo.categoriesExported.length})</span>
                {exportedFileInfo.categoriesExported.length > 0 ? (
                  <div className="space-y-1 max-h-[160px] overflow-y-auto pr-0.5">
                    {exportedFileInfo.categoriesExported.map((cat, i) => {
                      const CatIcon = cat.icon;
                      return (
                        <div key={i} className="flex items-start gap-2 p-1.5 bg-white border border-slate-200/80 rounded-lg shadow-3xs hover:bg-slate-50/50 transition-colors">
                          <div className="p-1 rounded bg-slate-50 text-slate-600 mt-0.5 shrink-0">
                            <CatIcon className="w-3.5 h-3.5" />
                          </div>
                          <div className="leading-normal flex-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-extrabold text-slate-800">{cat.label}</span>
                              <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded-full">{cat.count}</span>
                            </div>
                            {cat.details && (
                              <span className="text-[9px] text-slate-500 font-medium block mt-0.5">{cat.details}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-[9px] text-slate-400 italic block">Không có bản ghi nào được ghi nhận</span>
                )}
              </div>

              {/* Detailed Image Audit */}
              {exportedFileInfo.imageStats.hasImages && exportedFileInfo.imageStats.detailStats && exportedFileInfo.imageStats.detailStats.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-200/40">
                  <span className="text-slate-500 text-[9px] font-bold uppercase tracking-wider block">Vị trí ảnh đính kèm ({exportedFileInfo.imageStats.imageCount} ảnh)</span>
                  <div className="grid grid-cols-1 gap-1">
                    {exportedFileInfo.imageStats.detailStats.map((imgStat, i) => (
                      <div key={i} className="flex justify-between items-center text-[9px] bg-emerald-50/40 text-emerald-800 border border-emerald-100/40 px-2 py-1 rounded">
                        <span className="font-semibold">📸 {imgStat.label}:</span>
                        <span className="font-black">{imgStat.count} hình</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Photos check fallback */}
              {!exportedFileInfo.imageStats.hasImages && (
                <div className="pt-2 border-t border-slate-200/40 flex items-center justify-between text-[10px]">
                  <span className="text-slate-500 font-bold">Hình ảnh đính kèm:</span>
                  <span className="text-slate-400 bg-slate-100 border border-slate-200/40 font-semibold px-2 py-0.5 rounded-full text-[9px]">
                    Không chứa hình ảnh
                  </span>
                </div>
              )}

              {/* Integrity check */}
              <div className="pt-1.5 flex items-center gap-1 text-[9px] font-bold text-emerald-800">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
                <span>Cấu trúc tệp hoàn toàn đầy đủ &amp; an toàn để khôi phục!</span>
              </div>
            </div>

            <div className="flex pt-1">
              <button
                type="button"
                onClick={() => setExportedFileInfo(null)}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-colors cursor-pointer shadow-xs active:scale-95"
              >
                Xác Nhận &amp; Đóng
              </button>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}

      {/* 📥 SUCCESSFUL MANUAL IMPORT SUMMARY OVERLAY */}
      {importedFileInfo && (
        <ViewportModalPortal>
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[330] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-4 border border-indigo-100 shadow-2xl relative">
            <button 
              type="button" 
              onClick={() => window.location.reload()} 
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-all font-bold"
            >
              &times;
            </button>

            <div className="text-center">
              <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mx-auto mb-2 shadow-xs">
                <CheckCircle className="w-6 h-6 text-indigo-600" />
              </div>
              <h3 className="text-sm font-extrabold text-slate-950">Khôi Phục Dữ Liệu Thành Công!</h3>
              <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                Hệ thống đã nạp và lưu trữ thành công các hạng mục sau từ tệp JSON của bạn.
              </p>
            </div>

            <div className="bg-slate-50/70 rounded-xl border border-slate-200/60 p-3 space-y-2.5">
              {/* File details */}
              <div className="grid grid-cols-2 gap-x-2 text-[10px] border-b border-slate-200/40 pb-2">
                <div>
                  <span className="text-slate-500 font-semibold block">Nguồn tệp:</span>
                  <span className="text-slate-800 font-extrabold truncate block max-w-[140px]" title={importedFileInfo.fileName}>
                    {importedFileInfo.fileName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block">Dung lượng:</span>
                  <span className="text-indigo-700 font-black block">
                    {importedFileInfo.fileSizeStr}
                  </span>
                </div>
              </div>

              {/* Projects List */}
              <div className="space-y-1">
                <span className="text-slate-500 text-[9px] font-bold uppercase tracking-wider block">Dự án đã khôi phục ({importedFileInfo.projectsImported.length})</span>
                <div className="flex flex-wrap gap-1 max-h-[60px] overflow-y-auto">
                  {importedFileInfo.projectsImported.map((name, i) => (
                    <span key={i} className="bg-indigo-50 text-indigo-700 text-[9px] font-extrabold px-2 py-0.5 rounded border border-indigo-100/60">
                      🏢 {name}
                    </span>
                  ))}
                </div>
              </div>

              {/* Categories Grid */}
              <div className="space-y-1.5 pt-0.5">
                <span className="text-slate-500 text-[9px] font-bold uppercase tracking-wider block">Chi tiết danh mục đã khôi phục ({importedFileInfo.categoriesImported.length})</span>
                {importedFileInfo.categoriesImported.length > 0 ? (
                  <div className="space-y-1 max-h-[160px] overflow-y-auto pr-0.5">
                    {importedFileInfo.categoriesImported.map((cat, i) => {
                      const CatIcon = cat.icon;
                      return (
                        <div key={i} className="flex items-start gap-2 p-1.5 bg-white border border-slate-200/80 rounded-lg shadow-3xs hover:bg-slate-50/50 transition-colors">
                          <div className="p-1 rounded bg-slate-50 text-slate-600 mt-0.5 shrink-0">
                            <CatIcon className="w-3.5 h-3.5" />
                          </div>
                          <div className="leading-normal flex-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-extrabold text-slate-800">{cat.label}</span>
                              <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded-full">{cat.count}</span>
                            </div>
                            {cat.details && (
                              <span className="text-[9px] text-slate-500 font-medium block mt-0.5">{cat.details}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-[9px] text-slate-400 italic block">Không ghi nhận danh mục nào</span>
                )}
              </div>

              {/* Detailed Image Audit */}
              {importedFileInfo.imageStats.hasImages && importedFileInfo.imageStats.detailStats && importedFileInfo.imageStats.detailStats.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-200/40">
                  <span className="text-slate-500 text-[9px] font-bold uppercase tracking-wider block">Vị trí ảnh đính kèm ({importedFileInfo.imageStats.imageCount} ảnh)</span>
                  <div className="grid grid-cols-1 gap-1">
                    {importedFileInfo.imageStats.detailStats.map((imgStat, i) => (
                      <div key={i} className="flex justify-between items-center text-[9px] bg-emerald-50/40 text-emerald-800 border border-emerald-100/40 px-2 py-1 rounded">
                        <span className="font-semibold">📸 {imgStat.label}:</span>
                        <span className="font-black">{imgStat.count} hình</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Photos check fallback */}
              {!importedFileInfo.imageStats.hasImages && (
                <div className="pt-2 border-t border-slate-200/40 flex items-center justify-between text-[10px]">
                  <span className="text-slate-500 font-bold">Hình ảnh đính kèm:</span>
                  <span className="text-slate-400 bg-slate-100 border border-slate-200/40 font-semibold px-2 py-0.5 rounded-full text-[9px]">
                    Không chứa hình ảnh
                  </span>
                </div>
              )}

              {/* Integrity check */}
              <div className="pt-1.5 flex items-center gap-1 text-[9px] font-bold text-emerald-800">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
                <span>Cấu trúc tệp hoàn toàn đầy đủ &amp; đồng bộ hoàn hảo!</span>
              </div>
            </div>

            <div className="flex pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs transition-colors cursor-pointer shadow-xs active:scale-95"
              >
                Xác Nhận &amp; Hoàn Tất
              </button>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}

      {/* Decrypt Password Modal for AES-GCM Encrypted Backups */}
      {pendingEncryptedPayload && (
        <ViewportModalPortal>
        <div className="fixed inset-0 z-[320] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-5 w-full max-w-md shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-extrabold text-slate-800 text-sm">
                  Tệp sao lưu đã được mã hóa (AES-256)
                </h3>
                <p className="text-slate-500 text-xs truncate">
                  {pendingImportFileInfo?.name || 'Bản sao lưu bảo mật'}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Tệp sao lưu này được bảo vệ bằng chuẩn mã hóa cấp cao AES-256-GCM. Vui lòng nhập mật khẩu để mở khóa và xem nội dung:
            </p>

            <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl text-[10.5px] text-amber-900 leading-relaxed">
              ⚠️ <strong>Lưu ý bảo mật:</strong> Mật khẩu mã hóa AES-256 không thể khôi phục nếu bị quên. Nếu quên mật khẩu, hãy sử dụng bản sao lưu khác hoặc dùng dữ liệu hiện có để xuất bản sao lưu mới.
            </div>

            {pendingEncryptedPayload.hint && (
              <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs text-indigo-950">
                <span className="font-bold">💡 Gợi ý mật khẩu:</span> {pendingEncryptedPayload.hint}
              </div>
            )}

            <div className="space-y-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Mật Khẩu Giải Mã Hiện Tại:
                </label>
                <input
                  type="password"
                  placeholder="Nhập mật khẩu hiện tại..."
                  value={decryptPassword}
                  onChange={(e) => {
                    setDecryptPassword(e.target.value);
                    setDecryptError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !showReencryptOptions) handlePerformDecryption();
                  }}
                  autoFocus
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                />
              </div>

              {/* Option to Change Backup Password */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowReencryptOptions(!showReencryptOptions)}
                  className="text-[11px] text-indigo-600 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Key className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{showReencryptOptions ? 'Ẩn tùy chọn đổi mật khẩu tệp' : 'Muốn đổi mật khẩu mới cho tệp sao lưu này?'}</span>
                </button>

                {showReencryptOptions && (
                  <div className="mt-2 p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-2 animate-in fade-in duration-150">
                    <div>
                      <label className="block text-[10px] font-extrabold text-indigo-950 mb-0.5">
                        Mật khẩu mới cho tệp sao lưu (tối thiểu 4 ký tự):
                      </label>
                      <input
                        type="password"
                        placeholder="Nhập mật khẩu mới..."
                        value={newReencryptPassword}
                        onChange={(e) => setNewReencryptPassword(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono outline-none focus:border-indigo-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        Gợi Ý Mật Khẩu Mới (Tùy chọn):
                      </label>
                      <input
                        type="text"
                        placeholder="Ví dụ: Tên công trình + 2026"
                        value={newReencryptHint}
                        onChange={(e) => setNewReencryptHint(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-indigo-600"
                      />
                    </div>
                  </div>
                )}
              </div>

              {decryptError && (
                <p className="text-[11px] text-rose-600 font-bold flex items-center gap-1 pt-1">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>{decryptError}</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setPendingEncryptedPayload(null);
                  setDecryptPassword('');
                  setDecryptError('');
                  setShowReencryptOptions(false);
                  setNewReencryptPassword('');
                  setNewReencryptHint('');
                }}
                className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Hủy Bỏ
              </button>

              <div className="flex items-center gap-2">
                {showReencryptOptions && (
                  <button
                    type="button"
                    onClick={handleReencryptBackupPayload}
                    disabled={isDecrypting || !decryptPassword || !newReencryptPassword}
                    className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                  >
                    {isDecrypting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>Đổi Mật Khẩu &amp; Tải Tệp</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePerformDecryption}
                  disabled={isDecrypting || !decryptPassword}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-xs flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isDecrypting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Key className="w-3.5 h-3.5" />}
                  <span>Giải Mã &amp; Khôi Phục</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        </ViewportModalPortal>
      )}
    </div>
  );
};
