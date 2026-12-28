import { appendProjectBackupDump, assertUniqueBackupIds, backupSharedSettings } from './utils/projectBackupSerialization';
import { collectProjectBackupSections, assertBackupAdmin } from './lib/projectBackupSections';
import { desktopRefreshProblem } from './utils/desktopRefreshGate';
import { paymentDraftHistory, paymentReplayBlockReason, replayPaymentCell } from './utils/teamPaymentAdvance';
import { useTeamPaymentDraftSync } from './lib/useTeamPaymentDraftSync';
import { assertMaterialCatalogDeletionAllowed, localMaterialOrderRows, sameMaterialDeletionTarget } from './lib/materialCatalogDeletion';
import { materialDeletionError, materialDeletionWarnings } from './utils/materialCatalogDeletion';
import { mergeMaterialNormUpserts } from './utils/materialNormImportDelta';
import { pruneMaterialChildSelection,materialChildSelection } from './utils/materialChildSelection';
import {useWarehouseOrderSync} from './hooks/useWarehouseOrderSync';
import { createWarehouseReadCache } from './utils/warehouseReadCache';
import { getHnlPrimaryThemeColors } from './utils/hnlPrimaryTheme';
import { GlobalConfirmModal } from './components/GlobalConfirmModal';
import { ContextBackButton } from './components/ContextBackButton';
import type { CrewVoucherOrigin, CrewVoucherReturnRequest } from './components/CrewTabBase';
import { captureScopedUndoStep, applyScopedUndoStep, type ScopedUndoStep } from './utils/undoRedoScoped';
import { assertP21DemoFullProjectSaveBoundary, p21DemoLocalMutationError, p21DemoHistoryMutationError } from './utils/p21DemoWriterBoundary';
import { ROOM_SIDECAR_DEMO_MODE } from './lib/roomSidecarDemoMode';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { DesktopWorkspaceHeader, type DesktopWorkspaceMode } from './components/DesktopWorkspaceHeader';
import { detectChromeDesktopSiteOnTouchDevice, canUsePcQuickEdit } from './utils/desktopSiteMode.mjs';
import { HardDrive, RefreshCw } from 'lucide-react';
import { safeSetLocalStorageItem } from './utils/storage';
import { prepareFloorPlansForBackupRestore } from './utils/floorPlanBackupRestore';
import { parseLegacyTimestamp, formatDateTime, toLocalDateInputValue } from './utils/dateFormatter';
import { AppLockOverlay } from './components/AppLockOverlay';
import { AppAuthGate } from './components/AppAuthGate';
import { SecurityModal } from './components/SecurityModal';
import { getStoredPinLockConfig, applyRemotePinReset, logAuditAction, getCurrentUserRole, setCurrentUserRole, UserRole, canEditProjectData, canManageProjects, canManageWorkVolumeStructure, canViewFinancials, canManageFloorPlanStructure, canManageMaterialNorms, canManageTeams, canManageChecklistStructure, canDeleteBusinessData, canDeleteCrewRecord, canManageBackups, canUseGlobalUndoRedo, canEditWarehouseData, canEditDefectData, canEditChecklistData, canEditCrewData, canImportData } from './utils/securityUtils';
import { cacheVerifiedProjectRole, getCachedVerifiedProjectRole, getRememberedVerifiedAuthIdentity, rememberVerifiedAuthIdentity } from './utils/offlineAccess';
import { loadVerifiedOfflineBusinessSnapshot, saveVerifiedOfflineBusinessSnapshot } from './lib/verifiedOfflineBusinessSnapshot';
import { applyVerifiedOfflineWorkingDelta, buildVerifiedOfflineWorkingDelta, clearVerifiedOfflineWorkingDelta, loadVerifiedOfflineWorkingDelta, saveVerifiedOfflineWorkingDelta } from './lib/verifiedOfflineWorkingState';
import { resolveVerifiedIdentityLabel } from './utils/authIdentityUtils';

function restoreLocalFloorPlanIdentity(cloudItem: any, localItem: any): any {
  if (!cloudItem || !localItem) return cloudItem;
  const merged = { ...cloudItem };
  const cloudFloorName = String(cloudItem.floorName || '').trim();
  const localFloorName = String(localItem.floorName || '').trim();
  if (!cloudFloorName && localFloorName) merged.floorName = localItem.floorName;

  const cloudGroupId = String(cloudItem.structureGroupId || '').trim();
  const localGroupId = String(localItem.structureGroupId || '').trim();
  if (!cloudGroupId && localGroupId) merged.structureGroupId = localItem.structureGroupId;

  if (!Number.isFinite(Number(cloudItem.order)) && Number.isFinite(Number(localItem.order))) {
    merged.order = localItem.order;
  }
  if (!String(cloudItem.uploadedAt || '').trim() && String(localItem.uploadedAt || '').trim()) {
    merged.uploadedAt = localItem.uploadedAt;
  }
  return merged;
}

function restoreLocalOmittedImages(cloudItem: any, localItem: any): any {
  if (!cloudItem || !localItem) return cloudItem;
  const merged = { ...cloudItem };
  // P0 floor-plan durability: a newer local replacement must survive an older Cloud
  // snapshot even when the Cloud row temporarily contains an empty/legacy imageUrl.
  // This also recovers pre-outbox DEV records that already have imageRevision > cloud.
  const pendingLocalFloorImage = String(localItem?.imageUrl || '');
  const pendingLocalFloorRevision = Number(localItem?.imageRevision || 0);
  const pendingCloudFloorRevision = Number(cloudItem?.imageCloudRevision || 0);
  const preservePendingFloorImage = (
    (pendingLocalFloorImage.startsWith('data:image/') || pendingLocalFloorImage.startsWith('blob:'))
    && pendingLocalFloorRevision > pendingCloudFloorRevision
  );
  if (preservePendingFloorImage) {
    merged.imageUrl = localItem.imageUrl;
    merged.imageRevision = localItem.imageRevision;
    merged.imageCloudRevision = localItem.imageCloudRevision;
    merged.cloudFileId = localItem.cloudFileId;
    merged.driveFileId = localItem.driveFileId;
    merged.driveUrl = localItem.driveUrl;
    merged.storageProvider = localItem.storageProvider;
    merged.storagePath = localItem.storagePath;
    merged.thumbnailPath = localItem.thumbnailPath;
    merged.storageMd5Hash = localItem.storageMd5Hash;
    merged.storageEtag = localItem.storageEtag;
    merged.imageMimeType = localItem.imageMimeType;
    merged.imageFileSize = localItem.imageFileSize;
    merged.imageCloudSyncedAt = localItem.imageCloudSyncedAt;
    merged.imageUploadState = localItem.imageUploadState;
    merged.imagePendingByUid = localItem.imagePendingByUid;
    merged.imageOutboxRevision = localItem.imageOutboxRevision;
  }
  for (const key of Object.keys(merged)) {
    const val = merged[key];
    if (typeof val === 'string' && (
      val.includes('[IMAGE_OMITTED_FOR_CLOUD_SIZE_LIMIT]') ||
      (key === 'imageUrl' && val.startsWith('cloud-floorplan:'))
    )) {
      const localImage = localItem[key];
      const localImageDisplayable = typeof localImage === 'string' && (
        localImage.startsWith('data:image/') || localImage.startsWith('blob:') || /^https?:\/\//i.test(localImage)
      );
      const cloudImageRevision = Number(cloudItem.imageCloudRevision || cloudItem.imageRevision || 0);
      const cloudSyncedRevision = Number(cloudItem.imageCloudRevision || 0);
      const localCloudRevision = Number(localItem.imageCloudRevision || 0);
      const localImageRevision = Number(localItem.imageRevision || 0);
      const localDisplayRevision = Number(localItem.imageDisplayRevision || localCloudRevision || 0);
      const sameDriveFile = Boolean(cloudItem.driveFileId && localItem.driveFileId && cloudItem.driveFileId === localItem.driveFileId);
      // A cached fallback may intentionally show revision N while Firestore already points
      // at revision N+1. Only retain a hydrated bitmap when its transient display revision
      // matches the Cloud revision; otherwise the local-first resolver must re-evaluate it.
      const sameSyncedImageRevision = cloudSyncedRevision > 0 && localDisplayRevision === cloudSyncedRevision;
      const localHasNewerUnsyncedImage = localImageRevision > cloudImageRevision;
      const isFloorPlanCloudMarker = key === 'imageUrl' && val.startsWith('cloud-floorplan:');
      const isOmittedMarker = val.includes('[IMAGE_OMITTED_FOR_CLOUD_SIZE_LIMIT]');
      if (localImageDisplayable && (key !== 'imageUrl' || (!isFloorPlanCloudMarker && !isOmittedMarker) || sameDriveFile || sameSyncedImageRevision || localHasNewerUnsyncedImage || isOmittedMarker)) {
        merged[key] = localImage;
        if (key === 'imageUrl') {
          merged.imageDisplayRevision = localDisplayRevision || localCloudRevision || localImageRevision;
          merged.imageDisplaySource = localItem.imageDisplaySource;
          merged.imageOfflineStale = Boolean(localItem.imageOfflineStale);
        }

        // While another device is still uploading a replacement, Firestore may first
        // publish an omitted-image metadata record. Keep showing the old local bitmap,
        // but DO NOT relabel it with the new image revision/cloud revision. Otherwise
        // the later real Drive/Firestore marker can be mistaken for the same image and
        // the remote device will stay stuck on the old drawing forever.
        if (key === 'imageUrl' && (localHasNewerUnsyncedImage || (isOmittedMarker && cloudImageRevision > localImageRevision))) {
          // Preserve the metadata that belongs to the bitmap we kept. This also
          // protects a second quick replacement: an older upload may finish later
          // with a newer updatedAt, but its lower imageRevision must never relabel
          // or suppress the newer local bitmap waiting to upload.
          merged.imageRevision = localImageRevision;
          merged.imageCloudRevision = localCloudRevision;
          merged.driveFileId = localItem.driveFileId;
          merged.driveUrl = localItem.driveUrl;
          merged.cloudFileId = localItem.cloudFileId;
          merged.storageProvider = localItem.storageProvider;
          merged.imageCloudSyncedAt = localItem.imageCloudSyncedAt;
        }
      }
    } else if (Array.isArray(val) && Array.isArray(localItem[key])) {
      merged[key] = val.map((item: any, idx: number) => {
        if (typeof item === 'string' && item.includes('[IMAGE_OMITTED_FOR_CLOUD_SIZE_LIMIT]')) {
          return localItem[key][idx] && typeof localItem[key][idx] === 'string' && !localItem[key][idx].includes('[IMAGE_OMITTED_FOR_CLOUD_SIZE_LIMIT]') ? localItem[key][idx] : item;
        } else if (item && typeof item === 'object') {
          return restoreLocalOmittedImages(item, localItem[key][idx]);
        }
        return item;
      });
    } else if (val && typeof val === 'object' && localItem[key] && typeof localItem[key] === 'object') {
      merged[key] = restoreLocalOmittedImages(val, localItem[key]);
    }
  }
  return merged;
}
import { subscribeToProjectRealtime, saveProjectDiffsToCloud, commitEmptyRoomCategoryDetach, commitRoomMainCategoryChanges, commitRoomQuantityAdjustment, commitQuickStructureGroupRename, commitDirectHighlightCas, commitNewCrewTeamAndLog, queueProjectDiffsToFirestoreOffline, saveProjectToCloud, getCloudPayload, getCurrentRealFirebaseUser, onAuthUserChanged, fetchProjectUserRoleFromCloud, subscribeProjectUserRoleRealtime, subscribeCurrentUserPinResetRealtime, signOutGoogle, fetchCurrentUserProjectsFromCloud, subscribeCurrentUserProjectsRealtime, subscribeProjectSharedSettings, fetchProjectSharedSettingsSnapshot, saveProjectSharedSettings, saveProjectAuditLog, loadProjectFromFirestoreCache, fetchProjectFromCloud, updateProjectPresence } from './lib/firebase';
import { REALTIME_STATE_KEYS, STATE_KEY_TO_CLOUD_NAME } from './config/realtimeCollections';
import { getChatRefreshOutboxState, hasPendingChatOutboxForCurrentUser } from './lib/chatService';
import { FIREBASE_ONLY_RUNTIME, LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED, LEGACY_LOCAL_IMPORT_ENABLED } from './config/runtimeArchitecture';
import { CURRENT_DATA_SCHEMA_VERSION } from './config/dataSchema';
import { 
  InventoryItem,
  InventoryItemKind,
  WorkVolume, 
  FloorPlan, 
  DefectItem, 
  ChecklistItem, 
  ChecklistStatus,
  DefectStatus,
  MaterialNorm,
  RoomProgressItem,
  CrewRecord,
  TeamInfo
} from './types';
import { canApplyDirectHighlightShapes, canApplyDirectHighlightQuantity } from './utils/floorHighlightDirectShapes';
import type { DirectHighlightCommitRequest } from './utils/floorHighlightDirectShapes';
import { validateEmptyRoomCategoryDetach, type EmptyRoomCategoryDetachRequest } from './utils/emptyRoomCategoryDetach';
import { validateRoomMainCategoryChange, type RoomMainCategoryChangeRequest } from './utils/roomMainCategoryChange';
import { planQuickGroupRename,quickStructureToken,type QuickGroupRenameRequest } from './utils/quickGridStructureEdits';
import { floorMetricSourceKey } from './utils/highlightMetricGeometry';
import { recalculateLinkedRoomQuantities, previewFloorCalibrationQuantities } from './utils/roomQuantityAutoUpdate';
import { planRoomQuantityAdjustment, assertQuantityAdjustmentApproved, type QuantityAdjustmentRequest } from './utils/roomQuantityAdjustment';
import { validateHighlightLayerOrder } from './utils/highlightLayerOrder';
import { remapDuplicatedHighlightOrder, remapDuplicatedRoomFormulaSettings } from './utils/floorPlanDuplicateMetadata';
import { GoogleAuthHeader } from './components/GoogleAuthHeader';
import { OfflineSyncBanner } from './components/OfflineSyncBanner';
import { RoomWriteRecoveryBanner } from './components/RoomWriteRecoveryBanner';
import { hasRoomRecoveryDiff, queueRoomWriteWithRecovery } from './utils/roomWriteRecovery';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { MultiProjectOverview } from './components/MultiProjectOverview';
import { HomeDashboard } from './components/HomeDashboard';
import { DueDateToastNotifier } from './components/DueDateToastNotifier';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { PushEventOpener } from './components/PushEventOpener';
import { synchronizeWebPushIdentity } from './lib/webPushTransport';
import { PushIntentRegistry } from './lib/pushIntentRegistry';
import { SuperAdminCenter, SuperAdminUiSettings } from './components/SuperAdminCenter';
import { normalizeFestivalEffectMode } from './utils/festivalEffectMode';
import { BottomNav, TabType } from './components/BottomNav';
import { isSuperAdminEmail } from './config/superAdmin';
import { collectDueDateAlerts, DueDateAlertItem } from './utils/dueDateUtils';
import { getFileHandle, saveFileHandle, removeFileHandle } from './utils/localSyncDb';
import { getAllBackupVersions, saveBackupVersion, deleteBackupVersion, BackupVersion } from './utils/backupDb';
import { cleanupAndCompressOldImages } from './utils/cleanupStorage';
import { getAsyncItem, setAsyncItem, getAllStorageData } from './utils/asyncStorage';
import { migrateAndCleanLocalStorage } from './utils/migrateStorage';
import { confirmAsync } from './utils/confirmAsync';
import { normalizeImportedData } from './utils/dataNormalizer';
import { reconcileBackupSnapshot } from './utils/backupSnapshot';
import { computeDerivedWorkVolumes,type ProjectProgressWeightContext } from './utils/workVolumeComputation';
import {observeProjectProgressWeights} from './lib/projectChildProgressWeightStore';
import {observeProjectChildDisplay,readProjectChildCatalogList} from './lib/projectChildCatalogStore';
import type {ProjectChildCatalogItem} from './utils/projectChildCatalog';
import {resolveMaterialAutoIssueOwner} from './utils/materialNeedEngine';
import { mergeOperationalFloorRoomOrder } from './utils/operationalFloorCategories';
import { applyHighlightCount, canSaveHighlightCount, type HighlightCountSaveRequest } from './utils/highlightCountPoints';
import { compareWorkVolumeManualOrder, reorderVisibleWorkVolumes } from './utils/catalogDisplayOrder';
import { canonicalNormCategoryIds, canonicalWorkCategoryId, resolveUniqueMaterialIdentity, resolveWorkVolumeRef, validateInventoryOutProvenance, validateMaterialNormCatalog, validateWorkVolumeCatalog } from './utils/linkageIntegrity';
import { reconcileMaterialNormWorkCategoryLinks } from './utils/projectReconciliation';
import { createEntityId, createShortToken } from './utils/idUtils';
import { crewAutoTeamId, planCrewLogTeamLink } from './utils/teamDirectoryIntegrity';
import { normalizeUnit, areSameUnit } from './utils/unitUtils';
import { buildMaterialAliasMap, resolveNormMaterialId, normalizeMaterialNameKey } from './utils/inventoryUtils';
import { DEFAULT_STRUCTURE_CONFIG, moveFloorsToStructureGroup, normalizeStructureGroupConfig, resolveFloorStructureGroupId, type ProjectStructureConfig } from './utils/structureGroupUtils';
import { apiFetch, hasApiBackend } from './utils/api';
import {
  getAndroidAutoSaveFolderName,
  hasAndroidAutoSaveFolder,
  isAndroidAutoSaveAvailable,
  pickAndroidAutoSaveFolder,
  saveTextFileToAndroidAutoFolder
} from './utils/fileExport';
import { getProjectPhotos, getProjectPhotosWithBinary, restorePhotosFromBackup } from './utils/photoStorage';
import { missingPhotoBinaryStatus, refreshProjectPhotoMetadataFromCloud, subscribeProjectPhotosRealtime, syncProjectPhotosToCloud, PhotoCloudSyncStatus } from './lib/photoCloudSync';
import { appendRuntimeDiagnostic } from './lib/runtimeDiagnostics';
import { isPrimaryDriveReady, PRIMARY_DRIVE_OWNER_EMAIL, uploadProjectBackupToPrimaryDrive } from './lib/primaryDriveBridge';
import { subscribeConversationReadState, subscribeConversationSummary } from './lib/chatService';
import { getChatUnreadCount } from './utils/chatUnread';
import { applyFloorPlanImageToMultipleFloors, inspectFloorPlanBulkTargets, cacheFloorPlansForOffline, floorPlanNeedsCloudUpload, isDisplayableFloorPlanUrl, isFloorPlanAutoCacheNetworkSuitable, isFloorPlanCloudBinaryReady, loadFloorPlanImageFromCloud, resolveFloorPlanImageForDisplay, stageFloorPlanImageOutbox, syncFloorPlanImageToCloud } from './lib/floorPlanImageSync';
import { shouldAutoMirrorProjectBinaries } from './lib/offlineMirrorSettings';
import { DEFAULT_TRASH_SETTINGS, TrashOperation, TrashSettings, TrashCollectionKey, deleteTrashOperationFromCloud, estimateTrashBytes, getTrashCollectionLabel, normalizeTrashSettings, sanitizeTrashSnapshot, saveTrashOperationToCloud, subscribeProjectTrash } from './lib/trash';
import { commitWarehouseTransactionAtomic, updateWarehouseTransactionAtomic, softDeleteWarehouseTransactionAtomic, restoreWarehouseTransactionAtomic } from './lib/warehouseTransactions';
import { TRUSTED_WAREHOUSE_DEMO_MODE, trustedImportDemo } from './lib/warehouseTrustedDemoGateway';
import { renameWarehouseUnitAtomic, type WarehouseUnitRenameInput } from './lib/warehouseUnitMigration';
import { drainBinaryPurgeRetryQueues, purgeTrashOperationBinaries } from './lib/cloudBinaryPurge';
import { restoreProjectTrashAtomic } from './lib/trashRestore';
import { restoreDeletedUndoOnCloud, redoDeletedHistoryOnCloud } from './lib/scopedUndoCloud';
import { commitPositionLocksOnCloud, type PositionLockKind, type PositionLockEntry } from './lib/positionLockCloud';
import { deleteEmptyStructureGroupToTrash } from './lib/structureGroupTrash';

// Heavy screens are code-split so Android does not parse XLSX/PDF-heavy modules at startup.
const loadWarehouseTab = () => import('./components/WarehouseTab');
const loadWorkVolumeTab = () => import('./components/WorkVolumeTab');
const loadFloorPlanDefectTab = () => import('./components/FloorPlanDefectTab');
const loadChecklistTab = () => import('./components/ChecklistTab');
const loadCrewTab = () => import('./components/CrewTab');
const ProjectTeamRateSheet = React.lazy(() => import('./components/ProjectTeamRateSheet').then(m => ({ default: m.ProjectTeamRateSheet })));
const loadGoogleConfigTab = () => import('./components/GoogleConfigTab');
const loadChatTab = () => import('./features/chat/ChatTab');
const loadAiAssistantPage = () => import('./features/ai/AiAssistantPage');
const loadExportPdfModal = () => import('./components/ExportPdfModal');
const loadMaterialNormModal = () => import('./components/MaterialNormModal');
const WarehouseTab = React.lazy(() => loadWarehouseTab().then(m => ({ default: m.WarehouseTab })));
const WorkVolumeTab = React.lazy(() => loadWorkVolumeTab().then(m => ({ default: m.WorkVolumeTab })));
const FloorPlanDefectTab = React.lazy(() => loadFloorPlanDefectTab().then(m => ({ default: m.FloorPlanDefectTab })));
const ChecklistTab = React.lazy(() => loadChecklistTab().then(m => ({ default: m.ChecklistTab })));
const CrewTab = React.lazy(() => loadCrewTab().then(m => ({ default: m.CrewTab })));
const GoogleConfigTab = React.lazy(() => loadGoogleConfigTab().then(m => ({ default: m.GoogleConfigTab })));
const ChatTab = React.lazy(() => loadChatTab().then(m => ({ default: m.ChatTab })));
const AiAssistantPage = React.lazy(() => loadAiAssistantPage().then(m => ({ default: m.AiAssistantPage })));
const ExportPdfModal = React.lazy(() => loadExportPdfModal().then(m => ({ default: m.ExportPdfModal })));
const MaterialNormModal = React.lazy(() => loadMaterialNormModal().then(m => ({ default: m.MaterialNormModal })));

const PRIMARY_TAB_IDS: TabType[] = ['home', 'floorplan', 'crew', 'warehouse', 'volume', 'config'];
type ContextReturnKind = 'tab' | 'notifications' | 'health-center' | 'crew-detail' | 'crew-voucher' | 'volume-detail';
interface ContextReturnFrame { tab: TabType; projectId: string; kind: ContextReturnKind; }
const CONTEXT_TAB_LABEL: Record<TabType, string> = {
  home: 'Trang chủ', warehouse: 'Kho', volume: 'Khối lượng',
  floorplan: 'Mặt bằng', checklist: 'Checklist', crew: 'Quân số',
  chat: 'Trao đổi', ai: 'AI', config: 'Cấu hình', superadmin: 'Super Admin',
};
const getRememberedTab = (): TabType => {
  if (typeof window === 'undefined') return 'home';
  try {
    const remembered = sessionStorage.getItem('qlct_active_tab_v1') as TabType | null;
    return remembered && PRIMARY_TAB_IDS.includes(remembered) ? remembered : 'home';
  } catch (_) {
    return 'home';
  }
};
const HNL_AI_ENABLED = String(((import.meta as any).env || {}).VITE_HNL_AI_ENABLED || 'false').toLowerCase() === 'true';

interface AppData {
  materialNorms: MaterialNorm[];
  inventory: InventoryItem[];
  workVolumes: WorkVolume[];
  floorPlans: FloorPlan[];
  defects: DefectItem[];
  roomProgressList: RoomProgressItem[];
  checklist: ChecklistItem[];
  crewRecords: CrewRecord[];
  teams: TeamInfo[];
}

const ANDROID_AUTO_SAVE_HANDLE_FLAG = '__qlctAndroidAutoSave';
const ANDROID_ALL_AUTOSAVE_ENABLED_KEY = 'qlct_android_all_autosave_enabled';
const STARTUP_PROJECT_ID_KEY = 'qlct_startup_project_id_v1';
const getAndroidSingleAutosaveKey = (projectId: string) => `qlct_android_single_autosave_enabled_${projectId || 'default'}`;
const makeAndroidAutoSaveHandle = (scope: string, name: string) => ({
  [ANDROID_AUTO_SAVE_HANDLE_FLAG]: true,
  scope,
  name
});
const isAndroidAutoSaveHandle = (handle: any) => Boolean(handle && handle[ANDROID_AUTO_SAVE_HANDLE_FLAG]);

export const getActiveProjectId = () => {
  if (typeof window !== 'undefined') {
    // Per-tab active project prevents two tabs/accounts on the same origin from
    // overwriting each other's current project. localStorage is retained only as
    // the legacy/next-tab fallback.
    return sessionStorage.getItem('active_project_id') || localStorage.getItem('active_project_id') || 'default';
  }
  return 'default';
};

export const getKey = (baseKey: string, pid?: string) => {
  const p = pid || getActiveProjectId();
  return p === 'default' ? baseKey : `${baseKey}_${p}`;
};

const isEditableTextTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tagName = target.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select';
};

export interface ProjectInfo {
  id: string;
  name: string;
  projectLocation?: string;
  createdAt: string | number;
  updatedAt?: number;
  createdAtSource?: 'cloud' | 'local' | 'migrating';
  canonicalProjectId?: string;
  aliases?: string[];
  archivedAt?: number;
  archivedByUid?: string;
  archivedByEmail?: string;
}

export const getProjectsList = (): ProjectInfo[] => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('construction_projects_list');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
  }
  return [{ id: 'default', name: 'Dự án chưa đặt tên', createdAt: 0, createdAtSource: 'local' }];
};

export const setActiveProject = (id: string) => {
  if (typeof window !== 'undefined') {
    try { sessionStorage.setItem('active_project_id', id); } catch (_) {}
  }
  // Keep the legacy last-used value so a brand-new tab still opens the last project,
  // but an already-open tab always prefers its own sessionStorage value.
  safeSetLocalStorageItem('active_project_id', id);
};

export const saveProjectsList = (list: ProjectInfo[]) => {
  const next = JSON.stringify(list);
  try {
    if (localStorage.getItem('construction_projects_list') === next) return;
  } catch (_) {}
  safeSetLocalStorageItem('construction_projects_list', next);
};

// Lazy-load holiday visuals only when enabled on a PC Home screen; mobile downloads nothing.
const FestivalEffects = React.lazy(() => import('./components/FestivalEffects').then(module => ({ default: module.FestivalEffects })));

const DEFAULT_SUPER_ADMIN_UI_SETTINGS: SuperAdminUiSettings = {
  scalePercent: 100,
  checklistVisibility: 'auto',
  theme: 'system',
  primaryColor: '#2563eb',
  secondaryColor: '#059669',
  buttonSize: 'standard',
  iconSize: 'standard',
  density: 'standard',
  borderRadius: 'soft',
  appDisplayName: 'HNL QLTC',
  logoUrl: '',
  festivalEffect: 'off',
};

const normalizeHexColor = (value: unknown, fallback: string): string => {
  const text = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text.toLowerCase() : fallback;
};

const normalizeHnlPrimaryColor = (value: unknown): string => {
  const normalized = normalizeHexColor(value, DEFAULT_SUPER_ADMIN_UI_SETTINGS.primaryColor);
  // Migrate only the historical built-in indigo default; preserve every other
  // explicit SUPER ADMIN custom color.
  return normalized === '#4f46e5' ? DEFAULT_SUPER_ADMIN_UI_SETTINGS.primaryColor : normalized;
};

const normalizeSuperAdminUiSettings = (raw: any): SuperAdminUiSettings => {
  const logoCandidate = String(raw?.logoUrl || '').trim();
  const safeLogoUrl = !logoCandidate || logoCandidate.startsWith('/') || /^https:\/\//i.test(logoCandidate) ? logoCandidate : '';
  return {
    scalePercent: [90, 100, 110, 120].includes(Number(raw?.scalePercent)) ? Number(raw.scalePercent) : 100,
    checklistVisibility: raw?.checklistVisibility === 'always' ? 'always' : 'auto',
    theme: ['light', 'dark', 'system'].includes(String(raw?.theme)) ? raw.theme : 'system',
    primaryColor: normalizeHnlPrimaryColor(raw?.primaryColor),
    secondaryColor: normalizeHexColor(raw?.secondaryColor, DEFAULT_SUPER_ADMIN_UI_SETTINGS.secondaryColor),
    buttonSize: ['compact', 'standard', 'large'].includes(String(raw?.buttonSize)) ? raw.buttonSize : 'standard',
    iconSize: ['small', 'standard', 'large'].includes(String(raw?.iconSize)) ? raw.iconSize : 'standard',
    density: ['compact', 'standard', 'comfortable'].includes(String(raw?.density)) ? raw.density : 'standard',
    borderRadius: ['square', 'soft', 'round'].includes(String(raw?.borderRadius)) ? raw.borderRadius : 'soft',
    appDisplayName: String(raw?.appDisplayName || 'HNL QLTC').trim().slice(0, 40) || 'HNL QLTC',
    logoUrl: safeLogoUrl.slice(0, 1000),
    festivalEffect: normalizeFestivalEffectMode(raw?.festivalEffect),
  };
};

const getVerifiedCachedHomeProjects = (): Array<{ id: string; name: string; role?: UserRole }> => {
  if (typeof window === 'undefined') return [];
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const identity = getCurrentRealFirebaseUser() || (!online ? getRememberedVerifiedAuthIdentity() : null);
  if (!identity) return [];
  return getProjectsList().flatMap((project) => {
    if (!project?.id || project.id === 'default' || Number(project.archivedAt || 0) > 0) return [];
    const verified = getCachedVerifiedProjectRole(project.id, identity);
    if (!verified?.allowed) return [];
    return [{
      id: project.id,
      name: project.name || project.id,
      role: verified.role,
    }];
  });
};

function AuthenticatedApp() {
  const isDesktopRuntime = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('app') === 'desktop';
  // Chrome Android 'Desktop site' sends a desktop UA and often a 980px virtual viewport.
  // Keep mobile lifecycle optimizations; only change visual presentation and navigation.
  const chromeDesktopSite = typeof window !== 'undefined' && detectChromeDesktopSiteOnTouchDevice({
    userAgent: navigator.userAgent || '',
    viewportWidth: window.innerWidth,
    touchPoints: navigator.maxTouchPoints || 0,
    screenWidth: window.screen?.width || 0,
  });
  const isMobileRuntime = typeof window !== 'undefined'
    && !isDesktopRuntime
    && (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '') || window.innerWidth < 1024);
  // A narrow Windows viewport (DPI 125%/150%, split screen, or resized EXE) is
  // not a mobile device. Keep desktop Quick Edit even when mobile tab-lifecycle
  // optimizations are used. Android Desktop Site must stay excluded.
  const allowPcQuickEdit = typeof window !== 'undefined' && canUsePcQuickEdit({
    userAgent: navigator.userAgent || '', chromeDesktopSite, isDesktopRuntime,
  });
  // Local-only PC UI preference. It never changes user/project data, Firebase or R2.
  const [desktopWorkspaceModeChoice, setDesktopWorkspaceMode] = useState<DesktopWorkspaceMode>(() => {
    try {
      const userChoice = localStorage.getItem('hnl_desktop_workspace_mode_v1');
      if (userChoice === 'modern' || userChoice === 'classic') return userChoice;
      if (userChoice === 'gemini') return 'gemini';
      return (isDesktopRuntime || window.innerWidth >= 1024 || chromeDesktopSite) ? 'modern' : 'classic';
    } catch { return (isDesktopRuntime || (typeof window !== 'undefined' && window.innerWidth >= 1024) || chromeDesktopSite) ? 'modern' : 'classic'; }
  });
  // Original modes retain identical CSS and localStorage behavior; Gemini is opt-in.
  const desktopWorkspaceMode = desktopWorkspaceModeChoice === 'gemini' ? 'modern' : desktopWorkspaceModeChoice;
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.dataset.hnlPcWorkspace = desktopWorkspaceMode;
    document.documentElement.dataset.hnlPcWorkspacePro = desktopWorkspaceModeChoice === 'gemini' ? 'gemini' : 'off';
    document.documentElement.dataset.hnlBrowserDesktop = chromeDesktopSite ? 'true' : 'false';
    return () => {
      delete document.documentElement.dataset.hnlPcWorkspace;
      delete document.documentElement.dataset.hnlPcWorkspacePro;
      delete document.documentElement.dataset.hnlBrowserDesktop;
    };
  }, [desktopWorkspaceMode, desktopWorkspaceModeChoice, chromeDesktopSite]);

  const updateDesktopWorkspaceMode = (next: DesktopWorkspaceMode) => {
    setDesktopWorkspaceMode(next);
    try { localStorage.setItem('hnl_desktop_workspace_mode_v1', next); } catch { /* private mode */ }
  };
  const [activeTab, setActiveTab] = useState<TabType>(getRememberedTab);
  // Desktop keeps warmed operational screens mounted for instant revisits.
  // Mobile is the primary field runtime, so keep only the current primary React tree
  // to prevent RAM/CPU growth after visiting several heavy modules.
  const [mountedPrimaryTabs, setMountedPrimaryTabs] = useState<TabType[]>(() => [getRememberedTab()]);
  const activeTabRef = useRef<TabType>(activeTab);
  activeTabRef.current = activeTab;
  const [navigationTargetTab, setNavigationTargetTab] = useState<TabType | null>(null);
  const navigationTargetRef = useRef<TabType | null>(null);
  // History is only for explicit contextual links; normal tab taps never add a frame.
  const [contextReturnFrames, setContextReturnFrames] = useState<ContextReturnFrame[]>([]);
  const visibleTab = navigationTargetTab || activeTab;
  const navigationRequestRef = useRef(0);
  const navigationCommitTimerRef = useRef<number | null>(null);
  const navigationLastRequestAtRef = useRef(0);
  const navigationRapidUntilRef = useRef(0);

  useEffect(() => {
    try { sessionStorage.setItem('qlct_active_tab_v1', activeTab); } catch (_) {}
  }, [activeTab]);

  useEffect(() => {
    if (!PRIMARY_TAB_IDS.includes(activeTab)) return;
    setMountedPrimaryTabs((previous) => {
      const next = [...previous.filter((tab) => tab !== activeTab), activeTab];
      return isMobileRuntime ? next.slice(-1) : next;
    });
  }, [activeTab, isMobileRuntime]);

  const preloadTab = React.useCallback((tab: TabType) => {
    const loader = tab === 'floorplan' ? loadFloorPlanDefectTab
      : tab === 'crew' ? loadCrewTab
      : tab === 'warehouse' ? loadWarehouseTab
      : tab === 'volume' ? loadWorkVolumeTab
      : tab === 'config' ? loadGoogleConfigTab
      : tab === 'checklist' ? loadChecklistTab
      : tab === 'chat' ? loadChatTab
      : tab === 'ai' ? loadAiAssistantPage
      : null;
    if (loader) void loader().catch(() => undefined);
  }, []);

  // Navigation must stay responsive even when users tap several heavy modules in quick
  // succession. The target label changes urgently, but the expensive screen mount waits
  // for a short quiet window. Each new tap cancels the previous commit, so a user moving
  // Home -> Floor -> Crew -> Warehouse mounts only the final destination instead of
  // blocking the main thread with every intermediate screen.
  const navigateToTab = React.useCallback((tab: TabType, preserveContextReturn = false) => {
    if (!preserveContextReturn) setContextReturnFrames([]);
    const requestId = ++navigationRequestRef.current;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const sinceLastRequest = navigationLastRequestAtRef.current > 0
      ? now - navigationLastRequestAtRef.current
      : Number.POSITIVE_INFINITY;
    const rapidTap = sinceLastRequest < 220;
    navigationLastRequestAtRef.current = now;
    if (rapidTap) navigationRapidUntilRef.current = now + 320;
    const rapidMode = rapidTap || now < navigationRapidUntilRef.current;
    const commitDelayMs = rapidMode ? 48 : 0;

    if (tab === activeTabRef.current && navigationTargetRef.current == null) {
      if (navigationCommitTimerRef.current != null) {
        window.clearTimeout(navigationCommitTimerRef.current);
        navigationCommitTimerRef.current = null;
      }
      navigationTargetRef.current = null;
      setNavigationTargetTab(null);
      return;
    }

    // Reflect the requested destination immediately. A normal tap commits on the next task
    // without an artificial 24 ms hold; rapid taps retain a short last-click-wins window
    // so Android does not mount every intermediate heavy screen.
    // Paint destination feedback before starting any heavy lazy import.
    // Desktop hover/background warming already handles intent preloading.
    navigationTargetRef.current = tab;
    setNavigationTargetTab(tab);

    if (navigationCommitTimerRef.current != null) {
      window.clearTimeout(navigationCommitTimerRef.current);
    }
    navigationCommitTimerRef.current = window.setTimeout(() => {
      navigationCommitTimerRef.current = null;
      if (requestId !== navigationRequestRef.current) return;
      if (PRIMARY_TAB_IDS.includes(tab)) {
        setMountedPrimaryTabs((previous) => {
          const next = [...previous.filter((mountedTab) => mountedTab !== tab), tab];
          return isMobileRuntime ? next.slice(-1) : next;
        });
      }
      activeTabRef.current = tab;
      setActiveTab(tab);
    }, commitDelayMs);
  }, [isMobileRuntime]);

  const navigateFromLink = React.useCallback((tab: TabType, kind: ContextReturnKind = 'tab') => {
    const origin = navigationTargetRef.current || activeTabRef.current;
    // A shortcut within the same module does not create an unusable return loop.
    if (origin !== tab || kind !== 'tab') {
      setContextReturnFrames((frames) => [...frames, {
        tab: origin, projectId: getActiveProjectId(), kind,
      }].slice(-6));
    }
    navigateToTab(tab, true);
  }, [navigateToTab]);

  useEffect(() => {
    if (navigationTargetTab === activeTab && navigationTargetRef.current === navigationTargetTab) {
      navigationTargetRef.current = null;
      setNavigationTargetTab((current) => current === activeTab ? null : current);
    }
  }, [activeTab, navigationTargetTab]);

  useEffect(() => () => {
    navigationRequestRef.current += 1;
    navigationTargetRef.current = null;
    if (navigationCommitTimerRef.current != null) {
      window.clearTimeout(navigationCommitTimerRef.current);
      navigationCommitTimerRef.current = null;
    }
  }, []);

  // Warm primary field screens after first paint without flooding the main thread.
  // Parse one lazy chunk at a time during idle periods. Pointer/touch intent still
  // preloads the exact destination immediately, but background warming never launches
  // five heavy modules in parallel.
  useEffect(() => {
    const connection = (navigator as any).connection;
    if (connection?.saveData || isMobileRuntime) return;
    let cancelled = false;
    let nextTimer: number | null = null;
    const warmGapMs = 220;
    const warmTimeoutMs = 900;
    const loaders = [loadFloorPlanDefectTab, loadCrewTab, loadWarehouseTab, loadWorkVolumeTab, loadGoogleConfigTab];
    const warm = () => {
      let index = 0;
      const next = () => {
        if (cancelled || index >= loaders.length) return;
        const loader = loaders[index++];
        // Truly serialize chunk warming. Launching a new heavy import every 260 ms
        // allowed Android to parse several screens concurrently during startup.
        void loader().catch(() => undefined).finally(() => {
          if (cancelled) return;
          nextTimer = window.setTimeout(next, warmGapMs);
        });
      };
      next();
    };
    const idle = (window as any).requestIdleCallback;
    const idleId = typeof idle === 'function' ? idle(warm, { timeout: warmTimeoutMs }) : null;
    const timer = idleId == null ? window.setTimeout(warm, 350) : null;
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      if (nextTimer != null) window.clearTimeout(nextTimer);
      if (idleId != null && typeof (window as any).cancelIdleCallback === 'function') (window as any).cancelIdleCallback(idleId);
    };
  }, [isMobileRuntime]);

  // Diagnostic navigation stays decoupled from individual screens. The source screen
  // stores the entity request in sessionStorage, while App only switches modules.
  useEffect(() => {
    const handleDiagnosticOpenTab = (event: Event) => {
      const detail = (event as CustomEvent<{ entityType?: string; contextReturn?: string }>).detail || {};
      // WorkVolume already created its volume-detail frame; this event only locates the room.
      if (detail.contextReturn === 'volume-detail') return;
      const nextTab: TabType | null = detail.entityType === 'crewRecord'
        ? 'crew'
        : detail.entityType === 'defect' || detail.entityType === 'room' || detail.entityType === 'floor'
          ? 'floorplan'
          : detail.entityType === 'inventory' || detail.entityType === 'materialNorm'
            ? 'warehouse'
            : detail.entityType === 'checklist' ? 'checklist'
              : detail.entityType === 'workVolume' ? 'volume'
                : detail.entityType === 'chat' ? 'chat' : null;
      if (nextTab) {
        let source: ContextReturnKind = 'tab';
        if (detail.contextReturn === 'crew-detail' && activeTabRef.current === 'crew') source = 'crew-detail';
        else if (activeTabRef.current === 'config') {
          try {
            if (sessionStorage.getItem('qlct_health_center_return_state')) source = 'health-center';
          } catch (_) { /* storage can be unavailable */ }
        }
        navigateFromLink(nextTab, source);
      }
    };
    const handleHealthCenterReturn = () => {
      try {
        const saved = JSON.parse(sessionStorage.getItem('qlct_health_center_return_state') || 'null');
        if (saved?.projectId === getActiveProjectId()) sessionStorage.setItem('qlct_health_center_reopen_v1', saved.projectId);
      } catch (_) {}
      // This event is also observed by the Settings sheet. Never re-dispatch the
      // same event from its own handler (would queue an infinite return loop).
      navigateToTab('config', true);
    };
    window.addEventListener('qlct-diagnostic-open-entity', handleDiagnosticOpenTab);
    window.addEventListener('qlct-health-center-return', handleHealthCenterReturn);
    return () => {
      window.removeEventListener('qlct-diagnostic-open-entity', handleDiagnosticOpenTab);
      window.removeEventListener('qlct-health-center-return', handleHealthCenterReturn);
    };
  }, [navigateFromLink, navigateToTab]);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => getActiveProjectId());
  const activeProjectIdRef = useRef<string>(activeProjectId);
  // Never reuse a return path after a project switch (especially in multi-project mode).
  useEffect(() => { setContextReturnFrames([]); }, [activeProjectId]);
  // Firebase-only business data must come from Firestore/its official cache. Legacy
  // localforage may be displayed only as a migration candidate and is read-only until
  // an explicit online Import writes it through the Firestore validation path.
  const [businessDataSource, setBusinessDataSource] = useState<'cloud' | 'firestore-cache' | 'verified-offline-snapshot' | 'legacy-migration-fallback' | 'empty'>('empty');
  const [isExportPdfOpen, setIsExportPdfOpen] = useState(false);
  const [teamRateRefreshKey,setTeamRateRefreshKey] = useState(0);
  const [legacyCatalogRateParent,setLegacyCatalogRateParent] = useState<{scope:string;parentId:string}>();
  useEffect(()=>setLegacyCatalogRateParent(undefined),[activeProjectId]);
  const [paymentHistoryScope,setPaymentHistoryScope]=useState<{key:string;editing:boolean}|null>(null);

  const teamRateAccessRef = useRef('');
  const [isMaterialNormOpen, setIsMaterialNormOpen] = useState(false);
  const [materialNormInitialTab, setMaterialNormInitialTab] = useState<'material' | 'equipment'>('material');
  const [materialNormInitialTarget, setMaterialNormInitialTarget] = useState<{ name: string; unit: string } | undefined>();
  const [materialNormFromWarehouseCatalog, setMaterialNormFromWarehouseCatalog] = useState(false);
  const [warehouseCatalogReturnToken, setWarehouseCatalogReturnToken] = useState(0);
  const [warehouseVoucherFocus, setWarehouseVoucherFocus] = useState<{ id: string; projectId: string; token: number } | null>(null);
  // Desktop keeps Warehouse/Crew mounted: a one-shot token must never repeat after Back.
  const warehouseVoucherFocusSequenceRef = useRef(0);
  const crewVoucherReturnSequenceRef = useRef(0);
  const [crewVoucherOrigin, setCrewVoucherOrigin] = useState<CrewVoucherOrigin | null>(null);
  const [crewVoucherReturnRequest, setCrewVoucherReturnRequest] = useState<CrewVoucherReturnRequest | null>(null);
  // A project switch must never carry a source voucher or crew modal into another project.
  useEffect(() => {
    setWarehouseVoucherFocus(null);
    setCrewVoucherOrigin(null);
    setCrewVoucherReturnRequest(null);
  }, [activeProjectId]);
  const [isProjectManagerOpen, setIsProjectManagerOpen] = useState(false);
  const [projectManagerInitialTab, setProjectManagerInitialTab] = useState<'projects' | 'sync'>('projects');
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [securityModalEntryPoint, setSecurityModalEntryPoint] = useState<'account' | 'switch' | 'rbac' | 'pin'>('pin');
  const [currentUserRole, setCurrentUserRoleState] = useState<UserRole>(() => getCurrentUserRole());
  const [isProjectRoleResolved, setIsProjectRoleResolved] = useState(false);
  const [projectRoleSource, setProjectRoleSource] = useState<'cloud' | 'offline-cache' | 'unresolved'>('unresolved');
  const [projectRoleAllowed, setProjectRoleAllowed] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const [isSoftKeyboardOpen, setIsSoftKeyboardOpen] = useState(false);
  const [cloudDefectIndex, setCloudDefectIndex] = useState<{ projectId: string; ids: Set<string> } | null>(null);
  const [trashSettings, setTrashSettings] = useState<TrashSettings>(DEFAULT_TRASH_SETTINGS);
  const [structureConfig, setStructureConfig] = useState<ProjectStructureConfig>(DEFAULT_STRUCTURE_CONFIG);
  const [superAdminUiSettings, setSuperAdminUiSettings] = useState<SuperAdminUiSettings>(DEFAULT_SUPER_ADMIN_UI_SETTINGS);
  const trashSettingsRef = useRef<TrashSettings>(DEFAULT_TRASH_SETTINGS);
  const [trashOperations, setTrashOperations] = useState<TrashOperation[]>([]);
  const [trashReloadToken, setTrashReloadToken] = useState(0);
  const [trashReadScope, setTrashReadScope] = useState<{projectId: string; userKey: string; ready: boolean}>({projectId: '', userKey: '', ready: false});
  const trashOperationsRef = useRef<TrashOperation[]>([]);
  const trashCaptureSuppressedRef = useRef(false);
  const googleServerBackendAvailable = hasApiBackend();

  // Keep SecurityModal project props stable while Android's VisualViewport changes as
  // the soft keyboard opens/closes. Calling getProjectsList() inline creates a fresh array
  // on every App render, which retriggers SecurityModal initialization and can steal focus
  // from the phone editor on Android Web/PWA. Refresh only when the modal is (re)opened
  // or the active project actually changes.
  const securityModalProjects = React.useMemo(
    () => getProjectsList(),
    [isSecurityModalOpen, activeProjectId]
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Lightweight presence heartbeat for the currently opened project only.
  // No typed text or business payload is sent; hidden/background clients naturally
  // become inactive after the UI timeout because heartbeat writes stop.
  useEffect(() => {
    if (!isOnline || !isProjectRoleResolved || !projectRoleAllowed || !activeProjectId) return;
    let disposed = false;
    const touchPresence = () => {
      if (disposed || document.visibilityState === 'hidden') return;
      void updateProjectPresence(activeProjectId, activeTabRef.current, currentUserRole).catch((err) =>
        console.warn('Project presence heartbeat warning:', err)
      );
    };
    touchPresence();
    const heartbeat = window.setInterval(touchPresence, 45_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') touchPresence();
    };
    const handleFocus = () => touchPresence();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      disposed = true;
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [activeProjectId, currentUserRole, isOnline, isProjectRoleResolved, projectRoleAllowed]);

  useEffect(() => {
    if (!isOnline || !isProjectRoleResolved || !projectRoleAllowed || !activeProjectId) return;
    const timer = window.setTimeout(() => {
      void updateProjectPresence(activeProjectId, activeTabRef.current, currentUserRole).catch((err) =>
        console.warn('Project presence tab update warning:', err)
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [activeProjectId, activeTab, currentUserRole, isOnline, isProjectRoleResolved, projectRoleAllowed]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateKeyboardState = () => {
      // Android/iOS keyboard normally reduces VisualViewport by >140px. Small browser
      // chrome changes must not hide the navigation bar.
      const obscured = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      setIsSoftKeyboardOpen(obscured > 140);
    };
    updateKeyboardState();
    viewport.addEventListener('resize', updateKeyboardState);
    viewport.addEventListener('scroll', updateKeyboardState);
    return () => {
      viewport.removeEventListener('resize', updateKeyboardState);
      viewport.removeEventListener('scroll', updateKeyboardState);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let roleUnsub: (() => void) | null = null;
    let pinResetUnsub: (() => void) | null = null;

    const attachRoleListener = () => {
      if (roleUnsub) { roleUnsub(); roleUnsub = null; }
      if (pinResetUnsub) { pinResetUnsub(); pinResetUnsub = null; }
      const realUser = getCurrentRealFirebaseUser();
      const rememberedIdentity = !realUser && !isOnline ? getRememberedVerifiedAuthIdentity() : null;
      const identity = realUser
        ? { uid: realUser.uid, email: realUser.email || '', displayName: realUser.displayName || '' }
        : rememberedIdentity;

      if (!identity || !activeProjectId) {
        // Never inherit a role from another account/project. Without a matching real
        // or remembered identity + project-scoped verified lease, fail closed.
        setCurrentUserRoleState('VIEWER');
        setCurrentUserRole('VIEWER');
        setIsProjectRoleResolved(false);
        setProjectRoleSource('unresolved');
        setProjectRoleAllowed(false);
        return;
      }

      const cachedRole = getCachedVerifiedProjectRole(activeProjectId, identity);
      // SUPER ADMIN is an account-level invariant shared with Firestore Rules. Do not
      // transiently downgrade this verified Firebase identity to VIEWER while the
      // project-scoped realtime role subscription is still hydrating.
      if (realUser && isSuperAdminEmail(realUser.email)) {
        setCurrentUserRole('ADMIN');
        setCurrentUserRoleState('ADMIN');
        setIsProjectRoleResolved(true);
        setProjectRoleSource('cloud');
        setProjectRoleAllowed(true);
      } else if (cachedRole) {
        // Offline startup resumes the last role that was authoritatively verified for
        // this exact uid/email + projectId. VIEWER stays read-only; EDITOR/ADMIN may
        // keep editing the local IndexedDB cache while Cloud is unavailable.
        setCurrentUserRole(cachedRole.role);
        setCurrentUserRoleState(cachedRole.role);
        setIsProjectRoleResolved(true);
        setProjectRoleSource('offline-cache');
        setProjectRoleAllowed(cachedRole.allowed);
      } else {
        setCurrentUserRoleState('VIEWER');
        setCurrentUserRole('VIEWER');
        setIsProjectRoleResolved(false);
        setProjectRoleSource('unresolved');
        setProjectRoleAllowed(false);
      }

      if (!realUser || !isOnline) return;
      rememberVerifiedAuthIdentity(realUser);
      pinResetUnsub = subscribeCurrentUserPinResetRealtime(activeProjectId, realUser, (epoch) => {
        if (!isMounted || !applyRemotePinReset(epoch, realUser.email)) return;
        setIsAppLocked(false);
        logAuditAction('SECURITY_CONFIG_CHANGE', `PIN local đã bị SUPER ADMIN reset từ xa (${realUser.email || realUser.uid})`, activeProjectId);
        window.setTimeout(() => {
          alert('SUPER ADMIN đã đặt lại mã PIN trên tài khoản này.\n\nPIN cũ đã bị vô hiệu hóa. Vui lòng đăng nhập Google lại và tạo PIN mới trong Bảo mật.');
          void signOutGoogle();
        }, 0);
      });
      roleUnsub = subscribeProjectUserRoleRealtime(activeProjectId, realUser, (res) => {
        if (!isMounted) return;
        if (res.verification !== 'verified') {
          // Network/backend failure is not an authorization change. Re-read the lease
          // because a previous successful realtime refresh in this same subscription may
          // already have updated it after `attachRoleListener` captured `cachedRole`.
          const fallbackRole = getCachedVerifiedProjectRole(activeProjectId, realUser);
          if (fallbackRole) {
            setCurrentUserRole(fallbackRole.role);
            setCurrentUserRoleState(fallbackRole.role);
            setIsProjectRoleResolved(true);
            setProjectRoleSource('offline-cache');
            setProjectRoleAllowed(fallbackRole.allowed);
          } else {
            setIsProjectRoleResolved(false);
            setProjectRoleSource('unresolved');
            setProjectRoleAllowed(false);
          }
          return;
        }
        const effectiveRole: UserRole = res.allowed ? res.role : 'VIEWER';
        cacheVerifiedProjectRole(activeProjectId, realUser, effectiveRole, res.allowed);
        rememberVerifiedAuthIdentity(realUser);
        setCurrentUserRole(effectiveRole);
        setCurrentUserRoleState(effectiveRole);
        setIsProjectRoleResolved(true);
        setProjectRoleSource('cloud');
        setProjectRoleAllowed(res.allowed);
      });
    };

    attachRoleListener();
    const authUnsub = onAuthUserChanged(attachRoleListener);

    return () => {
      isMounted = false;
      if (pinResetUnsub) pinResetUnsub();
      if (roleUnsub) roleUnsub();
      authUnsub();
    };
  }, [activeProjectId, isOnline]);
  const [isAppLocked, setIsAppLocked] = useState<boolean>(() => {
    const pinCfg = getStoredPinLockConfig();
    return !!(pinCfg.enabled && pinCfg.pinHash);
  });

  // Auto-lock on background & Inactivity timer
  useEffect(() => {
    const checkBackgroundLock = () => {
      const pinCfg = getStoredPinLockConfig();
      if (document.hidden && pinCfg.enabled && pinCfg.pinHash && pinCfg.lockOnBackground) {
        setIsAppLocked(true);
      }
    };

    let inactivityTimer: any = null;
    const resetInactivity = () => {
      const pinCfg = getStoredPinLockConfig();
      if (inactivityTimer) clearTimeout(inactivityTimer);
      if (pinCfg.enabled && pinCfg.pinHash && pinCfg.autoLockMinutes > 0) {
        inactivityTimer = setTimeout(() => {
          setIsAppLocked(true);
        }, pinCfg.autoLockMinutes * 60 * 1000);
      }
    };

    document.addEventListener('visibilitychange', checkBackgroundLock);
    window.addEventListener('mousemove', resetInactivity);
    window.addEventListener('keydown', resetInactivity);
    window.addEventListener('touchstart', resetInactivity);

    resetInactivity();

    return () => {
      document.removeEventListener('visibilitychange', checkBackgroundLock);
      window.removeEventListener('mousemove', resetInactivity);
      window.removeEventListener('keydown', resetInactivity);
      window.removeEventListener('touchstart', resetInactivity);
      if (inactivityTimer) clearTimeout(inactivityTimer);
    };
  }, []);

  const handleOpenProjectManager = (tab: 'projects' | 'sync' = 'projects') => {
    setProjectManagerInitialTab(tab);
    setIsProjectManagerOpen(true);
  };
  const [projectName, setProjectName] = useState<string>('Dự án chưa đặt tên');

  const [contractorName, setContractorName] = useState<string>('');
  const [inspectorName, setInspectorName] = useState<string>('');
  const [projectLocation, setProjectLocation] = useState<string>('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number>(Date.now());

  // App Data State with Undo/Redo support
  const [past, setPast] = useState<ScopedUndoStep[]>([]);
  
  const [isInitializing, setIsInitializing] = useState(true);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isLoadingProject, setIsLoadingProject] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const [present, setPresent] = useState<AppData>({
    materialNorms: [], inventory: [], workVolumes: [], floorPlans: [], defects: [], roomProgressList: [], checklist: [], crewRecords: [], teams: []
  });
  const lastSyncedPresentRef = React.useRef<AppData | null>(null);
  const lastSyncedMetadataRef = React.useRef<{ projectName: string; contractorName: string; inspectorName: string; projectLocation: string } | null>(null);
  const lastServerMetadataUpdatedAtRef = React.useRef<number>(0);
  const hasUserEditedSinceHydrateRef = React.useRef<boolean>(false);
  const hasUnsavedAllBackupChangesRef = React.useRef<boolean>(false);
  const localTombstonesRef = React.useRef<Record<string, number>>({});
  const verifiedOfflineBasePresentRef = React.useRef<AppData | null>(null);
  const verifiedOfflineBaseMetadataRef = React.useRef<{ projectName: string; contractorName: string; inspectorName: string; projectLocation: string } | null>(null);
  const verifiedOfflineBaseCapturedAtRef = React.useRef<number>(0);
  // The verified recovery snapshot contains all business collections. Serializing it
  // after every realtime/local render can visibly stall WebView2 and Android WebView.
  const verifiedOfflineSnapshotLastSavedAtRef = React.useRef<number>(0);
  const verifiedOfflineSnapshotProjectRef = React.useRef<string>('');

  // V6.2.22: Persist only collections that the user actually changed. Rewriting all
  // nine large arrays on every small edit caused avoidable IndexedDB serialization
  // and mobile UI stalls. Revision counters avoid clearing a newer dirty mark while
  // an older async save is still in flight.
  const localDirtyRevisionRef = React.useRef<Partial<Record<keyof AppData, number>>>({});
  const localMetadataDirtyRevisionRef = React.useRef(0);
  const editorLocalRecoveryKeyRef = React.useRef('');
  const localCollectionStorageKey: Record<keyof AppData, string> = {
    materialNorms: 'construction_material_norms',
    inventory: 'construction_inventory',
    workVolumes: 'construction_work_volumes',
    floorPlans: 'construction_floor_plans',
    defects: 'construction_defects',
    roomProgressList: 'construction_room_progress',
    checklist: 'construction_checklist',
    crewRecords: 'construction_crew_records',
    teams: 'construction_teams',
  };
  const markLocalCollectionDirty = (key: keyof AppData) => {
    localDirtyRevisionRef.current[key] = Number(localDirtyRevisionRef.current[key] || 0) + 1;
  };
  const markAllLocalCollectionsDirty = () => {
    (Object.keys(localCollectionStorageKey) as (keyof AppData)[]).forEach(markLocalCollectionDirty);
  };

  const persistLocalTombstones = (projectId: string) => {
    if (FIREBASE_ONLY_RUNTIME && !LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) return;
    const snapshot = { ...localTombstonesRef.current };
    setAsyncItem(getKey('construction_tombstones', projectId), snapshot).catch((err) =>
      console.warn('Legacy tombstone cache save warning:', err)
    );
  };

  const recordLocalTombstone = (stateKey: keyof AppData | string, id: string, timestamp: number, projectId = activeProjectIdRef.current || activeProjectId) => {
    if (!id) return;
    const key = `${String(stateKey)}_${id}`;
    if (timestamp > Number(localTombstonesRef.current[key] || 0)) {
      localTombstonesRef.current[key] = timestamp;
      persistLocalTombstones(projectId);
    }
  };

  const clearLocalTombstone = (stateKey: keyof AppData | string, id: string, projectId = activeProjectIdRef.current || activeProjectId) => {
    const key = `${String(stateKey)}_${id}`;
    if (key in localTombstonesRef.current) {
      delete localTombstonesRef.current[key];
      persistLocalTombstones(projectId);
    }
  };

  const [pendingFileRestorePrompt, setPendingFileRestorePrompt] = useState<{
    handleName: string;
    fileData: any;
    fileUpdatedAt: number;
    localUpdatedAt: number;
    isAll?: boolean;
  } | null>(null);

  const loadGenerationRef = useRef(0);

  const loadProject = async (projectId: string) => {
    const currentGeneration = ++loadGenerationRef.current;
    setIsLoadingProject(true);
    setIsHydrated(false);
    console.log('[LOAD PROJECT]', projectId, 'gen:', currentGeneration, 'backend=', FIREBASE_ONLY_RUNTIME ? 'firestore-cache' : 'legacy');
    try {
      await migrateAndCleanLocalStorage();

      const deduplicateById = (list: any[], prefix: string) => {
        const seen = new Set<string>();
        return list.map((item: any, idx: number) => {
          let id = item.id;
          if (!id || seen.has(id)) {
            const itemPrefix = (prefix === 'INV' && item.type)
              ? (item.type === 'in' ? 'NK' : 'XK')
              : prefix;
            id = `${createEntityId(itemPrefix)}-${idx}`;
          }
          seen.add(id);
          return { ...item, id };
        });
      };

      // Firebase-only runtime hydrates business records from Firestore's official
      // persistent cache. The old localforage arrays are consulted only as a read-only
      // migration fallback when this browser has never cached this project in Firestore.
      const firestoreCached = FIREBASE_ONLY_RUNTIME
        ? await loadProjectFromFirestoreCache(projectId).catch((err) => {
            console.warn('[Firestore cache hydrate] unavailable:', err);
            return null;
          })
        : null;

      // Firestore persistence can fail closed to memory-only on some WebView2/IndexedDB
      // states. Keep a separate identity-bound last-known-good snapshot so an offline
      // cold restart never looks like the project was erased. When an already-verified
      // EDITOR/ADMIN works from this fallback, only diffs relative to this snapshot are
      // queued into Firestore's official persistent mutation queue; the snapshot itself
      // never becomes a second Cloud authority.
      const offlineIdentity = FIREBASE_ONLY_RUNTIME && !isOnline
        ? (getCurrentRealFirebaseUser() || getRememberedVerifiedAuthIdentity())
        : null;
      const verifiedOfflineSnapshot = offlineIdentity
        ? await loadVerifiedOfflineBusinessSnapshot(projectId, offlineIdentity).catch((err) => {
            console.warn('[Verified offline snapshot] unavailable:', err);
            return null;
          })
        : null;
      const useVerifiedOfflineSnapshot = Boolean(
        verifiedOfflineSnapshot
        && verifiedOfflineSnapshot.recordCount > 0
        && (!firestoreCached?.found || Number(firestoreCached.recordCount || 0) === 0)
      );
      const verifiedOfflineWorkingDelta = useVerifiedOfflineSnapshot && verifiedOfflineSnapshot && offlineIdentity
        ? await loadVerifiedOfflineWorkingDelta(projectId, offlineIdentity, verifiedOfflineSnapshot.capturedAt).catch((err) => {
            console.warn('[Verified offline working delta] unavailable:', err);
            return null;
          })
        : null;
      const shouldReadLegacy = !FIREBASE_ONLY_RUNTIME || Boolean(
        !useVerifiedOfflineSnapshot
        && !firestoreCached?.found
        && LEGACY_LOCAL_IMPORT_ENABLED
      );
      const parseSaved = async <T,>(key: string, fallback: T): Promise<T> => {
        if (!shouldReadLegacy) return fallback;
        return await getAsyncItem(getKey(key, projectId), fallback);
      };

      let rawFloorPlans: any[] = [];
      let rawRooms: any[] = [];
      let rawDefects: any[] = [];
      let rawChecklist: any[] = [];
      let rawCrew: any[] = [];
      let rawMaterialNorms: any[] = [];
      let rawInventory: any[] = [];
      let rawWorkVolumes: any[] = [];
      let rawTeams: any[] = [];
      let rawTombstones: Record<string, number> = {};

      if (useVerifiedOfflineSnapshot && verifiedOfflineSnapshot) {
        setBusinessDataSource('verified-offline-snapshot');
        rawFloorPlans = verifiedOfflineSnapshot.data.floorPlans || [];
        rawRooms = verifiedOfflineSnapshot.data.roomProgressList || [];
        rawDefects = verifiedOfflineSnapshot.data.defects || [];
        rawChecklist = verifiedOfflineSnapshot.data.checklist || [];
        rawCrew = verifiedOfflineSnapshot.data.crewRecords || [];
        rawMaterialNorms = verifiedOfflineSnapshot.data.materialNorms || [];
        rawInventory = verifiedOfflineSnapshot.data.inventory || [];
        rawWorkVolumes = verifiedOfflineSnapshot.data.workVolumes || [];
        rawTeams = verifiedOfflineSnapshot.data.teams || [];
      } else if (firestoreCached?.found) {
        setBusinessDataSource('firestore-cache');
        rawFloorPlans = firestoreCached.data.floorPlans || [];
        rawRooms = firestoreCached.data.roomProgressList || [];
        rawDefects = firestoreCached.data.defects || [];
        rawChecklist = firestoreCached.data.checklist || [];
        rawCrew = firestoreCached.data.crewRecords || [];
        rawMaterialNorms = firestoreCached.data.materialNorms || [];
        rawInventory = firestoreCached.data.inventory || [];
        rawWorkVolumes = firestoreCached.data.workVolumes || [];
        rawTeams = firestoreCached.data.teams || [];
      } else if (shouldReadLegacy) {
        setBusinessDataSource(FIREBASE_ONLY_RUNTIME ? 'legacy-migration-fallback' : 'empty');
        [
          rawFloorPlans,
          rawRooms,
          rawDefects,
          rawChecklist,
          rawCrew,
          rawMaterialNorms,
          rawInventory,
          rawWorkVolumes,
          rawTeams,
        ] = await Promise.all([
          parseSaved('construction_floor_plans', []),
          parseSaved('construction_room_progress', []),
          parseSaved('construction_defects', []),
          parseSaved('construction_checklist', []),
          parseSaved('construction_crew_records', []),
          parseSaved('construction_material_norms', []),
          parseSaved('construction_inventory', []),
          parseSaved('construction_work_volumes', []),
          parseSaved('construction_teams', []),
        ]);
        rawTombstones = await parseSaved<Record<string, number>>('construction_tombstones', {});
        if (FIREBASE_ONLY_RUNTIME) {
          console.warn('[LEGACY MIGRATION FALLBACK] Firestore cache is empty; displaying read-only legacy business cache candidate for project', projectId);
        }
      }

      if (!useVerifiedOfflineSnapshot && !firestoreCached?.found && !shouldReadLegacy) setBusinessDataSource('empty');

      const tombstoneMap = (rawTombstones && typeof rawTombstones === 'object' && !Array.isArray(rawTombstones)) ? rawTombstones : {};
      const filterTombstoned = <T extends { id?: string; updatedAt?: any; deleted?: boolean; deletedAt?: any }>(stateKey: keyof AppData, list: T[] | undefined | null): T[] =>
        (list || []).filter((item) => {
          if (item?.deleted === true || item?.deletedAt) return false;
          if (!item?.id) return true;
          const tombTime = Number(tombstoneMap[`${String(stateKey)}_${item.id}`] || 0);
          const itemTime = parseLegacyTimestamp(item.updatedAt, 0);
          return !(tombTime > 0 && tombTime >= itemTime);
        });

      if (currentGeneration !== loadGenerationRef.current) {
        console.log('[STALE LOAD DISCARDED]', projectId);
        return;
      }

      const floorPlans = deduplicateById(filterTombstoned('floorPlans', rawFloorPlans), 'FP');
      floorPlans.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      floorPlans.forEach((fp, idx) => { fp.order = idx; });
      const roomProgressList = deduplicateById(filterTombstoned('roomProgressList', rawRooms), 'ROOM');
      const defects = deduplicateById(filterTombstoned('defects', rawDefects), 'DEF');
      const checklist = deduplicateById(filterTombstoned('checklist', rawChecklist), 'CHK');
      const crewRecords = deduplicateById(filterTombstoned('crewRecords', rawCrew), 'CREW');
      const materialIdByNameUnit = new Map<string, string>();
      const materialNorms = deduplicateById(filterTombstoned('materialNorms', rawMaterialNorms), 'NORM').map((norm: MaterialNorm) => {
        const normalizedUnit = normalizeUnit(norm.unit) || norm.unit;
        const materialKey = `${normalizeMaterialNameKey(norm.materialName)}|${normalizedUnit}`;
        const materialId = norm.materialId || materialIdByNameUnit.get(materialKey) || `MAT-${norm.id}`;
        if (materialKey && !materialIdByNameUnit.has(materialKey)) materialIdByNameUnit.set(materialKey, materialId);
        return {
          ...norm,
          materialId,
          unit: normalizedUnit,
          normBasisUnit: norm.normBasisUnit ? (normalizeUnit(norm.normBasisUnit) || norm.normBasisUnit) : undefined,
        };
      });
      const normByLegacyId = new Map<string, MaterialNorm>();
      materialNorms.forEach((norm: MaterialNorm) => {
        normByLegacyId.set(String(norm.id), norm);
        if (norm.materialId) normByLegacyId.set(String(norm.materialId), norm);
      });
      const inventory = deduplicateById(filterTombstoned('inventory', rawInventory), 'INV').map((item: InventoryItem) => {
        const itemKind: InventoryItemKind = item.itemKind === 'equipment' ? 'equipment' : 'material';
        let matchedNorm = itemKind === 'material' && item.materialId ? normByLegacyId.get(String(item.materialId)) : undefined;
        if (itemKind === 'material' && !matchedNorm) {
          matchedNorm = materialNorms.find((norm: MaterialNorm) =>
            normalizeMaterialNameKey(norm.materialName) === normalizeMaterialNameKey(item.materialName) &&
            areSameUnit(norm.unit, item.unit)
          );
        }
        return {
          ...item,
          itemKind,
          materialId: itemKind === 'material' ? (matchedNorm ? resolveNormMaterialId(matchedNorm) : item.materialId) : undefined,
          unit: normalizeUnit(item.unit) || item.unit,
        };
      });
      const workVolumes = deduplicateById(filterTombstoned('workVolumes', rawWorkVolumes), 'VOL');
      const teams = deduplicateById(filterTombstoned('teams', rawTeams), 'TEAM');

      const isDefault = projectId === 'default';
      const offlineMetadata = useVerifiedOfflineSnapshot ? verifiedOfflineSnapshot?.metadata : null;
      const baseProjectName = offlineMetadata?.projectName || firestoreCached?.metadata.projectName || localStorage.getItem(getKey('construction_project_name', projectId)) || (isDefault ? 'Dự án chưa đặt tên' : `Dự án ${projectId}`);
      const baseContractor = offlineMetadata?.contractorName || firestoreCached?.metadata.contractorName || localStorage.getItem(getKey('construction_contractor', projectId)) || '';
      const baseInspector = offlineMetadata?.inspectorName || firestoreCached?.metadata.inspectorName || localStorage.getItem(getKey('construction_inspector', projectId)) || '';
      const baseProjectLocation = offlineMetadata?.projectLocation || firestoreCached?.metadata.projectLocation || localStorage.getItem(getKey('construction_project_location', projectId)) || '';
      const recoveredMetadata = useVerifiedOfflineSnapshot && verifiedOfflineWorkingDelta?.metadataChanged
        ? verifiedOfflineWorkingDelta.metadata
        : null;
      const loadedProjectName = recoveredMetadata?.projectName || baseProjectName;
      const loadedContractor = recoveredMetadata?.contractorName || baseContractor;
      const loadedInspector = recoveredMetadata?.inspectorName || baseInspector;
      const loadedProjectLocation = recoveredMetadata?.projectLocation || baseProjectLocation;
      const loadedUpdatedAt = Number((useVerifiedOfflineSnapshot ? verifiedOfflineSnapshot?.sourceUpdatedAt : 0) || firestoreCached?.metadata.updatedAt || localStorage.getItem(getKey('construction_updated_at', projectId)) || 0);

      setProjectName(loadedProjectName);
      setContractorName(loadedContractor);
      setInspectorName(loadedInspector);
      setProjectLocation(loadedProjectLocation);
      setLastUpdatedAt(loadedUpdatedAt);

      const initialState: AppData = {
        materialNorms,
        inventory,
        workVolumes,
        floorPlans,
        defects,
        roomProgressList,
        checklist,
        crewRecords,
        teams,
      };
      const recoveredState = useVerifiedOfflineSnapshot && verifiedOfflineWorkingDelta
        ? applyVerifiedOfflineWorkingDelta(initialState as unknown as Record<string, any[]>, verifiedOfflineWorkingDelta) as unknown as AppData
        : initialState;
      localTombstonesRef.current = useVerifiedOfflineSnapshot && verifiedOfflineWorkingDelta
        ? { ...verifiedOfflineWorkingDelta.tombstones }
        : { ...tombstoneMap };
      setPresent(recoveredState);

      const baselineMetadata = {
        projectName: baseProjectName,
        contractorName: baseContractor,
        inspectorName: baseInspector,
        projectLocation: baseProjectLocation
      };
      lastSyncedMetadataRef.current = baselineMetadata;
      // Both the official Firestore cache and the identity-bound verified snapshot are
      // valid diff baselines. The working delta is applied only to React state; the
      // snapshot stays immutable as the diff baseline so a cold restart re-queues only
      // the user's offline mutations and never the whole project.
      lastSyncedPresentRef.current = (firestoreCached?.found || useVerifiedOfflineSnapshot) ? initialState : null;
      if (useVerifiedOfflineSnapshot && verifiedOfflineSnapshot) {
        verifiedOfflineBasePresentRef.current = initialState;
        verifiedOfflineBaseMetadataRef.current = baselineMetadata;
        verifiedOfflineBaseCapturedAtRef.current = Number(verifiedOfflineSnapshot.capturedAt || 0);
      } else {
        verifiedOfflineBasePresentRef.current = null;
        verifiedOfflineBaseMetadataRef.current = null;
        verifiedOfflineBaseCapturedAtRef.current = 0;
      }
      hasUserEditedSinceHydrateRef.current = Boolean(useVerifiedOfflineSnapshot && verifiedOfflineWorkingDelta?.changeCount);
      setIsHydrated(true);
      console.log(
        '[HYDRATED SUCCESS]',
        projectId,
        useVerifiedOfflineSnapshot
          ? 'verified-offline-snapshot'
          : firestoreCached?.found
            ? 'firestore-cache'
            : shouldReadLegacy
              ? 'legacy-migration-fallback'
              : 'empty'
      );
    } catch (err) {
      console.error(`Error loading project ${projectId}:`, err);
    } finally {
      if (currentGeneration === loadGenerationRef.current) {
        setIsLoadingProject(false);
        setIsInitializing(false);
        switchingProjectRef.current = false;
      }
    }
  };

  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const queueSave = (job: () => Promise<void>) => {
    const next = saveQueueRef.current.catch(() => {}).then(job);
    saveQueueRef.current = next.catch(err => {
      console.error('[SAVE QUEUE ERROR]', err);
    });
    return next;
  };

  const cloudSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const roomRecoveryEnqueueBusyRef=useRef(false);
  const roomRecoveryRescheduleRef=useRef(false);
  const queueCloudSave = (job: () => Promise<void>) => {
    const next = cloudSaveQueueRef.current.catch(() => {}).then(job);
    cloudSaveQueueRef.current = next.catch((err) => console.warn('[CLOUD SAVE QUEUE ERROR]', err));
    return next;
  };

  const saveCurrentProject = async (targetProjectId?: string) => {
    if (!isHydrated || isRestoring || isLoadingProject) return;
    if (!isProjectRoleResolved || !canEditProjectData(currentUserRole)) return;
    const frozenProjectId = targetProjectId || activeProjectIdRef.current || activeProjectId;
    if (!frozenProjectId) return;

    const dirtyEntries = (Object.entries(localDirtyRevisionRef.current) as Array<[keyof AppData, number]>)
      .filter(([, revision]) => Number(revision || 0) > 0);
    const metadataRevision = localMetadataDirtyRevisionRef.current;
    if (dirtyEntries.length === 0 && metadataRevision <= 0) return;

    setIsSaving(true);
    console.log('[SAVE START]', frozenProjectId, 'collections=', dirtyEntries.map(([key]) => key));

    try {
      await queueSave(async () => {
        const frozenPresent = present;
        if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) {
          await Promise.all(dirtyEntries.map(([key]) =>
            setAsyncItem(getKey(localCollectionStorageKey[key], frozenProjectId), frozenPresent[key])
          ));
        }

        // Project name/active ID are only discovery/UI cache in Firebase-only mode, not
        // an authoritative business database. Firestore remains the source of truth.
        if (metadataRevision > 0) {
          safeSetLocalStorageItem(getKey('construction_project_name', frozenProjectId), projectName);
          safeSetLocalStorageItem(getKey('construction_contractor', frozenProjectId), contractorName);
          safeSetLocalStorageItem(getKey('construction_inspector', frozenProjectId), inspectorName);
          safeSetLocalStorageItem(getKey('construction_project_location', frozenProjectId), projectLocation);
        }
        safeSetLocalStorageItem(getKey('construction_updated_at', frozenProjectId), String(lastUpdatedAt));

        dirtyEntries.forEach(([key, savedRevision]) => {
          if (Number(localDirtyRevisionRef.current[key] || 0) === Number(savedRevision)) {
            delete localDirtyRevisionRef.current[key];
          }
        });
        if (metadataRevision > 0 && localMetadataDirtyRevisionRef.current === metadataRevision) {
          localMetadataDirtyRevisionRef.current = 0;
        }
      });
      console.log('[SAVE DONE]', frozenProjectId);
    } catch (err) {
      console.error('[SAVE FAILED]', frozenProjectId, err);
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  const switchProject = async (newProjectId: string) => {
    const oldId = activeProjectIdRef.current || activeProjectId;
    if (newProjectId === oldId) return;
    console.log('[SWITCH PROJECT]', oldId, '=>', newProjectId);

    // Do not discard unsaved local revisions on a project switch. The existing
    // project-scoped Cloud queue remains independent and is NOT treated as ACKed.
    const hasUnsavedLocalRevisions = Object.values(localDirtyRevisionRef.current).some((revision) => Number(revision || 0) > 0)
      || localMetadataDirtyRevisionRef.current > 0;
    if (hasUnsavedLocalRevisions) {
      if (!isHydrated || isLoadingProject || isRestoring || !isProjectRoleResolved) {
        throw new Error('Dự án hiện tại chưa sẵn sàng lưu nháp. Chưa chuyển dự án để tránh mất dữ liệu.');
      }
      await saveCurrentProject(oldId);
      if (Object.values(localDirtyRevisionRef.current).some((revision) => Number(revision || 0) > 0)
        || localMetadataDirtyRevisionRef.current > 0) {
        throw new Error('Vẫn còn thay đổi chưa lưu trên máy. Chưa chuyển dự án.');
      }
    }

    switchingProjectRef.current = true;
    setLocalFileHandle(null);
    setLocalFileName('');
    lastSavedLocalSnapshotRef.current = '';
    setPast([]);
    setFuture([]);

    // Save the old project from the frozen render snapshot, but do not block the
    // project switch on IndexedDB writes. The new project hydrates from local data
    // immediately; Cloud listeners attach afterwards in the background.
    void saveCurrentProject(oldId).catch((e) => {
      console.warn('Background save before switch failed:', e);
    });
    // Dirty revisions are project-scoped. The old save captured its own snapshot above;
    // do not let a failed/slow old-project write make the next project persist all tables.
    localDirtyRevisionRef.current = {};
    localMetadataDirtyRevisionRef.current = 0;
    editorLocalRecoveryKeyRef.current = '';

    setIsHydrated(false);
    setActiveProject(newProjectId);
    activeProjectIdRef.current = newProjectId;
    lastSyncedPresentRef.current = null;
    lastSyncedMetadataRef.current = null;
    verifiedOfflineBasePresentRef.current = null;
    verifiedOfflineBaseMetadataRef.current = null;
    verifiedOfflineBaseCapturedAtRef.current = 0;
    lastServerMetadataUpdatedAtRef.current = 0;
    setCloudInitialReady(false);
    receivedInitialSubcollectionsRef.current.clear();
    priorityCloudSyncRevisionRef.current = 0;
    flushedPriorityCloudSyncRevisionRef.current = 0;
    cloudDataRetryAttemptRef.current = 0;
    if (cloudDataRetryTimerRef.current !== null) {
      window.clearTimeout(cloudDataRetryTimerRef.current);
      cloudDataRetryTimerRef.current = null;
    }
    setDataCloudStatus({ phase: 'idle' });
    setActiveFloorViewId('');
    setActiveProjectId(newProjectId);
  };

  useEffect(() => {
    if (FIREBASE_ONLY_RUNTIME) {
      // Firestore cache is origin-wide. Never render it before a project-scoped role
      // has been resolved for the current/remembered identity.
      if (!isProjectRoleResolved) {
        setIsHydrated(false);
        setIsLoadingProject(true);
        return;
      }
      if (!projectRoleAllowed) {
        setPresent({ materialNorms: [], inventory: [], workVolumes: [], floorPlans: [], defects: [], roomProgressList: [], checklist: [], crewRecords: [], teams: [] });
        setIsHydrated(true);
        setIsLoadingProject(false);
        setIsInitializing(false);
        return;
      }
    }
    void loadProject(activeProjectId);
  }, [activeProjectId, isProjectRoleResolved, projectRoleAllowed]);

  useEffect(() => {
    if (!isHydrated || isRestoring || isLoadingProject || !activeProjectIdRef.current) return;
    saveCurrentProject(activeProjectIdRef.current).catch(err => console.warn('Autosave error:', err));
  }, [present, projectName, contractorName, inspectorName, projectLocation, isHydrated, isRestoring, isLoadingProject]);

  // WebView2 can occasionally start with Firestore persistence in memory-only mode.
  // While using the verified snapshot fallback, persist only the user's working delta
  // to localforage. This survives EXE close/reopen without turning local data into a
  // second Cloud authority; reconnect still goes through Firestore Rules/revisions.
  useEffect(() => {
    if (!FIREBASE_ONLY_RUNTIME || businessDataSource !== 'verified-offline-snapshot') return;
    if (!isHydrated || isLoadingProject || isRestoring || isOnline) return;
    const projectId = activeProjectIdRef.current || activeProjectId;
    const identity = getCurrentRealFirebaseUser() || getRememberedVerifiedAuthIdentity();
    const basePresent = verifiedOfflineBasePresentRef.current;
    const baseMetadata = verifiedOfflineBaseMetadataRef.current;
    const baseCapturedAt = verifiedOfflineBaseCapturedAtRef.current;
    if (!projectId || !identity?.uid || !identity.email || !basePresent || !baseMetadata || !baseCapturedAt) return;

    const delta = buildVerifiedOfflineWorkingDelta(
      projectId,
      identity,
      baseCapturedAt,
      basePresent as unknown as Record<string, any[]>,
      present as unknown as Record<string, any[]>,
      baseMetadata,
      { projectName, contractorName, inspectorName, projectLocation },
      localTombstonesRef.current,
    );
    if (!delta) return;
    void saveVerifiedOfflineWorkingDelta(delta).catch((err) =>
      console.warn('[Verified offline working delta] save warning:', err)
    );
  }, [
    present,
    projectName,
    contractorName,
    inspectorName,
    activeProjectId,
    businessDataSource,
    isHydrated,
    isLoadingProject,
    isRestoring,
    isOnline,
  ]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (isHydrated && !isRestoring && !isLoadingProject && activeProjectIdRef.current) {
        saveCurrentProject(activeProjectIdRef.current).catch(() => {});
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (isHydrated && !isRestoring && !isLoadingProject && activeProjectIdRef.current) {
          saveCurrentProject(activeProjectIdRef.current).catch(() => {});
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isHydrated, isRestoring, isLoadingProject, present, projectName, contractorName, inspectorName, projectLocation]);

  const [future, setFuture] = useState<ScopedUndoStep[]>([]);

  const [isSyncing, setIsSyncing] = useState(false);

  // Destructure current present state
  const { materialNorms, inventory, workVolumes, floorPlans, defects, roomProgressList, checklist, crewRecords, teams } = present;
  const activeDefects = useMemo(() => {
    const cloudIds = cloudDefectIndex?.projectId === activeProjectId ? cloudDefectIndex.ids : null;
    return defects.filter((item) => {
      if (item.archivedAt) return false;
      // A verified VIEWER must see the shared Firestore truth, not stale/local-only
      // defects left in this browser from an older/offline session. Keep those records
      // in local storage (no data loss); if the account later becomes EDITOR/ADMIN,
      // they become visible again and the autosave reconciliation can publish them.
      if (isProjectRoleResolved && currentUserRole === 'VIEWER' && cloudIds) {
        return cloudIds.has(item.id);
      }
      return true;
    });
  }, [defects, cloudDefectIndex, activeProjectId, isProjectRoleResolved, currentUserRole]);
  const activeChecklist = useMemo(() => checklist.filter((item) => !item.archivedAt), [checklist]);
  const showChecklistModule = superAdminUiSettings.checklistVisibility === 'always' || activeChecklist.length > 0;
  const currentIdentityEmail = getCurrentRealFirebaseUser()?.email || (!isOnline ? getRememberedVerifiedAuthIdentity()?.email : undefined);
  const isCurrentSuperAdmin = isSuperAdminEmail(currentIdentityEmail);

  useEffect(() => {
    const root = document.documentElement;
    const pct = Math.min(120, Math.max(90, Number(superAdminUiSettings.scalePercent) || 100));
    root.style.fontSize = `${pct}%`;
    root.style.setProperty('--hnl-primary', superAdminUiSettings.primaryColor);
    // Derived UI tokens only: never mutate the persisted Super Admin color or business data.
    const hnlPalette = getHnlPrimaryThemeColors(superAdminUiSettings.primaryColor);
    // Browser/PWA address-bar color tracks the effective, contrast-safe brand action.
    // The manifest intentionally stays at the default HNL color (static install metadata).
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', hnlPalette.action);
    const applyHnlToken = (name: string, value: string) => {
      if (hnlPalette.custom) root.style.setProperty(name, value);
      else root.style.removeProperty(name); // Preserve certified default HNL blue shades.
    };
    applyHnlToken('--hnl-primary-hover', hnlPalette.hover);
    applyHnlToken('--hnl-primary-action', hnlPalette.action);
    applyHnlToken('--hnl-primary-soft', `color-mix(in srgb, ${hnlPalette.primary} 8%, white)`);
    applyHnlToken('--hnl-primary-ring', `color-mix(in srgb, ${hnlPalette.primary} 32%, white)`);
    applyHnlToken('--hnl-primary-on-light', hnlPalette.lightText);
    applyHnlToken('--hnl-primary-on-dark', hnlPalette.darkText);
    root.style.setProperty('--hnl-secondary', superAdminUiSettings.secondaryColor);
    root.dataset.hnlButtonSize = superAdminUiSettings.buttonSize;
    root.dataset.hnlIconSize = superAdminUiSettings.iconSize;
    root.dataset.hnlDensity = superAdminUiSettings.density;
    root.dataset.hnlRadius = superAdminUiSettings.borderRadius;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      root.dataset.hnlTheme = superAdminUiSettings.theme === 'system'
        ? (media.matches ? 'dark' : 'light')
        : superAdminUiSettings.theme;
    };
    applyTheme();
    if (superAdminUiSettings.theme === 'system') media.addEventListener?.('change', applyTheme);

    return () => {
      if (superAdminUiSettings.theme === 'system') media.removeEventListener?.('change', applyTheme);
    };
  }, [superAdminUiSettings]);

  useEffect(() => {
    // Checklist is kept in source/data for compatibility but stays out of navigation
    // until the current project actually has checklist items.
    if (activeTab === 'checklist' && !showChecklistModule) setActiveTab('crew');
  }, [activeTab, showChecklistModule]);

  useEffect(() => {
    // SUPER ADMIN navigation is protected at render level as well as by the existing
    // Firebase/handler authorization. A stale/deep-linked tab must never expose it.
    if (activeTab === 'superadmin' && !isCurrentSuperAdmin) setActiveTab('crew');
  }, [activeTab, isCurrentSuperAdmin]);


  // Helper to match floor names or floor IDs (supports multi-floor strings like "Tầng 1, Tầng 2")
  const isFloorMatch = (volFloor: string, roomFloorName: string, volFloorIds?: string[], roomFloorId?: string) => {
    if (volFloorIds && volFloorIds.length > 0 && roomFloorId) {
      if (volFloorIds.includes(roomFloorId)) return true;
    }
    if (!volFloor || !roomFloorName) return false;
    const vf = volFloor.toLowerCase().trim();
    const rf = roomFloorName.toLowerCase().trim();
    if (vf === rf || vf === 'tất cả' || vf === 'toàn nhà' || vf === 'công trình') return true;
    
    // Split comma or semicolon separated floor list e.g. "Tầng 1, Tầng 2"
    const splitVf = vf.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
    if (splitVf.length > 1) {
      return splitVf.includes(rf);
    }
    return false;
  };

  // Server-confirmed progress configuration never mutates physical/financial data.
  const progressWeightUid=getCurrentRealFirebaseUser()?.uid||'';
  const progressWeightScope=isProjectRoleResolved&&projectRoleAllowed&&activeProjectId&&progressWeightUid?JSON.stringify([activeProjectId,progressWeightUid]):'';
  const [parentWeightSnapshot,setParentWeightSnapshot]=useState<{scope:string;data:ProjectProgressWeightContext}>();
  const [parentWeightObserverUnavailable,setParentWeightUnavailable]=useState(false);
  // Never expose the previous render's confirmed snapshot after the app has
  // already switched offline, changed roles, or lost server authority.
  const parentProgressWeights=isOnline&&projectRoleSource==='cloud'&&!parentWeightObserverUnavailable&&progressWeightScope&&parentWeightSnapshot?.scope===progressWeightScope?parentWeightSnapshot.data:undefined;
  const parentWeightUnavailable=!!activeProjectId&&!parentProgressWeights;
  useEffect(()=>{
    setParentWeightSnapshot(undefined);setParentWeightUnavailable(false);
    if(!progressWeightScope)return;
    if(!isOnline||projectRoleSource!=='cloud'){setParentWeightUnavailable(true);return;}
    return observeProjectProgressWeights(activeProjectId,progressWeightUid,data=>{setParentWeightSnapshot({scope:progressWeightScope,data});setParentWeightUnavailable(false);},()=>{setParentWeightSnapshot(undefined);setParentWeightUnavailable(true);});
  },[progressWeightScope,activeProjectId,progressWeightUid,projectRoleSource,isOnline]);

  // The material catalog has its own member-confirmed scope: progress
  // weights may be absent or invalid and must not authorize/block it.
  const materialCatalogScope=isOnline&&projectRoleSource==='cloud'&&progressWeightScope?progressWeightScope:'';
  const materialCatalogScopeRef=useRef(materialCatalogScope);materialCatalogScopeRef.current=materialCatalogScope;
  const materialAutoIssueAccessRef=useRef(false);materialAutoIssueAccessRef.current=!!materialCatalogScope&&canEditWarehouseData(currentUserRole);
  const [materialCatalogSnapshot,setMaterialCatalogSnapshot]=useState<{scope:string;rows:ProjectChildCatalogItem[]}>();
  const materialChildCatalog=materialCatalogScope&&materialCatalogSnapshot?.scope===materialCatalogScope?materialCatalogSnapshot.rows:undefined;
  useEffect(()=>{
    setMaterialCatalogSnapshot(undefined);
    if(!materialCatalogScope)return;
    let active=true;
    const invalidate=()=>{if(active&&materialCatalogScopeRef.current===materialCatalogScope)setMaterialCatalogSnapshot(undefined);};
    let unsubscribe:(()=>void)|undefined;
    try{unsubscribe=observeProjectChildDisplay(activeProjectId,progressWeightUid,(rows,source)=>{
      if(!active||materialCatalogScopeRef.current!==materialCatalogScope)return;
      if(source!=='server'){invalidate();return;}
      setMaterialCatalogSnapshot({scope:materialCatalogScope,rows});
    },invalidate,invalidate);}catch{invalidate();}
    return()=>{active=false;unsubscribe?.();};
  },[materialCatalogScope,activeProjectId,progressWeightUid]);

  // Single source of truth for derived work-volume progress. The catalog keeps
  // authoritative IDs/floor scope/planned values; actual/status come from Room stages.
  const computedWorkVolumes = useMemo(
    () => computeDerivedWorkVolumes(workVolumes, roomProgressList, floorPlans).sort(compareWorkVolumeManualOrder),
    [workVolumes, roomProgressList, floorPlans],
  );

  // Dynamically compute quota from the canonical WorkVolume catalog. Ambiguous or
  // mixed-unit norm scopes fail closed so duplicate definitions cannot inflate quota.
  const computedMaterialNorms = useMemo(() => {
    const integrityIssues = validateMaterialNormCatalog(materialNorms, computedWorkVolumes);
    const blockedNormIds = new Set(
      integrityIssues
        .filter((issue) => issue.code === 'AMBIGUOUS_NORM' || issue.code === 'MIXED_WORK_UNIT')
        .flatMap((issue) => issue.normIds),
    );

    return materialNorms.map((norm) => {
      if (blockedNormIds.has(norm.id)) return { ...norm, quotaQuantity: 0 };
      const scope = canonicalNormCategoryIds(norm, computedWorkVolumes);
      if (scope.ids.length === 0 || scope.unresolved.length > 0) return { ...norm, quotaQuantity: 0 };

      const hasIdFactorMap = Boolean(norm.workCategoryNormsById && Object.keys(norm.workCategoryNormsById).length > 0);
      let totalQuota = 0;
      let applied = false;

      scope.ids.forEach((categoryId) => {
        const resolved = resolveWorkVolumeRef({ workVolumes: computedWorkVolumes, workCategoryId: categoryId });
        if (resolved.state !== 'resolved' || !resolved.work) return;
        const work = resolved.work;
        const canonicalId = canonicalWorkCategoryId(work);
        let rawFactor = norm.workCategoryNormsById?.[canonicalId]
          ?? norm.workCategoryNormsById?.[work.id];

        // Only absence (not explicit zero) permits the default; ID scope stays authoritative.
        if (rawFactor === undefined && !hasIdFactorMap) {
          rawFactor = norm.workCategoryNorms?.[work.title];
        }
        if (rawFactor === undefined) {
          const basisUnit = norm.normBasisUnit || 'm²';
          if (areSameUnit(basisUnit, work.unit)) rawFactor = norm.unitNormPerM2;
        }
        const factor = Number(rawFactor);
        if (!Number.isFinite(factor) || factor <= 0) return;

        totalQuota += Math.max(0, Number(work.planned) || 0) * factor;
        applied = true;
      });

      return applied ? { ...norm, quotaQuantity: Math.round(totalQuota * 100) / 100 } : { ...norm, quotaQuantity: 0 };
    });
  }, [materialNorms, computedWorkVolumes]);

  // Additional settings managed at top level for sync

  // Google Drive Sync States
  const [driveSyncStatus, setDriveSyncStatus] = useState<'synced' | 'syncing' | 'error' | 'idle'>('idle');
  const [driveLastSyncTime, setDriveLastSyncTime] = useState<string | null>(() => {
    return localStorage.getItem(getKey('construction_drive_last_sync'));
  });
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(getKey('construction_drive_auto_sync_enabled'));
    return saved === 'true';
  });

  useEffect(() => {
    const saved = localStorage.getItem(getKey('construction_drive_auto_sync_enabled', activeProjectId));
    setAutoSyncEnabled(saved === 'true');

    const savedTrashRaw = localStorage.getItem(getKey('construction_trash_settings', activeProjectId));
    let initialTrash = DEFAULT_TRASH_SETTINGS;
    if (savedTrashRaw) {
      try { initialTrash = normalizeTrashSettings(JSON.parse(savedTrashRaw)); } catch (_) {}
    }
    trashSettingsRef.current = initialTrash;
    setTrashSettings(initialTrash);

    const savedStructureRaw = localStorage.getItem(getKey('construction_structure_config', activeProjectId));
    let initialStructure = DEFAULT_STRUCTURE_CONFIG;
    if (savedStructureRaw) {
      try { initialStructure = normalizeStructureGroupConfig(JSON.parse(savedStructureRaw)); } catch (_) {}
    }
    setStructureConfig(initialStructure);

    // Project-level setting follows the project across PC/Web/APK. LocalStorage is only the offline cache.
    const unsubscribe = subscribeProjectSharedSettings(activeProjectId, (settings) => {
      if (typeof settings.driveAutoSyncEnabled === 'boolean') {
        setAutoSyncEnabled(settings.driveAutoSyncEnabled);
        localStorage.setItem(getKey('construction_drive_auto_sync_enabled', activeProjectId), String(settings.driveAutoSyncEnabled));
      }
      if (settings.trash) {
        const nextTrash = normalizeTrashSettings(settings.trash);
        trashSettingsRef.current = nextTrash;
        setTrashSettings(nextTrash);
        localStorage.setItem(getKey('construction_trash_settings', activeProjectId), JSON.stringify(nextTrash));
      }
      if (settings.superAdminUi && typeof settings.superAdminUi === 'object') {
        const nextUi = normalizeSuperAdminUiSettings(settings.superAdminUi);
        setSuperAdminUiSettings(nextUi);
        localStorage.setItem(getKey('construction_superadmin_ui', activeProjectId), JSON.stringify(nextUi));
      }
      if (settings.structure && typeof settings.structure === 'object') {
        const nextStructure = normalizeStructureGroupConfig(settings.structure);
        setStructureConfig(nextStructure);
        localStorage.setItem(getKey('construction_structure_config', activeProjectId), JSON.stringify(nextStructure));
      }
    });
    return unsubscribe;
  }, [activeProjectId]);

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);

  // Local File Sync States
  const [localFileHandle, setLocalFileHandle] = useState<any>(null);
  const [localSyncStatus, setLocalSyncStatus] = useState<'synced' | 'saving' | 'error' | 'idle'>('idle');
  const [localSyncPermissionNeeded, setLocalSyncPermissionNeeded] = useState<boolean>(false);
  const [localFileName, setLocalFileName] = useState<string>('');

  const [localAllFileHandle, setLocalAllFileHandle] = useState<any>(null);
  const [localAllSyncStatus, setLocalAllSyncStatus] = useState<'synced' | 'saving' | 'error' | 'idle'>('idle');
  const [localAllSyncPermissionNeeded, setLocalAllSyncPermissionNeeded] = useState<boolean>(false);
  const [localAllFileName, setLocalAllFileName] = useState<string>('');

  const lastSavedLocalSnapshotRef = useRef<string>('');
  const lastSavedLocalAllSnapshotRef = useRef<string>('');
  const lastPrimaryDriveBackupAtRef = useRef<number>(0);
  const lastLocalVersionBackupAtRef = useRef<number>(0);

  const getSafeProjectFileName = () => (projectName || activeProjectId || 'Du_An')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_');
  const getSingleAutoSaveFileName = () => `[Auto_Sync_Backup]_${getSafeProjectFileName()}.json`;
  const getAllAutoSaveFileName = () => '[Toan_Bo_Du_An]_Backup.json';

  const blobToBackupDataUrl = async (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Không chuyển được ảnh backup sang Data URL.'));
    reader.readAsDataURL(blob);
  });

  const hydrateFloorPlansForBackup = async (projectId: string, sourcePlans: FloorPlan[]): Promise<FloorPlan[]> => {
    const result: FloorPlan[] = [];
    for (const rawPlan of sourcePlans || []) {
      const plan = { ...rawPlan };
      const currentUrl = String(plan.imageUrl || '').trim();
      const hasCloudPointer = Boolean(plan.storagePath || plan.driveFileId || plan.cloudFileId || plan.storageProvider || String(plan.driveUrl || '').startsWith('drive:'));
      const cloudReady = isFloorPlanCloudBinaryReady(plan);

      // A hydrated Base64/blob is only a display cache. When this row already has an
      // authoritative cloud revision, always re-read that immutable asset for backup.
      // Otherwise an old bitmap kept by the uploader can silently replace the newer
      // Cloud/R2 drawing inside JSON even though storagePath/imageCloudRevision are current.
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
        throw new Error(`Không thể đóng gói ảnh mặt bằng ${plan.floorName || plan.id} của dự án ${projectId}; từ chối tạo bản sao lưu thiếu ảnh.`);
      }
      result.push({ ...plan, imageUrl: resolved || '' });
    }
    return result;
  };

  const collectProjectPhotoBackup = async (projectIds: string[]) => {
    const projectPhotos: Record<string, any[]> = {};
    const projectPhotoData: Record<string, Record<string, string>> = {};

    for (const projectId of projectIds) {
      if (FIREBASE_ONLY_RUNTIME) {
        const photoMeta = await refreshProjectPhotoMetadataFromCloud(projectId);
        if (!photoMeta.verified) {
          throw new Error(`Không xác minh được thông tin ảnh Firestore của dự án ${projectId}; từ chối tạo bản sao lưu có nguy cơ thiếu ảnh.`);
        }
      }
      const photos = await getProjectPhotosWithBinary(projectId, true);
      if (photos.length === 0) continue;

      const photoData: Record<string, string> = {};
      for (const photo of photos) {
        const dataUrl = photo.base64 || photo.localUri || photo.dataUrl || '';
        if (photo.id && dataUrl.startsWith('data:image/')) {
          photoData[photo.id] = dataUrl;
        }
      }

      // Keep photo metadata and binary payload separate. Storing Base64 inside both
      // `projectPhotos` and `projectPhotoData` multiplies JSON size/RAM usage and can
      // make Android exports appear as 0 KB when WebView runs out of memory.
      projectPhotos[projectId] = photos.map((photo) => {
        const { base64, localUri, dataUrl, ...metadataOnly } = photo as any;
        return metadataOnly;
      });
      if (Object.keys(photoData).length > 0) {
        projectPhotoData[projectId] = photoData;
      }
    }

    return { projectPhotos, projectPhotoData };
  };

  const buildFirebaseOnlyCanonicalBackupSnapshot = async (projectId = activeProjectId) => {
    const assertActiveSnapshotScope = () => {
      if (projectId !== activeProjectId || projectId !== activeProjectIdRef.current || switchingProjectRef.current) {
        throw new Error('Dự án đã thay đổi trong lúc sao lưu. Vui lòng mở lại dự án và thử xuất JSON lại.');
      }
    };
    if (FIREBASE_ONLY_RUNTIME) assertActiveSnapshotScope();
    const localSnapshot = {
      projectName,
      contractorName,
      inspectorName,
      projectLocation,
      materialNorms,
      inventory,
      workVolumes,
      floorPlans,
      defects,
      roomProgressList,
      checklist,
      crewRecords,
      teams,
      tombstones: { ...localTombstonesRef.current },
      updatedAt: lastUpdatedAt,
    };

    if (!FIREBASE_ONLY_RUNTIME) return localSnapshot;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Bản sao lưu Firebase-only cần trực tuyến để xác minh dữ liệu Firestore trên máy chủ; từ chối tạo tệp có nguy cơ thiếu dữ liệu.');
    }

    const cloudRecord = await fetchProjectFromCloud(projectId, { serverOnly: true, forBackup: true });
    assertActiveSnapshotScope();
    if (!cloudRecord) {
      throw new Error('Không đọc được bản chụp Firestore trên máy chủ của dự án hiện tại; từ chối tạo bản sao lưu không đầy đủ.');
    }
    const cloudPayload = getCloudPayload(cloudRecord);
    if (!cloudPayload) {
      throw new Error('Bản chụp Firestore trên máy chủ không có dữ liệu hợp lệ; từ chối tạo bản sao lưu không đầy đủ.');
    }

    return reconcileBackupSnapshot(cloudPayload, localSnapshot);
  };

  const buildSingleProjectBackupObject = async (includePhotoBinary = true) => {
    const projectIdForBackup=activeProjectId;
    const uid=FIREBASE_ONLY_RUNTIME?getCurrentRealFirebaseUser()?.uid:undefined;
    if(FIREBASE_ONLY_RUNTIME){
      if(!uid)throw Error('Cần đăng nhập ADMIN để sao lưu.');
      await assertBackupAdmin(projectIdForBackup,uid);
    }
    const backupSource = await buildFirebaseOnlyCanonicalBackupSnapshot();
    let photos: any[] = [];
    let photoData: Record<string, string> = {};
    if (includePhotoBinary) {
      const collected = await collectProjectPhotoBackup([activeProjectId]);
      photos = collected.projectPhotos[activeProjectId] || [];
      photoData = collected.projectPhotoData[activeProjectId] || {};
    } else {
      // Drive backup does not duplicate image Base64. Images are stored as separate
      // files in the primary Drive; JSON only keeps metadata + drive file references.
      const currentPhotos = await getProjectPhotos(activeProjectId, false);
      photos = currentPhotos.map((photo: any) => {
        const { base64, localUri, dataUrl, ...metadataOnly } = photo;
        return metadataOnly;
      });
    }

    const floorPlansForBackup = includePhotoBinary
      ? await hydrateFloorPlansForBackup(activeProjectId, backupSource.floorPlans || [])
      : (backupSource.floorPlans || []).map((plan: any) => ({
          ...plan,
          imageUrl: plan.driveFileId
            ? `cloud-floorplan:drive:${activeProjectId}:${plan.driveFileId}`
            : (plan.storageProvider === 'firestore-fallback' || String(plan.cloudFileId || '').startsWith('firestore:'))
              ? `cloud-floorplan:firestore:${activeProjectId}:${plan.id}`
              : (String(plan.imageUrl || '').startsWith('data:image/') || String(plan.imageUrl || '').startsWith('blob:'))
                ? '[FLOOR_PLAN_IMAGE_BINARY_STORED_SEPARATELY]'
                : plan.imageUrl,
        }));

    // Backup must fail closed if Cloud settings cannot be read; silently omitting
    // Khu/Khối/workflow/trash settings would create a deceptively incomplete DR file.
    const sharedSettings = backupSharedSettings(await fetchProjectSharedSettingsSnapshot(activeProjectId, true));
    const sections=uid?await collectProjectBackupSections([projectIdForBackup],uid):{};
    if(uid){
      await assertBackupAdmin(projectIdForBackup,uid);
      if(activeProjectIdRef.current!==projectIdForBackup || switchingProjectRef.current)throw Error('Dự án đã đổi trong lúc sao lưu.');
    }

    return {
      ...sections,
      backupCoverage: uid?'full-project-v1':'primary-only',

      schemaVersion: 4,
      backupType: 'single-project',
      project: {
        id: activeProjectId,
        name: projectName,
        contractorName,
        inspectorName,
        projectLocation,
        updatedAt: lastUpdatedAt,
      },
      data: {
        projectName: backupSource.projectName || projectName,
        contractorName: backupSource.contractorName ?? contractorName,
        inspectorName: backupSource.inspectorName ?? inspectorName,
        projectLocation: backupSource.projectLocation ?? projectLocation,
        ...(sharedSettings ? { sharedSettings } : {}),
        materialNorms: backupSource.materialNorms || [],
        inventory: backupSource.inventory || [],
        workVolumes: backupSource.workVolumes || [],
        floorPlans: floorPlansForBackup,
        defects: backupSource.defects || [],
        roomProgressList: backupSource.roomProgressList || [],
        checklist: backupSource.checklist || [],
        crewRecords: backupSource.crewRecords || [],
        teams: backupSource.teams || [],
        photos: photos.map((photo) => {
          const { base64, localUri, dataUrl, ...metadataOnly } = photo as any;
          return metadataOnly;
        }),
        tombstones: { ...(backupSource.tombstones || {}) },
        ...(includePhotoBinary ? { photoData } : {}),
        updatedAt: backupSource.updatedAt || lastUpdatedAt,
      },
    };
  };

  const buildSingleProjectBackupJson = async () => JSON.stringify(await buildSingleProjectBackupObject(), null, 2);

  const buildPrimaryDriveBackupObject = async () => ({
    ...(await buildSingleProjectBackupObject(false)),
    backupType: 'primary-drive-project',
    primaryDriveOwnerEmail: PRIMARY_DRIVE_OWNER_EMAIL,
    imageStorage: 'google-drive-primary',
    generatedAt: Date.now(),
  });

  const buildAllProjectsBackupObject = async () => {
    const projectList = getProjectsList();
    const projectIds = projectList.length > 0 ? projectList.map((project) => project.id) : [activeProjectId || 'default'];

    if (FIREBASE_ONLY_RUNTIME) {
      // FIREBASE_ONLY_ALL_BACKUP_CLOUD_SOURCE: all projects use the same scoped
      // dump as Export JSON; no local mirror or lossy/raw legacy keys.
      assertUniqueBackupIds(projectIds);
      const actor=getCurrentRealFirebaseUser();
      if(!actor)throw Error('Cần đăng nhập ADMIN để sao lưu.');
      const activeScope=activeProjectIdRef.current;
      for(const id of projectIds)await assertBackupAdmin(id,actor.uid);
      const allData: Record<string, any> = {
        construction_projects_list: JSON.stringify(projectIds.map(id=>projectList.find(p=>p.id===id)||{id,name:id})),
        active_project_id: activeScope || projectIds[0] || 'default',
        backupCoverage:'full-project-v1',
      };

      for (const projectId of projectIds) {
        const projectInfo = projectList.find((project) => project.id === projectId);
        let payload: any;
        if (projectId === activeScope) {
          payload = await buildFirebaseOnlyCanonicalBackupSnapshot();
        } else {
          const cloudRecord = await fetchProjectFromCloud(projectId, { serverOnly: true, forBackup: true });
          payload = cloudRecord ? getCloudPayload(cloudRecord) : null;
        }
        if (!payload) throw Error(`Không đọc được Firestore của dự án ${projectId}; từ chối tạo bản sao lưu không đầy đủ.`);
        const backupFloorPlans = await hydrateFloorPlansForBackup(projectId, Array.isArray(payload.floorPlans) ? payload.floorPlans : []);
        const projectSharedSettings = await fetchProjectSharedSettingsSnapshot(projectId, true);
        appendProjectBackupDump(allData,projectId,payload,backupFloorPlans,projectSharedSettings,projectInfo?.name||projectId,projectInfo?.updatedAt||Date.now());
      }
      Object.assign(allData,await collectProjectBackupSections(projectIds,actor.uid));
      const { projectPhotos, projectPhotoData } = await collectProjectPhotoBackup(projectIds);
      if (Object.keys(projectPhotos).length > 0) {
        allData.projectPhotos = projectPhotos;
        allData.projectPhotoData = projectPhotoData;
      }
      for(const id of projectIds)await assertBackupAdmin(id,actor.uid);
      if(activeProjectIdRef.current!==activeScope||switchingProjectRef.current)throw Error('Dự án đang mở đã đổi trong lúc sao lưu.');
      return allData;
    }

    const allData: Record<string, any> = {};
    const storageData = await getAllStorageData();
    for (const key in storageData) {
      if (key && (key.startsWith('construction_') || key.startsWith('active_project_id'))) {
        allData[key] = storageData[key] || '';
      }
    }

    const { projectPhotos, projectPhotoData } = await collectProjectPhotoBackup(projectIds);
    if (Object.keys(projectPhotos).length > 0) {
      allData.projectPhotos = projectPhotos;
      allData.projectPhotoData = projectPhotoData;
    }
    return allData;
  };

  const buildCurrentProjectVersionBackupObject = async (): Promise<Record<string, any>> => {
    // Firebase-only version history is a disaster-recovery snapshot of the current
    // canonical app state, not a dump of the deprecated IndexedDB business mirror.
    // This keeps local backup useful without turning it into a second runtime database.
    if (FIREBASE_ONLY_RUNTIME) {
      return await buildSingleProjectBackupObject(true) as Record<string, any>;
    }

    const currentId = activeProjectIdRef.current || activeProjectId || 'default';
    const suffix = currentId === 'default' ? '' : `_${currentId}`;
    const storageData = await getAllStorageData();
    const scoped: Record<string, any> = {};

    for (const [key, value] of Object.entries(storageData)) {
      if (!key) continue;
      const isGlobalProjectIndex = key === 'construction_projects';
      const isCurrentProjectKey = currentId === 'default'
        ? key.startsWith('construction_') && !/^construction_.+_[^_]+$/.test(key)
        : key.startsWith('construction_') && key.endsWith(suffix);
      if (isGlobalProjectIndex || isCurrentProjectKey) {
        scoped[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }
    }

    const { projectPhotos, projectPhotoData } = await collectProjectPhotoBackup([currentId]);
    if (Object.keys(projectPhotos).length > 0) scoped.projectPhotos = JSON.stringify(projectPhotos);
    if (Object.keys(projectPhotoData).length > 0) scoped.projectPhotoData = JSON.stringify(projectPhotoData);
    return scoped;
  };

  const isLargeConstructionStorageKey = (key: string) => [
    'material_norms',
    'inventory',
    'work_volumes',
    'floor_plans',
    'defects',
    'room_progress',
    'checklist',
    'crew_records',
    'teams',
    'photos'
  ].some(x => key.includes(`construction_${x}`));

  const restorePhotoBackupBundle = async (backupData: any) => {
    const rawProjectPhotos = backupData?.projectPhotos;
    if (!rawProjectPhotos) return;
    const projectPhotos = typeof rawProjectPhotos === 'string' ? JSON.parse(rawProjectPhotos) : rawProjectPhotos;
    if (!projectPhotos || typeof projectPhotos !== 'object') return;

    const rawProjectPhotoData = backupData?.projectPhotoData || {};
    const projectPhotoData = typeof rawProjectPhotoData === 'string' ? JSON.parse(rawProjectPhotoData) : rawProjectPhotoData;
    for (const projectId of Object.keys(projectPhotos)) {
      const photos = projectPhotos[projectId];
      if (Array.isArray(photos)) {
        await restorePhotosFromBackup(projectId, photos, projectPhotoData[projectId] || {});
      }
    }
  };

  const restoreAllProjectsBackupObject = async (backupData: any) => {
    if (FIREBASE_ONLY_RUNTIME) {
      throw new Error('Legacy IndexedDB restore bị khóa trong Firebase-only. Hãy khôi phục qua Firestore/Storage.');
    }
    if (!backupData || typeof backupData !== 'object') return;
    await restorePhotoBackupBundle(backupData);

    for (const key in backupData) {
      if (key === 'projectPhotos' || key === 'projectPhotoData') continue;
      const val = backupData[key];

      if (key.startsWith('photo_blob_') || key.startsWith('photo_thumb_')) {
        await setAsyncItem(key, val);
        continue;
      }

      if (key.startsWith('construction_') || key.startsWith('active_project_id')) {
        if (isLargeConstructionStorageKey(key)) {
          await setAsyncItem(key, typeof val === 'string' ? JSON.parse(val) : val);
        } else {
          safeSetLocalStorageItem(key, typeof val === 'string' ? val : JSON.stringify(val));
        }
      }
    }
  };

  const buildCloudProjectPayload = () => ({
    projectName,
    contractorName,
    inspectorName,
    projectLocation,
    materialNorms,
    inventory,
    workVolumes,
    floorPlans,
    defects,
    roomProgressList,
    checklist,
    crewRecords,
    teams,
    updatedAt: lastUpdatedAt || Date.now(),
  });

  const switchingProjectRef = useRef<boolean>(false);
  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  const [photoCloudStatus, setPhotoCloudStatus] = useState<PhotoCloudSyncStatus>({ phase: 'idle', pending: 0 });
  const photoSyncTimerRef = useRef<number | null>(null);
  const photoOutboxRetryTimerRef = useRef<number | null>(null);
  const photoOutboxRetryAttemptRef = useRef(0);
  const startupPhotoSyncKeyRef = useRef<string>('');
  const floorPlanImageSyncInFlightRef = useRef<Set<string>>(new Set());
  const floorPlanImageHydrateInFlightRef = useRef<Set<string>>(new Set());
  const floorPlanImageSyncPendingRef = useRef<Set<string>>(new Set());
  const floorPlanImageHydratePendingRef = useRef<Set<string>>(new Set());
  const floorPlanImageSyncRetryCountRef = useRef<Map<string, number>>(new Map());
  const floorPlanImageHydrateRetryCountRef = useRef<Map<string, number>>(new Map());
  const floorPlanImageRetryTimersRef = useRef<Set<number>>(new Set());
  const floorPlanSmartCacheKeyRef = useRef<string>('');
  const floorPlanSmartCacheInFlightRef = useRef(false);
  const floorPlanSmartCacheRetryTimerRef = useRef<number | null>(null);
  const [floorPlanImageSyncRetryTick, setFloorPlanImageSyncRetryTick] = useState(0);
  const [floorPlanImageHydrateRetryTick, setFloorPlanImageHydrateRetryTick] = useState(0);
  const [floorPlanSmartCacheRetryTick, setFloorPlanSmartCacheRetryTick] = useState(0);
  const [floorPlanOfflineMirrorSettingVersion, setFloorPlanOfflineMirrorSettingVersion] = useState(0);
  const [activeFloorViewId, setActiveFloorViewId] = useState<string>('');

  const [cloudInitialReady, setCloudInitialReady] = useState<boolean>(false);
  const receivedInitialSubcollectionsRef = useRef<Set<string>>(new Set());
  const crewAutoTeamCloudBusyRef = useRef(false);
  const crewAutoTeamCloudEpochRef = useRef(0);
  const [dataCloudStatus, setDataCloudStatus] = useState<{ phase: 'idle' | 'syncing' | 'synced' | 'error' | 'conflict'; lastSyncAt?: number; message?: string }>({ phase: 'idle' });
  // Firestore SDK owns offline pending writes. This counter is UI-only telemetry; it is
  // never used as a second persistence queue and is decremented only when the SDK's
  // commit Promises settle after reconnect/server validation.
  const [firestorePendingWriteCount, setFirestorePendingWriteCount] = useState(0);
  const firestorePendingWriteCountRef = useRef(0);
  const adjustFirestorePendingWriteCount = (delta: number) => {
    firestorePendingWriteCountRef.current = Math.max(0, firestorePendingWriteCountRef.current + delta);
    setFirestorePendingWriteCount(firestorePendingWriteCountRef.current);
  };
  const syncDiagnosticPendingData = useMemo(() => {
    const synced = lastSyncedPresentRef.current;
    if (!cloudInitialReady || !synced) return 0;
    let pending = 0;
    for (const key of REALTIME_STATE_KEYS as (keyof AppData)[]) {
      const currentList = (present[key] || []) as any[];
      const syncedList = (synced[key] || []) as any[];
      const syncedById = new Map<string, any>();
      syncedList.forEach((item) => { if (item?.id) syncedById.set(String(item.id), item); });
      const currentIds = new Set<string>();
      currentList.forEach((item) => {
        if (!item?.id) return;
        const id = String(item.id);
        currentIds.add(id);
        const previous = syncedById.get(id);
        if (!previous || Number(previous.updatedAt || 0) !== Number(item.updatedAt || 0)) pending++;
      });
      syncedList.forEach((item) => {
        if (item?.id && !currentIds.has(String(item.id))) pending++;
      });
    }
    return pending;
  }, [present, cloudInitialReady, dataCloudStatus.phase]);
  const syncDiagnosticPendingMetadata = useMemo(() => {
    const synced = lastSyncedMetadataRef.current;
    if (!cloudInitialReady || !synced) return 0;
    return (
      synced.projectName !== projectName
      || synced.contractorName !== contractorName
      || synced.inspectorName !== inspectorName
      || synced.projectLocation !== projectLocation
    ) ? 1 : 0;
  }, [cloudInitialReady, projectName, contractorName, inspectorName, projectLocation, dataCloudStatus.phase]);
  const [cloudDataRetryTick, setCloudDataRetryTick] = useState(0);
  const cloudDataRetryAttemptRef = useRef(0);
  const cloudDataRetryTimerRef = useRef<number | null>(null);
  const priorityCloudSyncRevisionRef = useRef(0);
  const flushedPriorityCloudSyncRevisionRef = useRef(0);
  const [cloudUserKey, setCloudUserKey] = useState<string>('');
  // Keep the mobile screen unmounted on tab exit; retain only two derived
  // views for the current authorized immutable snapshot. No persisted cache.
  const warehouseCacheUid = getCurrentRealFirebaseUser()?.uid || (!isOnline ? getRememberedVerifiedAuthIdentity()?.uid : undefined);
  const warehouseReadCache = useMemo(() =>
    warehouseCacheUid && activeProjectId && isProjectRoleResolved && projectRoleAllowed
      ? createWarehouseReadCache(inventory, computedMaterialNorms) : undefined,
    [warehouseCacheUid, cloudUserKey, activeProjectId, isProjectRoleResolved, projectRoleAllowed,
      currentUserRole, inventory, computedMaterialNorms]);
  const warehouseOrderSync=useWarehouseOrderSync(activeProjectId,cloudUserKey.split(':')[0]||(!isOnline?getRememberedVerifiedAuthIdentity()?.uid:undefined)||'unauthenticated',
    isProjectRoleResolved && projectRoleAllowed && canEditWarehouseData(currentUserRole),
    isProjectRoleResolved && projectRoleAllowed);

  // V6.2.22: VIEWER renders Firestore truth only, but its older IndexedDB cache is not
  // destroyed. If the same account later gains edit rights, reconcile any genuinely
  // newer/local-only records once and let the normal diff uploader publish them.
  useEffect(() => {
    // Firebase-only never auto-promotes legacy IndexedDB business rows back into live
    // state. Legacy data is migration input only and must pass explicit online Import/
    // validation; otherwise a stale browser could silently resurrect deleted records.
    if (FIREBASE_ONLY_RUNTIME) return;
    if (!isHydrated || isLoadingProject || isRestoring || !isProjectRoleResolved || !cloudInitialReady || !canEditProjectData(currentUserRole)) return;
    const recoveryKey = `${activeProjectId}:${cloudUserKey}:${currentUserRole}`;
    if (!cloudUserKey || editorLocalRecoveryKeyRef.current === recoveryKey) return;
    editorLocalRecoveryKeyRef.current = recoveryKey;
    let cancelled = false;

    const recover = async () => {
      const cachedByKey: Partial<Record<keyof AppData, any[]>> = {};
      for (const key of Object.keys(localCollectionStorageKey) as (keyof AppData)[]) {
        cachedByKey[key] = await getAsyncItem<any[]>(getKey(localCollectionStorageKey[key], activeProjectId), []);
      }
      if (cancelled || activeProjectIdRef.current !== activeProjectId) return;

      setPresent((prev) => {
        let next = prev;
        const recoveredKeys = new Set<keyof AppData>();
        for (const key of Object.keys(localCollectionStorageKey) as (keyof AppData)[]) {
          const cached = Array.isArray(cachedByKey[key]) ? cachedByKey[key]! : [];
          if (cached.length === 0) continue;
          const currentList = (next[key] || []) as any[];
          const currentMap = new Map<string, any>();
          currentList.forEach((item) => { if (item?.id) currentMap.set(String(item.id), item); });
          let merged = currentList;
          let changed = false;

          for (const localItem of cached) {
            if (!localItem?.id) continue;
            const id = String(localItem.id);
            const localTime = parseLegacyTimestamp(localItem.updatedAt, 0);
            const tombTime = Number(localTombstonesRef.current[`${String(key)}_${id}`] || 0);
            if (tombTime > 0 && tombTime >= localTime) continue;
            const current = currentMap.get(id);
            const currentTime = parseLegacyTimestamp(current?.updatedAt, 0);
            if (!current || localTime > currentTime) {
              if (!changed) merged = [...currentList];
              const idx = merged.findIndex((item: any) => String(item?.id || '') === id);
              if (idx >= 0) merged[idx] = localItem;
              else merged.push(localItem);
              currentMap.set(id, localItem);
              changed = true;
            }
          }

          if (changed) {
            if (next === prev) next = { ...prev };
            (next as any)[key] = key === 'floorPlans'
              ? [...merged].sort((a: any, b: any) => Number(a?.order || 0) - Number(b?.order || 0))
              : merged;
            recoveredKeys.add(key);
          }
        }

        if (recoveredKeys.size > 0) {
          window.setTimeout(() => {
            recoveredKeys.forEach((key) => markLocalCollectionDirty(key));
            if (recoveredKeys.has('defects') || recoveredKeys.has('crewRecords')) priorityCloudSyncRevisionRef.current += 1;
            hasUserEditedSinceHydrateRef.current = true;
            hasUnsavedAllBackupChangesRef.current = true;
            setLastUpdatedAt(Date.now());
          }, 0);
        }
        return next;
      });
    };

    void recover().catch((err) => console.warn('Editor local recovery warning:', err));
    return () => { cancelled = true; };
  }, [activeProjectId, cloudUserKey, cloudInitialReady, currentUserRole, isProjectRoleResolved, isHydrated, isLoadingProject, isRestoring]);

  useEffect(() => {
    let disposed = false;
    let unsubscribeCloud: (() => void) | null = null;
    let sawCloudSnapshot = false;
    const expiring = new Set<string>();
    setTrashReadScope({projectId: activeProjectId, userKey: cloudUserKey || '', ready: false});

    const persistTrashLocal = async (items: TrashOperation[]) => {
      trashOperationsRef.current = items;
      setTrashOperations(items);
      await setAsyncItem(getKey('construction_trash', activeProjectId), items).catch((err) =>
        console.warn('Trash local cache save warning:', err)
      );
    };

    if (isProjectRoleResolved && currentUserRole === 'ADMIN' && projectRoleAllowed) getAsyncItem<TrashOperation[]>(getKey('construction_trash', activeProjectId), []).then((localItems) => {
      if (disposed || sawCloudSnapshot) return;
      const now = Date.now();
      const valid = (Array.isArray(localItems) ? localItems : [])
        .filter((item) => item?.id && Number(item.expiresAt || 0) > now)
        .sort((a, b) => Number(b.deletedAt || 0) - Number(a.deletedAt || 0));
      trashOperationsRef.current = valid;
      setTrashOperations(valid);
    }).catch(() => {});

    if (isProjectRoleResolved && currentUserRole === 'ADMIN' && projectRoleAllowed) {
    unsubscribeCloud = subscribeProjectTrash(activeProjectId, (cloudItems, serverVerified) => {
      if (disposed) return;
      sawCloudSnapshot = true;
      setTrashReadScope({projectId: activeProjectId, userKey: cloudUserKey || '', ready: serverVerified});
      const now = Date.now();
      const valid = cloudItems.filter((item) => Number(item.expiresAt || 0) > now);
      const expired = cloudItems.filter((item) => Number(item.expiresAt || 0) > 0 && Number(item.expiresAt || 0) <= now);
      void persistTrashLocal(valid);

      // Expired binary purge is fail-closed. Every attempt re-reads canonical ADMIN,
      // the server Trash row and every active/shared reference immediately before DELETE.
      // Provider/reference failures persist an account-scoped retry intent; the Trash row
      // remains until all relevant areas are safely purged or intentionally retained by a
      // different active/unexpired reference.
      if (serverVerified && isProjectRoleResolved && currentUserRole === 'ADMIN' && isOnline && expired.length > 0) {
        expired.forEach((operation) => {
          if (expiring.has(operation.id)) return;
          expiring.add(operation.id);
          void (async () => {
            try {
              const result = await purgeTrashOperationBinaries(operation.projectId, operation.id);
              if (!result.complete) {
                console.warn('[Trash purge] deferred with durable retry:', operation.id, result.error || result.queuedAreas);
                return;
              }
              await deleteTrashOperationFromCloud(operation.projectId, operation.id);
            } catch (err) {
              console.warn('[Trash purge] server/provider verification deferred:', operation.id, err);
            } finally { expiring.delete(operation.id); }
          })();
        });
      }
    }, () => { if (!disposed) setTrashReadScope({projectId: activeProjectId, userKey: cloudUserKey || '', ready: false}); });
    } else {
      // Trash receipts may contain protected business snapshots. Show none to non-ADMIN.
      trashOperationsRef.current = [];
      setTrashOperations([]);
    }

    return () => {
      disposed = true;
      unsubscribeCloud?.();
    };
  }, [activeProjectId, cloudUserKey, currentUserRole, isProjectRoleResolved, isOnline, projectRoleAllowed, trashReloadToken]);

  useEffect(() => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN' || !isOnline) return;
    let cancelled = false;
    const drain = async () => {
      try {
        const result = await drainBinaryPurgeRetryQueues(activeProjectIdRef.current);
        if (cancelled || result.completedOperationIds.length === 0) return;
        for (const operationId of result.completedOperationIds) {
          await deleteTrashOperationFromCloud(activeProjectIdRef.current, operationId);
        }
        const completed = new Set(result.completedOperationIds);
        const remaining = trashOperationsRef.current.filter((item) => !completed.has(item.id));
        persistTrashOperations(remaining, activeProjectIdRef.current);
      } catch (err) {
        if (!cancelled) console.warn('[Binary purge retry] reconnect drain deferred:', err);
      }
    };
    void drain();
    const retryOnOnline = () => { void drain(); };
    window.addEventListener('online', retryOnOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', retryOnOnline);
    };
  }, [activeProjectId, cloudUserKey, currentUserRole, isProjectRoleResolved, isOnline]);

  // Chat must only list projects currently authorized by Firestore. Local recovery
  // projects remain available in Project Manager, but are never treated as chat access.
  const [authorizedChatProjects, setAuthorizedChatProjects] = useState<Array<{ id: string; name: string; role?: UserRole }>>(getVerifiedCachedHomeProjects);
  const [isMultiProjectOverviewOpen, setIsMultiProjectOverviewOpen] = useState(false);
  const [startupProjectId, setStartupProjectId] = useState<string>(() => {
    try { return localStorage.getItem(STARTUP_PROJECT_ID_KEY) || ''; } catch (_) { return ''; }
  });
  const startupNavigationAppliedForRef = useRef<string>('');
  const [cloudBootstrapVersion, setCloudBootstrapVersion] = useState<number>(0);
  const cloudBootstrapAttemptsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const retryWhenOnline = () => {
      cloudDataRetryAttemptRef.current = 0;
      if (cloudDataRetryTimerRef.current !== null) {
        window.clearTimeout(cloudDataRetryTimerRef.current);
        cloudDataRetryTimerRef.current = null;
      }
      setCloudDataRetryTick((tick) => tick + 1);
    };
    window.addEventListener('online', retryWhenOnline);
    return () => {
      window.removeEventListener('online', retryWhenOnline);
      if (cloudDataRetryTimerRef.current !== null) {
        window.clearTimeout(cloudDataRetryTimerRef.current);
        cloudDataRetryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handlePhotoAttachmentsChanged = (event: Event) => {
      const eventDetail = (event as CustomEvent)?.detail || {};
      const source = eventDetail?.source;
      if (source === 'cloud') return;

      hasUserEditedSinceHydrateRef.current = true;
      hasUnsavedAllBackupChangesRef.current = true;
      const now = Date.now();
      setLastUpdatedAt(now);
      localStorage.setItem(getKey('construction_updated_at', activeProjectIdRef.current), String(now));
      const photoArea = eventDetail.entityType === 'defect' ? 'Defect' : eventDetail.entityType === 'crewRecord' ? 'Bảng theo dõi nhân công' : 'Hình ảnh';
      const photoVerb = eventDetail.operation === 'add' ? `Thêm ${Number(eventDetail.count || 1)} ảnh`
        : eventDetail.operation === 'delete' ? 'Xóa ảnh'
        : eventDetail.operation === 'edit' ? 'Chỉnh sửa ảnh'
        : 'Thay đổi ảnh';
      const photoTarget = eventDetail.entityId ? ` · bản ghi ${String(eventDetail.entityId)}` : '';
      saveProjectAuditLog(activeProjectIdRef.current, {
        timestamp: now,
        action: 'PHOTO_CHANGE',
        details: `${photoVerb} ${photoArea}${photoTarget}`,
        actorRole: currentUserRole,
      }).catch((err) => console.warn('Photo audit log warning:', err));

      const photoUser = getCurrentRealFirebaseUser();
      if (!photoUser || photoUser.isAnonymous || switchingProjectRef.current || !navigator.onLine) return;
      if (photoSyncTimerRef.current) window.clearTimeout(photoSyncTimerRef.current);
      if (photoOutboxRetryTimerRef.current) window.clearTimeout(photoOutboxRetryTimerRef.current);
      photoOutboxRetryAttemptRef.current = 0;
      const projectId = activeProjectIdRef.current;
      const mobilePhotoSyncDelay = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '') ? 250 : 150;
      const drainPhotoOutbox = async () => {
        if (!navigator.onLine || activeProjectIdRef.current !== projectId || switchingProjectRef.current) return;
        setPhotoCloudStatus({ phase: 'syncing' });
        try {
          const result = await syncProjectPhotosToCloud(projectId);
          const failed = Number(result.failed || 0);
          if (failed > 0) {
            const attempt = ++photoOutboxRetryAttemptRef.current;
            setPhotoCloudStatus({ phase: 'error', pending: failed, message: `${failed} ảnh chưa lên Cloud/R2; đang tự retry.${result.lastError ? ` Lỗi gần nhất: ${result.lastError}` : ''}` });
            const delay = Math.min(30000, 750 * Math.pow(2, Math.min(attempt - 1, 6)));
            photoOutboxRetryTimerRef.current = window.setTimeout(() => void drainPhotoOutbox(), delay);
          } else {
            photoOutboxRetryAttemptRef.current = 0;
            setPhotoCloudStatus(missingPhotoBinaryStatus(result) || { phase: 'synced', pending: 0, lastSyncAt: Date.now() });
          }
        } catch (err: any) {
          const attempt = ++photoOutboxRetryAttemptRef.current;
          setPhotoCloudStatus({ phase: 'error', message: err?.message || String(err) });
          const delay = Math.min(30000, 750 * Math.pow(2, Math.min(attempt - 1, 6)));
          photoOutboxRetryTimerRef.current = window.setTimeout(() => void drainPhotoOutbox(), delay);
        }
      };
      photoSyncTimerRef.current = window.setTimeout(() => void drainPhotoOutbox(), mobilePhotoSyncDelay);
    };
    window.addEventListener('qlct-photo-attachments-changed', handlePhotoAttachmentsChanged);
    return () => {
      window.removeEventListener('qlct-photo-attachments-changed', handlePhotoAttachmentsChanged);
      if (photoSyncTimerRef.current) window.clearTimeout(photoSyncTimerRef.current);
      if (photoOutboxRetryTimerRef.current) window.clearTimeout(photoOutboxRetryTimerRef.current);
    };
  }, [activeProjectId]);

  // V6.2.25: retry locally pending photos once whenever an authenticated project is
  // opened, even if the user never opens the Crew/Defect/Chat tab. This closes the
  // common mobile gap where a photo was stored in IndexedDB and the app was closed
  // before the old debounced uploader had a chance to run.
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing || !cloudUserKey || !isOnline || projectRoleSource !== 'cloud' || !projectRoleAllowed || switchingProjectRef.current) return;
    const projectId = activeProjectId;
    const syncKey = `${projectId}:${cloudUserKey}`;
    if (!projectId || startupPhotoSyncKeyRef.current === syncKey) return;
    startupPhotoSyncKeyRef.current = syncKey;
    let cancelled = false;
    let retryTimer: number | null = null;
    const run = async (attempt: number) => {
      try {
        const result = await syncProjectPhotosToCloud(projectId);
        if (cancelled || activeProjectIdRef.current !== projectId) return;
        const failed = Number(result.failed || 0);
        if (failed > 0) {
          setPhotoCloudStatus({ phase: 'error', pending: failed, message: `${failed} ảnh đang chờ Cloud/R2; ứng dụng sẽ tự retry.${result.lastError ? ` Lỗi gần nhất: ${result.lastError}` : ''}` });
          if (attempt < 4) {
            const delay = Math.min(10000, 1000 * Math.pow(2, attempt - 1));
            retryTimer = window.setTimeout(() => void run(attempt + 1), delay);
          } else {
            startupPhotoSyncKeyRef.current = '';
          }
        } else {
          setPhotoCloudStatus(missingPhotoBinaryStatus(result) || { phase: 'synced', pending: 0, lastSyncAt: Date.now() });
        }
      } catch (err: any) {
        if (cancelled || activeProjectIdRef.current !== projectId) return;
        setPhotoCloudStatus({ phase: 'error', message: err?.message || String(err) });
        if (attempt < 4) {
          const delay = Math.min(10000, 1000 * Math.pow(2, attempt - 1));
          retryTimer = window.setTimeout(() => void run(attempt + 1), delay);
        } else {
          startupPhotoSyncKeyRef.current = '';
        }
      }
    };
    const timer = window.setTimeout(() => void run(1), 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [activeProjectId, cloudUserKey, isHydrated, isLoadingProject, isRestoring, isInitializing, isOnline, projectRoleSource, projectRoleAllowed]);

  useEffect(() => {
    let cancelled = false;
    const retryWhenOnline = () => {
      startupPhotoSyncKeyRef.current = '';
      const photoProjectId = activeProjectIdRef.current;
      const photoUserId = getCurrentRealFirebaseUser()?.uid;
      if (photoProjectId && photoUserId) {
        const stillCurrent = () => !cancelled && activeProjectIdRef.current === photoProjectId && getCurrentRealFirebaseUser()?.uid === photoUserId;
        setPhotoCloudStatus({ phase: 'syncing' });
        void syncProjectPhotosToCloud(photoProjectId)
          .then((result) => {
            if (!stillCurrent()) return;
            const failed = Number(result.failed || 0);
            if (failed > 0) setPhotoCloudStatus({ phase: 'error', pending: failed, message: `${failed} ảnh vẫn đang chờ Cloud/R2.${result.lastError ? ` Lỗi gần nhất: ${result.lastError}` : ''}` });
            else setPhotoCloudStatus(missingPhotoBinaryStatus(result) || { phase: 'synced', pending: 0, lastSyncAt: Date.now() });
          })
          .catch((err) => {
            if (stillCurrent()) setPhotoCloudStatus({ phase: 'error', message: err?.message || String(err) });
          });
      }
      floorPlanImageSyncRetryCountRef.current.clear();
      floorPlanImageHydrateRetryCountRef.current.clear();
      floorPlanSmartCacheKeyRef.current = '';
      setFloorPlanImageSyncRetryTick((tick) => tick + 1);
      setFloorPlanImageHydrateRetryTick((tick) => tick + 1);
      setFloorPlanSmartCacheRetryTick((tick) => tick + 1);
    };
    const retryWhenConnectionImproves = () => {
      floorPlanSmartCacheKeyRef.current = '';
      setFloorPlanSmartCacheRetryTick((tick) => tick + 1);
    };
    const connection = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    window.addEventListener('online', retryWhenOnline);
    connection?.addEventListener?.('change', retryWhenConnectionImproves);
    return () => {
      cancelled = true;
      window.removeEventListener('online', retryWhenOnline);
      connection?.removeEventListener?.('change', retryWhenConnectionImproves);
      if (floorPlanSmartCacheRetryTimerRef.current !== null) {
        window.clearTimeout(floorPlanSmartCacheRetryTimerRef.current);
        floorPlanSmartCacheRetryTimerRef.current = null;
      }
      for (const timerId of floorPlanImageRetryTimersRef.current) window.clearTimeout(timerId);
      floorPlanImageRetryTimersRef.current.clear();
    };
  }, []);

  // Floor-plan images use the same multi-device principle as Defect/Crew photos:
  // metadata stays in Firestore, while the binary goes to Firebase Storage.
  // Legacy Drive/Firestore chunks remain read-only migration fallbacks; new binaries never write to Drive.
  useEffect(() => {
    // Upload scheduling is role-aware: re-run as soon as the cloud role resolves to ADMIN.
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing || !cloudUserKey || !isOnline || !isProjectRoleResolved || projectRoleSource !== 'cloud' || !projectRoleAllowed || currentUserRole !== 'ADMIN' || switchingProjectRef.current) return;
    const projectId = activeProjectId;
    let cancelled = false;

    const candidates = floorPlans.filter((plan) => floorPlanNeedsCloudUpload(plan));
    if (candidates.length === 0) return;

    const run = async () => {
      // Sequential upload avoids large simultaneous Base64 copies on Android.
      for (const plan of candidates) {
        if (cancelled || activeProjectIdRef.current !== projectId) return;
        if (floorPlanImageSyncInFlightRef.current.has(plan.id)) {
          // A newer replacement arrived while this floor was already uploading. Mark
          // it pending so the latest revision is retried immediately after in-flight
          // work releases the floor ID instead of being silently skipped forever.
          floorPlanImageSyncPendingRef.current.add(plan.id);
          continue;
        }
        floorPlanImageSyncInFlightRef.current.add(plan.id);
        const uploadRetryKey = `${projectId}:${plan.id}:${Number(plan.imageRevision || plan.updatedAt || 0)}`;
        try {
          const metadata = await syncFloorPlanImageToCloud(projectId, plan);
          if (!metadata || cancelled || activeProjectIdRef.current !== projectId) continue;
          floorPlanImageSyncRetryCountRef.current.delete(uploadRetryKey);
          appendRuntimeDiagnostic({
            level: 'info',
            area: 'floor-plan-image',
            projectId,
            code: 'UPLOAD_OK',
            message: `Đã đồng bộ mặt bằng ${plan.floorName || plan.id} · revision=${Number(metadata.imageCloudRevision || metadata.imageRevision || 0)} · provider=${metadata.storageProvider || ''}`,
          });
          setPresent((prev) => {
            const current = prev.floorPlans.find((item) => item.id === plan.id);
            if (!current) return prev;
            const expectedRevision = Number(plan.imageRevision || plan.updatedAt || 0);
            const currentRevision = Number(current.imageRevision || current.updatedAt || 0);
            // User selected a newer replacement image while the older upload was running.
            if (currentRevision > expectedRevision) return prev;
            const nextPlans = prev.floorPlans.map((item) => item.id === plan.id ? {
              ...item,
              ...metadata,
              // Keep the local binary visible on the uploader; other devices lazily hydrate it.
              imageUrl: isDisplayableFloorPlanUrl(item.imageUrl) ? item.imageUrl : (metadata.imageUrl || item.imageUrl),
            } : item);
            if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) {
              setAsyncItem(getKey('construction_floor_plans', projectId), nextPlans).catch((err) => console.warn('Legacy floor-plan sync cache warning:', err));
            }
            return { ...prev, floorPlans: nextPlans };
          });
        } catch (err) {
          console.warn('[Floor Plan Image] upload warning:', plan.floorName, err);
          const attempt = (floorPlanImageSyncRetryCountRef.current.get(uploadRetryKey) || 0) + 1;
          floorPlanImageSyncRetryCountRef.current.set(uploadRetryKey, attempt);
          appendRuntimeDiagnostic({
            level: 'error',
            area: 'floor-plan-image',
            projectId,
            code: 'UPLOAD_FAILED',
            message: `${plan.floorName || plan.id} · attempt=${attempt} · ${err instanceof Error ? err.message : String(err)}`,
          });
          if (activeProjectIdRef.current === projectId && navigator.onLine) {
            // Four fast retries handle short network hiccups. After that, keep a slow
            // one-minute retry alive while the local image remains pending so a transient
            // R2/Firestore outage cannot leave a replacement drawing stuck forever.
            const delay = attempt <= 4 ? Math.min(12000, 1500 * Math.pow(2, attempt - 1)) : 60000;
            const timerId = window.setTimeout(() => {
              floorPlanImageRetryTimersRef.current.delete(timerId);
              if (activeProjectIdRef.current === projectId) setFloorPlanImageSyncRetryTick((tick) => tick + 1);
            }, delay);
            floorPlanImageRetryTimersRef.current.add(timerId);
          }
        } finally {
          floorPlanImageSyncInFlightRef.current.delete(plan.id);
          if (floorPlanImageSyncPendingRef.current.delete(plan.id) && activeProjectIdRef.current === projectId) {
            setFloorPlanImageSyncRetryTick((tick) => tick + 1);
          }
        }
      }
    };

    const timer = window.setTimeout(run, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [floorPlans, activeProjectId, cloudUserKey, isHydrated, isLoadingProject, isRestoring, isInitializing, floorPlanImageSyncRetryTick, isOnline, isProjectRoleResolved, currentUserRole, projectRoleSource, projectRoleAllowed]);

  // Hydrate cloud-backed floor-plan binaries on another phone/PC. Run one-by-one so
  // opening a project does not allocate every large plan image in RAM at the same time.
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing || !cloudUserKey || !projectRoleAllowed || (projectRoleSource !== 'cloud' && projectRoleSource !== 'offline-cache') || switchingProjectRef.current) return;
    const projectId = activeProjectId;
    let cancelled = false;
    // V6.2.22: hydrate only the floor currently being viewed. Previously every
    // cloud-backed drawing was converted to a data URL at project startup, which could
    // retain many large images in phone RAM. Export resolves its selected floor images
    // on demand, so normal navigation stays lightweight.
    if (activeTab !== 'floorplan') return;
    const preferredFloorId = activeFloorViewId || floorPlans[0]?.id || '';
    const selectedPlan = floorPlans.find((plan) => plan.id === preferredFloorId);
    const selectedCloudRevision = Number(selectedPlan?.imageCloudRevision || selectedPlan?.imageRevision || 0);
    const selectedDisplayRevision = Number((selectedPlan as any)?.imageDisplayRevision || 0);
    const selectedHasStaleDisplay = Boolean(
      selectedPlan && isDisplayableFloorPlanUrl(selectedPlan.imageUrl) &&
      selectedDisplayRevision > 0 && selectedCloudRevision > selectedDisplayRevision
    );
    const selectedRemoteOnly = Boolean(selectedPlan && /^https?:\/\//i.test(String(selectedPlan.imageUrl || '')));
    const candidates = selectedPlan &&
      (!isDisplayableFloorPlanUrl(selectedPlan.imageUrl) || (!isOnline && selectedRemoteOnly) || (isOnline && selectedHasStaleDisplay)) &&
      Boolean(selectedPlan.driveFileId || selectedPlan.cloudFileId || selectedPlan.storageProvider || selectedPlan.storagePath)
      ? [selectedPlan]
      : [];
    if (candidates.length === 0) return;

    const run = async () => {
      for (const plan of candidates) {
        if (cancelled || activeProjectIdRef.current !== projectId) return;
        if (floorPlanImageHydrateInFlightRef.current.has(plan.id)) {
          // The cloud marker changed while an older download was in flight. Queue one
          // retry so the newest revision is fetched as soon as the old request ends.
          floorPlanImageHydratePendingRef.current.add(plan.id);
          continue;
        }
        floorPlanImageHydrateInFlightRef.current.add(plan.id);
        const expectedCloudIdentity = [
          plan.storageProvider || '',
          plan.driveFileId || '',
          plan.cloudFileId || '',
          Number(plan.imageCloudRevision || plan.imageRevision || 0),
        ].join('|');
        const hydrateRetryKey = `${projectId}:${plan.id}:${expectedCloudIdentity}`;
        try {
          const resolution = await resolveFloorPlanImageForDisplay(projectId, plan, { allowStaleCache: true });
          if (cancelled || activeProjectIdRef.current !== projectId) continue;
          if (!resolution?.imageUrl) throw new Error('Cloud/local floor-plan image is not available yet.');
          floorPlanImageHydrateRetryCountRef.current.delete(hydrateRetryKey);
          setPresent((prev) => {
            const current = prev.floorPlans.find((item) => item.id === plan.id);
            if (!current) return prev;
            const currentCloudRevision = Number(current.imageCloudRevision || current.imageRevision || 0);
            const currentDisplayRevision = Number((current as any).imageDisplayRevision || 0);
            const currentHasStaleDisplay = isDisplayableFloorPlanUrl(current.imageUrl) && currentDisplayRevision > 0 && currentCloudRevision > currentDisplayRevision;
            if (isDisplayableFloorPlanUrl(current.imageUrl) && !(isOnline && currentHasStaleDisplay)) return prev;

            const currentCloudIdentity = [
              current.storageProvider || '',
              current.driveFileId || '',
              current.cloudFileId || '',
              Number(current.imageCloudRevision || current.imageRevision || 0),
            ].join('|');

            // A replacement may have reached Firestore while an older cloud image was
            // still downloading. Never install that stale bitmap over the new marker.
            // Leave the current marker untouched so the retry pass hydrates the latest
            // revision instead of getting stuck forever on the old drawing.
            if (currentCloudIdentity !== expectedCloudIdentity) {
              floorPlanImageHydratePendingRef.current.add(plan.id);
              return prev;
            }

            const nextPlans = prev.floorPlans.map((item) => item.id === plan.id ? {
              ...item,
              imageUrl: resolution.imageUrl,
              imageDisplayRevision: resolution.revision,
              imageDisplaySource: resolution.source,
              imageOfflineStale: resolution.stale,
            } : item);
            if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) {
              setAsyncItem(getKey('construction_floor_plans', projectId), nextPlans).catch((err) => console.warn('Legacy floor-plan hydrate cache warning:', err));
            }
            return { ...prev, floorPlans: nextPlans };
          });
        } catch (err) {
          console.warn('[Floor Plan Image] hydrate warning:', plan.floorName, err);
          const attempt = (floorPlanImageHydrateRetryCountRef.current.get(hydrateRetryKey) || 0) + 1;
          floorPlanImageHydrateRetryCountRef.current.set(hydrateRetryKey, attempt);
          if (attempt <= 4 && activeProjectIdRef.current === projectId) {
            const delay = Math.min(12000, 1200 * Math.pow(2, attempt - 1));
            const timerId = window.setTimeout(() => {
              floorPlanImageRetryTimersRef.current.delete(timerId);
              if (activeProjectIdRef.current === projectId) setFloorPlanImageHydrateRetryTick((tick) => tick + 1);
            }, delay);
            floorPlanImageRetryTimersRef.current.add(timerId);
          }
        } finally {
          floorPlanImageHydrateInFlightRef.current.delete(plan.id);
          if (floorPlanImageHydratePendingRef.current.delete(plan.id) && activeProjectIdRef.current === projectId) {
            setFloorPlanImageHydrateRetryTick((tick) => tick + 1);
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, 80));
      }
    };
    const timer = window.setTimeout(run, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [floorPlans, activeProjectId, activeTab, activeFloorViewId, cloudUserKey, isHydrated, isLoadingProject, isRestoring, isInitializing, floorPlanImageHydrateRetryTick, isOnline, projectRoleSource, projectRoleAllowed]);

  useEffect(() => {
    const handleOfflineMirrorSettingChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ projectId?: string }>).detail || {};
      if (detail.projectId && detail.projectId !== activeProjectIdRef.current) return;
      floorPlanSmartCacheKeyRef.current = '';
      if (floorPlanSmartCacheRetryTimerRef.current !== null) {
        window.clearTimeout(floorPlanSmartCacheRetryTimerRef.current);
        floorPlanSmartCacheRetryTimerRef.current = null;
      }
      setFloorPlanOfflineMirrorSettingVersion((version) => version + 1);
    };
    window.addEventListener('hnl-offline-mirror-setting-changed', handleOfflineMirrorSettingChanged);
    return () => window.removeEventListener('hnl-offline-mirror-setting-changed', handleOfflineMirrorSettingChanged);
  }, []);

  // Smart offline cache: after the active drawing is hydrated, quietly prepare the
  // remaining cloud-ready floor plans one-by-one. The active floor is always first.
  // Data Saver / 2G pauses the background pass; a later online/connection-change event
  // resumes only missing revisions. Typical floors sharing one immutable storagePath
  // reuse the same cached binary, so 30 identical floors do not download 30 copies.
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing || !cloudUserKey || !isOnline || !projectRoleAllowed || projectRoleSource !== 'cloud' || switchingProjectRef.current) return;
    if (!activeProjectId || floorPlans.length === 0 || floorPlanSmartCacheInFlightRef.current) return;
    if (!shouldAutoMirrorProjectBinaries(activeProjectId)) {
      // Active-floor hydration remains available, but a user who disabled Offline Mirror
      // must not pay background IndexedDB/R2 work for every other floor.
      floorPlanSmartCacheKeyRef.current = '';
      return;
    }

    // Prefetch only binaries that are actually Cloud-stable. Legacy cloned floors can
    // carry a stale storagePath while imageCloudRevision=0; retrying those every minute
    // creates needless IndexedDB/R2 work and can make WebView/EXE feel periodically stuck.
    const cloudReadyPlans = floorPlans.filter((plan) => isFloorPlanCloudBinaryReady(plan));
    if (cloudReadyPlans.length === 0) return;

    const signature = cloudReadyPlans
      .map((plan) => `${plan.id}:${Number(plan.imageCloudRevision || plan.imageRevision || 0)}:${plan.storageProvider || ''}:${plan.storagePath || plan.cloudFileId || plan.driveFileId || ''}`)
      .sort()
      .join('|');
    const runKey = `${activeProjectId}:${signature}`;
    if (floorPlanSmartCacheKeyRef.current === runKey) return;

    const projectId = activeProjectId;
    let cancelled = false;
    const scheduleRetry = (delayMs = 60000) => {
      if (cancelled || floorPlanSmartCacheRetryTimerRef.current !== null) return;
      floorPlanSmartCacheRetryTimerRef.current = window.setTimeout(() => {
        floorPlanSmartCacheRetryTimerRef.current = null;
        if (activeProjectIdRef.current === projectId) setFloorPlanSmartCacheRetryTick((tick) => tick + 1);
      }, delayMs);
    };

    const run = async () => {
      if (cancelled || activeProjectIdRef.current !== projectId) return;
      if (!isFloorPlanAutoCacheNetworkSuitable() || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
        scheduleRetry();
        return;
      }
      floorPlanSmartCacheInFlightRef.current = true;
      try {
        const mobileLike = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
        const result = await cacheFloorPlansForOffline(projectId, cloudReadyPlans, undefined, {
          priorityFloorPlanId: activeFloorViewId || cloudReadyPlans[0]?.id || '',
          maxItems: mobileLike ? 8 : 16,
          yieldMs: mobileLike ? 48 : 16,
          shouldContinue: () => !cancelled
            && activeProjectIdRef.current === projectId
            && (typeof document === 'undefined' || document.visibilityState !== 'hidden')
            && isFloorPlanAutoCacheNetworkSuitable()
            && shouldAutoMirrorProjectBinaries(projectId),
        });
        if (!result.paused && result.failed === 0) {
          floorPlanSmartCacheKeyRef.current = runKey;
          appendRuntimeDiagnostic({
            level: 'info', area: 'floor-plan-cache', projectId, code: 'SMART_CACHE_READY',
            message: `offline-ready=${result.cached + result.downloaded}/${result.total}; downloaded=${result.downloaded}; shared/cache=${result.cached}`,
          });
        } else if (result.paused && result.failed === 0) {
          // Continue the remaining floors in a later idle-sized batch instead of
          // monopolising IndexedDB/network on large 50+ floor projects.
          scheduleRetry(15000);
        } else {
          scheduleRetry();
        }
      } catch (err) {
        appendRuntimeDiagnostic({
          level: 'warn', area: 'floor-plan-cache', projectId, code: 'SMART_CACHE_PAUSED',
          message: err instanceof Error ? err.message : String(err),
        });
        scheduleRetry();
      } finally {
        floorPlanSmartCacheInFlightRef.current = false;
      }
    };

    const timer = window.setTimeout(() => void run(), 2800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [floorPlans, activeProjectId, activeFloorViewId, cloudUserKey, isHydrated, isLoadingProject, isRestoring, isInitializing, isOnline, projectRoleSource, projectRoleAllowed, floorPlanSmartCacheRetryTick, floorPlanOfflineMirrorSettingVersion]);

  useEffect(() => {
    const refreshCloudUser = () => {
      const user = getCurrentRealFirebaseUser();
      setCloudUserKey(user ? `${user.uid}:${user.email || ''}` : '');
      void synchronizeWebPushIdentity(user?.uid || '');
    };
    refreshCloudUser();
    return onAuthUserChanged(refreshCloudUser);
  }, []);

  useEffect(() => {
    if (!isOnline) {
      const identity = getCurrentRealFirebaseUser() || getRememberedVerifiedAuthIdentity();
      const cachedProjects = identity
        ? getProjectsList().filter((project) =>
            Number(project.archivedAt || 0) <= 0
            && getCachedVerifiedProjectRole(project.id, identity)?.allowed === true
          )
        : [];
      setAuthorizedChatProjects(cachedProjects.map((project) => ({
        id: project.id,
        name: project.name,
        role: identity ? getCachedVerifiedProjectRole(project.id, identity)?.role : undefined,
      })));
      return;
    }
    if (!cloudUserKey) {
      setAuthorizedChatProjects([]);
      return;
    }

    // Render only identity-bound, previously verified local project metadata immediately
    // while the authorization-sensitive realtime discovery performs its server checks.
    // Realtime remains authoritative and replaces this cache-first seed on first emission.
    const cachedAuthorized = getVerifiedCachedHomeProjects();
    if (cachedAuthorized.length > 0) {
      setAuthorizedChatProjects(cachedAuthorized);
    }

    // Firestore/invitations are the source of truth for the cross-device project index.
    // construction_projects_list remains only a local cache for fast/offline startup.
    // subscribeCurrentUserProjectsRealtime already consumes/verifies invitation/index
    // sources. Do not run a second server discovery pass on every app startup.
    let firstCloudEmission = true;
    const unsubscribe = subscribeCurrentUserProjectsRealtime((remoteProjects) => {
      const activeRemoteProjects = remoteProjects.filter((project) => Number(project.archivedAt || 0) <= 0);
      setAuthorizedChatProjects(activeRemoteProjects.map((project) => ({
        id: project.id,
        name: project.name,
        role: project.role === 'ADMIN' || project.role === 'EDITOR' ? project.role : 'VIEWER',
      })));
      const localProjects = getProjectsList();
      const localById = new Map(localProjects.map((p) => [p.id, p]));
      const cloudIds = new Set(remoteProjects.map((p) => p.id));

      // Keep cloud-authorized projects plus local-only cached projects that have never been cloud-synced.
      // We never generate a new projectId from a cloud login, preventing duplicate projects on a second device.
      const cloudBacked: ProjectInfo[] = remoteProjects.map((remoteProject) => {
        const cached = localById.get(remoteProject.id);
        return {
          id: remoteProject.id,
          name: remoteProject.name || cached?.name || remoteProject.id,
          // Cloud metadata is the only source of truth for creation time.
          // Never substitute cached.createdAt, updatedAt or Date.now().
          createdAt: Number(remoteProject.createdAt || 0),
          createdAtSource: remoteProject.createdAt ? 'cloud' : 'migrating',
          updatedAt: Math.max(Number(cached?.updatedAt || 0), Number(remoteProject.updatedAt || 0)),
          canonicalProjectId: remoteProject.canonicalProjectId,
          aliases: remoteProject.aliases,
          archivedAt: Number(remoteProject.archivedAt || 0) || undefined,
          archivedByUid: remoteProject.archivedByUid,
          archivedByEmail: remoteProject.archivedByEmail,
        };
      });

      // Cloud remains authoritative for synced projects, but never silently discard
      // a legacy local project that still has data unless it was explicitly deleted.
      // Such a project stays visible on this device as a recovery candidate and can be
      // re-linked to Cloud with the exact same projectId from Project Manager.
      let deletedProjectIds = new Set<string>();
      try {
        const rawDeleted = JSON.parse(localStorage.getItem('construction_deleted_projects') || '[]');
        if (Array.isArray(rawDeleted)) {
          deletedProjectIds = new Set(rawDeleted.filter((x: any) => x?.deleted).map((x: any) => String(x.projectId || '')));
        }
      } catch (_) {}
      const recoverableLocal = localProjects.filter((p) =>
        p.id !== 'default' &&
        !cloudIds.has(p.id) &&
        !deletedProjectIds.has(p.id) &&
        Number(p.updatedAt || 0) > 0 &&
        p.createdAtSource !== 'cloud'
      );
      const nextCache = [
        ...cloudBacked,
        ...recoverableLocal
          .filter((p) => !cloudBacked.some((c) => c.id === p.id))
          .map((p) => ({ ...p, createdAtSource: 'local' as const })),
      ];
      saveProjectsList(nextCache);

      const currentActive = getActiveProjectId();
      const currentIsAuthorized = remoteProjects.some((project) => project.id === currentActive);
      const canonicalTargetForActive = remoteProjects.find((project) =>
        Array.isArray(project.aliases) && project.aliases.includes(currentActive)
      )?.id;

      // If an ADMIN explicitly merged the active projectId into a canonical project,
      // switch to that exact ID before applying the generic "first accessible project"
      // fallback. Never do this after the user has edited unsaved local data.
      const shouldFollowCanonicalRedirect = firstCloudEmission
        && Boolean(canonicalTargetForActive)
        && canonicalTargetForActive !== currentActive
        && !hasUserEditedSinceHydrateRef.current;

      const shouldAutoSwitch = firstCloudEmission
        && !shouldFollowCanonicalRedirect
        && !currentIsAuthorized
        && !hasUserEditedSinceHydrateRef.current
        && activeRemoteProjects[0]?.id
        && (currentActive === 'default' || localProjects.length <= 1);
      firstCloudEmission = false;

      if (shouldFollowCanonicalRedirect && canonicalTargetForActive) {
        void switchProject(canonicalTargetForActive).catch((err) =>
          console.warn('Canonical project switch warning:', err)
        );
        return;
      }

      if (shouldAutoSwitch) {
        void switchProject(activeRemoteProjects[0].id).catch((err) =>
          console.warn('Authorized project auto-switch warning:', err)
        );
      }
    });

    return unsubscribe;
  }, [cloudUserKey, isOnline]);

  useEffect(() => {
    const remembered = !isOnline ? getRememberedVerifiedAuthIdentity() : null;
    const identityKey = cloudUserKey || (remembered ? `${remembered.uid || ''}:${remembered.email || ''}` : '');
    if (!identityKey) {
      // Auth/reconnect can be transient. Preserve the user's current working tab;
      // authorization guards below will handle a genuinely invalid project/session.
      startupNavigationAppliedForRef.current = '';
      setIsMultiProjectOverviewOpen(false);
      return;
    }
    if (authorizedChatProjects.length === 0) return;
    if (startupNavigationAppliedForRef.current === identityKey) return;
    startupNavigationAppliedForRef.current = identityKey;

    const quickProject = startupProjectId
      ? authorizedChatProjects.find((project) => project.id === startupProjectId)
      : undefined;
    if (!startupProjectId) {
      // Startup preference is not a navigation command after the app is already open.
      return;
    }
    if (!quickProject) {
      try { localStorage.removeItem(STARTUP_PROJECT_ID_KEY); } catch (_) {}
      setStartupProjectId('');
      setActiveTab('home');
      return;
    }

    const openQuickProject = async () => {
      try {
        if (activeProjectIdRef.current !== quickProject.id) await switchProject(quickProject.id);
        setActiveTab('floorplan');
      } catch (err) {
        console.warn('Quick-start project switch warning:', err);
        setActiveTab('home');
      }
    };
    void openQuickProject();
  }, [cloudUserKey, isOnline, authorizedChatProjects, startupProjectId]);

  const handleStartupProjectChange = (projectId: string) => {
    const next = String(projectId || '').trim();
    setStartupProjectId(next);
    try {
      if (next) safeSetLocalStorageItem(STARTUP_PROJECT_ID_KEY, next);
      else localStorage.removeItem(STARTUP_PROJECT_ID_KEY);
    } catch (_) {}
  };

  const [autosaveVersions, setAutosaveVersions] = useState<BackupVersion[]>([]);

  // Load stored ALL file handle on mount
  useEffect(() => {
    const loadStoredAllHandle = async () => {
      try {
        if (
          isAndroidAutoSaveAvailable()
          && hasAndroidAutoSaveFolder()
          && localStorage.getItem(ANDROID_ALL_AUTOSAVE_ENABLED_KEY) === 'true'
        ) {
          const folderName = getAndroidAutoSaveFolderName();
          const name = folderName ? `${folderName}/${getAllAutoSaveFileName()}` : getAllAutoSaveFileName();
          setLocalAllFileHandle(makeAndroidAutoSaveHandle('ALL', name));
          setLocalAllFileName(name);
          setLocalAllSyncPermissionNeeded(false);
          setLocalAllSyncStatus('synced');
          return;
        }
        if (window.self !== window.top) return;
        const handle = await getFileHandle('ALL');
        if (handle) {
          setLocalAllFileHandle(handle);
          setLocalAllFileName(handle.name || '[Toan_Bo_Du_An]_Backup.json');
          const options = { mode: 'readwrite' as const };
          if ((await handle.queryPermission(options)) === 'granted') {
            setLocalAllSyncPermissionNeeded(false);
            setLocalAllSyncStatus('synced');
            try {
              const file = await handle.getFile();
              const text = await file.text();
              if (text) {
                lastSavedLocalAllSnapshotRef.current = text;
                try {
                  const fileData = JSON.parse(text);
                  let maxFileUpdatedAt = file.lastModified || 0;
                  for (const k in fileData) {
                    if (k.startsWith('construction_updated_at')) {
                      const val = parseInt(fileData[k], 10);
                      if (val > maxFileUpdatedAt) maxFileUpdatedAt = val;
                    }
                  }
                  let maxLocalUpdatedAt = 0;
                  for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith('construction_updated_at')) {
                      const val = parseInt(localStorage.getItem(k) || '0', 10);
                      if (val > maxLocalUpdatedAt) maxLocalUpdatedAt = val;
                    }
                  }
                  if (maxFileUpdatedAt > maxLocalUpdatedAt + 2000 && maxFileUpdatedAt > 0) {
                    setPendingFileRestorePrompt({
                      handleName: handle.name || '[Toan_Bo_Du_An]_Backup.json',
                      fileData,
                      fileUpdatedAt: maxFileUpdatedAt,
                      localUpdatedAt: maxLocalUpdatedAt,
                      isAll: true
                    });
                  }
                } catch (e) {
                  console.warn('Error parsing stored ALL handle JSON:', e);
                }
              }
            } catch (e) {
              console.warn('Error reading stored ALL handle text:', e);
            }
          } else {
            setLocalAllSyncPermissionNeeded(true);
            setLocalAllSyncStatus('idle');
          }
        }
      } catch (err) {
        console.warn('Error loading stored local ALL file handle:', err);
      }
    };
    loadStoredAllHandle();
  }, []);

  // Load autosave versions on mount
  useEffect(() => {
    const loadBackups = async () => {
      try {
        const versions = await getAllBackupVersions();
        setAutosaveVersions(versions);
      } catch (e) {
        console.error('Error loading autosave versions on mount:', e);
      }
    };
    loadBackups();
  }, []);

  // Load local file handle on activeProjectId change
  useEffect(() => {
    let cancelled = false;
    const targetProjectId = activeProjectId;
    const loadStoredHandle = async () => {
      try {
        if (
          isAndroidAutoSaveAvailable()
          && hasAndroidAutoSaveFolder()
          && localStorage.getItem(getAndroidSingleAutosaveKey(targetProjectId)) === 'true'
        ) {
          const folderName = getAndroidAutoSaveFolderName();
          const fileName = getSingleAutoSaveFileName();
          const displayName = folderName ? `${folderName}/${fileName}` : fileName;
          setLocalFileHandle(makeAndroidAutoSaveHandle(targetProjectId, displayName));
          setLocalFileName(displayName);
          setLocalSyncPermissionNeeded(false);
          setLocalSyncStatus('synced');
          return;
        }
        if (window.self !== window.top) return; // Prevent filesystem access in iframe sandbox
        const handle = await getFileHandle(targetProjectId);
        if (cancelled || targetProjectId !== activeProjectId) return;
        if (handle) {
          setLocalFileHandle(handle);
          setLocalFileName(handle.name || 'Dữ liệu liên kết');
          
          const options = { mode: 'readwrite' as const };
          const permission = await handle.queryPermission(options);
          if (cancelled || targetProjectId !== activeProjectId) return;
          if (permission !== 'granted') {
            setLocalSyncPermissionNeeded(true);
            setLocalSyncStatus('idle');
          } else {
            setLocalSyncStatus('synced');
            try {
              const file = await handle.getFile();
              if (cancelled || targetProjectId !== activeProjectId) return;
              const text = await file.text();
              if (cancelled || targetProjectId !== activeProjectId) return;
              if (text) {
                lastSavedLocalSnapshotRef.current = text;
                try {
                  const fileData = JSON.parse(text);
                  const fileUpdatedAt = parseLegacyTimestamp(fileData.updatedAt || file.lastModified, 0);
                  const localUpdatedAt = parseInt(localStorage.getItem(getKey('construction_updated_at', targetProjectId)) || '0', 10);

                  if (fileUpdatedAt > localUpdatedAt + 2000 && fileUpdatedAt > 0) {
                    setPendingFileRestorePrompt({
                      handleName: handle.name,
                      fileData,
                      fileUpdatedAt,
                      localUpdatedAt
                    });
                  }
                } catch (e) {
                  console.warn('Error parsing stored handle JSON:', e);
                }
              }
            } catch (e) {
              console.warn('Error reading stored handle text:', e);
            }
          }
        } else {
          setLocalFileHandle(null);
          setLocalFileName('');
          setLocalSyncStatus('idle');
        }
      } catch (err) {
        console.warn('Error loading stored local file handle:', err);
      }
    };
    loadStoredHandle();
    return () => {
      cancelled = true;
    };
  }, [activeProjectId]);

  const persistTrashOperations = (items: TrashOperation[], projectId = activeProjectIdRef.current || activeProjectId) => {
    const sorted = [...items].sort((a, b) => Number(b.deletedAt || 0) - Number(a.deletedAt || 0));
    trashOperationsRef.current = sorted;
    setTrashOperations(sorted);
    void setAsyncItem(getKey('construction_trash', projectId), sorted).catch((err) =>
      console.warn('Trash local persist warning:', err)
    );
  };

  // Persist unsent receipts independently of the Cloud snapshot cache. A failed
  // Firestore receipt must survive reconnect, refresh and subscription overwrites.
  // Serialize writes to avoid concurrent read/modify/write dropping a receipt.
  const trashReceiptQueueRef = React.useRef<Promise<void>>(Promise.resolve());
  const queueTrashReceiptWork = (work: () => Promise<void>) => {
    const task = trashReceiptQueueRef.current.catch(() => {}).then(work);
    trashReceiptQueueRef.current = task.catch(() => {});
    return task;
  };
  const flushPendingTrashReceipts = async (projectId: string) => {
    const actor = getCurrentRealFirebaseUser();
    if (!projectId || !actor?.uid || !navigator.onLine) return;
    const key = getKey('construction_trash_pending_receipts', projectId);
    const pending = await getAsyncItem<TrashOperation[]>(key, []);
    if (!Array.isArray(pending) || pending.length === 0) return;
    const remaining: TrashOperation[] = [];
    for (const operation of pending) {
      if (!operation?.id || operation.projectId !== projectId || operation.deletedByUid !== actor.uid) {
        // Never flush another account's pending operations using this login.
        remaining.push(operation);
        continue;
      }
      try {
        await saveTrashOperationToCloud(operation);
      } catch (error) {
        console.warn('[Trash receipt] Retained for retry after Cloud error:', operation.id, error);
        remaining.push(operation);
      }
    }
    if (remaining.length !== pending.length) await setAsyncItem(key, remaining);
  };
  const appendTrashOperation = (operation: TrashOperation) => {
    const next = [operation, ...trashOperationsRef.current.filter((item) => item.id !== operation.id)];
    persistTrashOperations(next, operation.projectId);
    void queueTrashReceiptWork(async () => {
      const key = getKey('construction_trash_pending_receipts', operation.projectId);
      const pending = await getAsyncItem<TrashOperation[]>(key, []);
      await setAsyncItem(key, [operation, ...(Array.isArray(pending) ? pending : []).filter((item) => item.id !== operation.id)]);
      await flushPendingTrashReceipts(operation.projectId);
    }).catch((error) => console.warn('[Trash receipt] Could not persist pending receipt:', error));
  };

  useEffect(() => {
    if (!activeProjectId || !cloudUserKey || !isOnline || !isProjectRoleResolved || !projectRoleAllowed) return;
    const flush = () => {
      void queueTrashReceiptWork(() => flushPendingTrashReceipts(activeProjectId))
        .catch((error) => console.warn('[Trash receipt] Retry deferred:', error));
    };
    flush();
    const timer = window.setInterval(flush, 60_000);
    return () => window.clearInterval(timer);
  }, [activeProjectId, cloudUserKey, isOnline, isProjectRoleResolved, projectRoleAllowed]);

  const previewSuperAdminUiSettings = (next: SuperAdminUiSettings) => {
    if (!isCurrentSuperAdmin) return;
    setSuperAdminUiSettings(normalizeSuperAdminUiSettings(next));
  };

  const saveSuperAdminUiSettings = async (next: SuperAdminUiSettings) => {
    if (!isCurrentSuperAdmin || !getCurrentRealFirebaseUser()) throw new Error('Chỉ SUPER ADMIN đã xác thực được lưu cấu hình giao diện.');
    const sanitized = normalizeSuperAdminUiSettings(next);
    setSuperAdminUiSettings(sanitized);
    localStorage.setItem(getKey('construction_superadmin_ui', activeProjectIdRef.current), JSON.stringify(sanitized));
    await saveProjectSharedSettings(activeProjectIdRef.current, { superAdminUi: sanitized });
    await saveProjectAuditLog(activeProjectIdRef.current, { action: 'SECURITY_CONFIG_CHANGE', description: `SUPER ADMIN cập nhật giao diện V2: theme ${sanitized.theme}, scale ${sanitized.scalePercent}%, checklist ${sanitized.checklistVisibility}`, module: 'system-ui', syncStatus: 'PENDING' }).catch(() => {});
  };

  const resetSuperAdminUiSettings = async () => {
    await saveSuperAdminUiSettings(DEFAULT_SUPER_ADMIN_UI_SETTINGS);
  };

  const handleStructureConfigChange = (nextInput: ProjectStructureConfig) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) {
      alert('Chỉ ADMIN được thay đổi cấu trúc Khu/Khối của dự án.');
      return;
    }
    const next = normalizeStructureGroupConfig(nextInput);
    // A generic/stale settings save must never bypass the atomic group Trash flow.
    if (structureConfig.groups.some((group) => !next.groups.some((candidate) => candidate.id === group.id))) {
      alert('Không thể xóa Khu/Khối qua cập nhật cấu hình. Hãy dùng nút Xóa để lưu Thùng rác trước.');
      return;
    }
    setStructureConfig(next);
    localStorage.setItem(getKey('construction_structure_config', activeProjectIdRef.current), JSON.stringify(next));
    void saveProjectSharedSettings(activeProjectIdRef.current, { structure: next }).catch((err) =>
      console.warn('Structure shared settings save warning:', err)
    );
  };

  const handleQuickRenameGroup=async(request:QuickGroupRenameRequest):Promise<void>=>{
    if(!isProjectRoleResolved||!canManageFloorPlanStructure(currentUserRole)||!FIREBASE_ONLY_RUNTIME||!isOnline||!cloudInitialReady||projectRoleSource!=='cloud'||!projectRoleAllowed||switchingProjectRef.current||activeProjectIdRef.current!==activeProjectId)throw Error('Cần ADMIN đã xác minh, online và tải xong Cloud.');
    planQuickGroupRename(structureConfig,request);
    const projectId=activeProjectId;
    await queueCloudSave(async()=>{
      if(activeProjectIdRef.current!==projectId||switchingProjectRef.current)throw Error('Dự án đã thay đổi. Chưa đổi tên.');
      const next=await commitQuickStructureGroupRename(projectId,request);
      if(activeProjectIdRef.current!==projectId||switchingProjectRef.current)return;
      setStructureConfig(current=>quickStructureToken(current)===quickStructureToken(request.expected)?next:current);
    });
  };

  const handleDeleteEmptyStructureGroup = async (groupId: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') {
      alert('Chỉ ADMIN được xóa Khu/Khối.');
      return;
    }
    const targetProjectId = activeProjectIdRef.current;
    try {
      const next = await deleteEmptyStructureGroupToTrash(targetProjectId, groupId);
      // A user may switch projects during the Cloud transaction. Never hydrate
      // a different project's structure with the previous project's result.
      if (activeProjectIdRef.current !== targetProjectId) return;
      setStructureConfig(next);
      localStorage.setItem(getKey('construction_structure_config', targetProjectId), JSON.stringify(next));
      alert('Đã chuyển Khu/Khối vào Thùng rác. ADMIN có thể khôi phục trong thời hạn lưu đã chọn.');
    } catch (error) {
      console.warn('[Structure Trash] Deletion denied:', error);
      if (activeProjectIdRef.current === targetProjectId) {
        alert('Chưa xóa Khu/Khối: ' + (error instanceof Error ? error.message : String(error)));
      }
    }
  };

    const handleTrashSettingsChange = (nextInput: TrashSettings) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') {
      alert('Chỉ ADMIN được thay đổi cài đặt Thùng rác.');
      return;
    }
    const next = normalizeTrashSettings(nextInput);
    trashSettingsRef.current = next;
    setTrashSettings(next);
    localStorage.setItem(getKey('construction_trash_settings', activeProjectIdRef.current), JSON.stringify(next));
    void saveProjectSharedSettings(activeProjectIdRef.current, { trash: next }).catch((err) =>
      console.warn('Trash shared settings save warning:', err)
    );
  };

  const restoreTrashOperation = async (operationId: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') {
      alert('Chỉ ADMIN được khôi phục dữ liệu từ Thùng rác.');
      return;
    }
    const operation = trashOperationsRef.current.find((item) => item.id === operationId);
    if (!operation) return;
    if (FIREBASE_ONLY_RUNTIME) {
      if (!isOnline) {
        alert('Khôi phục Thùng rác cần online và ADMIN được máy chủ xác minh. Dữ liệu chưa thay đổi.');
        return;
      }
      try {
        const receipt = await restoreProjectTrashAtomic(activeProjectIdRef.current, operationId);
        // The Firestore realtime listener updates all business arrays and the Trash list.
        // Do NOT call updateAppData: it could resurrect stale rows or bypass stock checks.
        const remaining = trashOperationsRef.current.filter((item) => item.id !== operationId);
        persistTrashOperations(remaining, operation.projectId);
        alert(`Đã khôi phục ${receipt.restored} mục trên Firestore. Liên kết phục hồi: ${receipt.relatedReconnected}; bỏ qua ${receipt.relatedSkipped} liên kết đã thay đổi trên thiết bị khác.`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn('[Trash restore] Verified Cloud transaction rejected:', detail);
        alert(`Chưa thể khôi phục an toàn: ${detail}. Mục Thùng rác vẫn được giữ để thử lại.`);
      }
      return;
    }
    trashCaptureSuppressedRef.current = true;
    try {
      updateAppData((prev) => {
        const next: AppData = { ...prev };
        const opTime = Number(operation.deletedAt || 0);

        for (const deleted of operation.deletedItems || []) {
          const key = deleted.collection as keyof AppData;
          const list = [...((next[key] || []) as any[])];
          if (list.some((item) => String(item?.id || '') === deleted.entityId)) continue;
          let restored = sanitizeTrashSnapshot(deleted.snapshot);
          if (key === 'floorPlans' && restored && !restored.imageUrl) {
            restored = { ...restored, imageUrl: `cloud-floorplan:${restored.id}` };
          }
          list.push({ ...restored, updatedAt: Date.now() });
          if (key === 'floorPlans') list.sort((a, b) => Number(a?.order || 0) - Number(b?.order || 0));
          (next as any)[key] = list;
        }

        for (const [rawKey, snapshots] of Object.entries(operation.relatedBefore || {})) {
          const key = rawKey as keyof AppData;
          if (!Array.isArray(snapshots) || snapshots.length === 0) continue;
          const beforeById = new Map<string, any>(snapshots.map((item: any) => [String(item?.id || ''), item]));
          (next as any)[key] = ((next[key] || []) as any[]).map((current: any) => {
            const before = beforeById.get(String(current?.id || ''));
            if (!before) return current;
            // Never overwrite a record another user edited after this delete operation.
            if (Number(current?.updatedAt || 0) > opTime) return current;
            return { ...sanitizeTrashSnapshot(before), updatedAt: Date.now() };
          });
        }

        return next;
      });

      const remaining = trashOperationsRef.current.filter((item) => item.id !== operationId);
      persistTrashOperations(remaining, operation.projectId);
      await deleteTrashOperationFromCloud(operation.projectId, operationId).catch((err) =>
        console.warn('Trash cloud restore cleanup warning:', err)
      );
    } finally {
      window.setTimeout(() => { trashCaptureSuppressedRef.current = false; }, 250);
    }
  };

  const purgeTrashOperation = async (operationId: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') {
      alert('Chỉ ADMIN được xóa vĩnh viễn dữ liệu trong Thùng rác.');
      return;
    }
    if (!isOnline) {
      alert('Cần có mạng để kiểm tra reference trên Server trước khi xóa vĩnh viễn.');
      return;
    }
    const operation = trashOperationsRef.current.find((item) => item.id === operationId);
    if (!operation || operation.projectId !== activeProjectIdRef.current) return;
    try {
      // `force` means the ADMIN explicitly chose permanent deletion before expiry; it
      // never bypasses server RBAC/reference verification.
      const result = await purgeTrashOperationBinaries(operation.projectId, operation.id, { force: true });
      if (!result.complete) {
        alert('Chưa thể xóa binary an toàn. Yêu cầu đã được giữ trong hàng đợi và sẽ thử lại khi kết nối ổn định.');
        return;
      }
      await deleteTrashOperationFromCloud(operation.projectId, operationId);
      if (activeProjectIdRef.current !== operation.projectId) return;
      const remaining = trashOperationsRef.current.filter((item) => item.id !== operationId);
      persistTrashOperations(remaining, operation.projectId);
    } catch (err) {
      console.warn('Trash permanent purge verification warning:', err);
      alert('Không thể xác minh/xóa binary an toàn. Mục Thùng rác vẫn được giữ để thử lại.');
    }
  };

  const emptyTrash = async (projectId: string, targets: readonly Pick<TrashOperation, 'id' | 'deletedAt'>[]) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') {
      alert('Chỉ ADMIN được dọn sạch Thùng rác.');
      return;
    }
    for (const target of targets) {
      if (activeProjectIdRef.current !== projectId) return;
      const current = trashOperationsRef.current.find(item => item.id === target.id && item.projectId === projectId && item.deletedAt === target.deletedAt);
      if (current) await purgeTrashOperation(current.id);
    }
  };

  // Sync Lock Ref to avoid circular loops
  const syncLockRef = React.useRef(false);
  const materialDeleteBusyRef = React.useRef(false);
  // A deletion Undo cannot be shown as restored until its Firestore transaction succeeds.
  const undoCloudBusyRef = React.useRef(false);

  // P21 demo only. Prevent repeated notices if React evaluates the updater twice.
  const p21BlockedNoticeRef = React.useRef(false);
  const p21LocalGates = { roomSidecarDemo: ROOM_SIDECAR_DEMO_MODE, trustedWarehouseDemo: TRUSTED_WAREHOUSE_DEMO_MODE };
  // Helper to push state changes to history (max 30 steps) and stamp item updatedAt
  const pushIntentRegistryRef=React.useRef(new PushIntentRegistry());
  const updateAppData = (updater: (prev: AppData) => AppData, pushCollection?:keyof AppData) => {
    if (FIREBASE_ONLY_RUNTIME && businessDataSource === 'legacy-migration-fallback') {
      console.warn('[Firebase-only] Legacy local cache is read-only. Import/validate it online before editing.');
      alert('Dữ liệu đang hiển thị từ bộ nhớ legacy chỉ để cứu dữ liệu. Hãy kết nối mạng và Import/Khôi phục vào Firestore trước khi chỉnh sửa.');
      return;
    }
    if (!isProjectRoleResolved || !canEditProjectData(currentUserRole)) {
      console.warn('[RBAC] Thao tác bị từ chối: Quyền VIEWER (Chỉ xem) không được phép sửa đổi dữ liệu.');
      return;
    }
    const mutationActor = getCurrentRealFirebaseUser() || getRememberedVerifiedAuthIdentity();
    const pushActor = pushCollection&&import.meta.env.VITE_HNL_PUSH_ENABLE_ATOMIC_OUTBOX==='true'?getCurrentRealFirebaseUser():null;
    const pushScopeProject=activeProjectIdRef.current;
    setPresent((prev) => {
      const rawNext = updater(prev);
      if (rawNext === prev) return prev;
      const p21Blocked = p21DemoLocalMutationError(prev, rawNext, p21LocalGates);
      if (p21Blocked) {
        if (!p21BlockedNoticeRef.current) {
          p21BlockedNoticeRef.current = true;
          window.setTimeout(() => {
            p21BlockedNoticeRef.current = false;
            alert('Chế độ thử nghiệm P21: thao tác phòng/kho từ đường lưu cũ bị chặn để tránh hiển thị đã lưu giả. Chưa thay đổi dữ liệu. (' + p21Blocked + ')');
          }, 0);
        }
        return prev; // No dirty/unsaved flags, tombstones or undo snapshot for blocked writes.
      }
      const now = Date.now();
      const collections: (keyof AppData)[] = [
        'roomProgressList', 'inventory', 'workVolumes', 'floorPlans',
        'defects', 'checklist', 'crewRecords', 'teams', 'materialNorms'
      ];

      // Preflight restore transaction size BEFORE touching tombstones or dirty flags.
      // One Cloud restore supports at most 150 unique targets (deleted + links).
      const indexedDiffs = new Map<keyof AppData, { prevMap: Map<string, any>; nextMap: Map<string, any> }>();
      let predictedDeletes = 0;
      let predictedLinkedChanges = 0;
      collections.forEach((col) => {
        if (prev[col] === rawNext[col]) return;
        const prevMap = new Map<string, any>();
        const nextMap = new Map<string, any>();
        ((prev[col] || []) as any[]).forEach((item) => { if (item?.id) prevMap.set(String(item.id), item); });
        ((rawNext[col] || []) as any[]).forEach((item) => { if (item?.id) nextMap.set(String(item.id), item); });
        indexedDiffs.set(col, { prevMap, nextMap });
        if (trashSettingsRef.current.enabled && !trashCaptureSuppressedRef.current) {
          for (const id of prevMap.keys()) if (!nextMap.has(id)) predictedDeletes += 1;
          for (const [id, item] of nextMap) {
            const before = prevMap.get(id);
            if (before && before !== item) predictedLinkedChanges += 1;
          }
        }
      });
      if (predictedDeletes > 0 && predictedDeletes + predictedLinkedChanges > 150) {
        window.setTimeout(() => alert(`Thao tác có ${predictedDeletes} mục xóa và ${predictedLinkedChanges} liên kết cần khôi phục, vượt giới hạn an toàn 150. Chưa xóa dữ liệu. Hãy chia thành các lượt nhỏ hơn.`), 0);
        return prev;
      }
      // Accepted only after BOTH cutover and Trash-restore preflights pass.
      hasUserEditedSinceHydrateRef.current = true;
      hasUnsavedAllBackupChangesRef.current = true;

      let stampedNext = rawNext;
      let hasStamped = false;
      const changedSummaries: string[] = [];
      const trashDeletedItems: TrashOperation['deletedItems'] = [];
      const trashRelatedBefore: Partial<Record<TrashCollectionKey, any[]>> = {};

      collections.forEach((col) => {
        const prevList = prev[col] || [];
        const nextList = rawNext[col] || [];

        if (prevList !== nextList) {
          markLocalCollectionDirty(col);
          if (col === 'crewRecords' || col === 'defects') priorityCloudSyncRevisionRef.current += 1;
          const indexed = indexedDiffs.get(col);
          if (!indexed) return;
          const { prevMap, nextMap } = indexed;

          const addedIds = Array.from(nextMap.keys()).filter((id) => !prevMap.has(id));
          const deletedIds = Array.from(prevMap.keys()).filter((id) => !nextMap.has(id));
          deletedIds.forEach((id) => {
            recordLocalTombstone(col, id, now);
            if (trashSettingsRef.current.enabled && !trashCaptureSuppressedRef.current) {
              const snapshot = prevMap.get(id);
              if (snapshot) {
                const label = String(snapshot.roomName || snapshot.floorName || snapshot.description || snapshot.title || snapshot.materialName || snapshot.teamName || snapshot.name || snapshot.date || id);
                trashDeletedItems.push({
                  collection: col as TrashCollectionKey,
                  entityId: id,
                  label: `${getTrashCollectionLabel(col as TrashCollectionKey)}: ${label}`,
                  snapshot: sanitizeTrashSnapshot(snapshot),
                });
              }
            }
          });
          addedIds.forEach((id) => clearLocalTombstone(col, id));
          const modifiedDetails: string[] = [];
          const relatedSnapshots: any[] = [];
          for (const [id, nextItem] of nextMap.entries()) {
            const prevItem = prevMap.get(id);
            if (!prevItem || prevItem === nextItem) continue;
            const changedFields = Array.from(new Set([...Object.keys(prevItem), ...Object.keys(nextItem)]))
              .filter((key) => key !== 'updatedAt' && prevItem[key] !== nextItem[key])
              .slice(0, 6);
            if (modifiedDetails.length < 3) modifiedDetails.push(`${id}${changedFields.length ? ` [${changedFields.join(', ')}]` : ''}`);
            if (trashSettingsRef.current.enabled && !trashCaptureSuppressedRef.current) relatedSnapshots.push(sanitizeTrashSnapshot(prevItem));
          }
          // Capture side-effect changes so restoring a deleted room/floor can safely
          // reconnect untouched Defect/Checklist/work links without storing any binary.
          if (relatedSnapshots.length > 0) trashRelatedBefore[col as TrashCollectionKey] = relatedSnapshots;
          const auditParts: string[] = [];
          if (addedIds.length) auditParts.push(`thêm ${addedIds.slice(0, 3).join(', ')}${addedIds.length > 3 ? ` +${addedIds.length - 3}` : ''}`);
          if (deletedIds.length) auditParts.push(`xóa ${deletedIds.slice(0, 3).join(', ')}${deletedIds.length > 3 ? ` +${deletedIds.length - 3}` : ''}`);
          if (modifiedDetails.length) auditParts.push(`sửa ${modifiedDetails.join('; ')}`);
          if (auditParts.length) changedSummaries.push(`${String(col)}: ${auditParts.join(' · ')}`);

          const newColList = nextList.map(item => {
            if (!item || !item.id) return item;
            const prevItem = prevMap.get(String(item.id));
            // App updates are immutable: unchanged records preserve object identity. Avoid
            // JSON.stringify on every record because it causes noticeable mobile input lag.
            if (!prevItem || prevItem !== item) {
              const previousRevision = Number(prevItem?.revision || 0);
              const incomingRevision = Number((item as any)?.revision || 0);
              const stampedRevision=Math.max(previousRevision,incomingRevision,0)+1;
              if(pushActor&&pushCollection===col&&pushScopeProject===activeProjectIdRef.current&&getCurrentRealFirebaseUser()?.uid===pushActor.uid){
                const cloudName=STATE_KEY_TO_CLOUD_NAME[col as keyof typeof STATE_KEY_TO_CLOUD_NAME];
                if(cloudName)pushIntentRegistryRef.current.remember({projectId:pushScopeProject,actorUid:pushActor.uid,collection:cloudName,recordId:String(item.id),revision:stampedRevision,intent:prevItem?'USER_UPDATE':'USER_CREATE'},now);
              }
              return {
                ...item,
                updatedAt: now,
                revision: stampedRevision,
                ...(mutationActor?.uid ? { updatedByUid: mutationActor.uid } : {}),
                ...(!prevItem && mutationActor?.uid ? { createdByUid: mutationActor.uid } : {}),
                deleted: false,
                deletedAt: null,
                deletedByUid: null,
                deletedBy: null,
              };
            }
            return item;
          });

          if (!hasStamped) {
            stampedNext = { ...rawNext };
            hasStamped = true;
          }
          stampedNext[col] = newColList;
        }
      });

      const next = stampedNext;

      let trashOperationToAppend: TrashOperation | null = null;
      if (trashDeletedItems.length > 0 && trashSettingsRef.current.enabled && !trashCaptureSuppressedRef.current) {
        const user = getCurrentRealFirebaseUser();
        const retentionDays = trashSettingsRef.current.retentionDays || 7;
        const operationBase: TrashOperation = {
          id: createEntityId('TRASH'),
          projectId: activeProjectIdRef.current || activeProjectId,
          deletedAt: now,
          expiresAt: now + retentionDays * 24 * 60 * 60 * 1000,
          retentionDays,
          deletedByUid: user?.uid,
          deletedByEmail: user?.email || undefined,
          deletedByName: user?.displayName || undefined,
          deletedItems: trashDeletedItems,
          relatedBefore: trashRelatedBefore,
        };
        trashOperationToAppend = { ...operationBase, approxBytes: estimateTrashBytes(operationBase) };
      }

      // Safe asynchronous scheduling to prevent React from warning about nested state updates during rendering
      setTimeout(() => {
        if (trashOperationToAppend) appendTrashOperation(trashOperationToAppend);
        const step = captureScopedUndoStep(prev, next, activeProjectIdRef.current);
        if (step) {
          setPast((p) => { const limit = typeof window !== 'undefined' && window.innerWidth < 768 ? 6 : 15; return [...p.slice(-(limit - 1)), step]; });
          setFuture([]);
        }

        // Update local modified timestamp on any UI action
        if (!syncLockRef.current) {
          setLastUpdatedAt(now);
          localStorage.setItem(getKey('construction_updated_at', activeProjectIdRef.current), String(now));
          if (changedSummaries.length > 0) {
            saveProjectAuditLog(activeProjectIdRef.current, {
              timestamp: now,
              action: 'DATA_CHANGE',
              details: changedSummaries.join(' | '),
              actorRole: currentUserRole,
            }).catch((err) => console.warn('Cloud audit log warning:', err));
          }
        }
      }, 0);

      return next;
    });
  };

  const stampStateChanges = (targetState: AppData, currentState: AppData, now: number): AppData => {
    const mutationActor = getCurrentRealFirebaseUser() || getRememberedVerifiedAuthIdentity();
    const collections: (keyof AppData)[] = [
      'roomProgressList', 'inventory', 'workVolumes', 'floorPlans',
      'defects', 'checklist', 'crewRecords', 'teams', 'materialNorms'
    ];
    let stampedTarget = targetState;
    let hasStamped = false;

    collections.forEach((col) => {
      const curList = currentState[col] || [];
      const targetList = targetState[col] || [];

      const curMap = new Map<string, any>();
      curList.forEach(item => { if (item?.id) curMap.set(item.id, item); });
      const targetMap = new Map<string, any>();
      targetList.forEach(item => { if (item?.id) targetMap.set(item.id, item); });
      for (const id of curMap.keys()) {
        if (!targetMap.has(id)) recordLocalTombstone(col, id, now);
      }
      for (const id of targetMap.keys()) {
        if (!curMap.has(id)) clearLocalTombstone(col, id);
      }

      const newColList = targetList.map(item => {
        if (!item || !item.id) return item;
        const curItem = curMap.get(item.id);
        if (!curItem) {
          // Undo/redo can re-add a previously deleted floor after its cloud binary was
          // already cleaned up. Never reuse the old Drive/Firestore image identifiers;
          // force the normal image-sync pipeline to upload a fresh copy for this floor ID.
          if (col === 'floorPlans') {
            return {
              ...item,
              driveFileId: undefined,
              driveUrl: undefined,
              cloudFileId: undefined,
              storageProvider: undefined,
              imageCloudRevision: 0,
              imageCloudSyncedAt: undefined,
              imageRevision: now,
              updatedAt: now,
              revision: Math.max(Number((item as any).revision || 0), 0) + 1,
              ...(mutationActor?.uid ? { updatedByUid: mutationActor.uid, createdByUid: mutationActor.uid } : {}),
              deleted: false,
              deletedAt: null,
              deletedByUid: null,
                deletedBy: null,
            };
          }
          return {
            ...item,
            updatedAt: now,
            revision: Math.max(Number((item as any).revision || 0), 0) + 1,
            ...(mutationActor?.uid ? { updatedByUid: mutationActor.uid, createdByUid: mutationActor.uid } : {}),
            deleted: false,
            deletedAt: null,
            deletedByUid: null,
                deletedBy: null,
          };
        } else {
          const { updatedAt: _cu, ...curRest } = curItem;
          const { updatedAt: _tu, ...targetRest } = item;
          if (JSON.stringify(curRest) !== JSON.stringify(targetRest)) {
            return {
              ...item,
              updatedAt: now,
              revision: Math.max(Number(curItem.revision || 0), Number((item as any).revision || 0), 0) + 1,
              ...(mutationActor?.uid ? { updatedByUid: mutationActor.uid } : {}),
              deleted: false,
              deletedAt: null,
              deletedByUid: null,
                deletedBy: null,
            };
          }
        }
        return item;
      });

      if (!hasStamped) {
        stampedTarget = { ...targetState };
        hasStamped = true;
      }
      stampedTarget[col] = newColList;
    });
    return stampedTarget;
  };

  // Only the entities touched by an ADMIN action may be replayed. A later
  // Firestore update to those entities blocks the step instead of reverting it.
  const runScopedHistoryStep = (direction: 'undo' | 'redo') => {
    if (!isProjectRoleResolved || !canUseGlobalUndoRedo(currentUserRole)) return;
    if (undoCloudBusyRef.current) return;
    const step = direction === 'undo' ? past[past.length - 1] : future[0];
    if (!step) return;
    const blocked = p21DemoHistoryMutationError(step, p21LocalGates);
    if (blocked) {
      alert('Hoàn tác/Làm lại phòng hoặc kho chưa được hỗ trợ trong thử nghiệm P21. Không ghi đè bản máy chủ. (' + blocked + ')');
      return;
    }
    const result = applyScopedUndoStep(present, step, direction, activeProjectIdRef.current);
    if (!result.ok) {
      setPast([]);
      setFuture([]);
      alert('Lịch sử không còn phù hợp: dữ liệu đã thay đổi hoặc dự án đã chuyển. Đã dừng Hoàn tác/Làm lại để không ghi đè dữ liệu thiết bị khác.');
      return;
    }
    // The matching Redo must also be server-acknowledged; never replay a
    // historical inventory voucher through generic autosave without its stock delta.
    const redoingDelete = direction === 'redo'
      && step.changes.some((change) => change.before && !change.after);
    if (redoingDelete) {
      const warehouseOnly = step.changes.every((change) =>
        change.collection === 'inventory' && change.before && !change.after);
      if (!FIREBASE_ONLY_RUNTIME || !isOnline || projectRoleSource !== 'cloud' || !cloudInitialReady) {
        alert('Làm lại thao tác xóa cần kết nối Firestore. Chưa thay đổi dữ liệu.');
        return;
      }
      if (step.changes.some((change) => !change.before || (change.collection === 'inventory' && !warehouseOnly))) {
        alert('Không thể Làm lại nhóm xóa hỗn hợp không an toàn. Dữ liệu chưa thay đổi.');
        return;
      }
      const pid = activeProjectIdRef.current;
      const redoAt = Date.now();
      const versions: Record<string, number> = {};
      for (const change of step.changes) {
        const current = ((present[change.collection] || []) as any[]).find((item) => item.id === change.id);
        if (!current?.revision) {
          alert('Chưa có phiên bản Cloud xác minh để Làm lại. Hãy tải lại dự án trước.');
          return;
        }
        versions[change.collection + '_' + change.id] = Number(current.revision);
      }
      const deletedRows = step.changes.filter((change) => !change.after);
      const relatedBefore: Record<string, any[]> = {};
      step.changes.filter((change) => change.after).forEach((change) => {
        (relatedBefore[change.collection] ||= []).push(sanitizeTrashSnapshot(change.before));
      });
      const actor = getCurrentRealFirebaseUser();
      const retentionDays = trashSettingsRef.current.retentionDays || 7;
      const receipt: TrashOperation | undefined = !warehouseOnly && trashSettingsRef.current.enabled && actor?.uid
        ? {
          id: createEntityId('TRASH'), projectId: pid,
          deletedAt: redoAt, expiresAt: redoAt + retentionDays * 86400000, retentionDays,
          deletedByUid: actor.uid,
          ...(actor.email ? { deletedByEmail: actor.email } : {}),
          ...(actor.displayName ? { deletedByName: actor.displayName } : {}),
          deletedItems: deletedRows.map((change) => ({
            collection: change.collection as TrashCollectionKey,
            entityId: change.id,
            label: getTrashCollectionLabel(change.collection as TrashCollectionKey) + ': ' + change.id,
            snapshot: sanitizeTrashSnapshot(change.before),
          })),
          relatedBefore,
        } : undefined;
      if (receipt) receipt.approxBytes = estimateTrashBytes(receipt);
      undoCloudBusyRef.current = true;
      setDataCloudStatus({ phase: 'syncing', message: 'Đang xác nhận Làm lại trên Firestore...' });
      let rows: Awaited<ReturnType<typeof redoDeletedHistoryOnCloud>> = [];
      void queueCloudSave(async () => {
        if (warehouseOnly) {
          for (const change of deletedRows) await softDeleteWarehouseTransactionAtomic(pid, change.id, trashSettingsRef.current);
        } else {
          rows = await redoDeletedHistoryOnCloud(pid, step, versions, redoAt, receipt);
        }
      }).then(() => {
        if (activeProjectIdRef.current !== pid) return;
        if (!warehouseOnly) {
          const updateRows = (source: AppData): AppData => {
            const next = { ...source };
            for (const row of rows) {
              const key = row.collection as keyof AppData;
              const byId = new Map<string, any>(((next[key] || []) as any[]).map((item) => [String(item.id), item]));
              const newest = byId.get(row.id);
              if (Number(newest?.revision || 0) > Number(row.row.revision || 0)) continue;
              if (row.row.deleted === true) byId.delete(row.id);
              else byId.set(row.id, row.row);
              (next as any)[key] = Array.from(byId.values());
            }
            return next;
          };
          setPresent((prev) => updateRows(prev));
          if (lastSyncedPresentRef.current) lastSyncedPresentRef.current = updateRows(lastSyncedPresentRef.current);
          rows.filter((row) => row.row.deleted === true)
            .forEach((row) => recordLocalTombstone(row.collection, row.id, Number(row.row.deletedAt || redoAt), pid));
          if (receipt) persistTrashOperations([receipt, ...trashOperationsRef.current], pid);
        }
        setFuture((previous) => previous[0] === step ? previous.slice(1) : previous);
        setPast((previous) => [...previous.slice(-14), step]);
        setDataCloudStatus({ phase: 'synced', lastSyncAt: Date.now(), message: 'Firestore đã xác nhận Làm lại thao tác xóa.' });
      }).catch((error) => {
        console.warn('[Redo Cloud] Transaction rejected:', error);
        if (activeProjectIdRef.current === pid) {
          setDataCloudStatus({ phase: 'error', message: 'Làm lại chưa được Cloud xác nhận.' });
          alert('Làm lại thất bại; dữ liệu Cloud giữ nguyên: ' + (error instanceof Error ? error.message : String(error)));
        }
      }).finally(() => {
        undoCloudBusyRef.current = false;
        setCloudDataRetryTick((tick) => tick + 1);
      });
      return;
    }
    // Undo that *recreates* a deleted entity must not use local-first stamping.
    // Its previous revision can equal the already-committed Cloud tombstone revision.
    // This path is intentionally online/ADMIN-only; keep the original history step
    // untouched on network/rule/conflict failure so the user can recover from Trash.
    const deletedChanges = direction === 'undo'
      ? step.changes.filter((change) => change.before && !change.after)
      : [];
    if (deletedChanges.length > 0) {
      const warehouseOnly = step.changes.every((change) =>
        change.collection === 'inventory' && change.before && !change.after);
      const anyInventory = step.changes.some((change) => change.collection === 'inventory');
      if (!FIREBASE_ONLY_RUNTIME || !isOnline || projectRoleSource !== 'cloud' || !cloudInitialReady) {
        alert('Hoàn tác dữ liệu đã xóa cần kết nối Firestore và hoàn tất tải dữ liệu Cloud. Chưa khôi phục trên máy hay Cloud.');
        return;
      }
      if (anyInventory && !warehouseOnly) {
        alert('Không thể Hoàn tác cùng lúc phiếu kho và dữ liệu khác vì tồn kho phải dùng giao dịch riêng. Dữ liệu chưa thay đổi.');
        return;
      }
      const pid = activeProjectIdRef.current;
      const deletedTimes = { ...localTombstonesRef.current };
      const ids = new Set(deletedChanges.map((change) => change.collection + ':' + change.id));
      const receipt = warehouseOnly ? undefined : trashOperationsRef.current.find((op) =>
        op.projectId === pid && op.deletedItems.length === ids.size
        && op.deletedItems.every((item) => ids.has(item.collection + ':' + item.entityId)));
      undoCloudBusyRef.current = true;
      setDataCloudStatus({ phase: 'syncing', message: 'Đang xác minh và khôi phục bản ghi trên Firestore...' });
      let serverRows: Awaited<ReturnType<typeof restoreDeletedUndoOnCloud>> = [];
      void queueCloudSave(async () => {
        if (warehouseOnly) {
          for (const change of deletedChanges) await restoreWarehouseTransactionAtomic(pid, change.id);
        } else {
          // Complete prior Trash receipt writes before server-confirmed restoration.
          if (receipt) await queueTrashReceiptWork(() => flushPendingTrashReceipts(pid));
          serverRows = await restoreDeletedUndoOnCloud(pid, step, deletedTimes, receipt?.id);
        }
      }).then(() => {
        if (activeProjectIdRef.current !== pid) return;
        if (warehouseOnly) {
          // The inventory realtime listener owns the restored voucher and stock balance.
          // Never inject a historical warehouse snapshot into local inventory.
          deletedChanges.forEach((change) => clearLocalTombstone(change.collection, change.id, pid));
        } else {
          const byCollection = new Map<string, typeof serverRows>();
          serverRows.forEach((row) => byCollection.set(row.collection, [...(byCollection.get(row.collection) || []), row]));
          // Both UI state and the sync baseline advance to the server-confirmed revision.
          // This avoids issuing an immediate stale upsert after the transaction completes.
          const updateRows = (source: AppData): AppData => {
            const next = { ...source };
            for (const [key, rows] of byCollection) {
              const collection = key as keyof AppData;
              const index = new Map<string, any>(((next[collection] || []) as any[]).map((row) => [String(row.id), row]));
              rows.forEach(({ id, row }) => {
                const newest = index.get(id);
                if (Number(newest?.revision || 0) > Number(row.revision || 0)) return;
                const before = step.changes.find((change) => change.collection === key && change.id === id)?.before;
                index.set(id, before ? restoreLocalOmittedImages(row, before) : row);
              });
              (next as any)[collection] = Array.from(index.values());
            }
            return next;
          };
          setPresent((prev) => updateRows(prev));
          if (lastSyncedPresentRef.current) lastSyncedPresentRef.current = updateRows(lastSyncedPresentRef.current);
          deletedChanges.forEach((change) => clearLocalTombstone(change.collection, change.id, pid));
          if (receipt) {
            const remaining = trashOperationsRef.current.filter((op) => op.id !== receipt.id);
            persistTrashOperations(remaining, pid);
            void queueTrashReceiptWork(async () => {
              const key = getKey('construction_trash_pending_receipts', pid);
              const pending = await getAsyncItem<TrashOperation[]>(key, []);
              await setAsyncItem(key, (Array.isArray(pending) ? pending : []).filter((op) => op.id !== receipt.id));
              // Cloud receipt was already removed in the restore transaction.
            }).catch((err) => console.warn('[Undo Cloud Trash cleanup] Deferred:', err));
          }
        }
        setPast((previous) => previous[previous.length - 1] === step ? previous.slice(0, -1) : previous);
        // Preserve Redo; it uses a separate server transaction and a new Trash receipt.
        setFuture((previous) => [step, ...previous]);
        setDataCloudStatus({ phase: 'synced', lastSyncAt: Date.now(), message: 'Firestore đã xác nhận khôi phục dữ liệu.' });
      }).catch((error) => {
        console.warn('[Undo Cloud] Recovery rejected; local state unchanged:', error);
        if (activeProjectIdRef.current === pid) {
          setDataCloudStatus({ phase: 'error', message: 'Hoàn tác chưa được Firestore xác nhận; dữ liệu chưa khôi phục.' });
          alert('Chưa hoàn tác được trên Cloud: ' + (error instanceof Error ? error.message : String(error))
            + '. Dữ liệu gốc vẫn có thể khôi phục bằng Thùng rác nếu thao tác xóa đã được đồng bộ.');
        }
      }).finally(() => {
        undoCloudBusyRef.current = false;
        setCloudDataRetryTick((tick) => tick + 1);
      });
      return;
    }
    const now = Date.now();
    const target = stampStateChanges(result.state, present, now);
    hasUserEditedSinceHydrateRef.current = true;
    hasUnsavedAllBackupChangesRef.current = true;
    result.changedCollections.forEach((key) => {
      markLocalCollectionDirty(key);
      if (key === 'crewRecords' || key === 'defects') priorityCloudSyncRevisionRef.current += 1;
    });
    if (direction === 'undo') {
      setPast((previous) => previous.slice(0, -1));
      setFuture((previous) => [step, ...previous]);
    } else {
      setFuture((previous) => previous.slice(1));
      setPast((previous) => [...previous, step]);
    }
    setPresent(target);
    setLastUpdatedAt(now);
    localStorage.setItem(getKey('construction_updated_at', activeProjectIdRef.current), String(now));
  };

  const currentPaymentUserUid=getCurrentRealFirebaseUser()?.uid || '';
  const paymentCloudScope=isProjectRoleResolved&&projectRoleAllowed&&projectRoleSource==='cloud'&&currentUserRole==='ADMIN'&&activeProjectId&&currentPaymentUserUid ? JSON.stringify([activeProjectId,currentPaymentUserUid]):'';
  const paymentSync=useTeamPaymentDraftSync(paymentCloudScope);
  const teamAdvanceDrafts=paymentSync.drafts;
  const paymentHistoryPrefix=JSON.stringify([activeProjectId,currentPaymentUserUid]).slice(0,-1)+',';
  const paymentHistoryActive=Boolean(visibleTab==='crew'&&isProjectRoleResolved&&currentUserRole==='ADMIN'&&currentPaymentUserUid
    &&paymentHistoryScope?.key.startsWith(paymentHistoryPrefix));
  const activePaymentDraft=paymentHistoryActive&&paymentHistoryScope?teamAdvanceDrafts.get(paymentHistoryScope.key):undefined;
  const paymentHistory=activePaymentDraft?paymentDraftHistory(activePaymentDraft):null;
  const canUndoShared=paymentHistoryActive?Boolean(paymentSync.ready&&!paymentSync.saving&&!paymentHistoryScope?.editing&&paymentHistory?.undo.length)
    :isProjectRoleResolved&&canUseGlobalUndoRedo(currentUserRole)&&past.length>0;
  const canRedoShared=paymentHistoryActive?Boolean(paymentSync.ready&&!paymentSync.saving&&!paymentHistoryScope?.editing&&paymentHistory?.redo.length)
    :isProjectRoleResolved&&canUseGlobalUndoRedo(currentUserRole)&&future.length>0;
  const runSharedHistory = (direction:'undo'|'redo') => {
    if(!paymentHistoryActive||!paymentHistoryScope){runScopedHistoryStep(direction);return;}
    // While payment is open, never fall through to project/business history.
    if(paymentHistoryScope.editing||!paymentSync.ready||paymentSync.saving)return;
    const key=paymentHistoryScope.key,draft=teamAdvanceDrafts.get(key);
    if(draft){
      const blocked=paymentReplayBlockReason(draft,direction);
      if(blocked){alert(blocked);return;}
      const next=replayPaymentCell(draft,direction);
      if(next!==draft)void paymentSync.change(key,next,draft);
    }
  };
  const handleUndo = () => runSharedHistory('undo');
  const handleRedo = () => runSharedHistory('redo');

  useEffect(() => {
    // Fire-and-forget: cleanup huge images on boot
    cleanupAndCompressOldImages();
  }, []);

  // Install the latest scoped keyboard handler before painting enabled history controls.
  // A passive effect left a brief stale saving/editing closure after cloud confirmation.
  React.useLayoutEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isEditableTextTarget(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [past, present, future, paymentHistoryActive, paymentHistoryScope, teamAdvanceDrafts, paymentSync.ready, paymentSync.saving, paymentSync.change]);

  // Create the Cloud project automatically once a real Google account is connected.
  // Without this bootstrap, a new project can get stuck waiting for Cloud snapshots
  // before the first Firestore write is ever allowed.
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing) return;
    if (!isOnline || projectRoleSource === 'offline-cache') return;
    if (switchingProjectRef.current || !cloudUserKey || cloudInitialReady) return;
    // The realtime role listener already proved this existing project is Cloud-authorized.
    // Do not fire a second role fetch/bootstrap-version bump while the 9 business
    // listeners are still delivering their initial snapshot; on slower/mobile projects
    // that could detach/re-attach all listeners and bill the same initial rows twice.
    if (projectRoleSource === 'cloud' && projectRoleAllowed) return;

    const user = getCurrentRealFirebaseUser();
    if (!user || !activeProjectId) return;

    const projectId = activeProjectId;
    const attemptKey = `${projectId}:${cloudUserKey}`;
    if (cloudBootstrapAttemptsRef.current.has(attemptKey)) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled || cloudInitialReady || switchingProjectRef.current) return;
      cloudBootstrapAttemptsRef.current.add(attemptKey);

      try {
        const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user);
        if (cancelled || activeProjectIdRef.current !== projectId) return;
        if (roleInfo.verification !== 'verified') return;

        if (roleInfo.allowed || roleInfo.isCloudSynced) {
          if (roleInfo.role) {
            setCurrentUserRole(roleInfo.role);
            setCurrentUserRoleState(roleInfo.role);
          }
          // Existing Cloud projects already have the realtime listener mounted.
          // Rebinding here rereads metadata + all business collections.
          return;
        }

        const payload = buildCloudProjectPayload();
        await saveProjectToCloud({
          id: projectId,
          name: projectName || `Dự án ${projectId}`,
          contractorName,
          inspectorName,
          projectLocation,
          syncCode: projectId.slice(0, 8).toUpperCase(),
          payload
        });

        if (cancelled || activeProjectIdRef.current !== projectId) return;
        setCurrentUserRole('ADMIN');
        setCurrentUserRoleState('ADMIN');
        lastSyncedPresentRef.current = null;
        lastSyncedMetadataRef.current = null;
        receivedInitialSubcollectionsRef.current.clear();
        setCloudInitialReady(false);
        setCloudBootstrapVersion((v) => v + 1);
      } catch (err) {
        console.warn('Cloud project bootstrap skipped:', err);
      }
    }, 1200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeProjectId,
    cloudUserKey,
    cloudInitialReady,
    isHydrated,
    isLoadingProject,
    isRestoring,
    isInitializing,
    projectName,
    contractorName,
    inspectorName,
    present,
    lastUpdatedAt,
    isOnline,
    projectRoleSource,
    projectRoleAllowed
  ]);

  // Firebase Realtime Subcollection-Based Multi-Device Sync Listener
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing || !isProjectRoleResolved) return;
    if (!isOnline || projectRoleSource !== 'cloud' || !projectRoleAllowed) {
      setCloudInitialReady(false);
      setCloudDefectIndex(null);
      return;
    }
    if (!cloudUserKey) {
      setCloudInitialReady(false);
      return;
    }

    const subscribedProjectId = activeProjectId;
    setCloudInitialReady(false);
    setCloudDefectIndex(null);
    receivedInitialSubcollectionsRef.current.clear();

    const unsubscribe = subscribeToProjectRealtime(
      subscribedProjectId,
      (meta) => {
        if (switchingProjectRef.current || activeProjectIdRef.current !== subscribedProjectId) return;
        if (meta.deleted) {
          // Another device/ADMIN moved this project to Trash. Fail closed immediately:
          // no local handler may keep EDITOR/ADMIN privileges against a deleted root.
          setCurrentUserRole('VIEWER');
          setCurrentUserRoleState('VIEWER');
          setProjectRoleAllowed(false);
          setProjectRoleSource('cloud');
          setCloudInitialReady(false);
          setBusinessDataSource('empty');
          return;
        }

        // 1. Update project metadata (projectName, contractorName, inspectorName) if newer than local
        const serverTime = meta.updatedAt || 0;
        lastServerMetadataUpdatedAtRef.current = serverTime;

        const localTimeStr = localStorage.getItem(getKey('construction_updated_at', subscribedProjectId)) || '0';
        const localTime = parseInt(localTimeStr, 10);

        if (serverTime > localTime) {
          syncLockRef.current = true;
          if (meta.projectName) setProjectName(meta.projectName);
          if (meta.contractorName) setContractorName(meta.contractorName);
          if (meta.inspectorName !== undefined) setInspectorName(meta.inspectorName);
          if (meta.projectLocation !== undefined) setProjectLocation(meta.projectLocation);
          
          localStorage.setItem(getKey('construction_project_name', subscribedProjectId), meta.projectName);
          localStorage.setItem(getKey('construction_contractor', subscribedProjectId), meta.contractorName);
          localStorage.setItem(getKey('construction_inspector', subscribedProjectId), meta.inspectorName);
          localStorage.setItem(getKey('construction_project_location', subscribedProjectId), meta.projectLocation || '');
          lastSyncedMetadataRef.current = {
            projectName: meta.projectName || '',
            contractorName: meta.contractorName || '',
            inspectorName: meta.inspectorName || '',
            projectLocation: meta.projectLocation || '',
          };
          
          setLastUpdatedAt(serverTime);
          localStorage.setItem(getKey('construction_updated_at', subscribedProjectId), String(serverTime));
          
          setTimeout(() => {
            syncLockRef.current = false;
          }, 50);
        }
      },
      (stateKey, cloudItems, isInitial, isPatch = false) => {
        if (switchingProjectRef.current || activeProjectIdRef.current !== subscribedProjectId) return;

        if (stateKey === 'defects') {
          setCloudDefectIndex((prevIndex) => {
            if (!isPatch || !prevIndex || prevIndex.projectId !== subscribedProjectId) {
              return {
                projectId: subscribedProjectId,
                ids: new Set(
                  cloudItems
                    .filter((item: any) => item?.id && !item.deleted)
                    .map((item: any) => String(item.id))
                )
              };
            }
            const nextIds = new Set(prevIndex.ids);
            cloudItems.forEach((raw: any) => {
              if (!raw?.id) return;
              if (raw.deleted || raw.__firestoreChangeType === 'removed') nextIds.delete(String(raw.id));
              else nextIds.add(String(raw.id));
            });
            return { projectId: subscribedProjectId, ids: nextIds };
          });
        }

        receivedInitialSubcollectionsRef.current.add(stateKey);
        if (receivedInitialSubcollectionsRef.current.size >= 9) {
          setCloudInitialReady(true);
          setBusinessDataSource('cloud');
        }

        // 2. Perform distributed reconciliation to resolve conflicts and sync cleanly
        setPresent((prev: AppData) => {
          if (switchingProjectRef.current || activeProjectIdRef.current !== subscribedProjectId) return prev;

          const localList = prev[stateKey as keyof AppData] || [];
          const viewerCloudTruth = isProjectRoleResolved && currentUserRole === 'VIEWER';
          const tombstoneKeyFor = (id: string) => `${String(stateKey)}_${id}`;
          const getLocalTombstoneTime = (id: string) => Number(localTombstonesRef.current[tombstoneKeyFor(id)] || 0);

          if (isPatch) {
            const byId = new Map<string, any>();
            localList.forEach((item: any) => {
              if (!item?.id) return;
              const localTime = parseLegacyTimestamp(item.updatedAt, 0);
              const tombTime = getLocalTombstoneTime(item.id);
              if (tombTime >= localTime && tombTime > 0) return;
              byId.set(item.id, item);
            });
            let changed = byId.size !== localList.length;

            for (const cloudItemRaw of cloudItems) {
              if (!cloudItemRaw?.id) continue;
              const { __firestoreChangeType: _changeType, ...cloudItem } = cloudItemRaw;
              const localItem = byId.get(cloudItem.id);
              const localTime = parseLegacyTimestamp(localItem?.updatedAt, 0);
              const cloudTime = parseLegacyTimestamp(cloudItem.updatedAt, 0);
              const localTombstoneTime = getLocalTombstoneTime(cloudItem.id);

              if (cloudItem.deleted) {
                const deletionTime = cloudTime > 0 ? cloudTime : Date.now();
                recordLocalTombstone(stateKey, cloudItem.id, deletionTime, subscribedProjectId);
                if (localItem && cloudTime >= localTime) {
                  byId.delete(cloudItem.id);
                  changed = true;
                }
              } else if (localTombstoneTime > 0 && localTombstoneTime >= cloudTime) {
                // A local/offline deletion is newer than the cloud copy. Keep it deleted;
                // lastSyncedPresentRef still tracks the cloud copy below so the next cloud
                // diff publishes the deletion tombstone instead of resurrecting the item.
                if (localItem) {
                  byId.delete(cloudItem.id);
                  changed = true;
                }
              } else {
                if (localTombstoneTime > 0 && cloudTime > localTombstoneTime) {
                  clearLocalTombstone(stateKey, cloudItem.id, subscribedProjectId);
                }
                if (!localItem || cloudTime > localTime) {
                  const cloudForPresent = stateKey === 'floorPlans' && localItem
                    ? restoreLocalFloorPlanIdentity(cloudItem, localItem)
                    : cloudItem;
                  byId.set(cloudItem.id, localItem ? restoreLocalOmittedImages(cloudForPresent, localItem) : cloudForPresent);
                  changed = true;
                }
              }
            }

            if (!changed) return prev;
            const mergedPatchList = Array.from(byId.values());
            if (stateKey === 'floorPlans') mergedPatchList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

            if (!lastSyncedPresentRef.current) {
              lastSyncedPresentRef.current = { materialNorms: [], inventory: [], workVolumes: [], floorPlans: [], defects: [], roomProgressList: [], checklist: [], crewRecords: [], teams: [] };
            }
            const syncedMap = new Map<string, any>();
            (lastSyncedPresentRef.current[stateKey as keyof AppData] || []).forEach((item: any) => { if (item?.id) syncedMap.set(item.id, item); });
            cloudItems.forEach((raw: any) => {
              if (!raw?.id) return;
              const { __firestoreChangeType: _ct, ...cloudItem } = raw;
              if (cloudItem.deleted) syncedMap.delete(cloudItem.id);
              else syncedMap.set(cloudItem.id, cloudItem);
            });
            lastSyncedPresentRef.current[stateKey as keyof AppData] = Array.from(syncedMap.values());

            const dbKey = getKey(`construction_${stateKey === 'roomProgressList' ? 'room_progress' : stateKey.replace(/([A-Z])/g, '_$1').toLowerCase()}`, subscribedProjectId);
            // For a verified VIEWER, present state follows Firestore exactly, but do not
            // overwrite the editor's older local cache. If that account later becomes an
            // EDITOR/ADMIN, V6.2.22 can reconcile any unsent local-only records instead
            // of silently losing them.
            if (!viewerCloudTruth) {
              if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) {
                setAsyncItem(dbKey, mergedPatchList).catch(err => console.warn('Legacy patch cache write warning:', err));
              }
            }
            return { ...prev, [stateKey]: mergedPatchList };
          }
          
          const localMap = new Map<string, any>();
          localList.forEach(item => {
            if (item && item.id) localMap.set(item.id, item);
          });

          const cloudMap = new Map<string, any>();
          cloudItems.forEach(item => {
            if (item && item.id) cloudMap.set(item.id, item);
          });

          const mergedList: any[] = [];
          let listHasChanges = false;

          // Process items from cloud with local tombstone protection.
          cloudItems.forEach(cloudItem => {
            if (!cloudItem || !cloudItem.id) return;

            const localItem = localMap.get(cloudItem.id);
            const localTime = localItem ? parseLegacyTimestamp(localItem.updatedAt, 0) : 0;
            const cloudTime = parseLegacyTimestamp(cloudItem.updatedAt, 0);
            const localTombstoneTime = getLocalTombstoneTime(cloudItem.id);

            if (cloudItem.deleted) {
              // Cloud item is a soft-deleted tombstone. Mirror the deletion locally so
              // reconnect/reload cannot restore an older IndexedDB copy.
              recordLocalTombstone(stateKey, cloudItem.id, cloudTime > 0 ? cloudTime : Date.now(), subscribedProjectId);
              if (localItem) {
                if (cloudTime >= localTime) {
                  listHasChanges = true;
                } else if (localTombstoneTime < localTime) {
                  // Local item was explicitly re-created/edited after the cloud delete.
                  mergedList.push(localItem);
                }
              }
            } else if (localTombstoneTime > 0 && localTombstoneTime >= cloudTime) {
              // Offline/local deletion wins over the older cloud copy. Do not resurrect it.
              listHasChanges = true;
            } else {
              if (localTombstoneTime > 0 && cloudTime > localTombstoneTime) {
                // A genuinely newer cloud recreation may revive the ID.
                clearLocalTombstone(stateKey, cloudItem.id, subscribedProjectId);
              }
              if (!localItem) {
                mergedList.push(cloudItem);
                listHasChanges = true;
              } else if (cloudTime > localTime) {
                const cloudForPresent = stateKey === 'floorPlans'
                  ? restoreLocalFloorPlanIdentity(cloudItem, localItem)
                  : cloudItem;
                mergedList.push(restoreLocalOmittedImages(cloudForPresent, localItem));
                listHasChanges = true;
              } else {
                mergedList.push(localItem);
                if (cloudTime < localTime) listHasChanges = true;
              }
            }
          });

          // Process local-only items. A locally tombstoned record must stay deleted even
          // if an old IndexedDB copy is still present.
          localList.forEach(localItem => {
            if (!localItem?.id || cloudMap.has(localItem.id)) return;
            const localTime = parseLegacyTimestamp(localItem.updatedAt, 0);
            const tombTime = getLocalTombstoneTime(localItem.id);
            if (tombTime > 0 && tombTime >= localTime) {
              listHasChanges = true;
              return;
            }
            if (viewerCloudTruth) {
              // A VIEWER must not see browser-only rows as shared project data. Keep the
              // original IndexedDB cache untouched for lossless future editor recovery.
              listHasChanges = true;
              return;
            }
            mergedList.push(localItem);
          });

          if (!lastSyncedPresentRef.current) {
            lastSyncedPresentRef.current = { materialNorms: [], inventory: [], workVolumes: [], floorPlans: [], defects: [], roomProgressList: [], checklist: [], crewRecords: [], teams: [] };
          }
          // Only track active non-deleted items in lastSyncedPresentRef
          lastSyncedPresentRef.current[stateKey as keyof AppData] = cloudItems.filter(ci => ci && !ci.deleted);

          if (!listHasChanges) return prev;

          const updatedState = {
            ...prev,
            [stateKey]: mergedList
          };

          // Persist the specific table to IndexedDB asynchronously
          const dbKey = getKey(`construction_${stateKey === 'roomProgressList' ? 'room_progress' : stateKey.replace(/([A-Z])/g, '_$1').toLowerCase()}`, subscribedProjectId);
          if (!viewerCloudTruth) {
            if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) {
              setAsyncItem(dbKey, mergedList).catch(err => console.warn('Legacy sync cache write warning:', err));
            }
          }

          return updatedState;
        });
      },
      undefined,
      { includeFinancials: currentUserRole === 'ADMIN' },
    );

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [activeProjectId, cloudUserKey, cloudBootstrapVersion, isHydrated, isLoadingProject, isRestoring, isInitializing, isProjectRoleResolved, currentUserRole, isOnline, projectRoleSource, projectRoleAllowed]);

  // Keep one lightweight, identity-bound last-known-good business snapshot for
  // offline cold start. This is captured only after all 9 Firestore collections have
  // produced their initial Cloud baseline; it is display recovery, never Cloud authority.
  useEffect(() => {
    if (!FIREBASE_ONLY_RUNTIME || !cloudInitialReady || !isOnline || projectRoleSource !== 'cloud' || !projectRoleAllowed || !isProjectRoleResolved) return;
    const user = getCurrentRealFirebaseUser();
    const projectId = activeProjectId;
    if (!user?.uid || !user.email || !projectId) return;

    const sameProject = verifiedOfflineSnapshotProjectRef.current === projectId;
    const elapsed = sameProject ? Date.now() - verifiedOfflineSnapshotLastSavedAtRef.current : Number.POSITIVE_INFINITY;
    const minSnapshotIntervalMs = 30_000;
    const delayMs = Number.isFinite(elapsed) && elapsed < minSnapshotIntervalMs
      ? Math.max(1_200, minSnapshotIntervalMs - elapsed)
      : 1_200;

    const timer = window.setTimeout(() => {
      const cloudBaseline = lastSyncedPresentRef.current;
      if (!cloudBaseline || activeProjectIdRef.current !== projectId) return;
      void saveVerifiedOfflineBusinessSnapshot(
        projectId,
        user,
        { projectName, contractorName, inspectorName, projectLocation },
        cloudBaseline,
        lastServerMetadataUpdatedAtRef.current || lastUpdatedAt,
      ).then((saved) => {
        if (!saved || activeProjectIdRef.current !== projectId) return;
        verifiedOfflineSnapshotProjectRef.current = projectId;
        verifiedOfflineSnapshotLastSavedAtRef.current = Date.now();
      }).catch((err) => console.warn('[Verified offline snapshot] save warning:', err));
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    present,
    projectName,
    contractorName,
    inspectorName,
    lastUpdatedAt,
    activeProjectId,
    cloudInitialReady,
    isOnline,
    projectRoleSource,
    projectRoleAllowed,
    isProjectRoleResolved,
  ]);

  // Photo metadata is realtime; binary image chunks are downloaded lazily only when an image is displayed.
  // Keep one metadata listener alive while moving between photo-capable tabs. Depending
  // on each exact activeTab used to tear down/recreate the same Firestore subscription
  // for Floor Plan -> Crew -> Chat navigation even though the project and identity did
  // not change. Non-photo tabs still release the listener exactly as before.
  const photoRealtimeActive = activeTab === 'floorplan' || activeTab === 'crew' || activeTab === 'chat' || activeTab === 'warehouse';
  useEffect(() => {
    if (!photoRealtimeActive || !isHydrated || isLoadingProject || isRestoring || isInitializing || !cloudUserKey || !isOnline || projectRoleSource !== 'cloud' || !projectRoleAllowed) {
      setPhotoCloudStatus({ phase: 'idle', pending: 0 });
      return;
    }
    const projectId = activeProjectId;
    const unsubscribePhotos = subscribeProjectPhotosRealtime(projectId, (status) => {
      if (activeProjectIdRef.current === projectId) setPhotoCloudStatus(status);
    });
    return () => unsubscribePhotos();
  }, [activeProjectId, photoRealtimeActive, cloudUserKey, isHydrated, isLoadingProject, isRestoring, isInitializing, isOnline, projectRoleSource, projectRoleAllowed]);

  const handleUpdateProjectName = (val: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') return;
    hasUserEditedSinceHydrateRef.current = true;
    hasUnsavedAllBackupChangesRef.current = true;
    localMetadataDirtyRevisionRef.current += 1;
    setProjectName(val);
    const now = Date.now();
    setLastUpdatedAt(now);
    localStorage.setItem(getKey('construction_updated_at'), String(now));
  };

  const handleUpdateContractorName = (val: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') return;
    hasUserEditedSinceHydrateRef.current = true;
    hasUnsavedAllBackupChangesRef.current = true;
    localMetadataDirtyRevisionRef.current += 1;
    setContractorName(val);
    const now = Date.now();
    setLastUpdatedAt(now);
    localStorage.setItem(getKey('construction_updated_at'), String(now));
  };

  const handleUpdateInspectorName = (val: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') return;
    hasUserEditedSinceHydrateRef.current = true;
    hasUnsavedAllBackupChangesRef.current = true;
    localMetadataDirtyRevisionRef.current += 1;
    setInspectorName(val);
    const now = Date.now();
    setLastUpdatedAt(now);
    localStorage.setItem(getKey('construction_updated_at'), String(now));
  };

  const handleUpdateProjectLocation = (val: string) => {
    if (!isProjectRoleResolved || currentUserRole !== 'ADMIN') return;
    hasUserEditedSinceHydrateRef.current = true;
    hasUnsavedAllBackupChangesRef.current = true;
    localMetadataDirtyRevisionRef.current += 1;
    setProjectLocation(val);
    const now = Date.now();
    setLastUpdatedAt(now);
    localStorage.setItem(getKey('construction_updated_at'), String(now));
  };

  // Persistence to localStorage
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || syncLockRef.current) return;
    localStorage.setItem(getKey('construction_project_name'), projectName);
    
    const list = getProjectsList();
    const activeId = getActiveProjectId();
    const project = list.find(p => p.id === activeId);
    if (project && project.name !== projectName) {
      project.name = projectName;
      project.updatedAt = Date.now();
      saveProjectsList(list);
    }
  }, [projectName, isHydrated, isLoadingProject, isRestoring]);

  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || syncLockRef.current) return;
    localStorage.setItem(getKey('construction_contractor'), contractorName);
  }, [contractorName, isHydrated, isLoadingProject, isRestoring]);

  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || syncLockRef.current) return;
    localStorage.setItem(getKey('construction_inspector'), inspectorName);
  }, [inspectorName, isHydrated, isLoadingProject, isRestoring]);

  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || syncLockRef.current) return;
    localStorage.setItem(getKey('construction_project_location'), projectLocation);
  }, [projectLocation, isHydrated, isLoadingProject, isRestoring]);

  useEffect(() => {
    if (!isHydrated || isLoadingProject) return;
    localStorage.setItem(getKey('construction_drive_auto_sync_enabled', activeProjectId), String(autoSyncEnabled));
    if (isProjectRoleResolved && currentUserRole === 'ADMIN' && getCurrentRealFirebaseUser()) {
      saveProjectSharedSettings(activeProjectId, { driveAutoSyncEnabled: autoSyncEnabled })
        .catch((err) => console.warn('Project setting sync warning:', err));
    }
  }, [autoSyncEnabled, activeProjectId, isHydrated, isLoadingProject, isProjectRoleResolved, currentUserRole]);

  const handleRestoreData = async (
    rawData: any,
    targetProjectId?: string,
    options?: {
      authoritativeBackupRestore?: boolean;
      sharedSettingsRestoreMode?: 'create' | 'replace' | 'merge-newer';
    }
  ) => {
    if (!rawData) {if(options)throw Error('Không có dữ liệu phục hồi.');return;}
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) {
      if(options)throw Error('Cần ADMIN đã xác minh để phục hồi dữ liệu dự án.');
      alert('Chỉ ADMIN được khôi phục/ghi đè dữ liệu dự án từ bản sao lưu.');
      return;
    }
    // The full restore bypasses updateAppData; reject it BEFORE setting restore UI
    // flags, writing any local cache or replacing React state in the P21 rehearsal.
    assertP21DemoFullProjectSaveBoundary(p21LocalGates);
    const operationProjectId = targetProjectId || activeProjectIdRef.current || getActiveProjectId();

    if (switchingProjectRef.current) {
      if(options)throw Error('Đang chuyển dự án; chưa thực hiện phục hồi.');
      console.warn('[RESTORE CANCELLED] Project switching in progress');
      return;
    }

    const isCurrentActive = (activeProjectIdRef.current === operationProjectId);
    if (isCurrentActive) {
      setIsRestoring(true);
    }
    console.log('[RESTORE START]', operationProjectId, 'isCurrentActive:', isCurrentActive);
    const normalizedRestoreData = normalizeImportedData(rawData, operationProjectId);
    const data = Array.isArray(normalizedRestoreData.floorPlans)
      ? {
          ...normalizedRestoreData,
          floorPlans: prepareFloorPlansForBackupRestore(normalizedRestoreData.floorPlans),
        }
      : normalizedRestoreData;

    if (options?.authoritativeBackupRestore === true) {
      // Full Replace may remove Cloud rows that are absent from the backup, so the
      // backup must explicitly carry all nine business collections. Missing collections
      // are ambiguous and must fail closed rather than being interpreted as empty.
      const restoreKeys = REALTIME_STATE_KEYS as (keyof AppData)[];
      const invalidCollections = restoreKeys.filter((key) => !Array.isArray((data as any)[key]));
      if (invalidCollections.length > 0) {
        throw new Error(`Bản sao lưu không đủ dữ liệu để Ghi đè hoàn toàn. Thiếu: ${invalidCollections.join(', ')}.`);
      }
      for (const key of restoreKeys) {
        const list = (data as any)[key] as any[];
        const ids = list.map((item) => String(item?.id || '').trim());
        const missingIdCount = ids.filter((id) => !id).length;
        const uniqueIds = new Set(ids.filter(Boolean));
        if (missingIdCount > 0 || uniqueIds.size !== list.length) {
          throw new Error(`Bản sao lưu có ID không hợp lệ/trùng lặp trong ${String(key)}. Dừng Ghi đè hoàn toàn để bảo vệ dữ liệu.`);
        }
      }
    }
    if (FIREBASE_ONLY_RUNTIME && isCurrentActive &&
        (Object.values(localDirtyRevisionRef.current).some((revision) => Number(revision || 0) > 0)
          || localMetadataDirtyRevisionRef.current > 0 || firestorePendingWriteCountRef.current > 0)) {
      setIsRestoring(false);
      throw new Error('Còn thay đổi cục bộ đang chờ đồng bộ. Hãy đồng bộ xong trước khi nhập JSON.');
    }
    syncLockRef.current = true;
    let authoritativeVerifiedUpdatedAt = 0;
    try {
      const pid = operationProjectId;
      const applyRestoreMetadata = async () => {
        if (data.projectName) {
          if (isCurrentActive) setProjectName(data.projectName);
          if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) await setAsyncItem(getKey('construction_project_name', pid), data.projectName);
          safeSetLocalStorageItem(getKey('construction_project_name', pid), data.projectName);
        }
        if (data.contractorName !== undefined) {
          if (isCurrentActive) setContractorName(data.contractorName || '');
          if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) await setAsyncItem(getKey('construction_contractor', pid), data.contractorName || '');
          safeSetLocalStorageItem(getKey('construction_contractor', pid), data.contractorName || '');
        }
        if (data.inspectorName !== undefined) {
          if (isCurrentActive) setInspectorName(data.inspectorName || '');
          if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) await setAsyncItem(getKey('construction_inspector', pid), data.inspectorName || '');
          safeSetLocalStorageItem(getKey('construction_inspector', pid), data.inspectorName || '');
        }
        if (data.projectLocation !== undefined) {
          if (isCurrentActive) setProjectLocation(data.projectLocation || '');
          if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) await setAsyncItem(getKey('construction_project_location', pid), data.projectLocation || '');
          safeSetLocalStorageItem(getKey('construction_project_location', pid), data.projectLocation || '');
        }
      };
      if (!FIREBASE_ONLY_RUNTIME) await applyRestoreMetadata();
      const importedSharedSettings = data.sharedSettings && typeof data.sharedSettings === 'object' && !Array.isArray(data.sharedSettings)
        ? backupSharedSettings(data.sharedSettings)
        : null;
      const nextState = {
        materialNorms: Array.isArray(data.materialNorms) ? data.materialNorms : (isCurrentActive ? present.materialNorms : []),
        inventory: Array.isArray(data.inventory) ? data.inventory : (isCurrentActive ? present.inventory : []),
        workVolumes: Array.isArray(data.workVolumes) ? data.workVolumes : (isCurrentActive ? present.workVolumes : []),
        floorPlans: Array.isArray(data.floorPlans) 
          ? [...data.floorPlans].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((fp, idx) => ({ ...fp, order: idx }))
          : (isCurrentActive ? present.floorPlans : []),
        defects: Array.isArray(data.defects) ? data.defects : (isCurrentActive ? present.defects : []),
        roomProgressList: Array.isArray(data.roomProgressList) ? data.roomProgressList : (isCurrentActive ? present.roomProgressList : []),
        checklist: Array.isArray(data.checklist) ? data.checklist : (isCurrentActive ? present.checklist : []),
        crewRecords: Array.isArray(data.crewRecords) ? data.crewRecords : (isCurrentActive ? present.crewRecords : []),
        teams: Array.isArray(data.teams) ? data.teams : (isCurrentActive ? present.teams : []),
      };
      if (isCurrentActive && !FIREBASE_ONLY_RUNTIME) {
        setPresent(nextState);
      }

      if (!FIREBASE_ONLY_RUNTIME) {
        await Promise.all([
          setAsyncItem(getKey('construction_material_norms', pid), nextState.materialNorms),
          setAsyncItem(getKey('construction_inventory', pid), nextState.inventory),
          setAsyncItem(getKey('construction_work_volumes', pid), nextState.workVolumes),
          setAsyncItem(getKey('construction_floor_plans', pid), nextState.floorPlans),
          setAsyncItem(getKey('construction_defects', pid), nextState.defects),
          setAsyncItem(getKey('construction_room_progress', pid), nextState.roomProgressList),
          setAsyncItem(getKey('construction_checklist', pid), nextState.checklist),
          setAsyncItem(getKey('construction_crew_records', pid), nextState.crewRecords),
          setAsyncItem(getKey('construction_teams', pid), nextState.teams),
        ]);
      }

      if (FIREBASE_ONLY_RUNTIME) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw new Error('Import Firebase-only cần có mạng để kiểm tra revision và ghi an toàn vào Firestore. Tệp chưa bị xóa; hãy thử lại khi online.');
        }
        await saveProjectToCloud({
          id: pid,
          name: data.projectName || projectName || `Dự án ${pid}`,
          contractorName: data.contractorName || '',
          inspectorName: data.inspectorName || '',
          projectLocation: data.projectLocation || '',
          syncCode: pid.slice(0, 8).toUpperCase(),
          payload: nextState,
        }, {
          authoritativeBackupRestore: options?.authoritativeBackupRestore === true,
          createOnly: options?.sharedSettingsRestoreMode === 'create',
        });

        {
          // Do not publish imported local data until the server confirms the save.
          const verifiedCloud = await fetchProjectFromCloud(pid, { serverOnly: true });
          const verifiedPayload = verifiedCloud ? (getCloudPayload(verifiedCloud) || {}) : null;
          if (!verifiedPayload) {
            throw new Error('Khôi phục chưa được Server xác nhận. Không thể đọc lại dữ liệu Firestore sau khi ghi.');
          }

          if (options?.authoritativeBackupRestore === true) {
            const restoreKeys = REALTIME_STATE_KEYS as (keyof AppData)[];
            const restoreMismatches: string[] = [];
            for (const key of restoreKeys) {
              const expectedList = Array.isArray(nextState[key]) ? nextState[key] : [];
              const actualList = Array.isArray((verifiedPayload as any)[key]) ? (verifiedPayload as any)[key] : [];
              const expectedIds = new Set<string>(expectedList.map((item: any) => String(item?.id || '')).filter(Boolean));
              const actualIds = new Set<string>(actualList.map((item: any) => String(item?.id || '')).filter(Boolean));
              const missing = Array.from(expectedIds).filter((id) => !actualIds.has(id));
              const extra = Array.from(actualIds).filter((id) => !expectedIds.has(id));
              if (missing.length || extra.length) {
                restoreMismatches.push(
                  `${String(key)} JSON=${expectedIds.size} Cloud=${actualIds.size}`
                  + (missing.length ? ` thiếu [${missing.slice(0, 3).join(', ')}]` : '')
                  + (extra.length ? ` dư [${extra.slice(0, 3).join(', ')}]` : '')
                );
              }

              if (key === 'defects') {
                const actualById = new Map<string, any>(
                  actualList
                    .filter((item: any) => item?.id)
                    .map((item: any) => [String(item.id), item] as const)
                );
                const wronglyArchived = expectedList
                  .filter((item: any) => item?.id && !item?.archivedAt)
                  .filter((item: any) => Boolean(actualById.get(String(item.id))?.archivedAt))
                  .map((item: any) => String(item.id));
                if (wronglyArchived.length > 0) {
                  restoreMismatches.push(
                    `defects còn archive marker [${wronglyArchived.slice(0, 3).join(', ')}]`
                  );
                }
              }
            }
            if (restoreMismatches.length > 0) {
              throw new Error(`Khôi phục Full Replace chưa đạt đối chiếu Server: ${restoreMismatches.join(' | ')}`);
            }

            // The explicit ADMIN restore supersedes any pre-restore local delete overlay.
            // Clear it only AFTER Firestore has passed the exact-ID verification above.
            localTombstonesRef.current = {};
            persistLocalTombstones(pid);
            const restoreActor = getCurrentRealFirebaseUser();
            if (restoreActor?.uid && restoreActor.email) {
              await clearVerifiedOfflineWorkingDelta(pid, restoreActor);
            }

          }
          await applyRestoreMetadata();

          const backupFloorById = new Map(
            (nextState.floorPlans || []).filter((item: any) => item?.id).map((item: any) => [String(item.id), item] as const)
          );
          const verifiedFloorPlans = (Array.isArray((verifiedPayload as any).floorPlans) ? (verifiedPayload as any).floorPlans : [])
            .map((cloudItem: any) => {
              const localItem = backupFloorById.get(String(cloudItem?.id || ''));
              if (!localItem || (options?.authoritativeBackupRestore !== true && Number((localItem as any).updatedAt || 0) < Number(cloudItem.updatedAt || 0))) return cloudItem;
              return restoreLocalOmittedImages(restoreLocalFloorPlanIdentity(cloudItem, localItem), localItem);
            })
            .sort((a: any, b: any) => Number(a?.order || 0) - Number(b?.order || 0));

          const verifiedState: AppData = {
            materialNorms: Array.isArray((verifiedPayload as any).materialNorms) ? (verifiedPayload as any).materialNorms : [],
            inventory: Array.isArray((verifiedPayload as any).inventory) ? (verifiedPayload as any).inventory : [],
            workVolumes: Array.isArray((verifiedPayload as any).workVolumes) ? (verifiedPayload as any).workVolumes : [],
            floorPlans: verifiedFloorPlans,
            defects: Array.isArray((verifiedPayload as any).defects) ? (verifiedPayload as any).defects : [],
            roomProgressList: Array.isArray((verifiedPayload as any).roomProgressList) ? (verifiedPayload as any).roomProgressList : [],
            checklist: Array.isArray((verifiedPayload as any).checklist) ? (verifiedPayload as any).checklist : [],
            crewRecords: Array.isArray((verifiedPayload as any).crewRecords) ? (verifiedPayload as any).crewRecords : [],
            teams: Array.isArray((verifiedPayload as any).teams) ? (verifiedPayload as any).teams : [],
          };

          if (isCurrentActive) {
            lastSyncedPresentRef.current = verifiedState;
            localDirtyRevisionRef.current = {};
            localMetadataDirtyRevisionRef.current = 0;
            setPresent(verifiedState);
            setBusinessDataSource('cloud');
          }
          authoritativeVerifiedUpdatedAt = parseLegacyTimestamp((verifiedCloud as any)?.updatedAt || (verifiedPayload as any).updatedAt, Date.now());
          console.log('[RESTORE VERIFIED]', pid, 'defects=', verifiedState.defects.length);
        }

        if (importedSharedSettings && (options?.authoritativeBackupRestore === true || options?.sharedSettingsRestoreMode)) {
          // Backup v4 includes project-scoped operational settings. CREATE/new-copy may
          // restore them directly. SMART MERGE only accepts the incoming settings when
          // their document timestamp is newer than the current Cloud settings, so a
          // stale backup cannot silently roll back Khu/Khối/trash/workflow preferences.
          // Membership/RBAC/PIN/secrets are not part of this backup contract.
          let settingsToRestore: any = importedSharedSettings;
          if (options?.sharedSettingsRestoreMode === 'merge-newer') {
            const currentSharedSettings = await fetchProjectSharedSettingsSnapshot(pid, true);
            const incomingSettingsTime = parseLegacyTimestamp(importedSharedSettings.updatedAt, 0);
            const currentSettingsTime = parseLegacyTimestamp(currentSharedSettings?.updatedAt, 0);
            if (currentSharedSettings && (incomingSettingsTime <= 0 || incomingSettingsTime <= currentSettingsTime)) {
              settingsToRestore = null;
            }
          }

          if (settingsToRestore) {
            await saveProjectSharedSettings(pid, settingsToRestore);
            if (isCurrentActive) {
              if (settingsToRestore.structure) setStructureConfig(normalizeStructureGroupConfig(settingsToRestore.structure));
              if (settingsToRestore.trash) {
                const nextTrash = normalizeTrashSettings(settingsToRestore.trash);
                trashSettingsRef.current = nextTrash;
                setTrashSettings(nextTrash);
              }
              if (settingsToRestore.superAdminUi) setSuperAdminUiSettings(normalizeSuperAdminUiSettings(settingsToRestore.superAdminUi));
              if (typeof settingsToRestore.driveAutoSyncEnabled === 'boolean') setAutoSyncEnabled(settingsToRestore.driveAutoSyncEnabled);
            }
          }
        }
      }

      const parsedSourceTime = parseLegacyTimestamp(data.updatedAt, 0);
      let updatedTime = authoritativeVerifiedUpdatedAt > 0
        ? authoritativeVerifiedUpdatedAt
        : (parsedSourceTime > 0 ? parsedSourceTime : 0);
      if (updatedTime === 0) {
        let maxTime = 0;
        const scanArray = (arr: any[]) => {
          if (!Array.isArray(arr)) return;
          for (const item of arr) {
            if (item && typeof item === 'object') {
              const t = parseLegacyTimestamp(item.updatedAt || item.date, 0);
              if (t > maxTime) maxTime = t;
            }
          }
        };
        scanArray(nextState.materialNorms);
        scanArray(nextState.inventory);
        scanArray(nextState.workVolumes);
        scanArray(nextState.floorPlans);
        scanArray(nextState.defects);
        scanArray(nextState.roomProgressList);
        scanArray(nextState.checklist);
        scanArray(nextState.crewRecords);
        scanArray(nextState.teams);
        if (maxTime > 0) {
          updatedTime = maxTime;
        }
      }

      if (isCurrentActive) setLastUpdatedAt(updatedTime);
      if (!FIREBASE_ONLY_RUNTIME || LEGACY_LOCAL_BUSINESS_CACHE_WRITE_ENABLED) await setAsyncItem(getKey('construction_updated_at', pid), String(updatedTime));
      safeSetLocalStorageItem(getKey('construction_updated_at', pid), String(updatedTime));

      console.log('[RESTORE SUCCESS]', pid);
      if (isCurrentActive) setIsHydrated(true);
    } catch (err) {
      console.error('[RESTORE FAILED]', err);
      throw err;
    } finally {
      if (isCurrentActive) {
        setIsRestoring(false);
      }
      setTimeout(() => {
        syncLockRef.current = false;
      }, 500);
    }
  };

  const handleRestoreAllStorageData = async (parsedData: any) => {
    if (!parsedData) return;
    assertP21DemoFullProjectSaveBoundary(p21LocalGates);
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) {
      alert('Chỉ ADMIN được khôi phục toàn bộ dữ liệu hệ thống.');
      return;
    }
    if (FIREBASE_ONLY_RUNTIME) {
      alert('Firebase-only không phục hồi cơ sở dữ liệu bằng cách ghi đè localStorage/IndexedDB. Hãy dùng Nhập bản sao lưu theo từng dự án để dữ liệu được kiểm tra ID/phiên bản và ghi vào Firestore.');
      return;
    }
    try {
      syncLockRef.current = true;
      for (const key in parsedData) {
        if (key && (key.startsWith('construction_') || key.startsWith('active_project_id'))) {
          const val = typeof parsedData[key] === 'object' ? JSON.stringify(parsedData[key]) : parsedData[key];
          const isLargeKey = [
            'material_norms', 'inventory', 'work_volumes', 'floor_plans',
            'defects', 'room_progress', 'checklist', 'crew_records', 'teams'
          ].some(b => key.includes(`construction_${b}`));

          if (isLargeKey) {
            await setAsyncItem(key, val);
          } else {
            safeSetLocalStorageItem(key, val);
          }
        }
      }
      alert('🎉 Phục hồi toàn bộ dữ liệu hệ thống từ tệp thành công! Ứng dụng sẽ tự động tải lại.');
      window.location.reload();
    } catch (err) {
      console.error('Restore all storage data error:', err);
      alert('Có lỗi xảy ra khi phục hồi dữ liệu hệ thống.');
      syncLockRef.current = false;
    }
  };

  // Google Drive Sync Up
  const handleDriveSyncUp = async (customFolderId?: string) => {
    if (FIREBASE_ONLY_RUNTIME) return { success: false, error: 'Google Drive ở chế độ chạy Firebase-only đã tắt. Drive chỉ còn dùng để đọc/chuyển đổi dữ liệu cũ.' };
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return { success: false, error: 'Chỉ ADMIN được đồng bộ/sao lưu dữ liệu dự án lên Drive.' };
    const operationProjectId = activeProjectIdRef.current || activeProjectId;
    if (!googleServerBackendAvailable) {
      setDriveSyncStatus('idle');
      return {
        success: false,
        error: 'Đồng bộ Google Drive cần backend riêng. Bản Firebase Hosting hiện chạy tĩnh nên chức năng này đang tắt.',
      };
    }
    if (switchingProjectRef.current) return { success: false, message: 'Đang chuyển dự án.' };

    try {
      setDriveSyncStatus('syncing');
      const folderId = customFolderId || '1se6PAsmGQ2hwPqUCiQoueksEFPP_YMO6';
      const localUpdatedAtStr = localStorage.getItem(getKey('construction_updated_at', operationProjectId));
      const localUpdatedAt = localUpdatedAtStr ? parseInt(localUpdatedAtStr, 10) : (lastUpdatedAt || 0);

      // Get individual backup category toggles
      const syncNorms = localStorage.getItem('construction_sync_opt_norms') !== 'false';
      const syncInventory = localStorage.getItem('construction_sync_opt_inventory') !== 'false';
      const syncWorkVolumes = localStorage.getItem('construction_sync_opt_workVolumes') !== 'false';
      const syncFloorPlans = localStorage.getItem('construction_sync_opt_floorPlans') !== 'false';
      const syncDefects = localStorage.getItem('construction_sync_opt_defects') !== 'false';
      const syncRoomProgress = localStorage.getItem('construction_sync_opt_roomProgress') !== 'false';
      const syncChecklist = localStorage.getItem('construction_sync_opt_checklist') !== 'false';
      const syncCrew = localStorage.getItem('construction_sync_opt_crew') !== 'false';

      const res = await apiFetch('/api/drive/sync-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId,
          projectId: operationProjectId,
          projectName,
          contractorName,
          inspectorName,
          ...(syncInventory ? { inventory } : {}),
          ...(syncWorkVolumes ? { workVolumes } : {}),
          ...(syncChecklist ? { checklist } : {}),
          ...(syncDefects ? { defects } : {}),
          ...(syncFloorPlans ? { floorPlans } : {}),
          ...(syncRoomProgress ? { roomProgressList } : {}),
          ...(syncNorms ? { materialNorms } : {}),
          ...(syncCrew ? { crewRecords, teams } : {}),
          updatedAt: localUpdatedAt
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setIsAuthenticated(false);
          setDriveSyncStatus('idle');
          return {
            success: false,
            error: errorData.error || 'Chưa kết nối tài khoản Google. Vui lòng kết nối tài khoản Google trong Cấu Hình Google.'
          };
        }
        throw new Error(errorData.error || 'Đăng tải lên Google Drive không thành công');
      }

      const result = await res.json();
      if (switchingProjectRef.current || activeProjectIdRef.current !== operationProjectId) {
        console.warn('[DRIVE SYNC UP CANCELLED] Project changed during sync up');
        return { success: false, message: 'Dự án đã bị thay đổi trong quá trình đăng tải Drive.' };
      }

      if (result.success) {
        setDriveSyncStatus('synced');
        const timeStr = new Date().toISOString();
        setDriveLastSyncTime(timeStr);
        localStorage.setItem(getKey('construction_drive_last_sync', operationProjectId), timeStr);
        
        // Save individual category last backup timestamps
        if (syncNorms) localStorage.setItem(getKey('construction_last_backup_norms', operationProjectId), timeStr);
        if (syncInventory) localStorage.setItem(getKey('construction_last_backup_inventory', operationProjectId), timeStr);
        if (syncWorkVolumes) localStorage.setItem(getKey('construction_last_backup_workVolumes', operationProjectId), timeStr);
        if (syncFloorPlans) localStorage.setItem(getKey('construction_last_backup_floorPlans', operationProjectId), timeStr);
        if (syncDefects) localStorage.setItem(getKey('construction_last_backup_defects', operationProjectId), timeStr);
        if (syncRoomProgress) localStorage.setItem(getKey('construction_last_backup_roomProgress', operationProjectId), timeStr);
        if (syncChecklist) localStorage.setItem(getKey('construction_last_backup_checklist', operationProjectId), timeStr);
        if (syncCrew) localStorage.setItem(getKey('construction_last_backup_crew', operationProjectId), timeStr);
        
        // Safely update ONLY image URLs converted by Drive processing (e.g. floorPlans / defects)
        // Never restore business state (inventory, workVolumes, checklist, etc.) during Sync Up to prevent race conditions
        if (result.data) {
          if (Array.isArray(result.data.floorPlans) || Array.isArray(result.data.defects)) {
            updateAppData((prev) => {
              let updatedFloorPlans = prev.floorPlans;
              let updatedDefects = prev.defects;

              if (Array.isArray(result.data.floorPlans) && prev.floorPlans.length > 0) {
                const drivePlanMap = new Map(result.data.floorPlans.map((p: any) => [p.id, p]));
                updatedFloorPlans = prev.floorPlans.map((p) => {
                  const match = drivePlanMap.get(p.id) as any;
                  if (match && match.imageUrl && match.imageUrl.startsWith('http')) {
                    return {
                      ...p,
                      imageUrl: match.imageUrl,
                      driveFileId: match.driveFileId || p.driveFileId,
                      driveUrl: match.driveUrl || p.driveUrl
                    };
                  }
                  return p;
                });
              }

              if (Array.isArray(result.data.defects) && prev.defects.length > 0) {
                const driveDefectMap = new Map(result.data.defects.map((d: any) => [d.id, d]));
                updatedDefects = prev.defects.map((d) => {
                  const match = driveDefectMap.get(d.id) as any;
                  if (match) {
                    let changes: Partial<typeof d> = {};
                    if (match.imageUrl && match.imageUrl.startsWith('http')) changes.imageUrl = match.imageUrl;
                    if (match.afterImageUrl && match.afterImageUrl.startsWith('http')) changes.afterImageUrl = match.afterImageUrl;
                    if (Object.keys(changes).length > 0) return { ...d, ...changes };
                  }
                  return d;
                });
              }

              return {
                ...prev,
                floorPlans: updatedFloorPlans,
                defects: updatedDefects
              };
            });
          }
        }

        return { success: true, message: result.message };
      } else {
        throw new Error(result.error || 'Lỗi lưu Drive không xác định');
      }
    } catch (err: any) {
      console.warn('Drive Auto Sync Up Warning:', err.message);
      setDriveSyncStatus('error');
      return { success: false, error: err.message };
    }
  };

  const handleDriveSyncUpAll = async (customFolderId?: string) => {
    if (FIREBASE_ONLY_RUNTIME) return { success: false, error: 'Google Drive runtime đã tắt trong Firebase-only. Chỉ migration legacy được phép đọc Drive.' };
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return { success: false, error: 'Chỉ ADMIN được sao lưu toàn bộ dự án lên Drive.' };
    if (!googleServerBackendAvailable) {
      return {
        success: false,
        error: 'Đồng bộ Google Drive cần backend riêng. Bản Firebase Hosting hiện chạy tĩnh nên chức năng này đang tắt.',
      };
    }

    try {
      const folderId = customFolderId || '1se6PAsmGQ2hwPqUCiQoueksEFPP_YMO6';
      const allData = await buildAllProjectsBackupObject();

      const res = await apiFetch('/api/drive/sync-up-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId, allData }),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setIsAuthenticated(false);
          return {
            success: false,
            error: errorData.error || 'Chưa kết nối tài khoản Google. Vui lòng kết nối tài khoản Google trong mục Cấu Hình Google.'
          };
        }
        console.warn('Drive Sync Up All Notice:', errorData);
        throw new Error(errorData.error || `Không thể tải toàn bộ dữ liệu lên (trạng thái: ${res.status})`);
      }
      const result = await res.json();
      if (result.success) return { success: true, message: result.message };
      else throw new Error(result.error);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const handleDriveSyncDownAll = async (customFolderId?: string) => {
    if (FIREBASE_ONLY_RUNTIME) return { success: false, error: 'Khôi phục/đồng bộ Drive hai chiều đã tắt. Dùng Nhập bản sao lưu thủ công hoặc chuyển đổi dữ liệu cũ có kiểm chứng.' };
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return { success: false, error: 'Chỉ ADMIN được phục hồi toàn bộ dự án từ Drive.' };
    if (!googleServerBackendAvailable) {
      return {
        success: false,
        error: 'Đồng bộ Google Drive cần backend riêng. Bản Firebase Hosting hiện chạy tĩnh nên chức năng này đang tắt.',
      };
    }

    try {
      const folderId = customFolderId || '1se6PAsmGQ2hwPqUCiQoueksEFPP_YMO6';
      const res = await apiFetch('/api/drive/sync-down-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId }),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setIsAuthenticated(false);
          return {
            success: false,
            error: errorData.error || 'Chưa kết nối tài khoản Google. Vui lòng kết nối tài khoản Google.'
          };
        }
        throw new Error('Không thể tải toàn bộ dữ liệu xuống.');
      }
      const result = await res.json();
      if (result.success && result.found && result.data) {
        await restoreAllProjectsBackupObject(result.data);
        window.location.reload();
        return { success: true, message: result.message };
      }
      return { success: false, error: result.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // Local All File Link
  const handleLinkLocalAllFile = async () => {
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) { alert('Chỉ ADMIN được liên kết tệp sao lưu toàn bộ dự án.'); return; }
    try {
      if (isAndroidAutoSaveAvailable()) {
        if (!hasAndroidAutoSaveFolder()) {
          await pickAndroidAutoSaveFolder();
        }
        const allData = await buildAllProjectsBackupObject();
        const jsonStr = JSON.stringify(allData, null, 2);
        const fileName = getAllAutoSaveFileName();
        await saveTextFileToAndroidAutoFolder(jsonStr, fileName);

        localStorage.setItem(ANDROID_ALL_AUTOSAVE_ENABLED_KEY, 'true');
        const folderName = getAndroidAutoSaveFolderName();
        const displayName = folderName ? `${folderName}/${fileName}` : fileName;
        setLocalAllFileHandle(makeAndroidAutoSaveHandle('ALL', displayName));
        setLocalAllFileName(displayName);
        setLocalAllSyncPermissionNeeded(false);
        setLocalAllSyncStatus('synced');
        lastSavedLocalAllSnapshotRef.current = jsonStr;
        hasUnsavedAllBackupChangesRef.current = false;
        alert(`Đã liên kết thư mục tự động lưu JSON trên Android: ${displayName}`);
        return;
      }
      if (window.self !== window.top) {
        alert(
          `⚠️ Không thể sử dụng tính năng liên kết tệp trực tiếp trong khung xem trước.\n` +
          `Hãy "Mở trong Tab Mới" để chạy ứng dụng độc lập.`
        );
        return;
      }
      if (!('showSaveFilePicker' in window)) {
        alert('Trình duyệt không hỗ trợ. Hãy dùng Chrome mới nhất.');
        return;
      }
      const opt = {
        suggestedName: `[Toan_Bo_Du_An]_Backup.json`,
        types: [{ description: 'JSON Backup', accept: { 'application/json': ['.json'] } }],
      };
      const handle = await (window as any).showSaveFilePicker(opt);
      if (handle) {
        const file = await handle.getFile();
        const allData = await buildAllProjectsBackupObject();
        const jsonStr = JSON.stringify(allData, null, 2);
        if (file.size === 0) {
          const writable = await handle.createWritable();
          await writable.write(jsonStr);
          await writable.close();
        }
        await saveFileHandle(handle, 'ALL');
        setLocalAllFileHandle(handle);
        setLocalAllFileName(handle.name);
        setLocalAllSyncPermissionNeeded(false);

        lastSavedLocalAllSnapshotRef.current = jsonStr;
        setLocalAllSyncStatus('synced');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') console.error('Link file error:', err);
    }
  };

  const handleUnlinkLocalAllFile = async () => {
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return;
    if (isAndroidAutoSaveHandle(localAllFileHandle)) {
      localStorage.removeItem(ANDROID_ALL_AUTOSAVE_ENABLED_KEY);
      setLocalAllFileHandle(null);
      setLocalAllFileName('');
      setLocalAllSyncStatus('idle');
      setLocalAllSyncPermissionNeeded(false);
      return;
    }
    await removeFileHandle('ALL');
    setLocalAllFileHandle(null);
    setLocalAllFileName('');
    setLocalAllSyncStatus('idle');
    setLocalAllSyncPermissionNeeded(false);
  };

  const handleRequestLocalAllFilePermission = async () => {
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return;
    if (!localAllFileHandle) return;
    try {
      if (isAndroidAutoSaveHandle(localAllFileHandle)) {
        if (!hasAndroidAutoSaveFolder()) {
          await pickAndroidAutoSaveFolder();
        }
        setLocalAllSyncPermissionNeeded(false);
        setLocalAllSyncStatus('saving');
        const allData = await buildAllProjectsBackupObject();
        const jsonStr = JSON.stringify(allData, null, 2);
        await saveTextFileToAndroidAutoFolder(jsonStr, getAllAutoSaveFileName());
        lastSavedLocalAllSnapshotRef.current = jsonStr;
        hasUnsavedAllBackupChangesRef.current = false;
        setLocalAllSyncStatus('synced');
        return;
      }
      const options = { mode: 'readwrite' as const };
      const permission = await localAllFileHandle.requestPermission(options);
      if (permission === 'granted') {
        setLocalAllSyncPermissionNeeded(false);
        setLocalAllSyncStatus('saving');
        const writable = await localAllFileHandle.createWritable();
        const allData = await buildAllProjectsBackupObject();
        await writable.write(JSON.stringify(allData, null, 2));
        await writable.close();
        setLocalAllSyncStatus('synced');
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Google Drive Sync Down
  const handleDriveSyncDown = async (customFolderId?: string, forceOverwrite = false) => {
    if (FIREBASE_ONLY_RUNTIME) return { success: false, error: 'Drive sync-down runtime đã tắt trong Firebase-only. Drive legacy không còn là nguồn realtime.' };
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return { success: false, error: 'Chỉ ADMIN được phục hồi dữ liệu dự án từ Drive.' };
    if (syncLockRef.current || switchingProjectRef.current) return { success: false, message: 'Hệ thống đang đồng bộ dữ liệu.' };
    if (!googleServerBackendAvailable) {
      setDriveSyncStatus('idle');
      return {
        success: false,
        error: 'Đồng bộ Google Drive cần backend riêng. Bản Firebase Hosting hiện chạy tĩnh nên chức năng này đang tắt.',
      };
    }
    const operationProjectId = activeProjectIdRef.current || activeProjectId;

    try {
      syncLockRef.current = true;
      setDriveSyncStatus('syncing');
      const folderId = customFolderId || '1se6PAsmGQ2hwPqUCiQoueksEFPP_YMO6';

      const res = await apiFetch('/api/drive/sync-down', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId, projectId: operationProjectId }),
      });

      if (!res.ok) {
        throw new Error('Không thể tải file đồng bộ từ Google Drive');
      }

      const result = await res.json();
      if (switchingProjectRef.current || activeProjectIdRef.current !== operationProjectId) {
        console.warn('[DRIVE SYNC DOWN CANCELLED] Project changed during sync down');
        return { success: false, message: 'Dự án đã thay đổi trong khi tải Drive.' };
      }

      if (result.success && result.found && result.data) {
        const remoteData = result.data;
        if (remoteData.projectId && remoteData.projectId !== operationProjectId) {
          throw new Error(`Dữ liệu Drive (${remoteData.projectId}) không thuộc dự án hiện tại (${operationProjectId})`);
        }
        const remoteUpdatedAt = remoteData.updatedAt || 0;
        const localUpdatedAt = parseInt(localStorage.getItem(getKey('construction_updated_at', operationProjectId)) || '0', 10);

        if (forceOverwrite || remoteUpdatedAt > localUpdatedAt) {
          const pid = operationProjectId;
          if (activeProjectIdRef.current === pid) {
            if (remoteData.projectName) setProjectName(remoteData.projectName);
            if (remoteData.contractorName) setContractorName(remoteData.contractorName);
            if (remoteData.inspectorName !== undefined) setInspectorName(remoteData.inspectorName);
            if (remoteData.projectLocation !== undefined) setProjectLocation(remoteData.projectLocation || '');
            setLastUpdatedAt(remoteUpdatedAt);
          }
          if (remoteData.projectName) {
            safeSetLocalStorageItem(getKey('construction_project_name', pid), remoteData.projectName);
            try {
              const projsStr = localStorage.getItem('construction_projects');
              if (projsStr) {
                const projs = JSON.parse(projsStr);
                const pIdx = projs.findIndex((p: any) => p.id === pid);
                if (pIdx >= 0 && projs[pIdx].name !== remoteData.projectName) {
                  projs[pIdx].name = remoteData.projectName;
                  localStorage.setItem('construction_projects', JSON.stringify(projs));
                }
              }
            } catch (_) {}
          }
          if (remoteData.contractorName) safeSetLocalStorageItem(getKey('construction_contractor', pid), remoteData.contractorName);
          if (remoteData.inspectorName !== undefined) safeSetLocalStorageItem(getKey('construction_inspector', pid), remoteData.inspectorName || '');
          if (remoteData.projectLocation !== undefined) safeSetLocalStorageItem(getKey('construction_project_location', pid), remoteData.projectLocation || '');

          const nextPresent = {
            materialNorms: Array.isArray(remoteData.materialNorms) ? remoteData.materialNorms : present.materialNorms,
            inventory: Array.isArray(remoteData.inventory) ? remoteData.inventory : present.inventory,
            workVolumes: Array.isArray(remoteData.workVolumes) ? remoteData.workVolumes : present.workVolumes,
            floorPlans: Array.isArray(remoteData.floorPlans) ? remoteData.floorPlans : present.floorPlans,
            defects: Array.isArray(remoteData.defects) ? remoteData.defects : present.defects,
            roomProgressList: Array.isArray(remoteData.roomProgressList) ? remoteData.roomProgressList : present.roomProgressList,
            checklist: Array.isArray(remoteData.checklist) ? remoteData.checklist : present.checklist,
            crewRecords: Array.isArray(remoteData.crewRecords) ? remoteData.crewRecords : present.crewRecords,
            teams: Array.isArray(remoteData.teams) ? remoteData.teams : present.teams,
          };

          await Promise.all([
            setAsyncItem(getKey('construction_material_norms', pid), nextPresent.materialNorms),
            setAsyncItem(getKey('construction_inventory', pid), nextPresent.inventory),
            setAsyncItem(getKey('construction_work_volumes', pid), nextPresent.workVolumes),
            setAsyncItem(getKey('construction_floor_plans', pid), nextPresent.floorPlans),
            setAsyncItem(getKey('construction_defects', pid), nextPresent.defects),
            setAsyncItem(getKey('construction_room_progress', pid), nextPresent.roomProgressList),
            setAsyncItem(getKey('construction_checklist', pid), nextPresent.checklist),
            setAsyncItem(getKey('construction_crew_records', pid), nextPresent.crewRecords),
            setAsyncItem(getKey('construction_teams', pid), nextPresent.teams)
          ]);

          if (activeProjectIdRef.current === pid) {
            setPresent(nextPresent);
          }

          if (Array.isArray(remoteData.teams)) {
            localStorage.setItem(getKey('construction_teams', pid), JSON.stringify(remoteData.teams));
          }

          const timeStr = formatDateTime(remoteUpdatedAt || Date.now());
          setDriveLastSyncTime(timeStr);
          localStorage.setItem(getKey('construction_drive_last_sync', pid), timeStr);
          localStorage.setItem(getKey('construction_updated_at', pid), String(remoteUpdatedAt));
          
          // Save all individual category last backup timestamps
          localStorage.setItem(getKey('construction_last_backup_norms', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_inventory', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_workVolumes', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_floorPlans', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_defects', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_roomProgress', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_checklist', pid), timeStr);
          localStorage.setItem(getKey('construction_last_backup_crew', pid), timeStr);
          setDriveSyncStatus('synced');
          return { success: true, updated: true, message: 'Đã tải và khôi phục dữ liệu mới nhất từ Drive!' };
        } else if (remoteUpdatedAt < localUpdatedAt) {
          // Local is newer - auto push to cloud
          setDriveSyncStatus('synced');
          if (autoSyncEnabled) {
            syncLockRef.current = false;
            await handleDriveSyncUp(folderId);
            syncLockRef.current = true;
          }
          return { success: true, updated: false, message: 'Thiết bị hiện tại mới nhất, đã đẩy lên Drive.' };
        } else {
          setDriveSyncStatus('synced');
          return { success: true, updated: false, message: 'Dữ liệu thiết bị đã trùng khớp hoàn toàn.' };
        }
      } else {
        // No backup file yet, perform a first upload if enabled
        if (autoSyncEnabled) {
          syncLockRef.current = false;
          await handleDriveSyncUp(folderId);
          syncLockRef.current = true;
        }
        setDriveSyncStatus('idle');
        return { success: false, found: false, message: result.message || 'Chưa tìm thấy dữ liệu sao lưu.' };
      }
    } catch (err: any) {
      console.error('Drive Auto Sync Down Error:', err);
      setDriveSyncStatus('error');
      return { success: false, error: err.message };
    } finally {
      setTimeout(() => {
        syncLockRef.current = false;
      }, 500);
    }
  };

  // Check auth and auto sync on mount
  useEffect(() => {
    if (!isHydrated) return;
    if (!googleServerBackendAvailable) return;
    const checkAuthAndAutoSync = async () => {
      try {
        const res = await apiFetch('/api/auth/status');
        if (res.ok) {
          const authData = await res.json();
          if (authData.authenticated) {
            setIsAuthenticated(true);
            if (!FIREBASE_ONLY_RUNTIME && autoSyncEnabled) {
              await handleDriveSyncDown(undefined, false);
            }
          }
        }
      } catch (err) {
        console.warn('Authentication status query warning:', err);
      }
    };
    checkAuthAndAutoSync();
  }, [isHydrated]);

  // Debounced auto-save to Google Drive & Cloud on local changes (using Subcollection Diffs)
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing) return;
    if (!isProjectRoleResolved) return;
    if (!projectRoleAllowed) return;
    if (projectRoleSource !== 'cloud' && projectRoleSource !== 'offline-cache') return;
    if (!canEditProjectData(currentUserRole)) return;
    if (syncLockRef.current || switchingProjectRef.current || undoCloudBusyRef.current || crewAutoTeamCloudBusyRef.current) return;
    if (!cloudUserKey) return;

    // Online writes wait for the full 9-dataset bootstrap. Offline writes are different:
    // once the project was hydrated from Firestore cache OR an identity-bound verified
    // snapshot and the exact user+project role lease is verified, mutations must enter
    // Firestore persistence immediately. Snapshot mode uses lastSyncedPresentRef as its
    // baseline so only user diffs are queued, never the whole last-known-good snapshot.
    const canQueueOfflineFirestoreWrite = FIREBASE_ONLY_RUNTIME
      && !isOnline
      && (projectRoleSource === 'offline-cache' || projectRoleSource === 'cloud')
      && (businessDataSource === 'firestore-cache' || businessDataSource === 'cloud' || businessDataSource === 'verified-offline-snapshot');
    const canWriteOnline = isOnline && projectRoleSource === 'cloud' && cloudInitialReady;
    if (!canWriteOnline && !canQueueOfflineFirestoreWrite) return;

    const projectIdForThisSave = activeProjectId;
    const crewAutoTeamEpochAtSchedule = crewAutoTeamCloudEpochRef.current;
    const priorityRevisionAtSchedule = priorityCloudSyncRevisionRef.current;
    const hasPriorityRealtimeChange = priorityRevisionAtSchedule > flushedPriorityCloudSyncRevisionRef.current;
    const cloudSaveDelayMs = canQueueOfflineFirestoreWrite ? 0 : (hasPriorityRealtimeChange ? 300 : 6000);

    if (hasPriorityRealtimeChange) {
      setDataCloudStatus({ phase: 'syncing', message: 'Đang đồng bộ thay đổi quan trọng...' });
    }

    let roomRecoveryEffectDisposed=false;
    const timer = setTimeout(async () => {
      if(roomRecoveryEnqueueBusyRef.current){roomRecoveryRescheduleRef.current=true;return;}
      if (!syncLockRef.current && !switchingProjectRef.current && !undoCloudBusyRef.current && !crewAutoTeamCloudBusyRef.current && crewAutoTeamEpochAtSchedule===crewAutoTeamCloudEpochRef.current && activeProjectIdRef.current === projectIdForThisSave) {
        if (!FIREBASE_ONLY_RUNTIME && autoSyncEnabled && googleServerBackendAvailable) {
          handleDriveSyncUp().catch(err => console.warn('Auto drive sync warning:', err));
        }
        
        // Realtime Cloud Auto Save (Subcollections)
        try {
          const activeId = projectIdForThisSave;
          
          // Compute added/modified and deleted diffs relative to lastSyncedPresentRef
          const prev = lastSyncedPresentRef.current || {
            materialNorms: [], inventory: [], workVolumes: [], floorPlans: [],
            defects: [], roomProgressList: [], checklist: [], crewRecords: [], teams: []
          };
          
          const keys = REALTIME_STATE_KEYS as (keyof AppData)[];

          const addedOrModified: Record<string, any[]> = {};
          const deletedIds: Record<string, Array<{ id: string; deletedAt: number; revision: number }>> = {};
          let hasChanges = false;

          for (const k of keys) {
            const prevList = prev[k] || [];
            const nextList = present[k] || [];
            const cloudName = STATE_KEY_TO_CLOUD_NAME[k as keyof typeof STATE_KEY_TO_CLOUD_NAME];

            const prevMap = new Map<string, any>();
            prevList.forEach((item: any) => {
              if (item && item.id) prevMap.set(item.id, item);
            });

            const nextMap = new Map<string, any>();
            const addedList: any[] = [];
            nextList.forEach((item: any) => {
              if (!item || !item.id) return;
              nextMap.set(item.id, item);
              const prevItem = prevMap.get(item.id);
              if (!prevItem || Number(prevItem.updatedAt || 0) !== Number(item.updatedAt || 0)) {
                // Ensure item has updatedAt so conflict reconciliation knows which is newer
                const updatedItem = {
                  ...item,
                  updatedAt: item.updatedAt || Date.now()
                };
                addedList.push(updatedItem);
              }
            });

            const deleted: Array<{ id: string; deletedAt: number; revision: number }> = [];
            prevList.forEach((item: any) => {
              if (item && item.id && !nextMap.has(item.id)) {
                // Preserve the timestamp of the actual user delete. Reconnect time must
                // never become the tombstone time, otherwise an old offline device can
                // make a stale deletion appear newer than a legitimate Cloud edit.
                const deletedAt = Number(localTombstonesRef.current[`${String(k)}_${String(item.id)}`] || item.deletedAt || item.updatedAt || Date.now());
                deleted.push({
                  id: String(item.id),
                  deletedAt,
                  revision: Math.max(Number(item.revision || 0) + 1, 1),
                });
              }
            });

            if (addedList.length > 0) {
              addedOrModified[cloudName] = addedList;
              hasChanges = true;
            }
            if (deleted.length > 0) {
              deletedIds[cloudName] = deleted;
              hasChanges = true;
            }
          }

          const metadataChanged = !lastSyncedMetadataRef.current ||
            lastSyncedMetadataRef.current.projectName !== projectName ||
            lastSyncedMetadataRef.current.contractorName !== contractorName ||
            lastSyncedMetadataRef.current.inspectorName !== inspectorName ||
            lastSyncedMetadataRef.current.projectLocation !== projectLocation;

          if (hasChanges || metadataChanged || !lastSyncedPresentRef.current) {
            // Save metadata and only changed records
            const snapshotForSave = present;
            const pushActor=getCurrentRealFirebaseUser();
            const pushIntentSnapshot=pushActor?pushIntentRegistryRef.current.collect(activeId,pushActor.uid,addedOrModified):undefined;

            if (canQueueOfflineFirestoreWrite) {
              const enqueue=()=>queueProjectDiffsToFirestoreOffline(activeId, projectName, contractorName, inspectorName, projectLocation, {
                addedOrModified,
                deletedIds
              }, {
                touchProjectMetadata: currentUserRole === 'ADMIN' && (metadataChanged || !lastSyncedPresentRef.current),
                allowFinancialWrites: currentUserRole === 'ADMIN',
                pushIntentScope:pushIntentSnapshot,
              });
              let queued:ReturnType<typeof enqueue>;
              if(hasRoomRecoveryDiff({addedOrModified,deletedIds})){
                const uid=getCurrentRealFirebaseUser()?.uid;
                const sameScope=()=>!!uid&&cloudUserKey.split(':')[0]===uid&&getCurrentRealFirebaseUser()?.uid===uid&&activeProjectIdRef.current===activeId&&!switchingProjectRef.current;
                const stillCurrent=()=>sameScope()&&!roomRecoveryEffectDisposed&&!syncLockRef.current&&!undoCloudBusyRef.current&&!crewAutoTeamCloudBusyRef.current&&crewAutoTeamEpochAtSchedule===crewAutoTeamCloudEpochRef.current;
                if(!uid||!sameScope())throw Error('Chưa xác minh đúng tài khoản lưu bản phục hồi.');
                roomRecoveryEnqueueBusyRef.current=true;
                try{
                  queued=await queueRoomWriteWithRecovery({projectId:activeId,uid},{
                    diffs:{addedOrModified,deletedIds},context:{projectName,contractorName,inspectorName,projectLocation,touchMetadata:metadataChanged}
                  },stillCurrent,enqueue);
                }finally{
                  roomRecoveryEnqueueBusyRef.current=false;
                  if(roomRecoveryRescheduleRef.current){roomRecoveryRescheduleRef.current=false;setCloudDataRetryTick(tick=>tick+1);}
                }
                if(!sameScope())return;
              }else queued=enqueue();

              if (queued.queuedRecords > 0 || metadataChanged) {
                // Advance the local diff baseline after the SDK accepts the mutations into
                // its persistence layer. This prevents repeatedly enqueuing the same local
                // revision while offline; server rejection is reconciled by realtime later.
                lastSyncedPresentRef.current = snapshotForSave;
                lastSyncedMetadataRef.current = { projectName, contractorName, inspectorName, projectLocation };
                flushedPriorityCloudSyncRevisionRef.current = Math.max(flushedPriorityCloudSyncRevisionRef.current, priorityRevisionAtSchedule);
                if (queued.queuedRecords > 0) adjustFirestorePendingWriteCount(queued.queuedRecords);
                setDataCloudStatus({
                  phase: 'syncing',
                  message: queued.queuedRecords > 0
                    ? `Ngoại tuyến · ${queued.queuedRecords} thay đổi đã vào hàng chờ Firestore.`
                    : 'Ngoại tuyến · thay đổi cấu hình đã vào hàng chờ Firestore.',
                });

                if (queued.commitPromises.length > 0) {
                  void Promise.allSettled(queued.commitPromises).then((results) => {
                    adjustFirestorePendingWriteCount(-queued.queuedRecords);
                    if (switchingProjectRef.current || activeProjectIdRef.current !== activeId) return;
                    const rejected = results.filter((result) => result.status === 'rejected');
                    if (rejected.length > 0) {
                      const firstReason: any = (rejected[0] as PromiseRejectedResult).reason;
                      const code = String(firstReason?.code || '');
                      setDataCloudStatus({
                        phase: code === 'permission-denied' ? 'conflict' : 'error',
                        message: code === 'permission-denied'
                          ? 'Thay đổi chờ ngoại tuyến bị Rules (quy tắc)/revision (phiên bản) từ chối. Dữ liệu Cloud mới hơn sẽ được đồng bộ thời gian thực để hòa giải; không tự ghi đè.'
                          : `Có thay đổi chờ ngoại tuyến không gửi được: ${firstReason?.message || String(firstReason)}`,
                      });
                    } else if (firestorePendingWriteCountRef.current === 0) {
                      setDataCloudStatus({ phase: 'synced', lastSyncAt: Date.now(), message: 'Các thay đổi ngoại tuyến đã được Firebase xác nhận.' });
                    }
                  });
                }
              }
              return;
            }

            queueCloudSave(async () => {
              await saveProjectDiffsToCloud(activeId, projectName, contractorName, inspectorName, projectLocation, {
                addedOrModified,
                deletedIds
              }, {
                touchProjectMetadata: currentUserRole === 'ADMIN' && (metadataChanged || !lastSyncedPresentRef.current),
                allowRootMetadataWrite: currentUserRole === 'ADMIN',
                allowFinancialWrites: currentUserRole === 'ADMIN',
                rootTouchIntervalMs: 60000,
                auditDetailLimit: 20,
                pushIntentScope:pushIntentSnapshot,
              });
              // A single FIFO queue prevents an older request finishing after a newer one.
              if (!switchingProjectRef.current && activeProjectIdRef.current === activeId) {
                lastSyncedPresentRef.current = snapshotForSave;
                lastSyncedMetadataRef.current = { projectName, contractorName, inspectorName, projectLocation };
                flushedPriorityCloudSyncRevisionRef.current = Math.max(flushedPriorityCloudSyncRevisionRef.current, priorityRevisionAtSchedule);
                cloudDataRetryAttemptRef.current = 0;
                if (cloudDataRetryTimerRef.current !== null) {
                  window.clearTimeout(cloudDataRetryTimerRef.current);
                  cloudDataRetryTimerRef.current = null;
                }
                setDataCloudStatus({ phase: 'synced', lastSyncAt: Date.now() });
              }
            }).catch(err => {
              console.warn('Cloud auto save notice:', err);
              if (!switchingProjectRef.current && activeProjectIdRef.current === activeId) {
                const errorCode = String((err as any)?.code || '');
                const errorMessage = err instanceof Error ? err.message : 'Không thể đồng bộ dữ liệu lên Firebase.';
                const looksLikeConflict = errorCode === 'permission-denied' && canEditProjectData(currentUserRole);
                setDataCloudStatus({
                  phase: looksLikeConflict ? 'conflict' : 'error',
                  message: looksLikeConflict
                    ? 'Có xung đột revision hoặc Rules từ chối bản ghi cũ. Ứng dụng giữ dữ liệu Cloud mới hơn và chờ realtime hòa giải.'
                    : errorMessage
                });
                const shouldRetry = typeof navigator === 'undefined' || navigator.onLine;
                if (shouldRetry && errorCode !== 'permission-denied' && cloudDataRetryTimerRef.current === null) {
                  const attempt = Math.min(5, cloudDataRetryAttemptRef.current + 1);
                  cloudDataRetryAttemptRef.current = attempt;
                  const delay = Math.min(20000, 1500 * Math.pow(2, attempt - 1));
                  cloudDataRetryTimerRef.current = window.setTimeout(() => {
                    cloudDataRetryTimerRef.current = null;
                    if (!switchingProjectRef.current && activeProjectIdRef.current === activeId) {
                      setCloudDataRetryTick((tick) => tick + 1);
                    }
                  }, delay);
                }
              }
            });
          }
        } catch (e) {
          console.warn('Cloud auto save exception:', e);
          if(!roomRecoveryEffectDisposed&&activeProjectIdRef.current===projectIdForThisSave&&!switchingProjectRef.current)
            setDataCloudStatus({phase:'error',message:e instanceof Error?e.message:'Không thể đưa thay đổi vào hàng chờ.'});
        }
      }
    }, cloudSaveDelayMs); // V6.2.25: Defect/crew priority flush 300ms; other edits retain 6s batching.

    return () => {roomRecoveryEffectDisposed=true;clearTimeout(timer);};
  }, [present, projectName, contractorName, inspectorName, projectLocation, autoSyncEnabled, isHydrated, isLoadingProject, isRestoring, isInitializing, activeProjectId, cloudUserKey, cloudInitialReady, currentUserRole, isProjectRoleResolved, cloudDataRetryTick, isOnline, projectRoleSource, projectRoleAllowed, businessDataSource]);

  // A rejected stale revision is expected to be resolved by the realtime listener.
  // Do not leave Health Center permanently red after the authoritative Cloud state has
  // fully reconciled and there are no local/pending writes left.
  useEffect(() => {
    if (dataCloudStatus.phase !== 'conflict') return;
    if (!cloudInitialReady || !isProjectRoleResolved || !projectRoleAllowed) return;
    if (syncDiagnosticPendingData !== 0 || syncDiagnosticPendingMetadata !== 0 || firestorePendingWriteCount !== 0) return;
    const projectId = activeProjectId;
    const timer = window.setTimeout(() => {
      if (activeProjectIdRef.current !== projectId) return;
      if (firestorePendingWriteCountRef.current !== 0) return;
      setDataCloudStatus({
        phase: 'synced',
        lastSyncAt: Date.now(),
        message: 'Realtime đã hòa giải xung đột; dữ liệu Cloud hiện tại đã được giữ nguyên.',
      });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [dataCloudStatus.phase, cloudInitialReady, isProjectRoleResolved, projectRoleAllowed, syncDiagnosticPendingData, syncDiagnosticPendingMetadata, firestorePendingWriteCount, activeProjectId]);

  // Local File Auto-Save Debounced Effect
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring) return;
    if (!localFileHandle) return;
    if (syncLockRef.current) return;
    if (!hasUserEditedSinceHydrateRef.current) return;

    const timer = setTimeout(async () => {
      try {
        const jsonString = await buildSingleProjectBackupJson();

        // Skip writing if data has not changed since link / last save
        if (jsonString === lastSavedLocalSnapshotRef.current) {
          setLocalSyncStatus('synced');
          setLocalSyncPermissionNeeded(false);
          return;
        }

        if (isAndroidAutoSaveHandle(localFileHandle)) {
          if (!hasAndroidAutoSaveFolder()) {
            setLocalSyncPermissionNeeded(true);
            setLocalSyncStatus('idle');
            return;
          }
          setLocalSyncStatus('saving');
          await saveTextFileToAndroidAutoFolder(jsonString, getSingleAutoSaveFileName());
          lastSavedLocalSnapshotRef.current = jsonString;
          setLocalSyncStatus('synced');
          setLocalSyncPermissionNeeded(false);
          return;
        }

        const options = { mode: 'readwrite' as const };
        const permissionStatus = await localFileHandle.queryPermission(options);
        
        if (permissionStatus !== 'granted') {
          setLocalSyncPermissionNeeded(true);
          setLocalSyncStatus('idle');
          return;
        }

        setLocalSyncStatus('saving');
        const writable = await localFileHandle.createWritable();

        await writable.write(jsonString);
        await writable.close();
        lastSavedLocalSnapshotRef.current = jsonString;
        setLocalSyncStatus('synced');
        setLocalSyncPermissionNeeded(false);
      } catch (err) {
        console.error('Error auto-saving to local file:', err);
        setLocalSyncStatus('error');
      }
    }, 2000); // 2 seconds debounce for local file updates

    return () => clearTimeout(timer);
  }, [localFileHandle, present, projectName, contractorName, inspectorName, projectLocation, lastUpdatedAt, activeProjectId]);

  const saveAutoSaveVersion = async (allData: any, ownerUid?: string) => {
    try {
      const now = Date.now();
      const dateObj = new Date(now);
      
      const year = dateObj.getFullYear();
      const month = dateObj.getMonth() + 1; // 1-12
      const date = dateObj.getDate();
      const hour = dateObj.getHours();

      // Get week number
      const tempDate = new Date(dateObj.getTime());
      tempDate.setHours(0, 0, 0, 0);
      tempDate.setDate(tempDate.getDate() + 3 - (tempDate.getDay() + 6) % 7);
      const week1 = new Date(tempDate.getFullYear(), 0, 4);
      const weekNum = 1 + Math.round(((tempDate.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);

      const hourKey = `${year}-${month}-${date} H${hour}`;
      const dayKey = `${year}-${month}-${date}`;
      const weekKey = `${year}-W${weekNum}`;
      const monthKey = `${year}-${month}`;

      if(ownerUid && getCurrentRealFirebaseUser()?.uid!==ownerUid)throw Error('Phiên đăng nhập đã đổi.');
      const projectId=ownerUid?allData.project?.id:undefined;
      const scopedVersions=ownerUid?autosaveVersions.filter(v=>v.ownerUid===ownerUid&&v.projectId===projectId):autosaveVersions;
      // Check if we already have backups for these keys in our history
      const hasHour = scopedVersions.some(v => v.hourKey === hourKey);
      const hasDay = scopedVersions.some(v => v.dayKey === dayKey);
      const hasWeek = scopedVersions.some(v => v.weekKey === weekKey);
      const hasMonth = scopedVersions.some(v => v.monthKey === monthKey);

      let typeLabel = 'Thủ Công';
      let tag: 'hourly' | 'daily' | 'weekly' | 'monthly' | 'manual' = 'manual';

      if (!hasMonth) {
        tag = 'monthly';
        typeLabel = 'Theo Tháng';
      } else if (!hasWeek) {
        tag = 'weekly';
        typeLabel = 'Theo Tuần';
      } else if (!hasDay) {
        tag = 'daily';
        typeLabel = 'Theo Ngày';
      } else if (!hasHour) {
        tag = 'hourly';
        typeLabel = 'Theo Giờ';
      } else {
        const lastVer = scopedVersions[0];
        if (lastVer && (now - lastVer.timestamp < 10 * 60 * 1000)) {
          // Less than 10 mins ago, let's skip to save space
          return;
        }
        tag = 'hourly';
        typeLabel = 'Theo Giờ';
      }

      // Read max versions from localStorage (default 15)
      const maxStr = localStorage.getItem('construction_max_autosave_versions') || '15';
      const maxVersions = parseInt(maxStr, 10) || 15;

      let statsText = '';
      try {
        const rawPresent = allData['construction_present'] || allData[getKey('construction_present')];
        if (rawPresent) {
          const pres = JSON.parse(rawPresent);
          const checklistCount = Array.isArray(pres.checklist) ? pres.checklist.length : 0;
          const defectCount = Array.isArray(pres.defects) ? pres.defects.length : 0;
          const volCount = Array.isArray(pres.workVolumes) ? pres.workVolumes.length : 0;
          statsText = `${checklistCount} tiêu chí, ${defectCount} lỗi, ${volCount} khối lượng`;
        }
      } catch (e) {
        statsText = 'Dữ liệu dự án';
      }

      const newVersion: BackupVersion = {
        id: `ver_${now}_${Math.random().toString(36).substr(2, 5)}`,
        timestamp: now,
        type: tag,
        typeLabel,
        ...(ownerUid?{ownerUid,projectId,backupType:'single-project' as const}:{}),
        hourKey,
        dayKey,
        weekKey,
        monthKey,
        stats: statsText,
        projectName: projectName || 'Dự án hiện tại',
        data: allData
      };

      await saveBackupVersion(newVersion, maxVersions);
      setAutosaveVersions(await getAllBackupVersions());
    } catch (err) {
      console.error('Error saving autosave version history:', err);
      if(ownerUid)throw err;
    }
  };

  const handleCreateManualBackup = async () => {
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) { alert('Chỉ ADMIN được tạo điểm backup thủ công.'); return; }
    try {
      const actor=FIREBASE_ONLY_RUNTIME?getCurrentRealFirebaseUser():null;
      const allData = await buildAllProjectsBackupObject();
      if(FIREBASE_ONLY_RUNTIME && (!actor||getCurrentRealFirebaseUser()?.uid!==actor.uid))throw Error('Phiên đăng nhập đã đổi.');
      const now = Date.now();
      
      let statsText = '';
      try {
        const rawPresent = allData['construction_present'] || allData[getKey('construction_present')];
        if (rawPresent) {
          const pres = JSON.parse(rawPresent);
          const checklistCount = Array.isArray(pres.checklist) ? pres.checklist.length : 0;
          const defectCount = Array.isArray(pres.defects) ? pres.defects.length : 0;
          const volCount = Array.isArray(pres.workVolumes) ? pres.workVolumes.length : 0;
          statsText = `${checklistCount} tiêu chí, ${defectCount} lỗi, ${volCount} khối lượng`;
        }
      } catch (e) {
        statsText = 'Dữ liệu thủ công';
      }

      const maxStr = localStorage.getItem('construction_max_autosave_versions') || '15';
      const maxVersions = parseInt(maxStr, 10) || 15;

      const newVersion: BackupVersion = {
        id: `ver_${now}_manual_${Math.random().toString(36).slice(2,8)}`,
        timestamp: now,
        type: 'manual',
        typeLabel: 'Thủ Công (Bút bấm)',
        ...(actor?{ownerUid:actor.uid,backupType:'full-system' as const}:{}),
        stats: statsText,
        projectName: projectName || 'Dự án hiện tại',
        data: allData
      };

      await saveBackupVersion(newVersion, maxVersions);
      setAutosaveVersions(await getAllBackupVersions());

      if (!FIREBASE_ONLY_RUNTIME) {
        try {
          const driveBackup = await buildPrimaryDriveBackupObject();
          await uploadProjectBackupToPrimaryDrive(activeProjectIdRef.current, driveBackup, 'manual');
          lastPrimaryDriveBackupAtRef.current = Date.now();
        } catch (driveErr) {
          console.warn('[Primary Drive] legacy manual backup mirror skipped:', driveErr);
        }
      }
      alert('Đã tạo điểm phục hồi dự án thành công!');
    } catch (e) {
      console.error(e);
      alert(e instanceof Error?e.message:'Không tạo được điểm phục hồi.');
    }
  };

  const handleDeleteAutoSaveVersion = async (id: string) => {
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return;
    try {
      const current=autosaveVersions.find(v=>v.id===id);
      if(current?.ownerUid&&current.ownerUid!==getCurrentRealFirebaseUser()?.uid)return;
      const updated = await deleteBackupVersion(id);
      setAutosaveVersions(updated);
    } catch (e) {
      console.error('Error deleting backup version:', e);
    }
  };

  const handleRestoreAutoSaveVersion = async (versionData: any) => {
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) { alert('Chỉ ADMIN được phục hồi phiên bản backup.'); return; }
    if (!versionData || typeof versionData !== 'object') {
      alert('Dữ liệu bản sao lưu không hợp lệ!');
      return;
    }
    
    if(FIREBASE_ONLY_RUNTIME){
      alert('Hãy mở điểm phục hồi trong Quản lý dự án để đối chiếu theo đúng ID và dữ liệu máy chủ.');
      return;
    }
    if (await confirmAsync('⚠️ Chú ý: Việc phục hồi phiên bản này sẽ ghi dữ liệu sao lưu trở lại dự án hiện tại. Bạn có muốn tiếp tục?')) {
      syncLockRef.current = true;
      try {
        await restoreAllProjectsBackupObject(versionData);
        alert('🎉 Phục hồi phiên bản sao lưu thành công!');
        window.location.reload();
      } catch (err) {
        console.error('Restore version error:', err);
        alert(err instanceof Error ? err.message : 'Có lỗi xảy ra khi phục hồi phiên bản.');
        syncLockRef.current = false;
      }
    }
  };

  // Local All File Auto-Save Debounced Effect
  useEffect(() => {
    if (FIREBASE_ONLY_RUNTIME) return; // JSON is manual Backup/Export/Import only.
    if (!isHydrated || isLoadingProject || isRestoring) return;
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return;
    if (!localAllFileHandle) return;
    if (syncLockRef.current) return;
    if (!hasUnsavedAllBackupChangesRef.current) return;

    const timer = setTimeout(async () => {
      try {
        const allData = await buildAllProjectsBackupObject();
        
        const jsonString = JSON.stringify(allData, null, 2);

        // Skip writing if data has not changed since link / last save
        if (jsonString === lastSavedLocalAllSnapshotRef.current) {
          setLocalAllSyncStatus('synced');
          setLocalAllSyncPermissionNeeded(false);
          return;
        }

        if (isAndroidAutoSaveHandle(localAllFileHandle)) {
          if (!hasAndroidAutoSaveFolder()) {
            setLocalAllSyncPermissionNeeded(true);
            setLocalAllSyncStatus('idle');
            return;
          }
          setLocalAllSyncStatus('saving');
          await saveTextFileToAndroidAutoFolder(jsonString, getAllAutoSaveFileName());
          lastSavedLocalAllSnapshotRef.current = jsonString;
          hasUnsavedAllBackupChangesRef.current = false;
          saveAutoSaveVersion(allData);
          setLocalAllSyncStatus('synced');
          setLocalAllSyncPermissionNeeded(false);
          return;
        }

        const options = { mode: 'readwrite' as const };
        const permissionStatus = await localAllFileHandle.queryPermission(options);
        
        if (permissionStatus !== 'granted') {
          setLocalAllSyncPermissionNeeded(true);
          setLocalAllSyncStatus('idle');
          return;
        }

        setLocalAllSyncStatus('saving');
        const writable = await localAllFileHandle.createWritable();

        await writable.write(jsonString);
        await writable.close();
        
        lastSavedLocalAllSnapshotRef.current = jsonString;
        hasUnsavedAllBackupChangesRef.current = false;
        saveAutoSaveVersion(allData);

        setLocalAllSyncStatus('synced');
        setLocalAllSyncPermissionNeeded(false);
      } catch (err) {
        console.error('Error auto-saving all to local file:', err);
        setLocalAllSyncStatus('error');
      }
    }, 2000); // 2 seconds debounce

    return () => clearTimeout(timer);
  }, [localAllFileHandle, present, projectName, contractorName, inspectorName, projectLocation, lastUpdatedAt, isProjectRoleResolved, currentUserRole]);

  // Background version backup: gate cheaply BEFORE building any backup object.
  useEffect(() => {
    if (!isHydrated || isLoadingProject || isRestoring || isInitializing) return;
    if (syncLockRef.current || switchingProjectRef.current) return;
    if (!lastUpdatedAt || !hasUserEditedSinceHydrateRef.current) return;
    if(FIREBASE_ONLY_RUNTIME && (!isProjectRoleResolved||!projectRoleAllowed||projectRoleSource!=='cloud'||!canManageBackups(currentUserRole)||!isOnline))return;
    const backupActor=FIREBASE_ONLY_RUNTIME?getCurrentRealFirebaseUser():null;
    if(FIREBASE_ONLY_RUNTIME&&!backupActor)return;


    const rawInterval = localStorage.getItem('construction_backup_interval_ms') || '3600000';
    const intervalMs = Number(rawInterval);
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) return; // 0 = Tắt

    const now = Date.now();
    if (now - lastLocalVersionBackupAtRef.current < intervalMs) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    const projectIdForBackup = activeProjectIdRef.current;
    const timer = window.setTimeout(async () => {
      if (syncLockRef.current || switchingProjectRef.current) return;
      if (activeProjectIdRef.current !== projectIdForBackup) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

      const checkNow = Date.now();
      if (checkNow - lastLocalVersionBackupAtRef.current < intervalMs) return;

      try {
        // Local version history is scoped to the CURRENT project only.
        // Never serialize every project for a routine background snapshot.
        const currentProjectData = await buildCurrentProjectVersionBackupObject();
        if(backupActor){
          await assertBackupAdmin(projectIdForBackup,backupActor.uid);
          if(activeProjectIdRef.current!==projectIdForBackup||switchingProjectRef.current)return;
        }
        await saveAutoSaveVersion(currentProjectData,backupActor?.uid);

        lastLocalVersionBackupAtRef.current = Date.now();

        // Drive backup is legacy-only. Firebase-only runtime never writes runtime/backup
        // data to Drive; existing Drive data remains read-only until migration verification.
        if (!FIREBASE_ONLY_RUNTIME && Date.now() - lastPrimaryDriveBackupAtRef.current >= intervalMs && await isPrimaryDriveReady().catch(() => false)) {
          try {
            const driveBackup = await buildPrimaryDriveBackupObject();
            await uploadProjectBackupToPrimaryDrive(projectIdForBackup, driveBackup, 'auto');
            lastPrimaryDriveBackupAtRef.current = Date.now();
          } catch (driveErr) {
            console.warn('[Primary Drive] auto backup skipped:', driveErr);
          }
        }
      } catch (err) {
        console.error('Error in background auto-saving version:', err);
      }
    }, 12000);

    return () => window.clearTimeout(timer);
  }, [lastUpdatedAt, isHydrated, isLoadingProject, isRestoring, isInitializing, activeProjectId, isProjectRoleResolved, projectRoleAllowed, projectRoleSource, currentUserRole, isOnline, cloudUserKey]);

  // Link local JSON file for auto sync
  const handleLinkLocalFile = async () => {
    if (FIREBASE_ONLY_RUNTIME) {
      alert('Firebase-only: tự đồng bộ JSON đã tắt. JSON chỉ dùng để Sao lưu / Xuất / Nhập thủ công.');
      return;
    }
    try {
      if (isAndroidAutoSaveAvailable()) {
        if (!hasAndroidAutoSaveFolder()) {
          await pickAndroidAutoSaveFolder();
        }
        const jsonString = await buildSingleProjectBackupJson();
        const fileName = getSingleAutoSaveFileName();
        await saveTextFileToAndroidAutoFolder(jsonString, fileName);

        localStorage.setItem(getAndroidSingleAutosaveKey(activeProjectId), 'true');
        const folderName = getAndroidAutoSaveFolderName();
        const displayName = folderName ? `${folderName}/${fileName}` : fileName;
        setLocalFileHandle(makeAndroidAutoSaveHandle(activeProjectId, displayName));
        setLocalFileName(displayName);
        setLocalSyncPermissionNeeded(false);
        setLocalSyncStatus('synced');
        lastSavedLocalSnapshotRef.current = jsonString;
        alert(`Đã liên kết thư mục tự động lưu JSON trên Android: ${displayName}`);
        return;
      }
      if (window.self !== window.top) {
        alert(
          `⚠️ Không thể sử dụng tính năng liên kết tệp trực tiếp trong khung xem trước (Iframe) của AI Studio.\n\n` +
          `👉 Cách khắc phục:\n` +
          `1. Hãy bấm vào biểu tượng "Mở trong Tab Mới" (mũi tên góc trên bên phải khung xem trước) để chạy ứng dụng độc lập.\n` +
          `2. Sau đó, bạn có thể liên kết tự động lưu tệp JSON bình thường.`
        );
        return;
      }

      if (!('showSaveFilePicker' in window)) {
        alert('Trình duyệt của bạn không hỗ trợ ghi tệp trực tiếp. Vui lòng sử dụng Chrome, Edge hoặc Safari mới nhất.');
        return;
      }

      const opt = {
        suggestedName: `[Auto_Sync_Backup]_${projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`,
        types: [{
          description: 'Cấu hình dự án JSON',
          accept: {
            'application/json': ['.json'],
          },
        }],
      };

      const handle = await (window as any).showSaveFilePicker(opt);
      if (handle) {
        const file = await handle.getFile();
        const jsonString = await buildSingleProjectBackupJson();

        if (file.size === 0) {
          const writable = await handle.createWritable();
          await writable.write(jsonString);
          await writable.close();
        } else {
          try {
            const existingText = await file.text();
            const parsed = JSON.parse(existingText);
            const fileProjectId = parsed.schemaVersion === 3 
              ? (parsed.project?.id || parsed.projectId) 
              : (parsed.projectId || parsed.id);
            if (fileProjectId && fileProjectId !== activeProjectId) {
              const fileProjName = parsed.project?.name || parsed.projectName || fileProjectId;
              alert(
                `⚠️ Tệp này đang chứa dữ liệu của dự án khác: "${fileProjName}" (Mã: ${fileProjectId}).\n\n` +
                `Vui lòng chọn một tệp JSON riêng biệt cho dự án "${projectName || activeProjectId}" để tránh ghi đè làm mất dữ liệu.`
              );
              return;
            }
          } catch (pe) {
            console.warn('Could not inspect existing file content during link:', pe);
          }
        }

        lastSavedLocalSnapshotRef.current = jsonString;
        await saveFileHandle(handle, activeProjectId);
        setLocalFileHandle(handle);
        setLocalFileName(handle.name);
        setLocalSyncPermissionNeeded(false);
        setLocalSyncStatus('synced');
        alert(`🎉 Đã liên kết thành công với tệp: ${handle.name}\nTự động lưu sẽ cập nhật vào tệp này khi có thay đổi.`);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('Error linking local file:', err);
        
        // Check for cross-origin iframe security restrictions
        const isIframeErr = err.message && (
          err.message.toLowerCase().includes('cross origin') ||
          err.message.toLowerCase().includes('sub frame') ||
          err.message.toLowerCase().includes('security')
        );

        if (isIframeErr || window.self !== window.top) {
          alert(
            `⚠️ Trình duyệt chặn quyền ghi file do ứng dụng đang chạy bên trong khung xem trước (Iframe) bảo mật của AI Studio.\n\n` +
            `👉 Cách khắc phục đơn giản:\n` +
            `1. Bấm nút "Mở trong Tab Mới" (Biểu tượng mũi tên chếch lên ở góc trên cùng bên phải màn hình preview).\n` +
            `2. Hoặc truy cập trực tiếp bằng liên kết phát triển ngoài.\n` +
            `3. Sau khi mở tab độc lập, tính năng Tự Động Lưu này sẽ hoạt động mượt mà!`
          );
        } else {
          alert('Lỗi khi thiết lập liên kết tệp: ' + err.message);
        }
      }
    }
  };

  // Unlink local file
  const handleUnlinkLocalFile = async () => {
    try {
      if (isAndroidAutoSaveHandle(localFileHandle)) {
        localStorage.removeItem(getAndroidSingleAutosaveKey(activeProjectId));
        setLocalFileHandle(null);
        setLocalFileName('');
        setLocalSyncPermissionNeeded(false);
        setLocalSyncStatus('idle');
        alert('Đã hủy liên kết thư mục tự động lưu JSON trên Android.');
        return;
      }
      await removeFileHandle(activeProjectId);
      setLocalFileHandle(null);
      setLocalFileName('');
      setLocalSyncPermissionNeeded(false);
      setLocalSyncStatus('idle');
      alert('Đã hủy liên kết tệp tự động lưu.');
    } catch (err: any) {
      console.error('Error unlinking local file:', err);
    }
  };

  // Request/grant write permission for local file
  const handleRequestLocalFilePermission = async () => {
    if (!localFileHandle) return;
    try {
      if (isAndroidAutoSaveHandle(localFileHandle)) {
        if (!hasAndroidAutoSaveFolder()) {
          await pickAndroidAutoSaveFolder();
        }
        setLocalSyncPermissionNeeded(false);
        setLocalSyncStatus('saving');
        const jsonString = await buildSingleProjectBackupJson();
        await saveTextFileToAndroidAutoFolder(jsonString, getSingleAutoSaveFileName());
        lastSavedLocalSnapshotRef.current = jsonString;
        setLocalSyncStatus('synced');
        return;
      }
      const options = { mode: 'readwrite' as const };
      const permission = await localFileHandle.requestPermission(options);
      if (permission === 'granted') {
        setLocalSyncPermissionNeeded(false);
        setLocalSyncStatus('saving');
        
        // Immediately trigger a save to make sure it's updated
        const writable = await localFileHandle.createWritable();
        const jsonString = await buildSingleProjectBackupJson();

        await writable.write(jsonString);
        await writable.close();
        lastSavedLocalSnapshotRef.current = jsonString;
        setLocalSyncStatus('synced');
      } else {
        alert('Hệ thống cần quyền ghi để có thể tự động lưu dữ liệu vào tệp.');
      }
    } catch (err: any) {
      console.error('Error requesting local file permission:', err);
      alert('Không thể kích hoạt quyền ghi: ' + err.message);
    }
  };

  // Sync to Google Sheets API
  const handleSyncAll = async () => {
    if (FIREBASE_ONLY_RUNTIME) {
      return { success: false, message: 'Đồng bộ Google Sheets/Drive hai chiều đã tắt trong Firebase-only. Firestore là nguồn dữ liệu duy nhất; dùng Export Excel/JSON thủ công khi cần.' };
    }
    if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) {
      return { success: false, message: 'Chỉ ADMIN được đồng bộ dữ liệu sang Google Sheets/Drive.' };
    }
    if (!googleServerBackendAvailable) {
      return {
        success: false,
        message: 'Đồng bộ Google Sheets cần backend riêng. Bản web hiện dùng Firebase Auth/Firestore và sao lưu cục bộ.',
      };
    }

    try {
      setIsSyncing(true);
      
      // Perform Sheet Sync
      const res = await apiFetch('/api/sheets/sync-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName,
          inventory,
          workVolumes,
          floorChecklists: checklist,
          defects,
          floorPlans,
          roomProgressList,
          materialNorms,
        }),
      });

      const text = await res.text();
      let data: any = {};
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: text || 'Phản hồi không hợp lệ' };
      }

      if (!res.ok) {
        alert(data.error || 'Đồng bộ thất bại. Vui lòng kết nối tài khoản Google.');
        return { success: false };
      }

      // Perform a Drive Backup sync up as well
      await handleDriveSyncUp();

      return {
        success: true,
        url: data.spreadsheetUrl,
        message: 'Đồng bộ Google Sheets & tự động lưu bản sao lưu lên Google Drive thành công!',
      };
    } catch (err: any) {
      alert(`Lỗi đồng bộ: ${err.message}`);
      return { success: false };
    } finally {
      setIsSyncing(false);
    }
  };

  // Material Norm catalog boundary. Scope IDs are canonicalized once here and
  // duplicate/overlapping/mixed-unit norms are rejected before they enter app state.
  const normalizeMaterialNormCandidate = (norm: MaterialNorm, catalog: WorkVolume[]): MaterialNorm => {
    const normalized: MaterialNorm = {
      ...norm,
      unit: normalizeUnit(norm.unit) || norm.unit,
      normBasisUnit: norm.normBasisUnit ? (normalizeUnit(norm.normBasisUnit) || norm.normBasisUnit) : undefined,
    };
    const canonical = reconcileMaterialNormWorkCategoryLinks([normalized], catalog).materialNorms[0] || normalized;
    if(canonical.workCategoryChildCatalogIdsById!==undefined){
      // Parent removals from Quick Edit/Excel and form edits clear their scope.
      // Preserve invalid legacy payloads for fail-closed reconciliation, never
      // silently expand a malformed selection to every child.
      try {
        const storedMap=canonical.workCategoryChildCatalogIdsById;
        const unknownKeys=Object.keys(storedMap).filter(id=>!catalog.some(w=>w.deletedAt==null&&(w.workCategoryId||w.id)===id));
        canonical.workCategoryChildCatalogIdsById=pruneMaterialChildSelection(storedMap,[...(canonical.workCategoryIds||[]),...(canonical.workCategoryId?[canonical.workCategoryId]:[]),...unknownKeys]);
      }
      catch {}
    }
    return canonical;
  };

  const handleAddNorm = (normData: Omit<MaterialNorm, 'id'>): string | null => {
    if (!isProjectRoleResolved || !canManageMaterialNorms(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được thêm định mức vật tư.'); return null; }
    const newId = createEntityId('NORM');
    const identity = resolveUniqueMaterialIdentity({
      materialId: normData.materialId,
      materialName: normData.materialName,
      unit: normData.unit,
      materialNorms: present.materialNorms,
    });
    if (!normData.materialId && identity.state === 'ambiguous') {
      alert('Không thể xác định duy nhất vật tư theo Tên + ĐVT. Hãy sửa materialId/định mức trùng trước.');
      return null;
    }
    const materialId = normData.materialId || (identity.state === 'resolved' ? identity.materialId : resolveNormMaterialId({ ...normData, id: newId }));
    const candidate = normalizeMaterialNormCandidate({ ...normData, id: newId, materialId } as MaterialNorm, present.workVolumes);
    const issues = validateMaterialNormCatalog([candidate, ...present.materialNorms], present.workVolumes)
      .filter((issue) => issue.normIds.includes(newId));
    if (issues.length > 0) {
      alert(issues.map((issue) => issue.message).join('\n'));
      return null;
    }
    updateAppData((prev) => ({ ...prev, materialNorms: [candidate, ...prev.materialNorms] }));
    return materialId || null;
  };

  const handleRenameWarehouseUnit = async (input: Omit<WarehouseUnitRenameInput, 'projectId'>) => {
    if (!isProjectRoleResolved || !canManageMaterialNorms(currentUserRole)) {
      throw new Error('Chỉ ADMIN được đổi ĐVT vật tư/thiết bị.');
    }
    if (!FIREBASE_ONLY_RUNTIME) {
      throw new Error('Đổi ĐVT hàng loạt chỉ hỗ trợ dự án Firebase DEV/Cloud đang online.');
    }
    const projectId = activeProjectIdRef.current;
    if (!projectId) throw new Error('Chưa chọn dự án Cloud.');
    return renameWarehouseUnitAtomic({ ...input, projectId });
  };

  const handleUpdateNorm = (id: string, updated: Omit<MaterialNorm, 'id'>) => {
    if (!isProjectRoleResolved || !canManageMaterialNorms(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được sửa định mức vật tư.'); return; }
    const existing = present.materialNorms.find((norm) => norm.id === id);
    if (!existing) return;
    if (!areSameUnit(existing.unit, updated.unit)) {
      alert('Đổi ĐVT phải dùng chức năng Đổi đơn vị tại Định mức để đồng bộ toàn bộ phiếu kho; không sửa riêng định mức.');
      return;
    }
    const candidate = normalizeMaterialNormCandidate({
      ...existing,
      ...updated,
      id,
      // Material identity does not silently change on edit unless an explicit ID is provided.
      materialId: updated.materialId || existing.materialId || resolveNormMaterialId(existing),
    }, present.workVolumes);
    const finalCatalog = present.materialNorms.map((norm) => norm.id === id ? candidate : norm);
    const issues = validateMaterialNormCatalog(finalCatalog, present.workVolumes)
      .filter((issue) => issue.normIds.includes(id));
    if (issues.length > 0) {
      alert(issues.map((issue) => issue.message).join('\n'));
      return;
    }
    updateAppData((prev) => ({ ...prev, materialNorms: prev.materialNorms.map((norm) => norm.id === id ? candidate : norm) }));
  };

  // Both single and bulk deletion use the same fail-closed Cloud preflight.
  // Keep the existing App soft-delete, trash, audit and Undo pipeline intact.
  const handleDeleteMultipleNorms = async (ids: string[]): Promise<boolean> => {
    if (!isProjectRoleResolved || !canManageMaterialNorms(currentUserRole)) {
      alert('Chỉ ADMIN được xóa định mức vật tư.'); return false;
    }
    if (materialDeleteBusyRef.current) return false;
    const projectId = activeProjectId;
    const actor = getCurrentRealFirebaseUser();
    if (!FIREBASE_ONLY_RUNTIME || !isOnline || !cloudInitialReady || projectRoleSource !== 'cloud' ||
        !projectRoleAllowed || businessDataSource !== 'cloud' || !actor?.uid ||
        switchingProjectRef.current || syncLockRef.current || activeProjectIdRef.current !== projectId ||
        syncDiagnosticPendingData > 0 || firestorePendingWriteCountRef.current > 0 ||
        warehouseOrderSync.pendingCount > 0 || warehouseOrderSync.cloudState !== 'ready' ||
        dataCloudStatus.phase === 'syncing') {
      alert('Cần kết nối mạng và đồng bộ xong dữ liệu kho/đặt hàng trước khi xóa vật tư.'); return false;
    }
    const deleteSet = new Set(ids);
    const targets = present.materialNorms.filter(norm => deleteSet.has(norm.id));
    if (!targets.length || targets.length !== deleteSet.size || targets.length > 50) {
      alert('Chọn từ 1 đến 50 vật tư còn tồn tại trong danh mục.'); return false;
    }
    materialDeleteBusyRef.current = true;
    try {
      const initialLocalOrders = localMaterialOrderRows(projectId, actor.uid);
      const localWarning = materialDeletionWarnings(targets, initialLocalOrders);
      const localReason = materialDeletionError(targets, {
        vouchers: present.inventory, balances: [], incoming: [], orders: initialLocalOrders,
      });
      if (localReason) throw new Error('Không thể xóa vật tư: ' + localReason);
      const warning = await assertMaterialCatalogDeletionAllowed(projectId, targets);
      const ensureCurrentMaterialDeleteContext = () => {
        if (switchingProjectRef.current || activeProjectIdRef.current !== projectId ||
            getCurrentRealFirebaseUser()?.uid !== actor.uid || !navigator.onLine ||
            syncLockRef.current || firestorePendingWriteCountRef.current > 0) {
          throw new Error('Dự án, tài khoản hoặc dữ liệu đã thay đổi. Chưa xóa vật tư.');
        }
      };
      ensureCurrentMaterialDeleteContext();
      if (warning.message) {
        const confirmed = await confirmAsync(warning.message, {
          title: 'Cảnh báo xóa vật tư', confirmLabel: 'Vẫn xóa', cancelLabel: 'Hủy',
        });
        if (!confirmed) return false;
        ensureCurrentMaterialDeleteContext();
        // Confirmation is not permission to bypass new stock or voucher dependencies.
        const refreshedWarning = await assertMaterialCatalogDeletionAllowed(projectId, targets);
        if (refreshedWarning.signature !== warning.signature) throw new Error('Định mức hoặc dữ liệu đặt hàng đã thay đổi. Hãy kiểm tra lại trước khi xóa.');
      }
      if (switchingProjectRef.current || activeProjectIdRef.current !== projectId ||
          getCurrentRealFirebaseUser()?.uid !== actor.uid || !navigator.onLine ||
          syncLockRef.current || firestorePendingWriteCountRef.current > 0) {
        throw new Error('Dự án, tài khoản hoặc dữ liệu đã thay đổi. Chưa xóa vật tư.');
      }
      updateAppData(prev => {
        const current = prev.materialNorms.filter(norm => deleteSet.has(norm.id));
        const unchanged = current.length === targets.length &&
          targets.every(target => current.some(norm => sameMaterialDeletionTarget(target, norm)));
        const currentLocalOrders = localMaterialOrderRows(projectId, actor.uid);
        const reason = materialDeletionError(current, {
          vouchers: prev.inventory, balances: [], incoming: [], orders: currentLocalOrders,
        });
        if (!unchanged || reason || materialDeletionWarnings(current, currentLocalOrders).signature !== localWarning.signature ||
            activeProjectIdRef.current !== projectId ||
            getCurrentRealFirebaseUser()?.uid !== actor.uid) {
          window.setTimeout(() => alert('Chưa xóa vật tư: ' + (reason || 'dữ liệu đã thay đổi, vui lòng tải lại.')), 0);
          return prev;
        }
        return { ...prev, materialNorms: prev.materialNorms.filter(norm => !deleteSet.has(norm.id)) };
      });
      return true;
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      materialDeleteBusyRef.current = false;
    }
  };

  const handleDeleteNorm = (id: string) => handleDeleteMultipleNorms([id]);

  const handleReorderMaterialNorms = (orderedActiveIds: string[]) => {
    if (!isProjectRoleResolved || !canManageMaterialNorms(currentUserRole)) return;
    if (orderedActiveIds.length < 2 || new Set(orderedActiveIds).size !== orderedActiveIds.length) return;
    updateAppData((prev) => {
      const active = prev.materialNorms.filter(item => item.deletedAt == null);
      if (active.length !== orderedActiveIds.length
        || active.some(item => !orderedActiveIds.includes(item.id))) return prev;
      const ranks = new Map(orderedActiveIds.map((id, index) => [id, index + 1]));
      let changed = false;
      const materialNorms = prev.materialNorms.map(item => {
        const nextOrder = ranks.get(item.id);
        if (nextOrder === undefined || item.order === nextOrder) return item;
        changed = true;
        return { ...item, order: nextOrder };
      });
      return changed ? { ...prev, materialNorms } : prev;
    });
  };

  const handleImportNorms = (importedNorms: MaterialNorm[]) => {
    if (!isProjectRoleResolved || !canManageMaterialNorms(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được nhập định mức vật tư.'); return; }

    const canonical: MaterialNorm[] = [];
    const materialIdsByLegacyKey = new Map<string, Set<string>>();
    present.materialNorms.forEach((norm) => {
      const key = `${normalizeMaterialNameKey(norm.materialName)}|${normalizeUnit(norm.unit) || norm.unit}`;
      const id = resolveNormMaterialId(norm);
      if (!id) return;
      const ids = materialIdsByLegacyKey.get(key) || new Set<string>();
      ids.add(id);
      materialIdsByLegacyKey.set(key, ids);
    });

    for (const raw of importedNorms) {
      const normalizedUnit = normalizeUnit(raw.unit) || raw.unit;
      const key = `${normalizeMaterialNameKey(raw.materialName)}|${normalizedUnit}`;
      const knownIds = Array.from(materialIdsByLegacyKey.get(key) || []);
      if (!raw.materialId && knownIds.length > 1) {
        alert(`Import định mức bị hủy: vật tư "${raw.materialName}" (${normalizedUnit}) đang có nhiều materialId.`);
        return;
      }
      const materialId = raw.materialId || knownIds[0] || resolveNormMaterialId({ ...raw, unit: normalizedUnit });
      const existingForSelection = present.materialNorms.find(n=>n.id===raw.id);
      const item = normalizeMaterialNormCandidate({ ...raw, ...(raw.workCategoryChildCatalogIdsById===undefined&&existingForSelection?.workCategoryChildCatalogIdsById!==undefined?{workCategoryChildCatalogIdsById:existingForSelection.workCategoryChildCatalogIdsById}:{}), unit: normalizedUnit, materialId }, present.workVolumes);
      canonical.push(item);
      if (materialId) {
        const ids = materialIdsByLegacyKey.get(key) || new Set<string>();
        ids.add(materialId);
        materialIdsByLegacyKey.set(key, ids);
      }
    }

    const existingNormsById = new Map<string, MaterialNorm>(present.materialNorms.map((norm: MaterialNorm) => [norm.id, norm] as const));
    const directUnitChanges = canonical.filter((norm) => {
      const existing = existingNormsById.get(norm.id);
      return existing && !areSameUnit(existing.unit, norm.unit);
    });
    if (directUnitChanges.length) {
      alert('Không nhập đè ĐVT qua Excel/Bảng chỉnh nhanh. Hãy đổi ĐVT tại từng vật tư trong Định mức để cập nhật phiếu nhập/xuất và số dư cùng lúc.');
      return;
    }
    // Each importer supplies ONLY intentional upserts (edited/new norm IDs).
    // Never replace the catalog with a stale Quick Edit/Excel/Template snapshot.
    let nextCatalog: MaterialNorm[];
    try {
      nextCatalog = mergeMaterialNormUpserts(present.materialNorms, canonical);
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
      return;
    }
    const issues = validateMaterialNormCatalog(nextCatalog, present.workVolumes);
    if (issues.length > 0) {
      alert(`Import định mức bị hủy trước khi ghi:\n${issues.map((issue) => `• ${issue.message}`).join('\n')}`);
      return;
    }
    // Merge again with the latest React state; cloud multi-user CAS is a separate gate.
    updateAppData((prev) => ({ ...prev, materialNorms: mergeMaterialNormUpserts(prev.materialNorms, canonical) }));
  };

  // Handlers for Inventory. Every entry is canonicalized at this ledger boundary;
  // OUT provenance is validated before Firebase/local state can be mutated.
  const prepareInventoryLedgerItem = (raw: InventoryItem): InventoryItem => {
    const unit = normalizeUnit(raw.unit) || raw.unit;
    const itemKind = raw.itemKind === 'equipment' ? 'equipment' : 'material';
    const aliasMap = buildMaterialAliasMap(present.materialNorms);
    const explicitId = itemKind === 'material' && raw.materialId
      ? (aliasMap.get(String(raw.materialId)) || String(raw.materialId))
      : undefined;
    const legacyIdentity = itemKind === 'material'
      ? resolveUniqueMaterialIdentity({ materialName: raw.materialName, unit, materialNorms: present.materialNorms })
      : { state: 'missing' as const, materialId: undefined };
    if (itemKind === 'material' && explicitId && legacyIdentity.state === 'resolved' && legacyIdentity.materialId && explicitId !== legacyIdentity.materialId) {
      throw new Error(`materialId ${explicitId} mâu thuẫn Tên + ĐVT của ${raw.materialName} (${unit}).`);
    }
    if (itemKind === 'material' && !explicitId && legacyIdentity.state !== 'resolved') {
      throw new Error(legacyIdentity.state === 'ambiguous'
        ? `Vật tư ${raw.materialName} (${unit}) khớp nhiều materialId; không được first-match.`
        : `Vật tư ${raw.materialName} (${unit}) chưa có materialId/định mức duy nhất.`);
    }

    // Enforce catalog units at the durable ledger boundary, not just the UI.
    // Renaming an existing unit is a separate ADMIN-only atomic Cloud operation.
    if (itemKind === 'material') {
      const matchingNorms: MaterialNorm[] = present.materialNorms.filter((norm: MaterialNorm) =>
        (norm.deletedAt === undefined || norm.deletedAt === null)
        && ((explicitId || legacyIdentity.materialId) === resolveNormMaterialId(norm)
          || (norm.materialName.trim().toLocaleLowerCase('vi-VN') === raw.materialName.trim().toLocaleLowerCase('vi-VN')
            && !raw.materialId))
      );
      const distinctUnits = Array.from(new Set<string>(matchingNorms.map((norm: MaterialNorm) => normalizeUnit(norm.unit) || norm.unit)));
      if (distinctUnits.length === 1 && !areSameUnit(distinctUnits[0], unit)) {
        throw new Error(`ĐVT phiếu kho (${unit}) phải theo Định mức vật tư (${distinctUnits[0]}). Hãy tải lại danh mục.`);
      }
    } else {
      const knownUnits = Array.from(new Set<string>(present.inventory.filter((row: InventoryItem) =>
        row.itemKind === 'equipment'
        && row.id !== raw.id
        && row.materialName.trim().toLocaleLowerCase('vi-VN') === raw.materialName.trim().toLocaleLowerCase('vi-VN')
      ).map((row: InventoryItem) => normalizeUnit(row.unit) || row.unit)));
      if (knownUnits.length === 1 && !areSameUnit(knownUnits[0], unit)) {
        throw new Error(`ĐVT thiết bị (${unit}) phải theo danh mục (${knownUnits[0]}). Hãy đổi tại Danh mục thiết bị.`);
      }
    }

    let normalized: InventoryItem = {
      ...raw,
      itemKind,
      ...(itemKind === 'material' ? { materialId: explicitId || legacyIdentity.materialId } : { materialId: undefined }),
      unit,
      quantity: Number(raw.quantity) || 0,
    };
    if (!(normalized.quantity > 0)) throw new Error(`Số lượng phiếu ${normalized.id} phải > 0.`);

    if (normalized.type === 'out') {
      const purpose = normalized.issuePurpose
        || (normalized.sourceRoomId || normalized.sourceFloorId || normalized.sourceTeamId || normalized.sourceWorkCategoryId || normalized.sourceStructureGroupId ? 'project-work' : undefined);
      normalized = { ...normalized, ...(purpose ? { issuePurpose: purpose } : {}) };

      if (purpose === 'project-work') {
        const sourceFloor = normalized.sourceFloorId
          ? present.floorPlans.find((floor) => floor.id === normalized.sourceFloorId && (floor.deletedAt === undefined || floor.deletedAt === null))
          : undefined;
        if (normalized.sourceFloorId && !sourceFloor) {
          throw new Error('sourceFloorId không tồn tại/hoạt động.');
        }
        if (normalized.sourceStructureGroupId) {
          const structure = normalizeStructureGroupConfig(structureConfig);
          if (!structure.groups.some((group) => group.id === normalized.sourceStructureGroupId)) {
            throw new Error('sourceStructureGroupId không tồn tại trong cấu trúc dự án.');
          }
          if (sourceFloor && resolveFloorStructureGroupId(sourceFloor, structure) !== normalized.sourceStructureGroupId) {
            throw new Error('Khu/Khối mâu thuẫn với Tầng đã chọn.');
          }
        }
      }

      const hasProvenance = Boolean(
        normalized.sourceType === 'room-auto'
        || normalized.sourceStructureGroupId
        || normalized.sourceRoomId
        || normalized.sourceFloorId
        || normalized.sourceWorkCategoryId
        || normalized.sourceNormId
        || normalized.sourceTeamId,
      );
      if (hasProvenance) {
        const provenance = validateInventoryOutProvenance({
          tx: normalized,
          rooms: present.roomProgressList,
          workVolumes: present.workVolumes,
          materialNorms: present.materialNorms,
          teams: present.teams,
        });
        if (provenance.state !== 'resolved') {
          throw new Error(`OUT provenance không hợp lệ: ${provenance.reason || provenance.state}`);
        }
        normalized = {
          ...normalized,
          sourceFloorId: normalized.sourceFloorId === '' ? '' : provenance.floorId || normalized.sourceFloorId,
          sourceWorkCategoryId: normalized.sourceWorkCategoryId === '' ? '' : provenance.workCategoryId || normalized.sourceWorkCategoryId,
          sourceTeamId: normalized.sourceTeamId === '' ? '' : provenance.teamId,
          sourceNormId: provenance.normId || normalized.sourceNormId,
        };
      }
    }
    return normalized;
  };

  const handleAddInventory = async (item: Omit<InventoryItem, 'id'> & { id?: string }) => {
    if (!isProjectRoleResolved || !canEditWarehouseData(currentUserRole)) throw new Error('Tài khoản không có quyền tạo giao dịch kho.');
    const newId = item.id || createEntityId(item.type === 'in' ? 'NK' : 'XK');
    const normalized = prepareInventoryLedgerItem({ ...item, id: newId } as InventoryItem);
    if (TRUSTED_WAREHOUSE_DEMO_MODE && normalized.sourceType === 'room-auto') {
      throw new Error('P21_TRUSTED_ROOM_AUTO_REQUIRES_SERVER_VALIDATED_ROOM_FLOW');
    }

    if(normalized.sourceType==='room-auto'&&normalized.sourceNormId&&normalized.sourceWorkCategoryId){
      const norm=present.materialNorms.find(n=>n.id===normalized.sourceNormId);
      if(norm&&materialChildSelection(norm.workCategoryChildCatalogIdsById,normalized.sourceWorkCategoryId).mode==='subset'){
        const targetProject=activeProjectIdRef.current,uid=getCurrentRealFirebaseUser()?.uid||'';
        const scope=materialCatalogScopeRef.current;
        if(!scope||!uid||!materialAutoIssueAccessRef.current||!navigator.onLine||switchingProjectRef.current)throw Error('Chưa xác nhận danh mục hạng mục con. Không xuất tự động.');
        const rows=await readProjectChildCatalogList(targetProject,uid);
        if(materialCatalogScopeRef.current!==scope||!materialAutoIssueAccessRef.current||activeProjectIdRef.current!==targetProject||getCurrentRealFirebaseUser()?.uid!==uid||!navigator.onLine||switchingProjectRef.current)
          throw Error('Dự án hoặc phiên đã đổi. Không xuất tự động.');
        const room=present.roomProgressList.find(r=>r.id===normalized.sourceRoomId);
        const owner=room&&resolveMaterialAutoIssueOwner(room,norm,normalized.sourceWorkCategoryId,present.workVolumes,present.teams,rows);
        if(!owner||owner!==normalized.sourceTeamId)throw Error('Danh mục hạng mục con hoặc đội nguồn không còn hợp lệ. Không xuất tự động.');
      }
    }
    if (FIREBASE_ONLY_RUNTIME) {
      const existing = present.inventory.find((inv) => inv.id === newId);
      if (existing && !areSameUnit(existing.unit, normalized.unit)) {
        throw new Error('Không đổi ĐVT của giao dịch đã tồn tại; hãy đổi qua Danh mục.');
      }
      if (existing) {
        const next = prepareInventoryLedgerItem({
          ...existing,
          ...normalized,
          id: newId,
          quantity: normalized.sourceType === 'room-auto'
            ? Math.max(Number(existing.quantity || 0), Number(normalized.quantity || 0))
            : Number(normalized.quantity || 0),
        });
        await updateWarehouseTransactionAtomic(activeProjectIdRef.current, newId, next);
      } else {
        await commitWarehouseTransactionAtomic(activeProjectIdRef.current, normalized,'USER_CREATE');
      }
      return;
    }

    updateAppData((prev) => {
      const existingIndex = prev.inventory.findIndex((inv) => inv.id === newId);
      if (existingIndex >= 0) {
        const existing = prev.inventory[existingIndex];
        const merged = normalized.sourceType === 'room-auto'
          ? { ...existing, ...normalized, quantity: Math.max(Number(existing.quantity || 0), Number(normalized.quantity || 0)) }
          : { ...existing, ...normalized };
        return { ...prev, inventory: prev.inventory.map((inv, idx) => idx === existingIndex ? merged : inv) };
      }
      return { ...prev, inventory: [normalized, ...prev.inventory] };
    });
  };

  const handleUpdateInventory = async (id: string, item: Omit<InventoryItem, 'id'>) => {
    if (!isProjectRoleResolved || !canEditWarehouseData(currentUserRole)) throw new Error('Tài khoản không có quyền sửa giao dịch kho.');
    const current = present.inventory.find((inv) => inv.id === id);
    if (!current) throw new Error('Không tìm thấy giao dịch kho hiện tại. Hãy chờ đồng bộ rồi thử lại.');
    if (!areSameUnit(current.unit, item.unit)) {
      throw new Error('Không sửa ĐVT riêng trên phiếu. Hãy đổi tại Danh mục vật tư/thiết bị để cập nhật toàn bộ lịch sử.');
    }
    const normalized = prepareInventoryLedgerItem({ ...current, ...item, id });
    if (FIREBASE_ONLY_RUNTIME) {
      await updateWarehouseTransactionAtomic(activeProjectIdRef.current, id, normalized);
      return;
    }
    updateAppData((prev) => ({
      ...prev,
      inventory: prev.inventory.map((existing) => existing.id === id ? normalized : existing),
    }));
  };

  const handleDeleteInventory = async (id: string) => {
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) throw new Error('Chỉ ADMIN được xóa giao dịch kho.');
    if (FIREBASE_ONLY_RUNTIME) {
      await softDeleteWarehouseTransactionAtomic(activeProjectIdRef.current, id, trashSettingsRef.current);
      return;
    }
    updateAppData((prev) => ({ ...prev, inventory: prev.inventory.filter((i) => i.id !== id) }));
  };

  // Batch callbacks may outlive the render that started them (including the
  // delete half of a quick-grid save). Never resolve a later row against a
  // mutable active-project ref or another signed-in account.
  const beginWarehouseBatchScope = () => {
    const projectId = activeProjectId;
    const actorUid = getCurrentRealFirebaseUser()?.uid;
    const check = (confirmedCount: number) => {
      if (!projectId || !actorUid || switchingProjectRef.current || activeProjectIdRef.current !== projectId
          || getCurrentRealFirebaseUser()?.uid !== actorUid) {
        throw new Error(`Đã dừng lô phiếu Kho vì dự án hoặc tài khoản thay đổi/chưa xác minh. Đã nhận xác nhận cho ${confirmedCount} phiếu ở bước này. Đối chiếu dự án gốc trước khi thử lại.`);
      }
    };
    check(0);
    return { projectId, check };
  };

  const handleDeleteMultipleInventory = async (ids: string[]) => {
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) throw new Error('Chỉ ADMIN được xóa giao dịch kho.');
    if (FIREBASE_ONLY_RUNTIME) {
      const scope = beginWarehouseBatchScope();
      const trashSettings = trashSettingsRef.current;
      let confirmedCount = 0;
      for (const id of ids) {
        scope.check(confirmedCount);
        await softDeleteWarehouseTransactionAtomic(scope.projectId, id, trashSettings);
        scope.check(++confirmedCount);
      }
      return;
    }
    const deleteSet = new Set(ids);
    updateAppData((prev) => ({ ...prev, inventory: prev.inventory.filter((i) => !deleteSet.has(i.id)) }));
  };

  const handleImportInventory = async (importedInventory: InventoryItem[]) => {
    if (!isProjectRoleResolved || !canImportData(currentUserRole)) throw new Error('Chỉ ADMIN được nhập dữ liệu kho hàng loạt.');
    // Preflight the complete batch before the first Firestore/local write.
    const existingItemsById = new Map<string, InventoryItem>(present.inventory.map((item: InventoryItem) => [item.id, item] as const));
    const alteredUnit = importedInventory.find((item) => {
      const existing = existingItemsById.get(item.id);
      return existing && !areSameUnit(existing.unit, item.unit);
    });
    if (alteredUnit) {
      throw new Error(`Import không được đổi ĐVT riêng trên phiếu ${alteredUnit.id}; hãy đổi tại danh mục để đồng bộ lịch sử.`);
    }
    const normalizedItems = importedInventory.map((item) => prepareInventoryLedgerItem(item));
    const duplicateIds = normalizedItems.map((item) => item.id).filter((id, index, all) => all.indexOf(id) !== index);
    if (duplicateIds.length > 0) throw new Error(`File import có Mã Phiếu trùng: ${Array.from(new Set(duplicateIds)).join(', ')}`);

    if (FIREBASE_ONLY_RUNTIME) {
      const scope = beginWarehouseBatchScope();
      if (TRUSTED_WAREHOUSE_DEMO_MODE) {
        await trustedImportDemo(scope.projectId, normalizedItems, existingItemsById);
        scope.check(normalizedItems.length);
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('Import kho cần online để cập nhật ledger + tồn kho bằng Firestore transaction an toàn.');
      }
      const existingIds = new Set(present.inventory.map((item) => item.id));
      let confirmedCount = 0;
      for (const item of normalizedItems) {
        scope.check(confirmedCount);
        if (existingIds.has(item.id)) await updateWarehouseTransactionAtomic(scope.projectId, item.id, item);
        else await commitWarehouseTransactionAtomic(scope.projectId, item);
        scope.check(++confirmedCount);
      }
      return;
    }
    // Local import is UPSERT too; absence of a row never means delete.
    updateAppData((prev) => {
      const byId = new Map(prev.inventory.map((item) => [item.id, item]));
      normalizedItems.forEach((item) => byId.set(item.id, item));
      return { ...prev, inventory: Array.from(byId.values()) };
    });
  };

  // Handlers for Work Volume
  const handleAddWorkVolume = (item: Omit<WorkVolume, 'id'>) => {
    if (!isProjectRoleResolved || !canManageWorkVolumeStructure(currentUserRole)) {
      console.warn('[RBAC] Chỉ ADMIN được tạo hạng mục khối lượng.');
      return;
    }
    const newId = createEntityId('HM');
    const nextItem: WorkVolume = {
      ...item,
      id: newId,
      workCategoryId: item.workCategoryId || newId,
      order: Math.max(0, ...present.workVolumes.map(work =>
        typeof work.order === 'number' && Number.isSafeInteger(work.order) && work.order > 0 ? work.order : 0),
        present.workVolumes.length) + 1,
      unit: normalizeUnit(item.unit) || item.unit,
      planned: Number.isFinite(Number(item.planned)) ? Math.max(0, Number(item.planned)) : 0,
      // actual/status are derived from Room/Stage progress, never authored in the catalog.
      actual: 0,
      status: 'Chưa thi công',
    };
    const issues = validateWorkVolumeCatalog([...present.workVolumes, nextItem]);
    if (issues.length > 0) {
      alert(issues[0].message);
      return;
    }
    updateAppData((prev) => ({ ...prev, workVolumes: [...prev.workVolumes, nextItem] }));
  };

  const handleSaveWorkVolume = (item: Omit<WorkVolume, 'id'> & { id?: string }) => {
    if (!isProjectRoleResolved || !canManageWorkVolumeStructure(currentUserRole)) {
      console.warn('[RBAC] Chỉ ADMIN được sửa định nghĩa hạng mục khối lượng.');
      return;
    }

    if (!item.id) {
      handleAddWorkVolume(item);
      return;
    }

    const existing = present.workVolumes.find((work) => work.id === item.id);
    if (!existing) {
      console.warn('[WorkVolume] Không tìm thấy hạng mục cần sửa:', item.id);
      return;
    }

    const canonicalId = canonicalWorkCategoryId(existing) || existing.id;
    const nextItem: WorkVolume = {
      ...existing,
      ...item,
      id: existing.id,
      // Durable category identity is immutable after creation.
      workCategoryId: canonicalId,
      order: existing.order,
      unit: normalizeUnit(item.unit) || item.unit,
      planned: Number.isFinite(Number(item.planned)) ? Math.max(0, Number(item.planned)) : 0,
      actual: existing.actual || 0,
      status: existing.status || 'Chưa thi công',
    };
    const candidate = present.workVolumes.map((work) => work.id === existing.id ? nextItem : work);
    const issues = validateWorkVolumeCatalog(candidate);
    if (issues.length > 0) {
      alert(issues[0].message);
      return;
    }

    updateAppData((prev) => {
      const oldItem = prev.workVolumes.find((work) => work.id === existing.id);
      if (!oldItem) return prev;
      const oldTitle = oldItem.title;
      const newTitle = nextItem.title;
      const oldCanonicalId = canonicalWorkCategoryId(oldItem) || oldItem.id;
      const oldAliases = new Set([oldItem.id, oldItem.workCategoryId, oldCanonicalId].filter(Boolean) as string[]);

      // Rename only references that can be proven to belong to this exact ID. Legacy
      // name-only references that are ambiguous stay untouched and are surfaced by Health Center.
      const updatedRooms = oldTitle !== newTitle
        ? prev.roomProgressList.map((room) => {
            const floorName = room.floorName || prev.floorPlans.find((floor) => floor.id === room.floorId)?.floorName || '';
            let changed = false;
            let workCategory = room.workCategory;
            let workCategoryId = room.workCategoryId;
            let categoryVolumes = room.categoryVolumes ? { ...room.categoryVolumes } : undefined;
            let categoryVolumeUnits = room.categoryVolumeUnits ? { ...room.categoryVolumeUnits } : undefined;

            if (workCategoryId && oldAliases.has(workCategoryId)) {
              workCategoryId = oldCanonicalId;
              workCategory = newTitle;
              changed = true;
              // If the primary category is still stored under its legacy title key,
              // canonicalize it to the durable ID while the relationship is provable.
              if (categoryVolumes && categoryVolumes[oldTitle] !== undefined && categoryVolumes[oldCanonicalId] === undefined) {
                categoryVolumes[oldCanonicalId] = categoryVolumes[oldTitle];
                delete categoryVolumes[oldTitle];
                if (categoryVolumeUnits?.[oldTitle] !== undefined) {
                  categoryVolumeUnits[oldCanonicalId] = categoryVolumeUnits[oldTitle];
                  delete categoryVolumeUnits[oldTitle];
                }
              }
            }

            const subItems = room.subItems?.map((sub) => {
              if (sub.workCategoryId && oldAliases.has(sub.workCategoryId)) {
                changed = true;
                return { ...sub, workCategoryId: oldCanonicalId, category: newTitle };
              }
              if (!sub.workCategoryId && sub.category === oldTitle) {
                const resolved = resolveWorkVolumeRef({
                  workVolumes: prev.workVolumes,
                  workCategoryName: sub.category,
                  floorId: room.floorId,
                  floorName,
                });
                if (resolved.state === 'resolved' && canonicalWorkCategoryId(resolved.work) === oldCanonicalId) {
                  changed = true;
                  return { ...sub, workCategoryId: oldCanonicalId, category: newTitle };
                }
              }
              return sub;
            });

            return changed ? { ...room, workCategory, workCategoryId, categoryVolumes, categoryVolumeUnits, subItems } : room;
          })
        : prev.roomProgressList;

      const nextWorkVolumes = prev.workVolumes.map((work) => work.id === existing.id ? nextItem : work);
      // Reconciliation may refresh display names but must preserve explicit stale IDs.
      const { materialNorms: reconciledNorms } = reconcileMaterialNormWorkCategoryLinks(prev.materialNorms, nextWorkVolumes);
      return { ...prev, workVolumes: nextWorkVolumes, roomProgressList: updatedRooms, materialNorms: reconciledNorms };
    });
  };

  const handleImportWorkVolumes = (items: WorkVolume[]): boolean => {
    if (!isProjectRoleResolved || !canManageWorkVolumeStructure(currentUserRole)) {
      console.warn('[RBAC] Chỉ ADMIN được nhập thay đổi cấu trúc hạng mục khối lượng.');
      return false;
    }
    const currentById = new Map<string, WorkVolume>(present.workVolumes.map((work) => [work.id, work] as const));
    const normalized = items.map((item) => {
      const existing = currentById.get(item.id);
      return {
        ...(existing || item),
        ...item,
        id: existing?.id || item.id,
        workCategoryId: existing ? canonicalWorkCategoryId(existing) : (item.workCategoryId || item.id),
        order: existing ? existing.order : item.order,
        unit: normalizeUnit(item.unit) || item.unit,
        planned: Math.max(0, Number(item.planned) || 0),
        actual: existing?.actual || 0,
        status: existing?.status || 'Chưa thi công',
      } as WorkVolume;
    });
    const finalById = new Map<string, WorkVolume>(present.workVolumes.map((work) => [work.id, work] as const));
    normalized.forEach((work) => finalById.set(work.id, work));
    const finalCatalog = Array.from(finalById.values());
    const issues = validateWorkVolumeCatalog(finalCatalog);
    if (issues.length > 0) {
      alert(issues[0].message);
      return false;
    }
    updateAppData((prev) => {
      const prevById = new Map<string, WorkVolume>(prev.workVolumes.map((work) => [work.id, work] as const));
      normalized.forEach((work) => prevById.set(work.id, work));
      return { ...prev, workVolumes: Array.from(prevById.values()) };
    });
    return true;
  };

  /**
   * ADMIN-only reorder. The input is a permutation of all VISIBLE item IDs;
   * hidden category rows retain their exact positions in the full list.
   * Assign durable numeric ranks once, so realtime/Firestore cache and multi-
   * device reload do not fall back to the Firestore document-ID order.
   */
  const handleReorderWorkVolumes = (visibleOrderedIds: string[]) => {
    if (!isProjectRoleResolved || !canManageWorkVolumeStructure(currentUserRole)) return;
    if (visibleOrderedIds.length < 2 || new Set(visibleOrderedIds).size !== visibleOrderedIds.length) return;
    updateAppData(prev => {
      const next = reorderVisibleWorkVolumes(prev.workVolumes, visibleOrderedIds);
      return next ? { ...prev, workVolumes: next } : prev;
    });
  };

  const handleUpdateActualVolume = (_id: string, _newActual: number) => {
    // actual/status are derived only from Room/Stage progress. Keeping this callback as
    // a compatibility no-op prevents legacy UI routes from mutating the master catalog.
    console.warn('[WorkVolume] actual là dữ liệu derived; hãy cập nhật tiến độ tại Mặt bằng/Căn.');
  };

  const handleDeleteWorkVolume = (id: string) => {
    if (!isProjectRoleResolved || !canManageWorkVolumeStructure(currentUserRole)) {
      console.warn('[RBAC] Chỉ ADMIN được xóa hạng mục khối lượng.');
      return;
    }
    // Never remap or rewrite historical Room/Norm provenance on catalog deletion.
    // Stale IDs are intentionally retained so Health Center can detect and repair them.
    updateAppData((prev) => ({ ...prev, workVolumes: prev.workVolumes.filter((item) => item.id !== id) }));
  };

  const handleDeleteMultipleWorkVolumes = (ids: string[]) => {
    if (!isProjectRoleResolved || !canManageWorkVolumeStructure(currentUserRole)) {
      console.warn('[RBAC] Chỉ ADMIN được xóa nhiều hạng mục khối lượng.');
      return;
    }
    const deleteSet = new Set(ids);
    updateAppData((prev) => ({ ...prev, workVolumes: prev.workVolumes.filter((item) => !deleteSet.has(item.id)) }));
  };

  // Handlers for Floor Plans & Defects
  const handleAddFloorPlan = (plan: Omit<FloorPlan, 'id'> & { id?: string }) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    const newId = plan.id || createEntityId('fp');
    const imageRevision = Number(plan.imageRevision || Date.now());
    const normalizedStructure = normalizeStructureGroupConfig(structureConfig);
    const requestedGroupId = String(plan.structureGroupId || '').trim();
    const stableStructureGroupId = normalizedStructure.enabled
      ? (normalizedStructure.groups.some((group) => group.id === requestedGroupId)
          ? requestedGroupId
          : normalizedStructure.defaultGroupId)
      : plan.structureGroupId;
    updateAppData((prev) => {
      const nextPlans = [...prev.floorPlans, {
        ...plan,
        id: newId,
        ...(stableStructureGroupId ? { structureGroupId: stableStructureGroupId } : {}),
        imageRevision,
        imageCloudRevision: 0,
      }];
      return {
        ...prev,
        floorPlans: nextPlans.map((fp, idx) => ({ ...fp, order: idx })),
      };
    },'floorPlans');
  };

  const handleUpdateFloorPlan = (id: string, updates: Partial<FloorPlan>, expectedPreviewToken?: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => {
      const currentFloor = prev.floorPlans.find(fp=>fp.id===id);
      if (Object.prototype.hasOwnProperty.call(updates, 'highlightLayerOrder')) {
        const rooms = prev.roomProgressList.filter(room => room.floorId === id && room.deletedAt == null);
        if (!currentFloor || Object.keys(updates).length !== 1 ||
            !validateHighlightLayerOrder(currentFloor, rooms, updates.highlightLayerOrder, expectedPreviewToken)) {
          window.setTimeout(() => alert('Thứ tự lớp hoặc danh sách Highlight đã thay đổi. Chưa lưu, hãy chọn lại.'), 0);
          return prev;
        }
        return { ...prev, floorPlans: prev.floorPlans.map(fp => fp.id === id ? { ...fp, highlightLayerOrder: [...updates.highlightLayerOrder!] } : fp) };
      }
      const preview = updates.highlightMetricCalibration && currentFloor ? previewFloorCalibrationQuantities(currentFloor,updates.highlightMetricCalibration,prev.roomProgressList,prev.workVolumes) : null;
      if (updates.highlightMetricCalibration && (!preview || !expectedPreviewToken || preview.token !== expectedPreviewToken)) {
        window.setTimeout(()=>alert('Mặt bằng hoặc khối lượng đã thay đổi sau khi xem trước. Chưa lưu tỷ lệ hay khối lượng; hãy mở lại Đo tỷ lệ.'),0);
        return prev;
      }
      const floorPlans = prev.floorPlans.map((fp) => {
        if (fp.id !== id) return fp;
        // Cách 2: refuse a calibration prepared against an outdated floor image.
        // This is a local guard only; remote multi-user CAS remains a separate gate.
        if (updates.highlightMetricCalibration && (
          fp.imageOfflineStale || updates.highlightMetricCalibration.floorId !== fp.id ||
          updates.highlightMetricCalibration.sourceKey !== floorMetricSourceKey(fp))) return fp;
        return updates.highlightMetricCalibration
          ? { ...fp, ...updates, updatedAt: Math.max(Date.now(), Number(fp.updatedAt || 0) + 1),
              revision: Math.max(0, Number(fp.revision || 0)) + 1 }
          : { ...fp, ...updates };
      });
      const before=prev.floorPlans.find(fp=>fp.id===id), after=floorPlans.find(fp=>fp.id===id);
      const changedCalibration=!!updates.highlightMetricCalibration && before!==after && before?.highlightMetricCalibration!==after?.highlightMetricCalibration;
      const roomProgressList=changedCalibration && preview && preview.changedRooms.size>0 ? prev.roomProgressList.map(room=>{
        const recalculated=preview.changedRooms.get(room.id);
        return !recalculated || room.floorId!==id ? room : {...recalculated,updatedAt:Math.max(Date.now(),room.updatedAt+1)};
      }):prev.roomProgressList;
      return {...prev,floorPlans,roomProgressList};
    },'floorPlans');
  };

  /** Map drag/redraw and calibration share one reviewed calculation pipeline.
   * Ordinary edits retain local/offline saving; any accepted correction is a
   * verified online transaction with an atomic append-only audit receipt. */
  const handleCommitRoomQuantityAdjustment = async (request:QuantityAdjustmentRequest):Promise<void> => {
    if(!isProjectRoleResolved||!canManageFloorPlanStructure(currentUserRole)||request.projectId!==activeProjectId||activeProjectIdRef.current!==activeProjectId||switchingProjectRef.current)
      throw Error('Quyền hoặc dự án đã thay đổi. Chưa lưu.');
    const {token,projectId,...input}=request;
    const planFor=(data:typeof present)=>{
      const floor=data.floorPlans.find(fp=>fp.id===input.floorId);
      if(!floor)throw Error('Tầng đã thay đổi.');
      const plan=planRoomQuantityAdjustment(input,floor,data.roomProgressList,data.workVolumes);
      assertQuantityAdjustmentApproved(plan,token);return plan;
    };
    planFor(present);
    if(!input.acceptedRoomIds.length){
      updateAppData(prev=>{
        try{
          const plan=planFor(prev);
          const floorPlans=input.kind==='calibration'?prev.floorPlans.map(fp=>fp.id===input.floorId?{...fp,highlightMetricCalibration:input.calibration,updatedAt:Math.max(Date.now(),Number(fp.updatedAt||0)+1),revision:Math.max(0,Number(fp.revision||0))+1}:fp):prev.floorPlans;
          return {...prev,floorPlans,roomProgressList:prev.roomProgressList.map(r=>plan.changedRooms.has(r.id)?{...plan.changedRooms.get(r.id)!,updatedAt:Math.max(Date.now(),r.updatedAt+1)}:r)};
        }catch(error){window.setTimeout(()=>alert(error instanceof Error?error.message:String(error)),0);return prev;}
      });
      return;
    }
    if(!FIREBASE_ONLY_RUNTIME||!isOnline||!cloudInitialReady||projectRoleSource!=='cloud'||!projectRoleAllowed||businessDataSource!=='cloud')
      throw Error('Cần ADMIN đã xác minh, online và tải xong dữ liệu để điều chỉnh nghiệm thu.');
    const pending=()=> (['roomProgressList','floorPlans','workVolumes'] as const).some(key=>Number(localDirtyRevisionRef.current[key]||0)>0);
    if(pending())throw Error('Còn dữ liệu mặt bằng/khối lượng chưa đồng bộ. Chờ đồng bộ rồi thử lại.');
    setDataCloudStatus({phase:'syncing',message:'Đang xác nhận điều chỉnh nghiệm thu trên Firestore...'});
    try{
      let saved:Awaited<ReturnType<typeof commitRoomQuantityAdjustment>>|undefined;
      await queueCloudSave(async()=>{
        if(activeProjectIdRef.current!==projectId||switchingProjectRef.current||pending())throw Error('Dự án hoặc dữ liệu chờ lưu đã thay đổi. Chưa lưu.');
        saved=await commitRoomQuantityAdjustment(projectId,request,'USER_UPDATE');
      });
      if(!saved||activeProjectIdRef.current!==projectId)throw Error('Dự án đã chuyển trong lúc lưu; mở lại dự án nguồn để xác minh.');
      const acknowledged=saved as Awaited<ReturnType<typeof commitRoomQuantityAdjustment>>;
      const apply=(data:typeof present)=>{
        const rooms=new Map(acknowledged.rooms.map(r=>[r.id,r]));
        return {...data,roomProgressList:data.roomProgressList.map(r=>{const fresh=rooms.get(r.id);return fresh&&Number(fresh.revision||0)>=Number(r.revision||0)?fresh:r;}),
          floorPlans:data.floorPlans.map(f=>acknowledged.floor?.id===f.id&&Number(acknowledged.floor.revision||0)>=Number(f.revision||0)?{...f,highlightMetricCalibration:acknowledged.floor.highlightMetricCalibration,revision:acknowledged.floor.revision,updatedAt:acknowledged.floor.updatedAt}:f)};
      };
      setPresent(apply);if(lastSyncedPresentRef.current)lastSyncedPresentRef.current=apply(lastSyncedPresentRef.current);
      setDataCloudStatus({phase:'synced',lastSyncAt:Date.now(),message:'Firestore đã xác nhận điều chỉnh và lưu nhật ký.'});
    }catch(error){setDataCloudStatus({phase:'conflict',message:error instanceof Error?error.message:String(error)});throw error;}
  };

  const handleUpdateFloorPlanImage = async (id: string, imageUrl: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole) || (FIREBASE_ONLY_RUNTIME && businessDataSource === 'legacy-migration-fallback')) {
      throw new Error('Không đủ quyền thay bản vẽ hoặc dữ liệu đang ở chế độ chỉ đọc.');
    }
    const imageRevision = Date.now();
    const projectId = activeProjectId;
    const uploaderUid = getCurrentRealFirebaseUser()?.uid || '';
    const sameScope = () => Boolean(projectId && uploaderUid && !switchingProjectRef.current
      && activeProjectIdRef.current === projectId && getCurrentRealFirebaseUser()?.uid === uploaderUid);
    const scopeChangedMessage = 'Dự án hoặc tài khoản đã thay đổi hoặc chưa xác minh. Ảnh chưa được áp dụng vào bản vẽ hiện tại.';
    if (!sameScope()) throw new Error(scopeChangedMessage);
    if (!floorPlans.some(plan => plan.id === id)) throw new Error('Không tìm thấy tầng cần thay bản vẽ. Hãy mở lại mặt bằng.');
    try {
      await stageFloorPlanImageOutbox(projectId, id, imageRevision, imageUrl,'USER_UPDATE');
    } catch (err) {
      appendRuntimeDiagnostic({
        level: 'error',
        area: 'floor-plan-image',
        projectId,
        code: 'OUTBOX_STAGE_FAILED',
        message: `Không thể lưu ảnh thay mặt bằng vào outbox: ${err instanceof Error ? err.message : String(err)}`,
      });
      throw new Error('Không thể lưu ảnh mặt bằng an toàn trên thiết bị. Ảnh chưa được thay; hãy thử lại.');
    }
    if (!sameScope()) throw new Error(scopeChangedMessage);
    updateAppData((prev) => (!sameScope() || !prev.floorPlans.some((fp) => fp.id === id) ? prev : {
      ...prev,
      floorPlans: prev.floorPlans.map((fp) => (fp.id === id ? {
        ...fp,
        imageUrl,
        imageRevision,
        imageCloudRevision: 0,
        imageUploadState: 'pending',
        imagePendingByUid: uploaderUid,
        imageOutboxRevision: imageRevision,
        driveFileId: undefined,
        driveUrl: undefined,
        cloudFileId: undefined,
        storageProvider: undefined,
        storagePath: undefined,
        thumbnailPath: undefined,
        storageMd5Hash: undefined,
        storageEtag: undefined,
        imageMimeType: undefined,
        imageFileSize: undefined,
        imageCloudSyncedAt: undefined,
        imageAssetId: null,
        imageAssetOwnerFloorId: null,
        uploadedAt: toLocalDateInputValue(new Date()),
        updatedAt: imageRevision,
        revision: Math.max(Number((fp as any).revision || 0), 0) + 1,
        updatedByUid: uploaderUid || fp.updatedByUid,
      } : fp)),
    }));
  };

  const handleUseExistingFloorPlanAsset = async (targetFloorId: string, sourceFloorId: string): Promise<void> => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) throw new Error('FLOOR_PLAN_ADMIN_REQUIRED');
    if (!targetFloorId || !sourceFloorId || targetFloorId === sourceFloorId) throw new Error('FLOOR_PLAN_SHARED_SOURCE_INVALID');

    const projectId = activeProjectIdRef.current;
    const sourcePlan = floorPlans.find((plan) => plan.id === sourceFloorId);
    const targetPlan = floorPlans.find((plan) => plan.id === targetFloorId);
    if (!sourcePlan || !targetPlan) throw new Error('FLOOR_PLAN_SHARED_TARGET_NOT_FOUND');
    if (!isFloorPlanCloudBinaryReady(sourcePlan)) throw new Error('FLOOR_PLAN_SHARED_SOURCE_NOT_CLOUD_READY');

    const cloudRevision = Math.max(0, Number(sourcePlan.imageCloudRevision || sourcePlan.imageRevision || 0));
    const provider = String(sourcePlan.storageProvider || '').trim();
    const storagePath = String(sourcePlan.storagePath || '').trim();
    const driveFileId = String(sourcePlan.driveFileId || '').trim();
    const canonicalImageUrl = provider && storagePath
      ? `cloud-floorplan:${provider}:${storagePath}`
      : driveFileId
        ? `cloud-floorplan:drive:${projectId}:${driveFileId}`
        : String(sourcePlan.imageUrl || '');

    if (!canonicalImageUrl) throw new Error('FLOOR_PLAN_SHARED_SOURCE_POINTER_MISSING');

    const now = Date.now();
    const uploaderUid = getCurrentRealFirebaseUser()?.uid || '';
    updateAppData((prev) => ({
      ...prev,
      floorPlans: prev.floorPlans.map((plan) => plan.id === targetFloorId ? {
        ...plan,
        imageUrl: canonicalImageUrl,
        driveFileId: sourcePlan.driveFileId,
        driveUrl: sourcePlan.driveUrl,
        cloudFileId: sourcePlan.cloudFileId,
        storageProvider: sourcePlan.storageProvider,
        storagePath: sourcePlan.storagePath,
        thumbnailPath: sourcePlan.thumbnailPath,
        storageMd5Hash: sourcePlan.storageMd5Hash,
        storageEtag: sourcePlan.storageEtag,
        imageMimeType: sourcePlan.imageMimeType,
        imageFileSize: sourcePlan.imageFileSize,
        imageRevision: cloudRevision,
        imageCloudRevision: cloudRevision,
        imageCloudSyncedAt: sourcePlan.imageCloudSyncedAt,
        imageAssetId: sourcePlan.imageAssetId || (provider && storagePath ? `floor-plan-asset:${provider}:${storagePath}` : null),
        imageAssetOwnerFloorId: sourcePlan.imageAssetOwnerFloorId || sourcePlan.id,
        imageUploadState: 'ready',
        imagePendingByUid: null,
        imageOutboxRevision: cloudRevision,
        uploadedAt: sourcePlan.uploadedAt || toLocalDateInputValue(new Date()),
        updatedAt: now,
        revision: Math.max(Number((plan as any).revision || 0), 0) + 1,
        updatedByUid: uploaderUid || plan.updatedByUid,
      } : plan),
    }));
  };

  const handleInspectFloorPlanBulkTargets = async (ids: string[]) => {
    const uniqueIds = Array.from(new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean)));
    const idSet = new Set(uniqueIds);
    const targets = floorPlans.filter((plan) => idSet.has(plan.id));
    if (targets.length !== uniqueIds.length) throw new Error('FLOOR_PLAN_BULK_TARGET_NOT_FOUND');
    const result = await inspectFloorPlanBulkTargets(activeProjectIdRef.current, targets);
    appendRuntimeDiagnostic({
      level: result.blocked.length > 0 ? 'warn' : 'info',
      area: 'floor-plan-image',
      projectId: activeProjectIdRef.current,
      code: 'BULK_PREFLIGHT',
      message: `selected=${uniqueIds.length}; ready=${result.readyIds.length}; blocked=${result.blocked.length}; legacy=${result.legacySafeIds.length}; cloudVerified=${result.cloudVerifiedIds.length}`,
    });
    return result;
  };

  const handleUpdateFloorPlanImages = async (ids: string[], imageUrl: string): Promise<number> => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) throw new Error('FLOOR_PLAN_ADMIN_REQUIRED');
    const uniqueIds = Array.from(new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    if (uniqueIds.length === 1) {
      await handleUpdateFloorPlanImage(uniqueIds[0], imageUrl);
      return 1;
    }

    const projectId = activeProjectIdRef.current;
    const idSet = new Set(uniqueIds);
    const targets = floorPlans.filter((plan) => idSet.has(plan.id));
    if (targets.length !== uniqueIds.length) throw new Error('FLOOR_PLAN_BULK_TARGET_NOT_FOUND');

    const result = await applyFloorPlanImageToMultipleFloors(projectId, targets, imageUrl);
    updateAppData((prev) => ({
      ...prev,
      floorPlans: prev.floorPlans.map((plan) => {
        const metadata = result.metadataByFloorId[plan.id];
        if (!metadata) return plan;
        const displayedHere = plan.id === activeFloorViewId;
        return {
          ...plan,
          ...metadata,
          ...(displayedHere ? {
            imageUrl,
            imageDisplayRevision: Number(metadata.imageCloudRevision || metadata.imageRevision || 0),
            imageDisplaySource: 'memory',
            imageOfflineStale: false,
          } : {}),
        };
      }),
    }));
    appendRuntimeDiagnostic({
      level: 'info',
      area: 'floor-plan-image',
      projectId,
      code: 'BULK_SHARED_ASSET_APPLIED',
      message: `floors=${result.applied}; asset=${result.assetId}; bytes=${result.bytes}`,
    });
    floorPlanSmartCacheKeyRef.current = '';
    setFloorPlanSmartCacheRetryTick((tick) => tick + 1);
    return result.applied;
  };

  // Floor ID is authoritative. Legacy name-only data may be changed only when
  // exactly one physical floor in the project has that name (across ALL Khu/Khối).
  // Duplicate names fail closed rather than silently touching the other building.
  const unambiguousLegacyFloorMatch = (plans: FloorPlan[], targetId: string, name: unknown) => {
    const normalized = String(name || '').trim();
    const matches = plans.filter((floor) => floor.floorName.trim() === normalized);
    return Boolean(normalized && matches.length === 1 && matches[0].id === targetId);
  };

  const handleRenameFloorPlan = (id: string, newName: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    const trimmed = newName.trim();
    if (!trimmed) return;
    updateAppData((prev) => {
      const target = prev.floorPlans.find((fp) => fp.id === id);
      if (!target) return prev;
      const oldName = target.floorName;
      const matches = (recordId: unknown, name: unknown) =>
        String(recordId || '').trim() ? recordId === id : unambiguousLegacyFloorMatch(prev.floorPlans, id, name);
      const renameNames = (raw: unknown) => String(raw || '').split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean)
        .map((name) => name === oldName ? trimmed : name).join(', ');
      return {
        ...prev,
        floorPlans: prev.floorPlans.map((fp) => fp.id === id ? { ...fp, floorName: trimmed } : fp),
        roomProgressList: prev.roomProgressList.map((r) => matches(r.floorId, r.floorName) ? { ...r, floorId: id, floorName: trimmed } : r),
        defects: prev.defects.map((d) => !d.archivedAt && matches(d.floorId, d.floorName) ? { ...d, floorId: id, floorName: trimmed } : d),
        checklist: prev.checklist.map((c) => !c.archivedAt && matches(c.floorId, c.floorName) ? { ...c, floorId: id, floorName: trimmed } : c),
        workVolumes: (prev.workVolumes || []).map((w) => {
          const ids = Array.from(new Set([...(w.floorIds || []), w.floorId || ''].filter(Boolean)));
          const linkedById = ids.includes(id);
          const legacyLinked = ids.length === 0 && String(w.floor || '').split(/[,;\n]+/)
            .some((name) => unambiguousLegacyFloorMatch(prev.floorPlans, id, name));
          if (!linkedById && !legacyLinked) return w;
          // On ID-backed records, derive the label from ALL IDs so the other Khu's
          // duplicate floor name remains present and never gets overwritten.
          const nextFloor = ids.length > 0
            ? ids.map((floorId) => floorId === id ? trimmed : prev.floorPlans.find((fp) => fp.id === floorId)?.floorName)
              .filter(Boolean).join(', ')
            : renameNames(w.floor);
          return { ...w, floor: nextFloor || w.floor };
        }),
        crewRecords: (prev.crewRecords || []).map((cr) => {
          const works = cr.floorWorks || [];
          const hasLink = matches(cr.floorId, cr.floorName)
            || works.some((fw) => matches(fw.floorId, fw.floorName));
          if (!hasLink) return cr;
          const nextWorks = works.map((fw) => matches(fw.floorId, fw.floorName)
            ? { ...fw, floorId: id, floorName: trimmed } : fw);
          const renameParent = matches(cr.floorId, cr.floorName) ||
            (!cr.floorId && unambiguousLegacyFloorMatch(prev.floorPlans, id, cr.floorName));
          return {
            ...cr,
            floorName: nextWorks.length > 0
              ? Array.from(new Set(nextWorks.map((fw) => fw.floorName).filter(Boolean))).join(', ')
              : renameParent ? renameNames(cr.floorName) : cr.floorName,
            floorWorks: nextWorks,
          };
        }),
      };
    });
  };

  const applyFloorDeleteToData = (prev: AppData, deleteIdSet: Set<string>, archivedAt: string): AppData => {
    const originalPlans = prev.floorPlans;
    const legacyIsDeleted = (name: unknown) => {
      const normalized = String(name || '').trim();
      const matches = originalPlans.filter((fp) => fp.floorName.trim() === normalized);
      return Boolean(normalized && matches.length === 1 && deleteIdSet.has(matches[0].id));
    };
    const linkDeleted = (recordFloorId: unknown, name: unknown) =>
      String(recordFloorId || '').trim() ? deleteIdSet.has(String(recordFloorId)) : legacyIsDeleted(name);
    const splitNames = (raw: unknown) => String(raw || '').split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean);
    const workVolumesAfterFloorDelete = (prev.workVolumes || []).map((w) => {
      const ids = Array.from(new Set([...(w.floorIds || []), w.floorId || ''].filter(Boolean)));
      const remainingIds = ids.filter((id) => !deleteIdSet.has(id));
      const linked = ids.some((id) => deleteIdSet.has(id)) ||
        (ids.length === 0 && splitNames(w.floor).some(legacyIsDeleted));
      if (!linked) return w;
      const nextNames = ids.length > 0
        ? remainingIds.map((id) => originalPlans.find((fp) => fp.id === id)?.floorName).filter(Boolean)
        : splitNames(w.floor).filter((name) => !legacyIsDeleted(name));
      return { ...w, floorIds: remainingIds, floorId: remainingIds[0] || undefined,
        floor: nextNames.length ? nextNames.join(', ') : 'Chưa gán tầng' };
    });
    const crewRecordsAfterFloorDelete = (prev.crewRecords || []).map((record) => {
      const existingWorks = record.floorWorks || [];
      const nextWorks = existingWorks.filter((fw) => !linkDeleted(fw.floorId, fw.floorName));
      const parentDeleted = linkDeleted(record.floorId, record.floorName);
      if (!parentDeleted && nextWorks.length === existingWorks.length) return record;
      const nextNames = nextWorks.length > 0
        ? Array.from(new Set(nextWorks.map((fw) => fw.floorName).filter(Boolean)))
        : parentDeleted ? [] : record.floorId
          ? splitNames(record.floorName)
          : splitNames(record.floorName).filter((name) => !legacyIsDeleted(name));
      return { ...record,
        floorId: parentDeleted ? nextWorks.find((fw) => fw.floorId)?.floorId : record.floorId,
        floorName: nextNames.length ? nextNames.join(', ') : undefined,
        floorWorks: nextWorks,
      };
    });
    return {
      ...prev,
      floorPlans: originalPlans.filter((fp) => !deleteIdSet.has(fp.id)).map((fp, index) => ({ ...fp, order: index })),
      roomProgressList: prev.roomProgressList.filter((r) => !linkDeleted(r.floorId, r.floorName)),
      defects: prev.defects.map((d) => !d.archivedAt && linkDeleted(d.floorId, d.floorName)
        ? { ...d, archivedFloorId: d.floorId || originalPlans.find((fp) => legacyIsDeleted(d.floorName) && fp.floorName === d.floorName)?.id,
            archivedFloorName: d.floorName, archivedAt, floorId: '', roomId: undefined }
        : d),
      checklist: prev.checklist.map((c) => !c.archivedAt && linkDeleted(c.floorId, c.floorName)
        ? { ...c, archivedFloorId: c.floorId || originalPlans.find((fp) => legacyIsDeleted(c.floorName) && fp.floorName === c.floorName)?.id,
            archivedFloorName: c.floorName, archivedAt, floorId: undefined, roomId: undefined }
        : c),
      workVolumes: workVolumesAfterFloorDelete,
      crewRecords: crewRecordsAfterFloorDelete,
    };
  };

  const handleDeleteFloorPlan = (id: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    if (floorPlans.length <= 1) {
      alert('Dự án cần duy trì ít nhất 1 mặt bằng tầng!');
      return;
    }
    const targetPlan = floorPlans.find((fp) => fp.id === id);
    if (!targetPlan) return;
    const archivedAt = new Date().toISOString();
    updateAppData((prev) => prev.floorPlans.length <= 1 ? prev : applyFloorDeleteToData(prev, new Set([id]), archivedAt));
    if (trashSettingsRef.current.enabled && floorPlanNeedsCloudUpload(targetPlan)) {
      void syncFloorPlanImageToCloud(activeProjectIdRef.current, targetPlan).catch((err) =>
        console.warn('Trash pre-delete floor-plan upload warning:', err));
    }
    // Preserve the Cloud binary; only verified purge can delete media.
  };

  const handleDeleteMultipleFloorPlans = (ids: string[]) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    const cloudPlansToDelete = floorPlans.filter((fp) => ids.includes(fp.id) && (fp.id !== floorPlans[0]?.id || ids.length < floorPlans.length));
    const archivedAt = new Date().toISOString();
    updateAppData((prev) => {
      const requested = new Set(ids.filter((id) => prev.floorPlans.some((fp) => fp.id === id)));
      if (requested.size >= prev.floorPlans.length && prev.floorPlans.length > 0) requested.delete(prev.floorPlans[0].id);
      if (!requested.size) return prev;
      return applyFloorDeleteToData(prev, requested, archivedAt);
    });
    cloudPlansToDelete.forEach((plan) => {
      if (trashSettingsRef.current.enabled && floorPlanNeedsCloudUpload(plan)) {
        void syncFloorPlanImageToCloud(activeProjectIdRef.current, plan).catch((err) =>
          console.warn('Trash pre-delete floor-plan upload warning:', err));
      }
    });
  };

  const handleDuplicateFloorPlan = (id: string, customName?: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => {
      const sourcePlan = prev.floorPlans.find((fp) => fp.id === id);
      if (!sourcePlan) return prev;

      const newId = createEntityId('fp');
      const newFloorName = customName?.trim() || `${sourcePlan.floorName} (Bản sao)`;
      const now = Date.now();
      const normalizedStructure = normalizeStructureGroupConfig(structureConfig);
      const duplicateStructureGroupId = normalizedStructure.enabled
        ? resolveFloorStructureGroupId(sourcePlan, normalizedStructure)
        : sourcePlan.structureGroupId;

      const sourceCloudReady = isFloorPlanCloudBinaryReady(sourcePlan);
      const sourceImageUrl = String(sourcePlan.imageUrl || '');
      const sourceHasLocalBinary = sourceImageUrl.startsWith('data:image/') || sourceImageUrl.startsWith('blob:');
      const sourceCloudRevision = Math.max(0, Number(sourcePlan.imageCloudRevision || 0));
      const sourceProvider = String(sourcePlan.storageProvider || '').trim();
      const sourceStoragePath = String(sourcePlan.storagePath || '').trim();
      const sharedAssetId = sourceCloudReady
        ? (sourcePlan.imageAssetId || (sourceProvider && sourceStoragePath ? `floor-plan-asset:${sourceProvider}:${sourceStoragePath}` : null))
        : null;
      const sharedAssetOwnerFloorId = sourceCloudReady
        ? (sourcePlan.imageAssetOwnerFloorId || sourcePlan.id)
        : null;

      const newPlan: FloorPlan = {
        ...sourcePlan,
        id: newId,
        floorName: newFloorName,
        ...(duplicateStructureGroupId ? { structureGroupId: duplicateStructureGroupId } : {}),
        uploadedAt: toLocalDateInputValue(new Date()),
        // A cloud-ready immutable drawing is safe to share between duplicated floors.
        // This is the same pointer model used by bulk apply: no duplicate upload, no
        // fake pending revision, and every floor still keeps its own business data.
        imageUrl: sourceCloudReady || sourceHasLocalBinary ? sourcePlan.imageUrl : '',
        driveFileId: sourceCloudReady ? sourcePlan.driveFileId : undefined,
        driveUrl: sourceCloudReady ? sourcePlan.driveUrl : undefined,
        cloudFileId: sourceCloudReady ? sourcePlan.cloudFileId : undefined,
        storageProvider: sourceCloudReady ? sourcePlan.storageProvider : undefined,
        storagePath: sourceCloudReady ? sourcePlan.storagePath : undefined,
        thumbnailPath: sourceCloudReady ? sourcePlan.thumbnailPath : undefined,
        storageMd5Hash: sourceCloudReady ? sourcePlan.storageMd5Hash : undefined,
        storageEtag: sourceCloudReady ? sourcePlan.storageEtag : undefined,
        imageFileSize: sourceCloudReady ? sourcePlan.imageFileSize : (sourceHasLocalBinary ? sourcePlan.imageFileSize : undefined),
        imageCloudRevision: sourceCloudReady ? sourceCloudRevision : 0,
        imageCloudSyncedAt: sourceCloudReady ? sourcePlan.imageCloudSyncedAt : undefined,
        imageAssetId: sharedAssetId,
        imageAssetOwnerFloorId: sharedAssetOwnerFloorId,
        imageRevision: sourceCloudReady ? sourceCloudRevision : now,
        updatedAt: now,
      };
      // Upload-state markers are persisted runtime metadata but are intentionally not
      // part of the public FloorPlan business type. Set them explicitly without
      // widening the schema/type surface.
      const newPlanRuntime = newPlan as FloorPlan & Record<string, any>;
      newPlanRuntime.imageUploadState = sourceCloudReady ? 'ready' : undefined;
      newPlanRuntime.imagePendingByUid = null;
      newPlanRuntime.imageOutboxRevision = sourceCloudReady ? sourceCloudRevision : undefined;

      // Safe duplicate: copy geometry, categories, quantities and assignments, but
      // reset all actual construction / inspection results. A new floor must never
      // inherit completed work or Defects from the source floor.
      const sourceRooms = prev.roomProgressList.filter((r) => r.floorId === id || (!r.floorId && r.floorName === sourcePlan.floorName));
      const roomIdMap: Record<string, string> = {};
      const clonedRooms: RoomProgressItem[] = sourceRooms.map((r) => {
        const cloned = JSON.parse(JSON.stringify(r)) as RoomProgressItem;
        const newRoomId = createEntityId('ROOM');
        roomIdMap[r.id] = newRoomId;
        const clonedStages = cloned.subItems?.map((sub) => ({
          ...sub,
          id: createEntityId('sub'),
          status: 'Chưa làm' as const,
          inspectionStatus: 'Chưa nghiệm thu' as const,
          targetDate: '',
        }));
        const copiedFormulaSettings = remapDuplicatedRoomFormulaSettings(cloned, clonedStages);
        return {
          ...cloned,
          id: newRoomId,
          floorId: newId,
          floorName: newFloorName,
          frameStatus: 'Chưa làm',
          boardStatus: 'Chưa làm',
          frameInspectionStatus: 'Chưa nghiệm thu',
          boardInspectionStatus: 'Chưa nghiệm thu',
          inspectionStatus: 'Chưa nghiệm thu',
          inspectorName: '',
          notes: '',
          targetFrameDate: '',
          targetBoardDate: '',
          subItems: clonedStages,
          ...(copiedFormulaSettings !== undefined ? { quantityFormulaSettings: copiedFormulaSettings } : {}),
          createdAt: now,
          updatedAt: now,
        };
      });

      const copiedLayerOrder = remapDuplicatedHighlightOrder(sourceRooms, sourcePlan.highlightLayerOrder, roomIdMap);
      if (copiedLayerOrder !== undefined) newPlan.highlightLayerOrder = copiedLayerOrder;
      else delete newPlan.highlightLayerOrder;

      // Checklist criteria are useful as a template, but all result/history fields
      // are reset for the new floor. Defects are intentionally NOT duplicated.
      const sourceChecklist = prev.checklist.filter((c) => (c.floorId && c.floorId === id) || (!c.floorId && c.floorName === sourcePlan.floorName));
      const clonedChecklist = sourceChecklist.map((c) => ({
        ...c,
        id: createEntityId('CHK'),
        floorId: newId,
        floorName: newFloorName,
        roomId: c.roomId ? roomIdMap[c.roomId] : undefined,
        status: 'pending' as const,
        notes: '',
        inspectedBy: undefined,
        inspectedAt: undefined,
      }));

      const index = prev.floorPlans.findIndex((fp) => fp.id === id);
      const nextPlans = [...prev.floorPlans];
      if (index !== -1) nextPlans.splice(index + 1, 0, newPlan);
      else nextPlans.push(newPlan);

      return {
        ...prev,
        floorPlans: nextPlans.map((fp, idx) => ({ ...fp, order: idx })),
        roomProgressList: [...clonedRooms, ...prev.roomProgressList],
        checklist: [...prev.checklist, ...clonedChecklist],
        // Never clone defects: a duplicate floor starts with zero actual defects.
        defects: prev.defects,
      };
    });
  };

  const handleMoveFloorPlan = (id: string, direction: 'left' | 'right') => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => {
      const index = prev.floorPlans.findIndex((fp) => fp.id === id);
      if (index < 0) return prev;
      const targetIndex = direction === 'left' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.floorPlans.length) return prev;

      const newPlans = [...prev.floorPlans];
      const [moved] = newPlans.splice(index, 1);
      newPlans.splice(targetIndex, 0, moved);
      return {
        ...prev,
        floorPlans: newPlans.map((fp, idx) => ({ ...fp, order: idx })),
      };
    });
  };

  const handleAddDefect = (defect: Omit<DefectItem, 'id' | 'createdAt'> & { id?: string }) => {
    if (!isProjectRoleResolved || !canEditDefectData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền tạo Defect.'); return; }
    updateAppData((prev) => {
      // Find the highest numeric ID in current defects to increment sequentially
      let nextNum = 101;
      const numbers = (prev.defects || [])
        .map((d) => {
          const match = d.id.match(/^DEF-(\d+)/i);
          return match ? parseInt(match[1], 10) : null;
        })
        .filter((n): n is number => n !== null);
      if (numbers.length > 0) {
        const maxNum = Math.max(...numbers);
        nextNum = maxNum + 1;
      }

      const uniqueDefectSuffix = createShortToken(6);
      const newId = defect.id || `DEF-${nextNum}-${uniqueDefectSuffix}`;
      
      const actor = getCurrentRealFirebaseUser();
      const rememberedActor = getRememberedVerifiedAuthIdentity();
      const actorLabel = resolveVerifiedIdentityLabel(actor, rememberedActor);
      const actorUid = actor?.uid || rememberedActor?.uid || '';
      if (!actorLabel) {
        console.warn('[Defect] Không xác định được tài khoản tạo Defect; bỏ qua thao tác để tránh ghi sai Người Tạo.');
        return prev;
      }
      const newDefect: DefectItem = {
        ...defect,
        id: newId,
        createdAt: new Date().toISOString(),
        createdBy: actorLabel,
        ...(actorUid ? { createdByUid: actorUid } : {}),
      };

      return {
        ...prev,
        defects: [newDefect, ...prev.defects],
      };
    },'defects');
  };

  const handleUpdateDefectStatus = (id: string, status: DefectStatus) => {
    if (!isProjectRoleResolved || !canEditDefectData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền cập nhật Defect.'); return; }
    const todayStr = toLocalDateInputValue(new Date());
    updateAppData((prev) => ({
      ...prev,
      defects: prev.defects.map((d) =>
        d.id === id
          ? {
              ...d,
              status,
              completedAt: status === 'Đã khắc phục' || status === 'Đã nghiệm thu'
                ? (d.completedAt || todayStr)
                : undefined,
            }
          : d
      ),
    }),'defects');
  };

  const handleCommitPositionLocks = async (kind: PositionLockKind, entries: PositionLockEntry[], locked: boolean): Promise<void> => {
    if (!FIREBASE_ONLY_RUNTIME || !isOnline || !cloudInitialReady || projectRoleSource !== 'cloud' || businessDataSource !== 'cloud') {
      throw new Error('POSITION_LOCK_CLOUD_NOT_READY');
    }
    if (!isProjectRoleResolved || (kind === 'room'
      ? !canManageFloorPlanStructure(currentUserRole) : !canEditDefectData(currentUserRole))) {
      throw new Error('POSITION_LOCK_NO_PERMISSION');
    }
    const pid = activeProjectIdRef.current;
    const key = kind === 'room' ? 'roomProgressList' : 'defects';
    const local = present[key], baseline = lastSyncedPresentRef.current?.[key] || [];
    for (const e of entries) {
      const current = local.find((v) => v.id === e.id);
      const saved = baseline.find((v) => v.id === e.id);
      if (!current || !saved || current.updatedAt !== saved.updatedAt
        || Number(current.revision || 0) !== Number(saved.revision || 0)) {
        throw new Error('POSITION_LOCK_PENDING_LOCAL_EDIT:' + e.id);
      }
    }
    await queueCloudSave(() => commitPositionLocksOnCloud(pid, kind, entries, locked));
    if (activeProjectIdRef.current !== pid) throw new Error('POSITION_LOCK_PROJECT_SWITCHED');
    // Realtime supplies the canonical row; never autosave a local lock snapshot.
  };

  const handleUpdateDefect = (updatedDefect: DefectItem) => {
    if (!isProjectRoleResolved || !canEditDefectData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền cập nhật Defect.'); return; }
    updateAppData((prev) => ({
      ...prev,
      defects: prev.defects.map((d) => (d.id === updatedDefect.id ? updatedDefect : d)),
    }),'defects');
  };

  const handleDeleteDefect = (id: string) => {
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được xóa Defect.'); return; }
    updateAppData((prev) => ({
      ...prev,
      defects: prev.defects.filter((d) => d.id !== id),
    }));
    // Do not tombstone photo metadata before the Defect deletion is confirmed
    // on Firestore. Photos stay available for forensic recovery even with Trash OFF.
  };

  const handleDeleteMultipleDefects = (ids: string[]) => {
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được xóa Defect.'); return; }
    updateAppData((prev) => ({
      ...prev,
      defects: prev.defects.filter((d) => !ids.includes(d.id)),
    }));
    // Multiple Defect deletes follow the same fail-closed photo-retention policy.
  };

  // Handlers for Room Progress / Acceptance
  // RC2.2.5: EDITOR can update operational field progress on an existing room but
  // cannot mutate the room/floor structural identity or geometry. Firestore Rules
  // enforce the same boundary server-side; this sanitizer keeps the client fail-safe.
  const applyEditorRoomOperationalUpdate = (existing: RoomProgressItem, incoming: Partial<RoomProgressItem>): RoomProgressItem => {
    const operationalKeys: (keyof RoomProgressItem)[] = [
      'frameStatus', 'boardStatus', 'frameInspectionStatus', 'boardInspectionStatus',
      'inspectionStatus', 'inspectorName', 'notes', 'assignedTeam', 'teamId',
      'targetFrameDate', 'targetBoardDate', 'subItems'
    ];
    const next: RoomProgressItem = { ...existing };
    for (const key of operationalKeys) {
      if (Object.prototype.hasOwnProperty.call(incoming, key)) (next as any)[key] = (incoming as any)[key];
    }
    return next;
  };

  // Direct map editor is a scoped geometry update, not a full stale-room save.
  // Revalidate the role, room revision, lock and acceptance inside the latest
  // App snapshot. Other fields, legacy geometry, status and quantities survive.
  const handleSaveDirectHighlightShapes = async (request: DirectHighlightCommitRequest): Promise<void> => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) {
      throw new Error('Chỉ ADMIN được lưu Highlight Cách 2.');
    }
    if (!FIREBASE_ONLY_RUNTIME || !isOnline || !cloudInitialReady || projectRoleSource !== 'cloud' || !projectRoleAllowed ||
        businessDataSource !== 'cloud' || activeProjectIdRef.current !== activeProjectId) {
      throw new Error('Cần tải xong dữ liệu Firestore và có kết nối mạng để lưu an toàn. Bản nháp chưa bị xóa.');
    }
    // The generic autosave is local-first. It must never race with this scoped transaction.
    if (Number(localDirtyRevisionRef.current.roomProgressList || 0) > 0) {
      throw new Error('Phòng còn thao tác chưa đồng bộ. Chờ lưu xong và mở lại trình vẽ trước khi xác nhận.');
    }
    const existing = present.roomProgressList.find((r) => r.id === request.roomId);
    const safe = 'measuredQuantity' in request
      ? canApplyDirectHighlightQuantity(existing, request)
      : canApplyDirectHighlightShapes(existing, request);
    if (!safe || !existing || request.target === 'total') throw new Error('Dữ liệu phòng/hạng mục đã đổi hoặc đã nghiệm thu. Chưa lưu gì.');
    const projectId = activeProjectId;
    setDataCloudStatus({ phase: 'syncing', message: 'Đang kiểm tra phiên bản và xác nhận Cách 2 trên Firestore...' });
    try {
      let saved: RoomProgressItem | null = null;
      await queueCloudSave(async () => { saved = await commitDirectHighlightCas(projectId, request,'USER_UPDATE'); });
      if (!saved || activeProjectIdRef.current !== projectId) throw new Error('Dự án đã chuyển trong lúc lưu. Hãy mở lại để xác minh.');
      const acknowledged = saved as RoomProgressItem;
      const updateAcknowledgedRoom = (rows: RoomProgressItem[]): RoomProgressItem[] => rows.map((r) =>
        r.id === acknowledged.id && Number(r.revision || 0) <= Number(acknowledged.revision || 0) ? acknowledged : r);
      // No updateAppData: that path increments revision and schedules a stale whole-room autosave.
      setPresent((prev) => ({ ...prev, roomProgressList: updateAcknowledgedRoom(prev.roomProgressList) }));
      if (lastSyncedPresentRef.current) lastSyncedPresentRef.current = {
        ...lastSyncedPresentRef.current,
        roomProgressList: updateAcknowledgedRoom(lastSyncedPresentRef.current.roomProgressList),
      };
      setDataCloudStatus({ phase: 'synced', lastSyncAt: Date.now(), message: 'Firestore đã xác nhận Cách 2.' });
    } catch (error) {
      setDataCloudStatus({ phase: 'conflict', message: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };

  // Explicit room-category unlink; realtime remains the source of truth.
  const handleDetachEmptyRoomCategory = async (request: EmptyRoomCategoryDetachRequest): Promise<void> => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole) ||
        !FIREBASE_ONLY_RUNTIME || !isOnline || !cloudInitialReady || projectRoleSource !== 'cloud' || !projectRoleAllowed ||
        businessDataSource !== 'cloud' || activeProjectIdRef.current !== activeProjectId || switchingProjectRef.current) {
      throw new Error('Cần ADMIN đã xác minh, online và tải xong Firestore để gỡ liên kết.');
    }
    if (Number(localDirtyRevisionRef.current.roomProgressList || 0) > 0 ||
        Number(localDirtyRevisionRef.current.workVolumes || 0) > 0) throw new Error('Còn dữ liệu phòng/hạng mục chờ đồng bộ. Hãy đồng bộ xong rồi thử lại.');
    const existing = present.roomProgressList.find(r => r.id === request.roomId);
    validateEmptyRoomCategoryDetach(existing, present.workVolumes, request);
    const projectId = activeProjectId;
    await queueCloudSave(async () => {
      if (activeProjectIdRef.current !== projectId ||
          Number(localDirtyRevisionRef.current.roomProgressList || 0) > 0 ||
          Number(localDirtyRevisionRef.current.workVolumes || 0) > 0) throw new Error('Dự án hoặc dữ liệu chờ lưu đã đổi. Chưa gỡ.');
      await commitEmptyRoomCategoryDetach(projectId, request);
    });
    if (activeProjectIdRef.current !== projectId) throw new Error('Dự án đã chuyển. Mở lại để xác minh trạng thái.');
    // Do not enqueue another full-room write or overwrite a newer local draft.
    // The existing realtime listener publishes the acknowledged room.
  };

  // Category corrections use acknowledged server transactions, not generic
  // autosave. Realtime publishes the committed records without replaying a draft.
  const handleChangeRoomMainCategories = async (requests: RoomMainCategoryChangeRequest[]): Promise<void> => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole) ||
        !FIREBASE_ONLY_RUNTIME || !isOnline || !cloudInitialReady || projectRoleSource !== 'cloud' ||
        !projectRoleAllowed || businessDataSource !== 'cloud' ||
        activeProjectIdRef.current !== activeProjectId || switchingProjectRef.current) {
      throw Error('Cần ADMIN đã xác minh, online và tải xong Firestore để đổi hạng mục.');
    }
    const pending = () => (['roomProgressList','workVolumes','inventory','defects','checklist'] as const)
      .some(key=>Number(localDirtyRevisionRef.current[key] || 0)>0);
    if(pending())throw Error('Còn dữ liệu liên quan chờ đồng bộ. Hãy đồng bộ xong trước khi đổi.');
    if(!requests.length||requests.length>20||new Set(requests.map(r=>r.roomId)).size!==requests.length)throw Error('Mỗi lần đổi tối đa 20 phòng.');
    const ids=new Set(requests.map(r=>r.roomId));
    if(present.inventory.some(v=>v.sourceRoomId&&ids.has(v.sourceRoomId))||
       present.defects.some(v=>v.roomId&&ids.has(v.roomId))||
       present.checklist.some(v=>v.roomId&&ids.has(v.roomId)))throw Error('Phòng có lịch sử Kho/Defect/Checklist. Chưa đổi.');
    requests.forEach(request=>{
      const room=present.roomProgressList.find(r=>r.id===request.roomId);
      if(!room)throw Error('Phòng không tồn tại.');
      validateRoomMainCategoryChange(room,present.workVolumes,request);
    });
    const projectId=activeProjectId;
    await queueCloudSave(async()=>{
      if(activeProjectIdRef.current!==projectId||switchingProjectRef.current||pending())throw Error('Dự án hoặc dữ liệu chờ lưu đã thay đổi. Chưa đổi.');
      await commitRoomMainCategoryChanges(projectId,requests);
    });
    if(activeProjectIdRef.current!==projectId)throw Error('Đã chuyển dự án. Mở lại dự án nguồn để kiểm tra kết quả.');
  };

  // Point count is an explicit stage-scoped save. No historical room quantity,
  // other stage, acceptance or drawing geometry may be rewritten by this action.
  const handleSaveHighlightCount = (request: HighlightCountSaveRequest) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => {
      const existing = prev.roomProgressList.find(room => room.id === request.roomId);
      if (!existing || !canSaveHighlightCount(existing, request)) return prev;
      const patched = applyHighlightCount(existing, request);
      return { ...prev, roomProgressList: prev.roomProgressList.map(room => room.id === request.roomId
        ? { ...patched, updatedAt: Math.max(Date.now(), existing.updatedAt + 1) } : room) };
    });
  };

  const handleSaveRoomProgress = (
    room: Omit<RoomProgressItem, 'id' | 'updatedAt'> & { id?: string }
  ) => {
    const updatedAt = Date.now();
    // Only the manual-order handler owns this field; stale edit forms must not move rooms.
    const { order: _incomingOrder, ...roomFields } = room;
    updateAppData((prev) => {
      const existing = room.id ? prev.roomProgressList.find((r) => r.id === room.id) : undefined;
      if (existing) {
        const candidate = canManageFloorPlanStructure(currentUserRole)
          ? { ...existing, ...roomFields, id: existing.id, createdAt: existing.createdAt || updatedAt, updatedAt }
          : { ...applyEditorRoomOperationalUpdate(existing, room), updatedAt };
        const nextRoom = canManageFloorPlanStructure(currentUserRole) && !existing.positionLocked && existing.inspectionStatus!=='Đạt nghiệm thu'
          ? recalculateLinkedRoomQuantities(candidate,prev.floorPlans.find(fp=>fp.id===candidate.floorId),prev.workVolumes) : candidate;
        return {
          ...prev,
          roomProgressList: prev.roomProgressList.map((r) => (r.id === existing.id ? nextRoom : r)),
        };
      }
      if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return prev;
      const newId = room.id || createEntityId('ROOM');
      return {
        ...prev,
        roomProgressList: [{ ...roomFields, id: newId, createdAt: updatedAt, updatedAt }, ...prev.roomProgressList],
      };
    },'roomProgressList');
  };

  const handleBatchSaveRooms = (rooms: RoomProgressItem[]) => {
    if (!rooms || rooms.length === 0) return;
    const updatedAt = Date.now();
    const roomMap = new Map(rooms.map((r) => [r.id, r]));
    updateAppData((prev) => ({
      ...prev,
      roomProgressList: prev.roomProgressList.map((r) => {
        const updated = roomMap.get(r.id);
        if (!updated) return r;
        const { order: _incomingOrder, ...updatedFields } = updated;
        const candidate = canManageFloorPlanStructure(currentUserRole)
          ? { ...r, ...updatedFields, updatedAt }
          : { ...applyEditorRoomOperationalUpdate(r, updated), updatedAt };
        return canManageFloorPlanStructure(currentUserRole) && !r.positionLocked && r.inspectionStatus!=='Đạt nghiệm thu'
          ? recalculateLinkedRoomQuantities(candidate,prev.floorPlans.find(fp=>fp.id===candidate.floorId),prev.workVolumes) : candidate;
      }),
    }));
  };

  const handleApplyRoomExcelImport = (rooms: RoomProgressItem[], deleteIds: string[]) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    if (!rooms || rooms.length === 0) return;
    const updatedAt = Date.now();
    updateAppData((prev) => {
      const deleteSet = new Set<string>(deleteIds || []);
      const incomingById = new Map<string, RoomProgressItem>(rooms.map((room) => [room.id, room] as const));
      const deletedRoomNameById = new Map<string, string>(
        prev.roomProgressList
          .filter((room) => deleteSet.has(room.id))
          .map((room) => [room.id, room.roomName] as const)
      );
      const retained = prev.roomProgressList
        .filter((room) => !deleteSet.has(room.id))
        .map((room) => {
          const incoming = incomingById.get(room.id);
          if (!incoming) return room;
          const { order: _incomingOrder, ...incomingFields } = incoming;
          return {
            ...room,
            ...incomingFields,
            id: room.id,
            createdAt: room.createdAt || incoming.createdAt || updatedAt,
            updatedAt,
          };
        });
      const retainedIds = new Set<string>(retained.map((room) => room.id));
      const additions = rooms
        .filter((room) => room.id && !retainedIds.has(room.id) && !deleteSet.has(room.id))
        .map((room) => ({
          ...room,
          createdAt: room.createdAt || updatedAt,
          updatedAt,
        }));
      return {
        ...prev,
        roomProgressList: [...additions, ...retained],
        defects: prev.defects.map((defect) => defect.roomId && deleteSet.has(defect.roomId)
          ? {
              ...defect,
              roomId: undefined,
              positionDetail: defect.positionDetail || `Căn / Phòng đã xóa: ${deletedRoomNameById.get(defect.roomId) || defect.roomId}`,
            }
          : defect),
        checklist: prev.checklist.map((item) => item.roomId && deleteSet.has(item.roomId)
          ? {
              ...item,
              roomId: undefined,
              notes: item.notes || `Căn / Phòng đã xóa: ${deletedRoomNameById.get(item.roomId) || item.roomId}`,
            }
          : item),
      };
    });
  };

  const handleCreateMultipleRoomProgress = (rooms: RoomProgressItem[]) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    if (!rooms || rooms.length === 0) return;
    const now = Date.now();
    updateAppData((prev) => {
      const existingIds = new Set(prev.roomProgressList.map((room) => room.id));
      const uniqueNewRooms = rooms
        .filter((room) => room.id && !existingIds.has(room.id))
        .map(({ order: _incomingOrder, ...room }) => ({ ...room, createdAt: room.createdAt || now, updatedAt: now }));
      if (uniqueNewRooms.length === 0) return prev;
      return { ...prev, roomProgressList: [...uniqueNewRooms, ...prev.roomProgressList] };
    });
  };

  const handleDeleteRoomProgress = (id: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => {
      const deletedRoom = prev.roomProgressList.find((r) => r.id === id);
      const deletedLabel = deletedRoom?.roomName || id;
      return {
        ...prev,
        roomProgressList: prev.roomProgressList.filter((r) => r.id !== id),
        // Giữ Defect/Checklist để không mất lịch sử, nhưng bỏ khóa ngoại roomId đã bị xóa.
        defects: prev.defects.map((d) => d.roomId === id
          ? { ...d, roomId: undefined, positionDetail: d.positionDetail || `Căn / Phòng đã xóa: ${deletedLabel}` }
          : d),
        checklist: prev.checklist.map((c) => c.roomId === id
          ? { ...c, roomId: undefined, notes: c.notes || `Căn / Phòng đã xóa: ${deletedLabel}` }
          : c),
      };
    });
  };

  const handleDeleteMultipleRoomProgress = (ids: string[]) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => {
      const deleteSet = new Set(ids);
      const roomNameById = new Map(
        prev.roomProgressList.filter((r) => deleteSet.has(r.id)).map((r) => [r.id, r.roomName])
      );
      return {
        ...prev,
        roomProgressList: prev.roomProgressList.filter((r) => !deleteSet.has(r.id)),
        defects: prev.defects.map((d) => d.roomId && deleteSet.has(d.roomId)
          ? { ...d, roomId: undefined, positionDetail: d.positionDetail || `Căn / Phòng đã xóa: ${roomNameById.get(d.roomId) || d.roomId}` }
          : d),
        checklist: prev.checklist.map((c) => c.roomId && deleteSet.has(c.roomId)
          ? { ...c, roomId: undefined, notes: c.notes || `Căn / Phòng đã xóa: ${roomNameById.get(c.roomId) || c.roomId}` }
          : c),
      };
    });
  };

  const handleReorderRoomProgressList = (reorderedList: RoomProgressItem[]) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    if (reorderedList.length === 0) return;
    updateAppData((prev) => {
      const next = mergeOperationalFloorRoomOrder(prev.roomProgressList, reorderedList);
      return next === prev.roomProgressList ? prev : { ...prev, roomProgressList: next };
    });
  };

  const handleReorderFloorPlans = (reorderedList: FloorPlan[]) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    updateAppData((prev) => ({
      ...prev,
      floorPlans: reorderedList.map((fp, idx) => ({ ...fp, order: idx })),
    }));
  };

  const handleBulkMoveFloorPlansToStructureGroup = (ids: string[], targetGroupId: string) => {
    if (!isProjectRoleResolved || !canManageFloorPlanStructure(currentUserRole)) return;
    const normalizedStructure = normalizeStructureGroupConfig(structureConfig);
    if (!normalizedStructure.enabled || !normalizedStructure.groups.some((group) => group.id === targetGroupId)) return;
    updateAppData((prev) => ({
      ...prev,
      floorPlans: moveFloorsToStructureGroup(prev.floorPlans, ids, targetGroupId, normalizedStructure),
    }));
  };

  // Handlers for Checklist
  const handleUpdateChecklistStatus = (
    id: string,
    status: ChecklistStatus,
    notes?: string,
    inspectedBy?: string
  ) => {
    if (!isProjectRoleResolved || !canEditChecklistData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền cập nhật nghiệm thu Checklist.'); return; }
    updateAppData((prev) => ({
      ...prev,
      checklist: prev.checklist.map((item) => {
        if (item.id === id) {
          return {
            ...item,
            status,
            notes: notes !== undefined ? notes : item.notes,
            inspectedBy: status === 'pending' ? undefined : (inspectedBy || item.inspectedBy),
            inspectedAt: status === 'pending' ? undefined : new Date().toISOString(),
          };
        }
        return item;
      }),
    }),'checklist');
  };

  const handleAddChecklistItem = (item: Omit<ChecklistItem, 'id'>) => {
    if (!isProjectRoleResolved || !canManageChecklistStructure(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được thêm tiêu chí Checklist.'); return; }
    const newId = createEntityId('CHK');
    updateAppData((prev) => ({
      ...prev,
      checklist: [...prev.checklist, { ...item, id: newId }],
    }),'checklist');
  };

  const handleUpdateChecklistItem = (updatedItem: ChecklistItem) => {
    if (!isProjectRoleResolved || !canManageChecklistStructure(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được sửa định nghĩa Checklist.'); return; }
    const normalizedItem: ChecklistItem = updatedItem.status === 'pending'
      ? { ...updatedItem, inspectedBy: undefined, inspectedAt: undefined }
      : updatedItem;
    updateAppData((prev) => ({
      ...prev,
      checklist: prev.checklist.map((item) => (item.id === normalizedItem.id ? normalizedItem : item)),
    }),'checklist');
  };

  const handleDeleteChecklistItem = (id: string) => {
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được xóa Checklist.'); return; }
    updateAppData((prev) => ({
      ...prev,
      checklist: prev.checklist.filter((item) => item.id !== id),
    }));
  };

  const handleDeleteMultipleChecklistItems = (ids: string[]) => {
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được xóa Checklist.'); return; }
    updateAppData((prev) => ({
      ...prev,
      checklist: prev.checklist.filter((item) => !ids.includes(item.id)),
    }));
  };

  // Handlers for Crew/Quân số
  const handleAddCrewRecord = (record: Omit<CrewRecord, 'id'> & { id?: string }) => {
    if (!isProjectRoleResolved || !canEditCrewData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền chấm công/quân số.'); return; }
    const newId = record.id || createEntityId('crew');
    const actorUid = getCurrentRealFirebaseUser()?.uid || '';
    updateAppData((prev) => ({
      ...prev,
      crewRecords: [...prev.crewRecords, {
        ...record,
        id: newId,
        createdAt: Number(record.createdAt || Date.now()),
        ...(actorUid && !record.createdByUid ? { createdByUid: actorUid } : {}),
      }],
    }),'crewRecords');
  };

  // Form-only save. New ADMIN team creation is server-acknowledged and atomic;
  // existing teams and EDITOR's legacy free-name log keep the normal local-first path.
  const handleSaveCrewLogWithTeam = async (record: CrewRecord, editing: boolean): Promise<boolean> => {
    if (!isProjectRoleResolved || !canEditCrewData(currentUserRole)) return false;
    if (FIREBASE_ONLY_RUNTIME && businessDataSource === 'legacy-migration-fallback') {
      alert('Dữ liệu legacy chỉ đọc. Hãy đồng bộ trước khi chỉnh sửa.');
      return false;
    }
    const allowCreate = canManageTeams(currentUserRole);
    let newTeamId = '';
    try { newTeamId=crewAutoTeamId(record.teamName); } catch { /* only necessary for a genuinely new team */ }
    const now = Date.now();
    const actorUid = getCurrentRealFirebaseUser()?.uid || '';
    const plan = (snapshot: AppData) => {
      const matches = snapshot.crewRecords.filter(r=>r.id===record.id);
      if ((editing && (matches.length!==1 || matches[0].deletedAt!=null)) || (!editing && matches.length)) {
        return {ok:false as const,error:'Ghi nhận đã thay đổi hoặc đã tồn tại. Hãy mở lại biểu mẫu.'};
      }
      const original = editing ? matches[0] : undefined;
      if (original && (Number(original.revision||0)!==Number(record.revision||0) || Number(original.updatedAt||0)!==Number(record.updatedAt||0))) return {ok:false as const,error:'Ghi nhận đã thay đổi. Hãy mở lại trước khi lưu.'};
      const nextRecord: CrewRecord = original ? {...original,...record} : {
        ...record,createdAt:Number(record.createdAt || now),
        ...(actorUid && !record.createdByUid ? {createdByUid:actorUid} : {}),
      };
      return planCrewLogTeamLink(snapshot.teams || [],nextRecord,original,allowCreate,newTeamId,now);
    };
    const first = plan(present);
    if (first.ok === false) { alert(first.error); return false; }
    if (first.teams !== present.teams) {
      if (!FIREBASE_ONLY_RUNTIME || !isOnline || !cloudInitialReady || projectRoleSource !== 'cloud' || !projectRoleAllowed ||
          businessDataSource !== 'cloud' || switchingProjectRef.current || syncLockRef.current ||
          activeProjectIdRef.current !== activeProjectId || !lastSyncedPresentRef.current ||
          syncDiagnosticPendingData > 0 || firestorePendingWriteCountRef.current > 0 ||
          dataCloudStatus.phase === 'syncing' || crewAutoTeamCloudBusyRef.current) {
        throw new Error('Đội mới cần kết nối và đồng bộ Firestore trước khi lưu. Ghi nhận chưa lưu, biểu mẫu được giữ nguyên.');
      }
      const projectId = activeProjectId;
      const team = first.teams.find(t=>t.id===first.record.teamId);
      if (!team || team.id !== newTeamId) throw new Error('Không xác định được đội mới.');
      const original = editing ? present.crewRecords.find(r=>r.id===record.id) : undefined;
      let acknowledged: Awaited<ReturnType<typeof commitNewCrewTeamAndLog>> | null = null;
      crewAutoTeamCloudBusyRef.current=true;
      crewAutoTeamCloudEpochRef.current+=1;
      try { await queueCloudSave(async () => {
        if (switchingProjectRef.current || activeProjectIdRef.current !== projectId) throw new Error('Dự án đã chuyển. Chưa lưu.');
        acknowledged = await commitNewCrewTeamAndLog(projectId,team,first.record,original,editing?undefined:'USER_CREATE');
        const saved = acknowledged;
        if (activeProjectIdRef.current !== projectId || switchingProjectRef.current) return;
        const upsert = <T extends {id:string;revision?:number;updatedAt?:number}>(rows:T[], item:T):T[] => {
          const existing = rows.find(r=>r.id===item.id);
          if (!existing) return [...rows,item];
          if (Number(existing.revision||0)>Number(item.revision||0) || Number(existing.updatedAt||0)>Number(item.updatedAt||0)) return rows;
          return rows.map(r=>r.id===item.id ? item : r);
        };
        const apply = (snapshot:AppData):AppData => ({
          ...snapshot,teams:upsert(snapshot.teams||[],saved.team),crewRecords:upsert(snapshot.crewRecords,saved.record),
        });
        // Acknowledged server data is not a fresh local edit. Update baseline and
        // present together, without incrementing revisions or queueing duplicate writes.
        if (lastSyncedPresentRef.current) lastSyncedPresentRef.current=apply(lastSyncedPresentRef.current);
        setPresent(prev=>activeProjectIdRef.current===projectId && !switchingProjectRef.current ? apply(prev) : prev);
        hasUnsavedAllBackupChangesRef.current=true;
      });
      } finally {
        crewAutoTeamCloudBusyRef.current=false;
        crewAutoTeamCloudEpochRef.current+=1;
        setCloudDataRetryTick(t=>t+1);
      }
      if (!acknowledged) throw new Error('Chưa nhận xác nhận Firestore.');
      return true;
    }
    updateAppData(prev=>{
      const latest = plan(prev);
      if (latest.ok === false) { window.setTimeout(()=>alert(latest.error),0); return prev; }
      if (latest.teams !== prev.teams) { window.setTimeout(()=>alert('Danh mục đội đã đổi. Chưa lưu; hãy mở lại biểu mẫu.'),0); return prev; }
      return {...prev,crewRecords:editing ? prev.crewRecords.map(r=>r.id===record.id ? latest.record : r) : [...prev.crewRecords,latest.record]};
    },editing?undefined:'crewRecords');
    return true; // Local-first existing-team save; not a server acknowledgement.
  };

  const handleUpdateCrewRecord = (id: string, record: Partial<CrewRecord>) => {
    if (!isProjectRoleResolved || !canEditCrewData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền sửa chấm công/quân số.'); return; }
    updateAppData((prev) => ({
      ...prev,
      crewRecords: prev.crewRecords.map((r) => (r.id === id ? { ...r, ...record } : r)),
    }));
  };

  const handleDeleteCrewRecord = (id: string) => {
    const actorUid = getCurrentRealFirebaseUser()?.uid || '';
    const target = crewRecords.find((r) => r.id === id);
    if (!isProjectRoleResolved || !target || !canDeleteCrewRecord(currentUserRole, actorUid, target.createdByUid)) {
      console.warn('[RBAC] Chỉ ADMIN hoặc người tạo nhật ký được xóa bản ghi này.');
      return;
    }
    updateAppData((prev) => ({
      ...prev,
      crewRecords: prev.crewRecords.filter((r) => r.id !== id),
    }));
  };

  const handleDeleteMultipleCrewRecords = (ids: string[]) => {
    // Bulk delete remains ADMIN-only to prevent an EDITOR from accidentally removing
    // another person's daily logs. EDITOR still has per-record delete for own entries.
    if (!isProjectRoleResolved || !canDeleteBusinessData(currentUserRole)) { console.warn('[RBAC] Chỉ ADMIN được xóa nhiều nhật ký quân số.'); return; }
    updateAppData((prev) => ({
      ...prev,
      crewRecords: prev.crewRecords.filter((r) => !ids.includes(r.id)),
    }));
  };

  const handleCopyCrewRecordsFromDate = (sourceDate: string, targetDate: string) => {
    if (!isProjectRoleResolved || !canEditCrewData(currentUserRole)) { console.warn('[RBAC] Tài khoản không có quyền sao chép nhật ký quân số.'); return; }
    if (!sourceDate || !targetDate || sourceDate === targetDate) return;
    const actorUid = getCurrentRealFirebaseUser()?.uid || '';
    const targetRecords = crewRecords.filter((record) => record.date === targetDate);
    if (targetRecords.some((record) => !canDeleteCrewRecord(currentUserRole, actorUid, record.createdByUid))) {
      alert('Không thể sao chép đè toàn ngày: có nhật ký của người khác hoặc bản ghi không đủ quyền xóa. Liên hệ ADMIN.');
      return;
    }
    const clonedAt = Date.now();
    updateAppData((prev) => {
      const sourceRecords = prev.crewRecords.filter((r) => r.date === sourceDate);
      if (!sourceRecords.length || prev.crewRecords.some((r) => r.date === targetDate && !canDeleteCrewRecord(currentUserRole, actorUid, r.createdByUid))) return prev;
      const keptRecords = prev.crewRecords.filter((r) => r.date !== targetDate);
      const cloned = sourceRecords.map((r) => ({
        ...r,
        id: createEntityId('crew'),
        date: targetDate,
        createdAt: clonedAt,
        ...(actorUid ? { createdByUid: actorUid } : {}),
        updatedAt: undefined,
        updatedByUid: undefined,
      }));
      return {
        ...prev,
        crewRecords: [...keptRecords, ...cloned],
      };
    });
  };

  const floorNames = useMemo(
    () => Array.from(new Set(floorPlans.map((fp) => fp.floorName))),
    [floorPlans],
  );
  const unhandledDefectsCount = useMemo(
    () => activeDefects.reduce((count, defect) => count + (defect.status !== 'Đã nghiệm thu' ? 1 : 0), 0),
    [activeDefects],
  );

  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [floatingAlertsEnabled, setFloatingAlertsEnabled] = useState(true);

  const floatingAlertPreferenceKey = useMemo(() => {
    const userScope = cloudUserKey || 'signed-out';
    return `construction_floating_alerts_enabled_${activeProjectId}_${userScope}`;
  }, [activeProjectId, cloudUserKey]);

  useEffect(() => {
    try {
      setFloatingAlertsEnabled(localStorage.getItem(floatingAlertPreferenceKey) !== 'false');
    } catch (_) {
      setFloatingAlertsEnabled(true);
    }
  }, [floatingAlertPreferenceKey]);

  const updateFloatingAlertsEnabled = (enabled: boolean) => {
    setFloatingAlertsEnabled(enabled);
    try {
      localStorage.setItem(floatingAlertPreferenceKey, enabled ? 'true' : 'false');
    } catch (_) {}
  };

  const [chatLastMessageAt, setChatLastMessageAt] = useState(0);
  const [chatLastReadAt, setChatLastReadAt] = useState(0);
  const [chatMessageCount, setChatMessageCount] = useState<number | null>(null);
  const [chatLastReadMessageCount, setChatLastReadMessageCount] = useState<number | null>(null);
  const [chatLastMentions, setChatLastMentions] = useState<string[]>([]);
  const [chatLastSenderUid, setChatLastSenderUid] = useState('');
  const [chatToast, setChatToast] = useState<{ sender: string; text: string } | null>(null);
  const lastChatToastTimestampRef = useRef(0);
  const chatUnreadCount = getChatUnreadCount(chatMessageCount, chatLastReadMessageCount, chatLastMessageAt, chatLastReadAt);
  const currentChatUid = getCurrentRealFirebaseUser()?.uid || '';
  const chatMentioned = chatUnreadCount > 0 && chatLastSenderUid !== currentChatUid && (chatLastMentions.includes(currentChatUid) || chatLastMentions.includes('everyone'));

  useEffect(() => {
    if (!activeProjectId || !getCurrentRealFirebaseUser()) {
      setChatLastMessageAt(0);
      setChatLastReadAt(0);
      setChatMessageCount(null);
      setChatLastReadMessageCount(null);
      setChatLastMentions([]);
      setChatLastSenderUid('');
      return;
    }

    let disposed = false;
    let unsubSummary: (() => void) | null = null;
    let unsubRead: (() => void) | null = null;
    let debounceTimer: number | null = null;
    let initialSummary = true;
    let pendingSummary: any = null;
    let pendingRead: { millis: number; count: number | null } | null = null;

    const flushBadgeState = () => {
      debounceTimer = null;
      if (disposed) return;
      if (pendingSummary) {
        const summary = pendingSummary;
        pendingSummary = null;
        const timestamp = summary?.lastMessageAtMillis || 0;
        setChatLastMessageAt(timestamp);
        setChatMessageCount(typeof summary?.messageCount === 'number' ? summary.messageCount : null);
        setChatLastMentions(summary?.lastMentions || []);
        setChatLastSenderUid(summary?.lastSenderUid || '');
        const me = getCurrentRealFirebaseUser();
        if (initialSummary) {
          initialSummary = false;
          lastChatToastTimestampRef.current = timestamp;
        } else if (timestamp > lastChatToastTimestampRef.current && summary?.lastSenderUid && summary.lastSenderUid !== me?.uid) {
          lastChatToastTimestampRef.current = timestamp;
          setChatToast({ sender: summary.lastSenderName || 'Thành viên', text: summary.lastMessageText || 'Đã gửi một tin nhắn' });
          window.setTimeout(() => setChatToast(null), 5000);
        }
      }
      if (pendingRead) {
        setChatLastReadAt(pendingRead.millis);
        setChatLastReadMessageCount(pendingRead.count);
        pendingRead = null;
      }
    };

    const scheduleFlush = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(flushBadgeState, 180);
    };

    const stopBadgeListeners = (clearPending = false) => {
      unsubSummary?.();
      unsubRead?.();
      unsubSummary = null;
      unsubRead = null;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (clearPending) {
        pendingSummary = null;
        pendingRead = null;
      }
    };

    const startBadgeListeners = () => {
      stopBadgeListeners(true);
      if (disposed || document.visibilityState !== 'visible') return;
      initialSummary = true;
      unsubSummary = subscribeConversationSummary(activeProjectId, (summary) => {
        pendingSummary = summary;
        scheduleFlush();
      });
      unsubRead = subscribeConversationReadState(activeProjectId, (millis, count) => {
        pendingRead = { millis, count: typeof count === 'number' ? count : null };
        scheduleFlush();
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') startBadgeListeners();
      else stopBadgeListeners(true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    startBadgeListeners();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      stopBadgeListeners(true);
    };
  }, [activeProjectId, cloudUserKey]);


  const dueDateAlerts = useMemo(() => {
    return collectDueDateAlerts(workVolumes, checklist, activeDefects);
  }, [workVolumes, checklist, activeDefects]);

  const handleNavigateFromAlert = (alertItem: DueDateAlertItem, fromNotificationCenter = false) => {
    const kind: ContextReturnKind = fromNotificationCenter ? 'notifications' : 'tab';
    if (alertItem.type === 'workVolume') {
      navigateFromLink('volume', kind);
    } else if (alertItem.type === 'checklist') {
      navigateFromLink('checklist', kind);
    } else if (alertItem.type === 'defect') {
      const defect = alertItem.originalItem as DefectItem;
      const navigationRequest = {
        projectId: activeProjectId,
        defectId: defect.id,
        floorId: defect.floorId,
        x: defect.x,
        y: defect.y,
        requestedAt: Date.now(),
      };
      try {
        sessionStorage.setItem('qlct_pending_defect_navigation', JSON.stringify(navigationRequest));
      } catch (_) {}
      appendRuntimeDiagnostic({
        level: 'info',
        area: 'defect-navigation',
        projectId: activeProjectId,
        code: 'REQUEST',
        message: `request defect=${defect.id} floor=${defect.floorId || ''} x=${Number(defect.x || 0)} y=${Number(defect.y || 0)}`,
      });
      navigateFromLink('floorplan', kind);
      // sessionStorage covers the not-yet-mounted FloorPlan tab. The event covers the
      // important case where the user is ALREADY on Mặt bằng: setActiveTab('floorplan')
      // does not remount the component, so storage-only navigation previously did nothing.
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('qlct-defect-navigation-request', { detail: navigationRequest }));
      }, 50);
    }
  };

  const handleContextReturn = () => {
    const frame = contextReturnFrames[contextReturnFrames.length - 1];
    if (!frame) return;
    setContextReturnFrames((previous) => previous.slice(0, -1));
    if (frame.projectId !== activeProjectId) return;
    if (frame.kind === 'crew-voucher') {
      // Both the contextual header and voucher-card Back must take this same
      // path. A mounted PC crew modal survives; mobile restores from App state.
      setWarehouseVoucherFocus(null);
      if (crewVoucherOrigin?.projectId === activeProjectId) {
        setCrewVoucherReturnRequest({
          ...crewVoucherOrigin,
          token: ++crewVoucherReturnSequenceRef.current,
        });
      }
    }
    try {
      const storageKey = (frame.kind === 'crew-detail' || frame.kind === 'crew-voucher') ? 'qlct_crew_detail_return_v1'
        : frame.kind === 'volume-detail' ? 'qlct_volume_detail_return_v1' : '';
      if (storageKey) {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
        if (saved?.projectId === activeProjectId) sessionStorage.setItem(storageKey, JSON.stringify({ ...saved, restore: true }));
      }
      if (frame.kind === 'health-center') sessionStorage.setItem('qlct_health_center_reopen_v1', activeProjectId);
    } catch (_) {}
    // Return without creating another history frame, preserving a prior step for multi-hop links.
    navigateToTab(frame.tab, true);
    if (frame.kind === 'notifications') setIsNotificationCenterOpen(true);
    if (frame.kind === 'health-center') {
      window.setTimeout(() => window.dispatchEvent(new Event('qlct-health-center-return')), 60);
    }
  };

  const handleExportExcel = () => {
    setIsExportPdfOpen(true);
  };

  const hasExcelExport = ['warehouse', 'volume', 'floorplan', 'checklist', 'crew'].includes(activeTab);
  // Presentation-only logout gate: do not abandon uncommitted Firestore or R2 work.
  // Gate is re-evaluated on click as well as when drawing the desktop account menu.
  const desktopAccountHasPendingSync = !cloudInitialReady
    || firestorePendingWriteCount > 0
    || syncDiagnosticPendingData > 0
    || syncDiagnosticPendingMetadata > 0
    || Number(photoCloudStatus.pending || 0) > 0
    || floorPlanImageSyncPendingRef.current.size > 0
    || floorPlanImageSyncInFlightRef.current.size > 0;
  const desktopRefreshInputs = useRef(new WeakSet<Element>());
  const desktopRefreshCheck = useRef<() => ReturnType<typeof desktopRefreshProblem>>(() => 'Chưa xác minh được đồng bộ.');
  const desktopRefreshBusy = useRef(false);
  const refreshState = () => ({
    ready: isHydrated && cloudInitialReady && isProjectRoleResolved && projectRoleAllowed
      && !isInitializing && !isRestoring && !isLoadingProject && !!getCurrentRealFirebaseUser(),
    online: isOnline && navigator.onLine,
    draft: !!document.querySelector('[data-hnl-native-refresh-unsaved="true"]') || Array.from(document.querySelectorAll('input, textarea, select, [contenteditable="true"]'))
      .some(input => !!input.getClientRects().length && desktopRefreshInputs.current.has(input)),
    dirty: Object.values(localDirtyRevisionRef.current).some(revision => Number(revision || 0) > 0)
      || localMetadataDirtyRevisionRef.current > 0,
    pending: firestorePendingWriteCountRef.current > 0 || syncDiagnosticPendingData > 0 || syncDiagnosticPendingMetadata > 0
      || Number(photoCloudStatus.pending || 0) > 0 || warehouseOrderSync.pendingCount > 0
      || floorPlanImageSyncPendingRef.current.size > 0,
    busy: isSaving || paymentSync.saving || syncLockRef.current || switchingProjectRef.current || dataCloudStatus.phase === 'syncing'
      || photoCloudStatus.phase === 'syncing' || floorPlanImageSyncInFlightRef.current.size > 0
      || undoCloudBusyRef.current || crewAutoTeamCloudBusyRef.current,
    failed: dataCloudStatus.phase === 'error' || dataCloudStatus.phase === 'conflict' || photoCloudStatus.phase === 'error'
      || !!warehouseOrderSync.saveError || !!paymentSync.error,
  });
  desktopRefreshCheck.current = () => desktopRefreshProblem(refreshState());
  useEffect(() => {
    if (!isDesktopRuntime) return;
    const bridge = window as Window & {hNLRequestSafeReloadV1?: () => void};
    const track = (event: Event) => {
      const node = event.target;
      if (event.isTrusted && node instanceof Element
          && node.matches('input:not([type="search"]), textarea, select, [contenteditable="true"]')
          && (node.closest('form, [role="dialog"], [aria-modal="true"]') || node.matches('textarea, [contenteditable="true"]'))) {
        desktopRefreshInputs.current.add(node);
      }
    };
    const request = async () => {
      if (desktopRefreshBusy.current) return;
      desktopRefreshBusy.current = true;
      try {
        const project = activeProjectIdRef.current;
        const uid = getCurrentRealFirebaseUser()?.uid;
        let problem = desktopRefreshCheck.current();
        if (!problem) {
          const chat = await getChatRefreshOutboxState();
          if (bridge.hNLRequestSafeReloadV1 !== request) return;
          if (project !== activeProjectIdRef.current || uid !== getCurrentRealFirebaseUser()?.uid)
            problem = 'Tài khoản hoặc dự án vừa thay đổi. Hãy kiểm tra rồi thử lại.';
          else problem = desktopRefreshCheck.current() || (chat === 'pending'
            ? 'Còn tin nhắn đang chờ đồng bộ. Hãy đợi gửi xong rồi thử lại.'
            : chat === 'unknown' ? 'Chưa xác minh được hàng đợi Chat. Trang hiện tại được giữ nguyên.' : undefined);
        }
        if (problem) { window.alert(problem); return; }
        window.location.reload();
      } catch {
        window.alert('Chưa xác minh được đồng bộ. Trang hiện tại được giữ nguyên.');
      } finally { desktopRefreshBusy.current = false; }
    };
    document.addEventListener('input', track, true);
    document.addEventListener('change', track, true);
    bridge.hNLRequestSafeReloadV1 = request;
    return () => {
      document.removeEventListener('input', track, true);
      document.removeEventListener('change', track, true);
      if (bridge.hNLRequestSafeReloadV1 === request) delete bridge.hNLRequestSafeReloadV1;
    };
  }, [isDesktopRuntime]);
  const handleDesktopAccountSignOut = async () => {
    if (!isOnline || desktopAccountHasPendingSync || await hasPendingChatOutboxForCurrentUser()) {
      alert('Không thể đăng xuất khi đang ngoại tuyến hoặc còn dữ liệu (kể cả tin nhắn Chat) chờ đồng bộ. Hãy kết nối mạng và đợi đồng bộ hoàn tất.');
      return;
    }
    // Existing confirmation / role reset / AuthGate lifecycle remain authoritative.
    await signOutGoogle();
  };
  const handleDesktopLockNow = () => {
    if (getStoredPinLockConfig().enabled) setIsAppLocked(true);
    else {
      setSecurityModalEntryPoint('pin');
      setIsSecurityModalOpen(true); // Allow the owner to configure PIN first.
    }
  };

  const teamRateUid = getCurrentRealFirebaseUser()?.uid || '';
  const teamRateScope = isProjectRoleResolved && projectRoleAllowed && currentUserRole === 'ADMIN'
    && projectRoleSource === 'cloud' && teamRateUid && activeProjectId
    ? JSON.stringify([activeProjectId,teamRateUid]) : '';
  teamRateAccessRef.current = teamRateScope;
  const renderTeamRateRestore = teamRateScope ? () => (
    <React.Suspense fallback={<p role="status" className="text-xs">Đang mở khôi phục đơn giá…</p>}>
      <ProjectTeamRateSheet key={teamRateScope} projectId={activeProjectId} uid={teamRateUid} projectName={projectName}
        rooms={roomProgressList} floorPlans={floorPlans} workVolumes={computedWorkVolumes} restoreInline
        onClose={()=>undefined} />
    </React.Suspense>
  ) : undefined;
  // Report rates use a separate, read-only exact-project catalog snapshot;
  // payment overrides and aggregate progress remain independent.
  const loadChildReportCatalog = teamRateScope ? async () => {
    const stillActive=()=>teamRateAccessRef.current===teamRateScope&&activeProjectIdRef.current===activeProjectId&&getCurrentRealFirebaseUser()?.uid===teamRateUid;
    if(!stillActive())throw new DOMException('Dự án hoặc quyền truy cập đã đổi','AbortError');
    const {readChildCatalogBackup}=await import('./lib/projectChildCatalogStore');
    const catalog=await readChildCatalogBackup(activeProjectId,teamRateUid);
    if(!stillActive()||catalog.projectId!==activeProjectId)throw new DOMException('Dự án hoặc quyền truy cập đã đổi','AbortError');
    return catalog;
  } : undefined;
  const loadTeamPaymentRates = teamRateScope ? async () => {
    const scopeStillActive = () => teamRateAccessRef.current === teamRateScope
      && activeProjectIdRef.current === activeProjectId && getCurrentRealFirebaseUser()?.uid === teamRateUid;
    if (!scopeStillActive()) throw new DOMException('Dự án hoặc quyền truy cập đã đổi', 'AbortError');
    const { readProjectTeamRates } = await import('./lib/projectTeamRateStore');
    const { selectTeamRates,collectTeamRateItems } = await import('./utils/projectTeamRates');
    const { getProjectTeamRateItems } = await import('./utils/teamUtils');
    if (!scopeStillActive()) throw new DOMException('Dự án hoặc quyền truy cập đã đổi', 'AbortError');
    const rates = await readProjectTeamRates(activeProjectId,teamRateUid);
    if (!scopeStillActive()) throw new DOMException('Dự án hoặc quyền truy cập đã đổi', 'AbortError');
    const output=new Map<string,number|null>(selectTeamRates(rates,collectTeamRateItems(getProjectTeamRateItems(roomProgressList,computedWorkVolumes,floorPlans))));
    const {readChildCatalogBackup}=await import('./lib/projectChildCatalogStore');
    const {currentChildCatalogRate,childCatalogPaymentRateKey}=await import('./utils/projectChildCatalog');
    // The same project-admin scope used for payment rates also guards catalog prices.
    // Catalog metadata can resolve approved legacy names even before a room is linked.
    const {items,rates:prices}=await readChildCatalogBackup(activeProjectId,teamRateUid);
    if (!scopeStillActive()) throw new DOMException('Dự án hoặc quyền truy cập đã đổi', 'AbortError');
    for(const item of items){
      const price=currentChildCatalogRate(item,prices);
      if(price)output.set(childCatalogPaymentRateKey(item.parentId,item.id,item.unit),price.amount);
    }
    return Object.assign(output,{catalogItems:items});
  } : undefined;

  return (
    <div data-hnl-desktop-design={visibleTab !== 'home' ? desktopWorkspaceMode : 'classic'} data-hnl-pc-home-modern={visibleTab === 'home' && desktopWorkspaceMode === 'modern' ? 'true' : 'false'} data-hnl-desktop-native={isDesktopRuntime ? 'true' : 'false'} className={`min-h-screen bg-slate-100 text-slate-900 font-sans selection:bg-blue-200 ${isDesktopRuntime || chromeDesktopSite ? 'pl-[84px]' : 'lg:pl-[84px]'}`}>
      {superAdminUiSettings.festivalEffect !== 'off' && activeTab === 'home' && !isMobileRuntime && !chromeDesktopSite && (
        <React.Suspense fallback={null}>
          <FestivalEffects mode={superAdminUiSettings.festivalEffect} enabled />
        </React.Suspense>
      )}
      {/* Mobile & Responsive Shell Frame */}
      <div
        data-hnl-app-shell="true"
        className={`w-full max-w-lg md:max-w-3xl lg:max-w-none mx-auto bg-slate-50 min-h-screen shadow-2xl relative border-x border-slate-200 overflow-x-hidden ${isSoftKeyboardOpen ? 'pb-0' : 'pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-4'}`}
      >
        {/* Sticky Top Header */}
        <GoogleAuthHeader
          projectName={projectName}
              appDisplayName={superAdminUiSettings.appDisplayName}
              logoUrl={superAdminUiSettings.logoUrl}
          projectId={activeProjectId}
          lastUpdatedAt={lastUpdatedAt}
          setProjectName={handleUpdateProjectName}
          onSyncAll={handleSyncAll}
          isSyncing={isSyncing}
          onOpenExportPdf={() => setIsExportPdfOpen(true)}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndoShared}
          canRedo={canRedoShared}
          onOpenProjectManager={handleOpenProjectManager}
          onOpenSecurity={() => setIsSecurityModalOpen(true)}
          dueDateAlertCount={dueDateAlerts.length}
          onOpenNotificationCenter={() => setIsNotificationCenterOpen(true)}
          userRole={currentUserRole}
        />

        <PushEventOpener uid={cloudUserKey.split(':')[0]||''}
          getScope={()=>({
            uid:getCurrentRealFirebaseUser()?.uid||'',projectId:activeProjectIdRef.current,tab:String(navigationTargetRef.current||activeTabRef.current),
            checklistVisible:showChecklistModule,
            problem: isAppLocked||isSecurityModalOpen||isProjectManagerOpen||isExportPdfOpen||isNotificationCenterOpen||!!pendingFileRestorePrompt
              || !!document.querySelector('[role="dialog"], [aria-modal="true"], [data-hnl-native-refresh-unsaved="true"]')
              || !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')
              ? 'Hãy lưu hoặc đóng biểu mẫu trước khi mở thông báo.'
              : projectRoleSource!=='cloud' ? 'Chưa xác minh quyền truy cập công trường.'
              : desktopRefreshProblem(refreshState()),
          })}
          onNavigate={tab=>navigateFromLink(tab)} />

        {pendingFileRestorePrompt && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 text-xs text-amber-900 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 font-bold">
                <HardDrive className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-amber-950">Tệp tự động lưu có dữ liệu mới hơn: </span>
                <span className="text-amber-800">
                  "{pendingFileRestorePrompt.handleName}" (Cập nhật: {formatDateTime(pendingFileRestorePrompt.fileUpdatedAt)})
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (pendingFileRestorePrompt.isAll) {
                    handleRestoreAllStorageData(pendingFileRestorePrompt.fileData);
                  } else {
                    handleRestoreData(pendingFileRestorePrompt.fileData);
                  }
                  setPendingFileRestorePrompt(null);
                }}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold transition-all shadow-2xs cursor-pointer flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Phục hồi từ Tệp
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingFileRestorePrompt(null);
                }}
                className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded-lg font-semibold transition-all cursor-pointer"
              >
                Bỏ qua
              </button>
            </div>
          </div>
        )}
        
        <MultiProjectOverview
          isOpen={isMultiProjectOverviewOpen}
          projects={authorizedChatProjects}
          activeProjectId={activeProjectId}
          onClose={() => setIsMultiProjectOverviewOpen(false)}
          onOpenProject={async (projectId) => {
            try {
              await switchProject(projectId);
              setIsMultiProjectOverviewOpen(false);
            } catch (error) {
              window.alert('Chưa chuyển dự án: ' + (error instanceof Error ? error.message : String(error)));
            }
          }}
          onManageProjects={() => {
            setIsMultiProjectOverviewOpen(false);
            handleOpenProjectManager('projects');
          }}
        />

        {isProjectManagerOpen && (
          <ProjectManagerModal 
            isOpen={true} 
            onClose={() => setIsProjectManagerOpen(false)} 
            activeProjectId={activeProjectId}
            buildCanonicalActiveBackupSnapshot={buildFirebaseOnlyCanonicalBackupSnapshot}
            renderTeamRateRestore={renderTeamRateRestore}
            initialTab={projectManagerInitialTab}
            userRole={currentUserRole}
            autoSyncEnabled={autoSyncEnabled}
            setAutoSyncEnabled={setAutoSyncEnabled}
            onDriveSyncUpAll={!FIREBASE_ONLY_RUNTIME && googleServerBackendAvailable ? handleDriveSyncUpAll : undefined}
            onDriveSyncDownAll={!FIREBASE_ONLY_RUNTIME && googleServerBackendAvailable ? handleDriveSyncDownAll : undefined}
            localAllSyncStatus={localAllSyncStatus}
            localAllFileName={localAllFileName}
            localAllFileHandle={localAllFileHandle}
            onLinkLocalAllFile={handleLinkLocalAllFile}
            onUnlinkLocalAllFile={handleUnlinkLocalAllFile}
            onRequestLocalAllFilePermission={handleRequestLocalAllFilePermission}
            autosaveVersions={autosaveVersions.filter(v=>!v.ownerUid || v.ownerUid===getCurrentRealFirebaseUser()?.uid)}
            onRestoreAutoSaveVersion={handleRestoreAutoSaveVersion}
            onCreateManualBackup={handleCreateManualBackup}
            onDeleteAutoSaveVersion={handleDeleteAutoSaveVersion}
            fullAppData={{
              projectName,
              contractorName,
              inspectorName,
              projectLocation,
              materialNorms,
              inventory,
              workVolumes,
              floorPlans,
              defects,
              roomProgressList,
              checklist,
              crewRecords,
              teams,
              updatedAt: lastUpdatedAt,
            }}
            onRestoreData={handleRestoreData}
            onSwitchProject={switchProject}
            onFlushCurrentProject={async () => await saveCurrentProject(activeProjectId)}
            dataCloudStatus={dataCloudStatus}
            photoCloudStatus={photoCloudStatus}
          />
        )}

        {/* Offline & Sync Status Banner */}
        <OfflineSyncBanner onAutoSync={!FIREBASE_ONLY_RUNTIME && googleServerBackendAvailable ? handleSyncAll : undefined} isSyncing={isSyncing} userRole={currentUserRole} roleResolved={isProjectRoleResolved} roleSource={projectRoleSource} firestorePendingWriteCount={firestorePendingWriteCount} firebaseOnly={FIREBASE_ONLY_RUNTIME} verifiedSnapshotFallback={businessDataSource === 'verified-offline-snapshot'} />

        {FIREBASE_ONLY_RUNTIME&&isProjectRoleResolved&&projectRoleAllowed&&canEditProjectData(currentUserRole)&&getCurrentRealFirebaseUser()?.uid&&(
          <RoomWriteRecoveryBanner key={activeProjectId+':'+cloudUserKey} projectId={activeProjectId} uid={getCurrentRealFirebaseUser()!.uid}/>
        )}

        {/* Contextual return is shown only after following a link, never on primary-tab navigation. */}
        {contextReturnFrames.length > 0 && contextReturnFrames[contextReturnFrames.length - 1].projectId === activeProjectId
          && !(activeTab === 'warehouse' && warehouseVoucherFocus?.projectId === activeProjectId) && (
          <div className="sticky top-0 z-[65] border-b border-indigo-100 bg-slate-50/95 px-4 py-2 shadow-sm backdrop-blur-sm" data-hnl-cross-module-return="true">
            <ContextBackButton
              label={contextReturnFrames[contextReturnFrames.length - 1].kind === 'notifications'
                ? 'Trung tâm thông báo'
                : contextReturnFrames[contextReturnFrames.length - 1].kind === 'health-center'
                  ? 'Trung tâm kiểm tra dữ liệu'
                  : contextReturnFrames[contextReturnFrames.length - 1].kind === 'crew-voucher' ? 'Thống kê Căn/Phòng & Defect'
                    : contextReturnFrames[contextReturnFrames.length - 1].kind === 'crew-detail' ? 'Thống kê Quân số'
                  : contextReturnFrames[contextReturnFrames.length - 1].kind === 'volume-detail' ? 'Chi tiết khối lượng'
                    : CONTEXT_TAB_LABEL[contextReturnFrames[contextReturnFrames.length - 1].tab]}
              onClick={handleContextReturn}
            />
          </div>
        )}

        {/* Shared PC workspace: presentation only; all actions call existing App handlers. */}
        <DesktopWorkspaceHeader
          activeTab={visibleTab}
          mode={desktopWorkspaceModeChoice}
          onChangeMode={updateDesktopWorkspaceMode}
          projectName={projectName}
          online={isOnline}
          userRole={currentUserRole}
          onOpenProjects={() => {
            const hasPendingLocal = Object.values(localDirtyRevisionRef.current).some((revision) => Number(revision || 0) > 0)
              || localMetadataDirtyRevisionRef.current > 0 || isSaving;
            const hasPendingCloud = firestorePendingWriteCount > 0
              || syncDiagnosticPendingData > 0 || syncDiagnosticPendingMetadata > 0
              || Number(photoCloudStatus.pending || 0) > 0 || warehouseOrderSync.pendingCount > 0
              || floorPlanImageSyncPendingRef.current.size > 0 || floorPlanImageSyncInFlightRef.current.size > 0;
            if ((hasPendingLocal || hasPendingCloud || warehouseOrderSync.saveError) && !window.confirm(
              'Dự án đang có thay đổi chưa hoàn tất lưu/đồng bộ.\n\n' +
              'Hãy kiểm tra các bản nháp và trạng thái đồng bộ trước khi đổi dự án.\n' +
              'Bấm OK để mở danh sách dự án (chưa chuyển ngay), hoặc Hủy để tiếp tục tại dự án hiện tại.'
            )) return;
            handleOpenProjectManager('projects');
          }}
          onOpenReports={() => setIsExportPdfOpen(true)}
          onOpenNotifications={() => setIsNotificationCenterOpen(true)}
          onOpenSecurity={() => setIsSecurityModalOpen(true)}
          onNavigate={(tab) => navigateToTab(tab)}
          showChecklist={showChecklistModule}
          showAI={HNL_AI_ENABLED}
          showSuperAdmin={isCurrentSuperAdmin}
          notificationCount={dueDateAlerts.length}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndoShared}
          canRedo={canRedoShared}
        />

        {/* Tab Content */}
        <main
          data-hnl-pc-workspace={visibleTab !== 'home' ? 'true' : 'false'}
          className="animate-in fade-in duration-150"
          data-hnl-active-tab={navigationTargetTab || activeTab}
          data-hnl-mounted-tab={activeTab}
          data-hnl-navigation-target={navigationTargetTab || activeTab}
          data-hnl-mobile-runtime={isMobileRuntime ? 'true' : 'false'}
        >
          {navigationTargetTab && navigationTargetTab !== activeTab && !mountedPrimaryTabs.includes(navigationTargetTab) && (
            <div className="min-h-[180px] p-8 text-center text-sm text-slate-500" data-hnl-tab-switching="true">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
              Đang tải mục...
            </div>
          )}
          <React.Suspense fallback={<div className="min-h-[180px] p-8 text-center text-sm text-slate-500" data-hnl-tab-switching="true"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />Đang tải mục...</div>}>
          {((isMobileRuntime ? activeTab === 'home' : mountedPrimaryTabs.includes('home') || activeTab === 'home')) && (
            <div
              key="home"
              data-hnl-tab-instance="home"
              data-hnl-tab-visible={visibleTab === 'home' ? 'true' : 'false'}
              style={{ display: visibleTab === 'home' ? 'contents' : 'none' }}
            >
            <HomeDashboard
              projects={authorizedChatProjects}
              activeProjectId={activeProjectId}
              activeProjectName={projectName}
              activeProjectLocation={projectLocation}
              activeContractorName={contractorName}
              currentRole={currentUserRole}
              defectOpenCount={unhandledDefectsCount}
              dueAlertCount={dueDateAlerts.length}
              crewRecords={crewRecords}
              teams={teams}
              floorPlans={floorPlans}
              structureConfig={structureConfig}
              lastUpdatedAt={lastUpdatedAt}
              isOnline={isOnline}
              isSyncing={isSyncing}
              startupProjectId={startupProjectId}
              onStartupProjectChange={handleStartupProjectChange}
              onOpenProject={async (projectId) => {
                await switchProject(projectId);
                navigateToTab('floorplan');
              }}
              onManageProjects={() => handleOpenProjectManager('projects')}
              onOpenNotifications={() => setIsNotificationCenterOpen(true)}
              onOpenCrew={() => navigateFromLink('crew')}
              onOpenFloorPlan={() => navigateFromLink('floorplan')}
            />
            </div>
          )}

          {((isMobileRuntime ? activeTab === 'warehouse' : mountedPrimaryTabs.includes('warehouse') || activeTab === 'warehouse')) && (
            <div
              key="warehouse"
              data-hnl-tab-instance="warehouse"
              data-hnl-tab-visible={visibleTab === 'warehouse' ? 'true' : 'false'}
              style={{ display: visibleTab === 'warehouse' ? 'contents' : 'none' }}
            >
            <WarehouseTab
              readCache={warehouseReadCache}
              isActive={visibleTab === 'warehouse'}
              quickEditEnabled={allowPcQuickEdit}
              currentProjectId={activeProjectId}
              materialChildCatalog={materialChildCatalog}
              availableProjects={authorizedChatProjects}
              orderSync={warehouseOrderSync}
              projectName={projectName}
              projectLocation={projectLocation}
              contractorName={contractorName}
              inventory={inventory}
              userRole={currentUserRole}
              roleResolved={isProjectRoleResolved}
              onAddInventory={handleAddInventory}
              onUpdateInventory={handleUpdateInventory}
              onDeleteInventory={handleDeleteInventory}
              onDeleteMultipleInventory={handleDeleteMultipleInventory}
              onSyncSheets={!FIREBASE_ONLY_RUNTIME && googleServerBackendAvailable ? handleSyncAll : undefined}
              materialNorms={computedMaterialNorms}
              returnToCatalogToken={warehouseCatalogReturnToken}
              focusVoucher={warehouseVoucherFocus}
              onContextReturn={handleContextReturn}
              onOpenNormModal={(tab = 'material', target, fromWarehouseCatalog = false) => {
                setMaterialNormFromWarehouseCatalog(fromWarehouseCatalog);
                setMaterialNormInitialTab(tab);
                setMaterialNormInitialTarget(target);
                setIsMaterialNormOpen(true);
              }}
              onOpenExportPdf={() => setIsExportPdfOpen(true)}
              onExportExcel={handleExportExcel}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canUndo={canUndoShared}
              canRedo={canRedoShared}
              workVolumes={computedWorkVolumes}
              roomProgressList={roomProgressList}
              teams={teams}
              floorPlans={floorPlans}
              structureConfig={structureConfig}
              defaultHandler={inspectorName}
              accountHandlerName={resolveVerifiedIdentityLabel(
                getCurrentRealFirebaseUser(),
                !isOnline ? getRememberedVerifiedAuthIdentity() : null,
              )}
              onImportInventory={handleImportInventory}
              onImportNorms={handleImportNorms}
              onRenameWarehouseUnit={handleRenameWarehouseUnit}
              onCreateMaterialCatalog={({ materialName, unit, category, kgPerUnit }) => handleAddNorm({
                materialName,
                unit,
                category,
                ...(kgPerUnit !== undefined ? { kgPerUnit } : {}),
                quotaQuantity: 0,
                unitNormPerM2: 0,
                workCategories: [],
                workCategoryIds: [],
                notes: 'Tạo từ Nhập/Xuất kho; chưa khai báo định mức hao phí.',
              })}
              onImportWorkVolumes={handleImportWorkVolumes}
            />
            </div>
          )}

          {((isMobileRuntime ? activeTab === 'volume' : mountedPrimaryTabs.includes('volume') || activeTab === 'volume')) && (
            <div
              key="volume"
              data-hnl-tab-instance="volume"
              data-hnl-tab-visible={visibleTab === 'volume' ? 'true' : 'false'}
              style={{ display: visibleTab === 'volume' ? 'contents' : 'none' }}
            >
            <WorkVolumeTab
              loadChildReportCatalog={loadChildReportCatalog}
              progressWeights={parentProgressWeights} weightUnavailable={parentWeightUnavailable}
              isActive={visibleTab === 'volume'}
              quickEditEnabled={allowPcQuickEdit}
              workVolumes={computedWorkVolumes}
              floorPlans={floorPlans}
              roomProgressList={roomProgressList}
              teams={teams}
              structureConfig={structureConfig}
              projectName={projectName}
              currentProjectId={activeProjectId}
              userRole={currentUserRole}
              onAddWorkVolume={handleAddWorkVolume}
              catalogAdminEnabled={isProjectRoleResolved && projectRoleAllowed && projectRoleSource === 'cloud' && canManageWorkVolumeStructure(currentUserRole) && canViewFinancials(currentUserRole)}
              onCatalogRatesChanged={()=>setTeamRateRefreshKey(k=>k+1)}
              onOpenCatalogLegacyRates={teamRateScope ? parentId=>setLegacyCatalogRateParent({scope:teamRateScope,parentId}) : undefined}
              onSaveWorkVolume={handleSaveWorkVolume}
              onImportWorkVolumes={handleImportWorkVolumes}
              onReorderWorkVolumes={handleReorderWorkVolumes}
              onUpdateActualVolume={handleUpdateActualVolume}
              onDeleteWorkVolume={handleDeleteWorkVolume}
              onDeleteMultipleWorkVolumes={handleDeleteMultipleWorkVolumes}
              onOpenExportPdf={() => setIsExportPdfOpen(true)}
              onOpenRoomFromDetail={(roomId, floorId) => {
                const request = { entityType: 'room', contextReturn: 'volume-detail',
                  projectId: activeProjectId, entityId: roomId, roomId, floorId };
                try { sessionStorage.setItem('qlct_diagnostic_navigation_request', JSON.stringify(request)); } catch (_) {}
                navigateFromLink('floorplan', 'volume-detail');
                window.setTimeout(() => window.dispatchEvent(new CustomEvent('qlct-diagnostic-open-entity', { detail: request })), 50);
              }}
              onExportExcel={handleExportExcel}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canUndo={canUndoShared}
              canRedo={canRedoShared}
            />
            </div>
          )}

          {((isMobileRuntime ? activeTab === 'floorplan' : mountedPrimaryTabs.includes('floorplan') || activeTab === 'floorplan')) && (
            <div
              key="floorplan"
              data-hnl-tab-instance="floorplan"
              data-hnl-tab-visible={visibleTab === 'floorplan' ? 'true' : 'false'}
              style={{ display: visibleTab === 'floorplan' ? 'contents' : 'none' }}
            >
            <FloorPlanDefectTab
              progressWeights={parentProgressWeights} weightUnavailable={parentWeightUnavailable}
              loadChildReportCatalog={loadChildReportCatalog}
              projectId={activeProjectId}
              floorPlans={floorPlans}
              structureConfig={structureConfig}
              onStructureConfigChange={handleStructureConfigChange}
              onDeleteStructureGroup={handleDeleteEmptyStructureGroup}
              defects={activeDefects}
              roomProgressList={roomProgressList}
              checklistItems={activeChecklist}
              teams={teams}
              materialNorms={computedMaterialNorms}
              inventory={inventory}
              workVolumes={computedWorkVolumes}
              userRole={currentUserRole}
              roleResolved={isProjectRoleResolved}
              isActive={visibleTab === 'floorplan'}
              contextReturnLabel={contextReturnFrames.length > 0 && contextReturnFrames[contextReturnFrames.length - 1].projectId === activeProjectId
                ? contextReturnFrames[contextReturnFrames.length - 1].kind === 'crew-detail' ? 'Thống kê đội'
                  : contextReturnFrames[contextReturnFrames.length - 1].kind === 'health-center' ? 'Kiểm tra dữ liệu & liên kết'
                  : contextReturnFrames[contextReturnFrames.length - 1].kind === 'volume-detail' ? 'Chi tiết khối lượng'
                  : 'màn hình trước' : undefined}
              onContextReturn={contextReturnFrames.length > 0 && contextReturnFrames[contextReturnFrames.length - 1].projectId === activeProjectId ? handleContextReturn : undefined}
              quickEditEnabled={allowPcQuickEdit}
              inspectorName={inspectorName}
              onAddInventory={handleAddInventory}
              onAddFloorPlan={handleAddFloorPlan}
              onUpdateFloorPlan={handleUpdateFloorPlan}
              onUpdateFloorPlanImage={handleUpdateFloorPlanImage}
              onUpdateFloorPlanImages={handleUpdateFloorPlanImages}
              onUseExistingFloorPlanAsset={handleUseExistingFloorPlanAsset}
              onInspectFloorPlanBulkTargets={handleInspectFloorPlanBulkTargets}
              onQuickRenameGroup={handleQuickRenameGroup}
              onRenameFloorPlan={handleRenameFloorPlan}
              onDeleteFloorPlan={handleDeleteFloorPlan}
              onDeleteMultipleFloorPlans={handleDeleteMultipleFloorPlans}
              onDuplicateFloorPlan={handleDuplicateFloorPlan}
              onMoveFloorPlan={handleMoveFloorPlan}
              onAddDefect={handleAddDefect}
              onUpdateDefectStatus={handleUpdateDefectStatus}
              onUpdateDefect={handleUpdateDefect}
              onDeleteDefect={handleDeleteDefect}
              onDeleteMultipleDefects={handleDeleteMultipleDefects}
              onSaveRoomProgress={handleSaveRoomProgress}
              onCommitRoomQuantityAdjustment={handleCommitRoomQuantityAdjustment}
              onSaveDirectHighlightShapes={handleSaveDirectHighlightShapes}
              onDetachEmptyRoomCategory={handleDetachEmptyRoomCategory}
              onChangeRoomMainCategories={handleChangeRoomMainCategories}
              onSaveHighlightCount={handleSaveHighlightCount}
              onBatchSaveRooms={handleBatchSaveRooms}
              onCommitPositionLocks={handleCommitPositionLocks}
              onApplyRoomExcelImport={handleApplyRoomExcelImport}
              onCreateMultipleRoomProgress={handleCreateMultipleRoomProgress}
              onDeleteRoomProgress={handleDeleteRoomProgress}
              onDeleteMultipleRoomProgress={handleDeleteMultipleRoomProgress}
              onReorderRoomProgressList={handleReorderRoomProgressList}
              onReorderFloorPlans={handleReorderFloorPlans}
              onBulkMoveFloorPlansToStructureGroup={handleBulkMoveFloorPlansToStructureGroup}
              onActiveFloorChange={setActiveFloorViewId}
              onOpenExportPdf={() => setIsExportPdfOpen(true)}
              onExportExcel={handleExportExcel}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canUndo={canUndoShared}
              canRedo={canRedoShared}
            />
            </div>
          )}

          {visibleTab === 'checklist' && activeTab === 'checklist' && (
            <ChecklistTab
              checklist={activeChecklist}
              userRole={currentUserRole}
              roleResolved={isProjectRoleResolved}
              floors={floorNames}
              floorPlans={floorPlans}
              inspectorName={inspectorName}
              workVolumes={computedWorkVolumes}
              onUpdateChecklistStatus={handleUpdateChecklistStatus}
              onAddChecklistItem={handleAddChecklistItem}
              onUpdateChecklistItem={handleUpdateChecklistItem}
              onDeleteChecklistItem={handleDeleteChecklistItem}
              onDeleteMultipleChecklistItems={handleDeleteMultipleChecklistItems}
              onOpenExportPdf={() => setIsExportPdfOpen(true)}
              onExportExcel={handleExportExcel}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canUndo={canUndoShared}
              canRedo={canRedoShared}
            />
          )}

          {((isMobileRuntime ? activeTab === 'crew' : mountedPrimaryTabs.includes('crew') || activeTab === 'crew')) && (
            <div
              key="crew"
              data-hnl-tab-instance="crew"
              data-hnl-tab-visible={visibleTab === 'crew' ? 'true' : 'false'}
              style={{ display: visibleTab === 'crew' ? 'contents' : 'none' }}
            >
            <CrewTab
              materialChildCatalog={materialChildCatalog}
              loadChildReportCatalog={loadChildReportCatalog}
              progressWeights={parentProgressWeights} weightUnavailable={parentWeightUnavailable}
              isActive={visibleTab === 'crew'}
              quickEditEnabled={allowPcQuickEdit}
              projectId={activeProjectId}
              userRole={currentUserRole}
              roleResolved={isProjectRoleResolved}
              currentUserUid={getCurrentRealFirebaseUser()?.uid || ''}
              loadTeamPaymentRates={loadTeamPaymentRates}
              teamRateRefreshKey={teamRateRefreshKey}
              teamAdvanceDrafts={teamAdvanceDrafts}
              onPaymentHistoryScope={setPaymentHistoryScope}
              onTeamAdvanceDraftChange={paymentSync.change}
              verifyTeamPaymentForExport={paymentSync.verifyForExport}
              paymentDraftReady={paymentSync.ready}
              paymentDraftSaving={paymentSync.saving}
              paymentDraftError={paymentSync.error}
              projectName={projectName}
              projectLocation={projectLocation}
              contractorName={contractorName}
              crewRecords={crewRecords}
              floorPlans={floorPlans}
              structureConfig={structureConfig}
              roomProgressList={roomProgressList}
              defects={activeDefects}
              workVolumes={computedWorkVolumes}
              inventory={inventory}
              materialNorms={computedMaterialNorms}
              onAddCrewRecord={handleAddCrewRecord}
              onSaveCrewLogWithTeam={handleSaveCrewLogWithTeam}
              onUpdateCrewRecord={handleUpdateCrewRecord}
              onDeleteCrewRecord={handleDeleteCrewRecord}
              onDeleteMultipleCrewRecords={handleDeleteMultipleCrewRecords}
              onCopyCrewRecordsFromDate={handleCopyCrewRecordsFromDate}
              onOpenWarehouseVoucher={(voucherId, origin) => {
                if (!isProjectRoleResolved || origin.projectId !== activeProjectId
                  || !inventory.some(item => item.id === voucherId && item.type === 'out'
                    && item.sourceTeamId === origin.teamId && item.deletedAt == null)) return;
                setCrewVoucherOrigin(origin);
                setCrewVoucherReturnRequest(null);
                setWarehouseVoucherFocus({ id: voucherId, projectId: activeProjectId, token: ++warehouseVoucherFocusSequenceRef.current });
                navigateFromLink('warehouse', 'crew-voucher');
              }}
              voucherReturnRequest={crewVoucherReturnRequest}
              onVoucherReturnRestored={(token) => {
                setCrewVoucherReturnRequest(current => current?.token === token ? null : current);
              }}
              onOpenExportPdf={() => setIsExportPdfOpen(true)}
              onExportExcel={handleExportExcel}
              teams={teams}
              onUpdateTeams={(newTeams, options) => {
                if (!isProjectRoleResolved || !canManageTeams(currentUserRole)) {
                  console.warn('[RBAC] Chỉ ADMIN được quản lý danh sách đội thi công.');
                  return;
                }
                updateAppData((prev) => {
                  const currentTeams = prev.teams || [];
                  const effectiveTeams = options?.quickEditUpsertIds
                    ? (() => {
                        const allowed = new Set(options.quickEditUpsertIds);
                        const byId = new Map(currentTeams.map(team => [team.id, team] as const));
                        newTeams.filter(team => allowed.has(team.id)).forEach(team => {
                          const current = byId.get(team.id);
                          byId.set(team.id, { ...(current || {} as TeamInfo), ...team });
                        });
                        return Array.from(byId.values());
                      })()
                    : newTeams;
                  const deletedTeamNames = currentTeams
                    .filter(t => !effectiveTeams.some(nt => nt.id === t.id))
                    .map(t => t.name);

                  // Map renamed teams
                  const teamNameMap: Record<string, string> = {};
                  currentTeams.forEach(ct => {
                    const matched = effectiveTeams.find(nt => nt.id === ct.id);
                    if (matched && matched.name !== ct.name) {
                      teamNameMap[ct.name] = matched.name;
                    }
                  });

                  // A quick edit to team headcount/phone/notes must never rewrite unrelated
                  // rooms/defects/checklist from another user's potentially newer snapshot.
                  if (options?.quickEditUpsertIds && !Object.keys(teamNameMap).length && !deletedTeamNames.length) {
                    return { ...prev, teams: effectiveTeams };
                  }

                  let updatedRoomProgressList = (prev.roomProgressList || []).map(room => {
                    let assignedTeam = room.assignedTeam;
                    let teamId = room.teamId;

                    if (assignedTeam && teamNameMap[assignedTeam]) {
                      assignedTeam = teamNameMap[assignedTeam];
                    } else if (assignedTeam && deletedTeamNames.some(name => assignedTeam === name || assignedTeam.trim() === name.trim())) {
                      assignedTeam = '';
                      teamId = undefined;
                    }

                    const subItems = room.subItems?.map(sub => {
                      let subTeam = sub.assignedTeam;
                      if (subTeam && teamNameMap[subTeam]) {
                        return { ...sub, assignedTeam: teamNameMap[subTeam] };
                      } else if (subTeam && deletedTeamNames.some(name => subTeam === name || subTeam.trim() === name.trim())) {
                        return { ...sub, assignedTeam: '', teamId: undefined };
                      }
                      return sub;
                    });

                    return { ...room, assignedTeam, teamId, subItems };
                  });

                  let updatedDefects = (prev.defects || []).map(defect => {
                    let assignedTo = defect.assignedTo;
                    if (assignedTo && teamNameMap[assignedTo]) {
                      return { ...defect, assignedTo: teamNameMap[assignedTo] };
                    } else if (assignedTo && deletedTeamNames.some(name => assignedTo === name || assignedTo.trim() === name.trim())) {
                      return { ...defect, assignedTo: '', teamId: undefined };
                    }
                    return defect;
                  });

                  let updatedCrewRecords = (prev.crewRecords || []).map(record => {
                    let teamName = record.teamName;
                    if (teamName && teamNameMap[teamName]) {
                      const matched = effectiveTeams.find(nt => nt.name === teamNameMap[teamName]);
                      return {
                        ...record,
                        teamName: teamNameMap[teamName],
                        leaderName: matched?.leader || record.leaderName,
                        teamId: matched?.id || record.teamId
                      };
                    }
                    return record;
                  });

                  let updatedChecklist = (prev.checklist || []).map(item => {
                    if (item.teamId && !effectiveTeams.some(nt => nt.id === item.teamId)) {
                      return { ...item, teamId: undefined };
                    }
                    return item;
                  });

                  return {
                    ...prev,
                    teams: effectiveTeams,
                    roomProgressList: updatedRoomProgressList,
                    defects: updatedDefects,
                    crewRecords: updatedCrewRecords,
                    checklist: updatedChecklist,
                  };
                });
              }}
            />
            </div>
          )}


          {visibleTab === 'chat' && activeTab === 'chat' && (
            <ChatTab
              activeProjectId={activeProjectId}
              projectName={projectName}
              projects={authorizedChatProjects}
              onSwitchProject={switchProject}
              onOpenNotificationCenter={() => setIsNotificationCenterOpen(true)}
              userRole={currentUserRole}
            />
          )}

          {visibleTab === 'superadmin' && activeTab === 'superadmin' && isCurrentSuperAdmin && (
            <SuperAdminCenter
              userEmail={currentIdentityEmail || undefined}
              userRole={currentUserRole}
              projectName={projectName}
              projectId={activeProjectId}
              defectCount={activeDefects.length}
              pendingPhotoCount={Number(photoCloudStatus.pending || 0)}
              showChecklist={showChecklistModule}
              onOpenProjectManager={() => handleOpenProjectManager('sync')}
              onOpenSecurity={() => setIsSecurityModalOpen(true)}
              onOpenConfig={() => navigateFromLink('config')}
              onOpenHiddenHistory={() => {
                navigateFromLink('config');
                let attempts = 0;
                const focusTrash = () => {
                  const target = document.getElementById('trash-recovery-card');
                  if (target) {
                    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    target.classList.add('ring-2', 'ring-indigo-300');
                    window.setTimeout(() => target.classList.remove('ring-2', 'ring-indigo-300'), 1800);
                    return;
                  }
                  attempts += 1;
                  if (attempts < 25) window.setTimeout(focusTrash, 100);
                };
                window.setTimeout(focusTrash, 0);
              }}
              onOpenNotificationCenter={() => setIsNotificationCenterOpen(true)}
              uiSettings={superAdminUiSettings}
              onPreviewUiSettings={previewSuperAdminUiSettings}
              onSaveUiSettings={saveSuperAdminUiSettings}
              onResetUiSettings={resetSuperAdminUiSettings}
            />
          )}

          {HNL_AI_ENABLED && visibleTab === 'ai' && activeTab === 'ai' && (
            <AiAssistantPage
              projectId={activeProjectId}
              projectName={projectName}
              role={currentUserRole}
              accessVerified={isProjectRoleResolved && projectRoleAllowed}
              online={isOnline}
              rooms={roomProgressList}
              defects={defects}
              crewRecords={crewRecords}
              teams={teams}
              floors={floorPlans}
              workVolumes={workVolumes}
              inventory={inventory}
              materialNorms={materialNorms}
              checklist={checklist}
            />
          )}

          {((isMobileRuntime ? activeTab === 'config' : mountedPrimaryTabs.includes('config') || activeTab === 'config')) && (
            <div
              key="config"
              data-hnl-tab-instance="config"
              data-hnl-tab-visible={visibleTab === 'config' ? 'true' : 'false'}
              style={{ display: visibleTab === 'config' ? 'contents' : 'none' }}
            >
            <GoogleConfigTab
              projectName={projectName}
              setProjectName={handleUpdateProjectName}
              contractorName={contractorName}
              setContractorName={handleUpdateContractorName}
              inspectorName={inspectorName}
              setInspectorName={handleUpdateInspectorName}
              projectLocation={projectLocation}
              setProjectLocation={handleUpdateProjectLocation}
              floorPlans={floorPlans}
              structureConfig={structureConfig}
              onStructureConfigChange={handleStructureConfigChange}
              onUpdateFloorPlan={handleUpdateFloorPlan}
              onSyncAll={handleSyncAll}
              isSyncing={isSyncing}
              onRestoreData={handleRestoreData}
              driveSyncStatus={driveSyncStatus}
              driveLastSyncTime={driveLastSyncTime}
              autoSyncEnabled={autoSyncEnabled}
              setAutoSyncEnabled={setAutoSyncEnabled}
              onDriveSyncUp={!FIREBASE_ONLY_RUNTIME ? handleDriveSyncUp : undefined}
              onDriveSyncDown={!FIREBASE_ONLY_RUNTIME ? handleDriveSyncDown : undefined}
              activeProjectId={activeProjectId}
              localFileHandle={localFileHandle}
              localSyncStatus={localSyncStatus}
              localSyncPermissionNeeded={localSyncPermissionNeeded}
              localFileName={localFileName}
              onLinkLocalFile={handleLinkLocalFile}
              onUnlinkLocalFile={handleUnlinkLocalFile}
              onRequestLocalFilePermission={handleRequestLocalFilePermission}
              warehouseOrderSync={warehouseOrderSync}
              syncCenterContent={(
                <ProjectManagerModal
                  inline
                  isOpen={true}
                  onClose={() => undefined}
                  activeProjectId={activeProjectId}
                  buildCanonicalActiveBackupSnapshot={buildFirebaseOnlyCanonicalBackupSnapshot}
                  renderTeamRateRestore={renderTeamRateRestore}
                  initialTab="sync"
                  userRole={currentUserRole}
                  autoSyncEnabled={autoSyncEnabled}
                  setAutoSyncEnabled={setAutoSyncEnabled}
                  onDriveSyncUpAll={!FIREBASE_ONLY_RUNTIME && googleServerBackendAvailable ? handleDriveSyncUpAll : undefined}
                  onDriveSyncDownAll={!FIREBASE_ONLY_RUNTIME && googleServerBackendAvailable ? handleDriveSyncDownAll : undefined}
                  localAllSyncStatus={localAllSyncStatus}
                  localAllFileName={localAllFileName}
                  localAllFileHandle={localAllFileHandle}
                  onLinkLocalAllFile={handleLinkLocalAllFile}
                  onUnlinkLocalAllFile={handleUnlinkLocalAllFile}
                  onRequestLocalAllFilePermission={handleRequestLocalAllFilePermission}
                  autosaveVersions={autosaveVersions.filter(v=>!v.ownerUid || v.ownerUid===getCurrentRealFirebaseUser()?.uid)}
                  onRestoreAutoSaveVersion={handleRestoreAutoSaveVersion}
                  onCreateManualBackup={handleCreateManualBackup}
                  onDeleteAutoSaveVersion={handleDeleteAutoSaveVersion}
                  fullAppData={{
                    projectName,
                    contractorName,
                    inspectorName,
                    projectLocation,
                    materialNorms,
                    inventory,
                    workVolumes,
                    floorPlans,
                    defects,
                    roomProgressList,
                    checklist,
                    crewRecords,
                    teams,
                    updatedAt: lastUpdatedAt,
                  }}
                  onRestoreData={handleRestoreData}
                  onSwitchProject={switchProject}
                  onFlushCurrentProject={async () => await saveCurrentProject(activeProjectId)}
                  warehouseOrderSync={warehouseOrderSync}
                  dataCloudStatus={dataCloudStatus}
                  photoCloudStatus={photoCloudStatus}
                />
              )}
              userRole={currentUserRole}
              roleResolved={isProjectRoleResolved}
              trashSettings={trashSettings}
              trashOperations={trashOperations.filter(item => item.projectId === activeProjectId)}
              onRefreshTrash={() => { setTrashReadScope(previous => ({...previous, ready: false})); setTrashReloadToken(value => value + 1); }}
              photoLibraryAccessUid={isProjectRoleResolved && projectRoleAllowed && projectRoleSource === 'cloud' && isOnline && cloudInitialReady && !isLoadingProject && !isRestoring && !isInitializing && !switchingProjectRef.current ? (getCurrentRealFirebaseUser()?.uid || '') : ''}
              trashReadReady={isProjectRoleResolved && projectRoleAllowed && currentUserRole === 'ADMIN' && isOnline && trashReadScope.projectId === activeProjectId && trashReadScope.userKey === (cloudUserKey || '') && trashReadScope.ready}
              onTrashSettingsChange={handleTrashSettingsChange}
              onRestoreTrashOperation={restoreTrashOperation}
              onPurgeTrashOperation={purgeTrashOperation}
              onEmptyTrash={emptyTrash}
              syncDiagnostics={{
                cloudInitialReady,
                snapshotReadyCount: receivedInitialSubcollectionsRef.current.size,
                roleResolved: isProjectRoleResolved,
                roleSource: projectRoleSource,
                online: isOnline,
                dataCloudPhase: dataCloudStatus.phase,
                pendingData: syncDiagnosticPendingData + syncDiagnosticPendingMetadata,
                photoPending: Number(photoCloudStatus.pending || 0),
                photoPhase: String(photoCloudStatus.phase || 'idle'),
                pendingDriveUploads: Number(photoCloudStatus.pending || 0) + floorPlanImageSyncPendingRef.current.size + floorPlanImageSyncInFlightRef.current.size,
                lastSyncAt: Math.max(Number(dataCloudStatus.lastSyncAt || 0), Number(photoCloudStatus.lastSyncAt || 0)),
                lastSyncError: (dataCloudStatus.phase === 'error' || dataCloudStatus.phase === 'conflict') ? String(dataCloudStatus.message || 'Lỗi/xung đột đồng bộ dữ liệu') : photoCloudStatus.phase === 'error' ? String(photoCloudStatus.message || 'Lỗi đồng bộ ảnh') : '',
                dataSchemaVersion: CURRENT_DATA_SCHEMA_VERSION,
                firebaseUserEmail: getCurrentRealFirebaseUser()?.email || (!isOnline ? getRememberedVerifiedAuthIdentity()?.email : undefined),
                duplicateProjectIds: authorizedChatProjects
                  .filter((project) => project.id !== activeProjectId && String(project.name || '').trim().toLocaleLowerCase('vi-VN') === String(projectName || '').trim().toLocaleLowerCase('vi-VN'))
                  .map((project) => project.id),
                recordCounts: {
                  rooms: roomProgressList.length,
                  inventory: inventory.length,
                  defects: defects.length,
                  workVolumes: workVolumes.length,
                  floorPlans: floorPlans.length,
                  checklist: checklist.length,
                  crewRecords: crewRecords.length,
                  teams: teams.length,
                  materialNorms: materialNorms.length,
                },
              }}
              fullAppData={{
                projectName,
                contractorName,
                inspectorName,
                materialNorms,
                inventory,
                workVolumes,
                floorPlans,
                defects,
                roomProgressList,
                checklist,
                crewRecords,
                teams,
                updatedAt: lastUpdatedAt,
              }}
            />
            </div>
          )}
          </React.Suspense>
        </main>

        {/* Heavy dialogs stay out of startup and mount only on demand. */}
        {isExportPdfOpen && (
          <React.Suspense fallback={<div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55"><div className="rounded-2xl bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-xl"><RefreshCw className="mr-2 inline h-4 w-4 animate-spin" />Đang mở xuất PDF...</div></div>}>
            <ExportPdfModal
              loadChildReportCatalog={loadChildReportCatalog}
              progressWeights={parentProgressWeights} weightUnavailable={parentWeightUnavailable}
              isOpen={true}
              onClose={() => setIsExportPdfOpen(false)}
              projectName={projectName}
              contractorName={contractorName}
              inspectorName={inspectorName}
              projectLocation={projectLocation}
              activeProjectId={activeProjectId}
              warehouseLabelsEnabled={isProjectRoleResolved && projectRoleAllowed}
              userRole={currentUserRole}
              inventory={inventory}
              materialNorms={computedMaterialNorms}
              workVolumes={computedWorkVolumes}
              defects={activeDefects}
              checklist={activeChecklist}
              floorPlans={floorPlans}
              structureConfig={structureConfig}
              roomProgressList={roomProgressList}
              crewRecords={crewRecords}
              teams={teams}
            />
          </React.Suspense>
        )}

        {teamRateScope && legacyCatalogRateParent?.scope === teamRateScope && (
          <React.Suspense fallback={null}>
            <ProjectTeamRateSheet key={teamRateScope+'|legacy|'+legacyCatalogRateParent.parentId}
              projectId={activeProjectId} uid={teamRateUid} projectName={projectName}
              rooms={roomProgressList} floorPlans={floorPlans} workVolumes={computedWorkVolumes}
              parentFilterId={legacyCatalogRateParent.parentId}
              canAccess={()=>teamRateAccessRef.current===teamRateScope&&activeProjectIdRef.current===activeProjectId&&getCurrentRealFirebaseUser()?.uid===teamRateUid}
              onRatesChanged={()=>setTeamRateRefreshKey(k=>k+1)}
              onClose={()=>setLegacyCatalogRateParent(undefined)} />
          </React.Suspense>
        )}

        {isMaterialNormOpen && (
          <React.Suspense fallback={<div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55"><div className="rounded-2xl bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-xl"><RefreshCw className="mr-2 inline h-4 w-4 animate-spin" />Đang mở định mức...</div></div>}>
            <MaterialNormModal
              isOpen={true}
              initialTab={materialNormInitialTab}
              initialTarget={materialNormInitialTarget}
              onBackToWarehouseCatalog={materialNormFromWarehouseCatalog ? () => {
                setIsMaterialNormOpen(false);
                setMaterialNormInitialTarget(undefined);
                setMaterialNormFromWarehouseCatalog(false);
                setWarehouseCatalogReturnToken(previous => previous + 1);
              } : undefined}
              userRole={currentUserRole}
              roleResolved={isProjectRoleResolved}
              currentProjectId={activeProjectId}
              onClose={() => {
                setIsMaterialNormOpen(false);
                setMaterialNormInitialTarget(undefined);
                setMaterialNormFromWarehouseCatalog(false);
              }}
              materialNorms={computedMaterialNorms}
              onAddNorm={handleAddNorm}
              onUpdateNorm={handleUpdateNorm}
              onRenameWarehouseUnit={handleRenameWarehouseUnit}
              onDeleteNorm={handleDeleteNorm}
              onDeleteMultipleNorms={handleDeleteMultipleNorms}
              onReorderNorms={handleReorderMaterialNorms}
              onImportNorms={handleImportNorms}
              inventory={inventory}
              workVolumes={computedWorkVolumes}
              onImportInventory={handleImportInventory}
              onImportWorkVolumes={handleImportWorkVolumes}
            />
          </React.Suspense>
        )}

        {/* Floating alerts never compete with the chat composer / soft keyboard. */}
        {floatingAlertsEnabled && activeTab !== 'chat' && !isSoftKeyboardOpen && (
          <DueDateToastNotifier
            workVolumes={workVolumes}
            checklist={activeChecklist}
            defects={activeDefects}
            onNavigateToItem={handleNavigateFromAlert}
            onOpenNotificationCenter={() => setIsNotificationCenterOpen(true)}
            onDisableFloating={() => updateFloatingAlertsEnabled(false)}
          />
        )}

        {/* Full Notification Center Modal */}
        <NotificationCenterModal
          isOpen={isNotificationCenterOpen}
          onClose={() => setIsNotificationCenterOpen(false)}
          activeProjectId={activeProjectId}
          workVolumes={workVolumes}
          checklist={activeChecklist}
          defects={activeDefects}
          onNavigateToItem={(alert) => handleNavigateFromAlert(alert, true)}
          chatUnreadCount={chatUnreadCount}
          chatMentioned={chatMentioned}
          onOpenChat={() => { setIsNotificationCenterOpen(false); navigateFromLink('chat', 'notifications'); }}
          floatingAlertsEnabled={floatingAlertsEnabled}
          onFloatingAlertsEnabledChange={updateFloatingAlertsEnabled}
        />

        {chatToast && activeTab !== 'chat' && !isSoftKeyboardOpen && (
          <button
            type="button"
            onClick={() => { setChatToast(null); navigateFromLink('chat'); }}
            className="fixed z-50 right-3 left-3 sm:left-auto sm:w-80 bottom-20 sm:bottom-20 rounded-2xl border border-indigo-200 bg-white p-3 shadow-2xl text-left animate-in slide-in-from-bottom-2"
          >
            <div className="text-[11px] font-extrabold text-indigo-700">{chatToast.sender}</div>
            <div className="mt-0.5 text-xs text-slate-700 line-clamp-2">“{chatToast.text}”</div>
          </button>
        )}

        {/* Fixed navigation is hidden while the OS keyboard owns the visual viewport. */}
        {!isSoftKeyboardOpen && (
          <BottomNav
            activeTab={navigationTargetTab || activeTab}
            forceDesktopRail={isDesktopRuntime || chromeDesktopSite}
            setActiveTab={(tab) => navigateToTab(tab)}
            onPreloadTab={preloadTab}
            defectBadgeCount={unhandledDefectsCount}
            chatBadgeCount={chatUnreadCount}
            showChecklist={showChecklistModule}
            showAi={HNL_AI_ENABLED}
            showSuperAdmin={isCurrentSuperAdmin}
            userRole={currentUserRole}
            roleResolved={isProjectRoleResolved && projectRoleAllowed}
            online={isOnline}
            hasPendingSync={desktopAccountHasPendingSync}
            onOpenAccount={(section) => {
              setSecurityModalEntryPoint(section);
              setIsSecurityModalOpen(true);
            }}
            onLockNow={handleDesktopLockNow}
            onSignOut={handleDesktopAccountSignOut}
          />
        )}

        {/* Security & Access Control Modal */}
        <SecurityModal
          isOpen={isSecurityModalOpen}
          onClose={() => {
            setIsSecurityModalOpen(false);
            setSecurityModalEntryPoint('pin');
          }}
          entryPoint={securityModalEntryPoint}
          onSafeAccountSignOut={handleDesktopAccountSignOut}
          signOutBlocked={!isOnline || desktopAccountHasPendingSync}
          onLockNow={() => setIsAppLocked(true)}
          activeProjectId={activeProjectId}
          projects={securityModalProjects}
        />

        {/* PIN App Lock Fullscreen Overlay */}
        <AppLockOverlay
          isLocked={isAppLocked}
          onUnlock={() => setIsAppLocked(false)}
        />

        {/* Global custom confirm modal for async deletes */}
        <GlobalConfirmModal />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppAuthGate>
      <AuthenticatedApp />
    </AppAuthGate>
  );
}
